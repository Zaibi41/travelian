import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Chip, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Textarea } from "@/components/ui/field";
import { PolicyText } from "@/components/public/PolicyPage";
import { useSitePageActions, useSitePageAdmin, type SitePage } from "@/lib/admin-site";
import { ABOUT_FIELDS, GROUP_NOTICE_TOKEN, SITE_PAGES, defaultTexts, type SitePageSlug, type SiteTexts } from "@/lib/site-text";
import { useSiteSwitches } from "@/lib/site-switches";
import { formatDateAndTime } from "@/lib/format-date";

// Website > Pages (Super Admin): the text of About, Terms, Privacy Policy and Refund Policy. Plain text only.

export default function SitePagesPage() {
  const [params, setParams] = useSearchParams();
  const slug = SITE_PAGES.find(page => page.slug === params.get("page"))?.slug ?? "about";
  // Unsaved text is kept per page while switching between pages here.
  const [drafts, setDrafts] = useState<Partial<Record<SitePageSlug, SiteTexts>>>({});
  const choose = (next: SitePageSlug) => {
    const query = new URLSearchParams(params);
    query.set("page", next);
    setParams(query);
  };
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <PageHeading className="font-display text-page-title font-bold text-foreground">Pages</PageHeading>
      <div role="group" aria-label="Page" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {SITE_PAGES.map(page => (
          <Chip key={page.slug} pressed={page.slug === slug} onClick={() => choose(page.slug)} className="min-h-11 justify-center">
            {page.label}{drafts[page.slug] ? " (not saved)" : ""}
          </Chip>
        ))}
      </div>
      <PageEditor key={slug} slug={slug} draft={drafts[slug]}
        onDraft={draft => setDrafts(current => ({ ...current, [slug]: draft }))} />
    </div>
  );
}

function PageEditor({ slug, draft, onDraft }: { slug: SitePageSlug; draft?: SiteTexts; onDraft: (draft: SiteTexts | undefined) => void }) {
  const query = useSitePageAdmin(slug);
  if (query.isLoading) return <LoadingCards count={2} label="Loading page text" />;
  if (query.error || !query.data) {
    return (
      <Notice tone="critical" title="The page text couldn't be loaded" role="alert">
        {query.error?.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
      </Notice>
    );
  }
  return <Editor slug={slug} loaded={query.data} draft={draft} onDraft={onDraft} onReload={() => { onDraft(undefined); void query.refetch(); }} />;
}

function Editor({ slug, loaded, draft, onDraft, onReload }: {
  slug: SitePageSlug; loaded: SitePage; draft?: SiteTexts; onDraft: (draft: SiteTexts | undefined) => void; onReload: () => void;
}) {
  const page = SITE_PAGES.find(entry => entry.slug === slug)!;
  const { umrah } = useSiteSwitches();
  const { save, reset } = useSitePageActions(slug);
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null);
  const [resetting, setResetting] = useState(false);
  const saved: SiteTexts = { ...defaultTexts(slug, umrah), ...loaded.content };
  const texts = draft ?? saved;
  const changed = Object.keys(saved).some(key => texts[key] !== saved[key]);

  const change = (key: string, value: string) => {
    const next = { ...texts, [key]: value };
    onDraft(Object.keys(saved).some(k => next[k] !== saved[k]) ? next : undefined);
  };
  const submit = async () => {
    setError(null);
    if (Object.values(texts).some(text => !text.trim())) return setError({ message: "Text can't be empty. Use Reset to default to get the original text back.", conflict: false });
    if (slug === "terms" && texts.body.split(GROUP_NOTICE_TOKEN).length !== 2) {
      return setError({ message: `Keep ${GROUP_NOTICE_TOKEN} in the text once: bookings use that notice.`, conflict: false });
    }
    try {
      await save.mutateAsync({ content: texts, loaded });
      onDraft(undefined);
      toast.success(`${page.label} saved. The website shows it on the next page load.`);
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      setError({ message: cause instanceof Error ? cause.message : "Nothing was saved. Try again.", conflict: status === 409 });
    }
  };

  return (
    <>
      <Panel as="section" aria-labelledby="page-text" className="flex min-w-0 flex-col gap-3">
        <PanelHeader id="page-text" title={page.label} action={<a href={page.path} target="_blank" rel="noreferrer" className="text-body font-medium text-primary hover:underline">Open page</a>} />
        <p className="text-helper text-muted-foreground">
          {loaded.updated_at ? `Last saved ${formatDateAndTime(loaded.updated_at, "Asia/Karachi")}` : "Showing the default text."}
        </p>
        {slug === "about" ? ABOUT_FIELDS.map(field => (
          <FieldShell key={field.key} id={`about-${field.key}`} label={field.label}>
            <Textarea id={`about-${field.key}`} rows={field.key === "who" ? 4 : 1} maxLength={1000} className="min-h-11 max-sm:min-h-40" value={texts[field.key]} onChange={event => change(field.key, event.target.value)} />
          </FieldShell>
        )) : (
          <FieldShell id="page-body" label="Text" hint={`Start a heading with ##. Leave an empty line between paragraphs. Link: [words](/page). {email} and {phone} show the contact details.${slug === "terms" ? ` Keep ${GROUP_NOTICE_TOKEN}.` : ""}`}>
            <Textarea id="page-body" rows={18} maxLength={50000} value={texts.body} onChange={event => change("body", event.target.value)} />
          </FieldShell>
        )}
        {error && (
          <p role="alert" className="text-body text-destructive">
            {error.message} {error.conflict && <button type="button" className="font-semibold underline" onClick={() => { setError(null); onReload(); }}>Reload (drops your changes)</button>}
          </p>
        )}
        <div className="flex flex-wrap gap-2 sm:justify-end">
          <Button size="control" variant="outline" disabled={!loaded.content || save.isPending} onClick={() => setResetting(true)}>Reset to default</Button>
          <Button size="control" variant="outline" disabled={!changed || save.isPending} onClick={() => { setError(null); onDraft(undefined); }}>Undo changes</Button>
          <Button size="control" variant="primary" disabled={!changed || save.isPending} onClick={() => void submit()}>{save.isPending ? "Saving…" : "Save"}</Button>
        </div>
      </Panel>
      {slug !== "about" && (
        <Panel as="section" aria-labelledby="page-preview" className="flex min-w-0 flex-col gap-4 text-body text-muted-foreground">
          <PanelHeader id="page-preview" title="Preview" />
          <PolicyText body={texts.body} />
        </Panel>
      )}
      {resetting && (
        <ConfirmDialog title={`Reset ${page.label}?`} description="The website goes back to the default text. The saved text is kept in the audit log." confirm="Reset to default"
          onClose={() => setResetting(false)} onConfirm={async () => { await reset.mutateAsync(loaded); onDraft(undefined); toast.success(`${page.label} is back to the default text.`); }} />
      )}
    </>
  );
}
