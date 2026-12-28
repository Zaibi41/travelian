import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { useBranding, useBrandingActions, type SiteContactInput, type SiteImageSlot } from "@/lib/admin-site";
import { uploadImage } from "@/lib/admin-uploads";
import { SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY } from "@/lib/site-config";
import { cn } from "@/lib/utils";

// Website > Branding (Super Admin; B13, D38): images go to S3 and the public site reads them, and the contact details,
// from the gateway, so a change needs no redeploy. The database keeps only the S3 key and URL.

const IMAGES: { slot: SiteImageSlot; title: string; hint: string; builtIn: string; dark?: boolean; icon?: boolean }[] = [
  { slot: "site_logo", title: "Site logo", hint: "In the public site's header. PNG, JPEG or WebP, up to 2 MB.", builtIn: "/travelian-logo-wordmark.png" },
  { slot: "site_logo_dark", title: "White logo (optional)", hint: "For dark backgrounds: the public site's footer. PNG, JPEG or WebP, up to 2 MB.", builtIn: "/travelian-logo-wordmark-dark.png", dark: true },
  { slot: "favicon", title: "Favicon", hint: "The small icon in the browser tab. A square PNG, JPEG or WebP, up to 2 MB.", builtIn: "/favicon-32x32.png", icon: true },
];

export default function SiteLogoPage() {
  const query = useBranding();
  if (query.isLoading) return <LoadingCards count={3} label="Loading branding" />;
  if (query.error || !query.data) {
    return (
      <Notice tone="critical" title="Branding couldn't be loaded" role="alert">
        {query.error?.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
      </Notice>
    );
  }
  const urls: Record<SiteImageSlot, string | null | undefined> = { site_logo: query.data.logo_url, site_logo_dark: query.data.logo_dark_url, favicon: query.data.favicon_url };
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <PageHeading className="font-display text-page-title font-bold text-foreground">Branding</PageHeading>
      {IMAGES.map(image => <ImageCard key={image.slot} image={image} url={urls[image.slot]} />)}
      <ContactCard key={JSON.stringify(query.data.contact)} contact={query.data.contact} />
    </div>
  );
}

function ImageCard({ image, url }: { image: (typeof IMAGES)[number]; url?: string | null }) {
  const { setImage, resetImage } = useBrandingActions();
  const [preview, setPreview] = useState<{ key: string; url?: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const name = image.title.replace(" (optional)", "");
  const id = `image-${image.slot}`;
  const busy = uploading || setImage.isPending;
  const picture = cn("rounded border object-contain p-1", image.icon ? "h-12 w-12" : "h-12 w-auto max-w-[14rem]", image.dark ? "bg-brand-navy" : "bg-white");

  const pick = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await uploadImage(image.slot, file);
      setPreview({ key: uploaded.assetKey, url: uploaded.publicUrl });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The image couldn't be uploaded.");
    } finally {
      setUploading(false);
    }
  };
  const save = async () => {
    setError(null);
    try {
      await setImage.mutateAsync({ slot: image.slot, key: preview!.key });
      setPreview(null);
      toast.success(`${name} updated. The public site shows it on the next page load.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
    }
  };

  return (
    <Panel as="section" aria-labelledby={`${id}-title`} className="flex min-w-0 flex-col gap-3">
      <PanelHeader id={`${id}-title`} title={image.title} />
      <div className="flex flex-wrap items-center gap-6">
        <figure className="flex flex-col gap-1">
          <figcaption className="text-label text-muted-foreground">On the site now{url ? "" : " (default)"}</figcaption>
          <img src={url || image.builtIn} alt={`Current ${name.toLowerCase()}`} className={picture} />
        </figure>
        {preview && (
          <figure className="flex flex-col gap-1">
            <figcaption className="text-label text-muted-foreground">New (not saved yet)</figcaption>
            {preview.url && <img src={preview.url} alt={`New ${name.toLowerCase()}`} className={picture} />}
          </figure>
        )}
      </div>
      <FieldShell id={id} label={`Choose a new ${name.toLowerCase()}`} hint={image.hint} error={error ?? undefined} className="max-w-md">
        <Input id={id} type="file" className="h-auto min-h-control py-1.5 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-body file:font-medium file:text-secondary-foreground" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event => void pick(event.target.files?.[0])} />
      </FieldShell>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="control" variant="primary" disabled={!preview || busy} onClick={() => void save()} aria-label={`Save ${name.toLowerCase()}`}>{setImage.isPending ? "Saving…" : "Save"}</Button>
        <Button size="control" variant="outline" disabled={!url || busy} onClick={() => setResetting(true)} aria-label={`Reset ${name.toLowerCase()} to default`}>Reset to default</Button>
        {uploading && <span role="status" className="text-label text-muted-foreground">Uploading…</span>}
        {!preview && !uploading && <span className="text-label text-muted-foreground sm:hidden">Choose a new image to save.</span>}
      </div>
      {resetting && (
        <ConfirmDialog title={`Reset ${name.toLowerCase()}?`} description="The website goes back to the default image." confirm="Reset to default" onClose={() => setResetting(false)}
          onConfirm={async () => { await resetImage.mutateAsync(image.slot); setPreview(null); toast.success(`${name} is back to the default.`); }} />
      )}
    </Panel>
  );
}

function ContactCard({ contact }: { contact?: SiteContactInput | null }) {
  const { setContact, resetContact } = useBrandingActions();
  const saved = { tagline: "", office_address: "", ...(contact ?? { phone: SUPPORT_PHONE_DISPLAY, whatsapp: SUPPORT_PHONE_DISPLAY, email: SUPPORT_EMAIL }) };
  const [form, setForm] = useState(saved);
  const [errors, setErrors] = useState<Partial<Record<keyof SiteContactInput | "form", string>>>({});
  const [resetting, setResetting] = useState(false);
  const changed = (Object.keys(saved) as (keyof SiteContactInput)[]).some(key => form[key] !== saved[key]);
  const numberError = (value: string) => {
    const digits = value.replace(/\D/g, "").length;
    return /^\+?[0-9][0-9 ()-]*$/.test(value.trim()) && digits >= 8 && digits <= 15 ? undefined : "Enter a full number with country code, like +92 300 1234567.";
  };

  const save = async () => {
    const found = { phone: numberError(form.phone), whatsapp: numberError(form.whatsapp), email: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(form.email.trim()) ? undefined : "Enter a valid email address." };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    try {
      // A blank tagline or address is left out: the gateway keeps none, and documents print no tagline.
      const { tagline, office_address, ...rest } = form;
      await setContact.mutateAsync({ ...rest, ...(tagline?.trim() ? { tagline } : {}), ...(office_address?.trim() ? { office_address } : {}) });
      toast.success("Contact details saved. The public site shows them on the next page load.");
    } catch (cause) {
      setErrors({ form: cause instanceof Error ? cause.message : "Nothing was saved. Try again." });
    }
  };

  return (
    <Panel as="section" aria-labelledby="site-contact" className="flex min-w-0 flex-col gap-3">
      <PanelHeader id="site-contact" title="Contact details" />
      <p className="text-body text-muted-foreground">Shown across the public site, and in customer emails and PDFs.</p>
      <div className="grid gap-3 md:grid-cols-3">
        {([["phone", "Phone", "tel"], ["whatsapp", "WhatsApp", "tel"], ["email", "Email", "email"]] as const).map(([key, label, type]) => (
          <FieldShell key={key} id={`contact-${key}`} label={label} error={errors[key]}>
            <Input id={`contact-${key}`} type={type} value={form[key]} maxLength={key === "email" ? 254 : 24} aria-invalid={errors[key] ? true : undefined}
              aria-describedby={errors[key] ? `contact-${key}-error` : undefined} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} />
          </FieldShell>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {([["tagline", "Tagline (optional)", 100, "Under the name on quotations, invoices and itineraries."],
          ["office_address", "Office address (optional)", 200, "In the footer of quotations, invoices and itineraries."]] as const).map(([key, label, max, hint]) => (
          <FieldShell key={key} id={`contact-${key}`} label={label} hint={hint}>
            <Input id={`contact-${key}`} value={form[key] ?? ""} maxLength={max} aria-describedby={`contact-${key}-hint`}
              onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} />
          </FieldShell>
        ))}
      </div>
      {errors.form && <p role="alert" className="text-body text-destructive">{errors.form}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="control" variant="primary" disabled={!changed || setContact.isPending} onClick={() => void save()} aria-label="Save contact details">{setContact.isPending ? "Saving…" : "Save"}</Button>
        <Button size="control" variant="outline" disabled={!contact || setContact.isPending} onClick={() => setResetting(true)} aria-label="Reset contact details to default">Reset to default</Button>
        {!changed && <span className="self-center text-label text-muted-foreground sm:hidden">No changes to save.</span>}
      </div>
      {resetting && (
        <ConfirmDialog title="Reset contact details?" description={`The website goes back to ${SUPPORT_PHONE_DISPLAY} and ${SUPPORT_EMAIL}.`} confirm="Reset to default" onClose={() => setResetting(false)}
          onConfirm={async () => { await resetContact.mutateAsync(); toast.success("Contact details are back to the default."); }} />
      )}
    </Panel>
  );
}
