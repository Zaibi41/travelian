import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input } from "@/components/ui/field";
import { IncludePassword, IssuedDetails } from "@/components/admin/agencies/OwnerSignIn";
import { useRole } from "@/contexts/RoleContext";
import { useAgencyActions, useOwnerLoginActions, type Agency, type IssuedLogin } from "@/lib/admin-agencies";

const FIELDS = [
  ["agency_name", "Agency name", "text", 200],
  ["city", "City", "text", 100],
  ["contact_name", "Contact person", "text", 200],
  ["contact_email", "Contact email", "email", 254],
  ["contact_phone", "Contact phone", "tel", 16],
] as const;
type Key = (typeof FIELDS)[number][0];

/** Add an agency, or a sub-agency of `parent`. The agency is active straight away; its people are added after. */
export function AgencyForm({ parent, onClose, onCreated }: { parent?: Agency; onClose: () => void; onCreated?: (agency: Agency) => void }) {
  const { create } = useAgencyActions();
  const { createLogin } = useOwnerLoginActions();
  const { currentRole } = useRole();
  // Sign-ins are made by Super Admin and Admin only (issue 426); the gateway checks again.
  const mayCreateLogin = currentRole === "super_admin" || currentRole === "admin";
  const [login, setLogin] = useState({ create: true, includePassword: false });
  /** Set once the agency exists and its sign-in was asked for: the form is done, only the outcome is left. */
  const [added, setAdded] = useState<{ agency: Agency; issued?: IssuedLogin; error?: string } | null>(null);
  const pending = create.isPending || createLogin.isPending;
  const finish = () => { if (added) onCreated?.(added.agency); onClose(); };
  const createSignIn = async (agency: Agency) => {
    setAdded({ agency });
    try {
      setAdded({ agency, issued: await createLogin.mutateAsync({ agencyId: agency.agency_id, includePassword: login.includePassword }) });
    } catch (cause) {
      setAdded({ agency, error: cause instanceof Error ? cause.message : "The sign-in wasn't created." });
    }
  };
  const [form, setForm] = useState<Record<Key, string>>({ agency_name: "", city: "", contact_name: "", contact_email: "", contact_phone: "" });
  const [errors, setErrors] = useState<Partial<Record<Key | "form", string>>>({});
  const save = async () => {
    const phone = form.contact_phone.replace(/[\s()-]/g, "").replace(/^0(?=3)/, "+92");
    const found: typeof errors = {};
    if (!form.agency_name.trim()) found.agency_name = "Enter the agency's name.";
    if (!form.contact_name.trim()) found.contact_name = "Enter the contact person's name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) found.contact_email = "Enter a valid email address.";
    if (!/^\+[1-9][0-9]{7,14}$/.test(phone)) found.contact_phone = "Enter the number with country code, like +92 300 1234567.";
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      const agency = await create.mutateAsync({
        agency_name: form.agency_name.trim(), city: form.city.trim() || null, contact_name: form.contact_name.trim(),
        contact_email: form.contact_email.trim(), contact_phone: phone, parent_agency_id: parent?.agency_id ?? null,
      });
      toast.success(`${agency.agency_name} added.`);
      if (mayCreateLogin && login.create) return void createSignIn(agency);
      onCreated?.(agency);
      onClose();
    } catch (cause) {
      setErrors({ form: cause instanceof Error ? cause.message : "Nothing was saved. Try again." });
    }
  };
  if (added) {
    return (
      <Dialog open onOpenChange={open => { if (!open && !pending) finish(); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md" onInteractOutside={event => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="break-words">{added.issued ? "Sign-in details" : `${added.agency.agency_name} added`}</DialogTitle>
            <DialogDescription>{added.issued ? "Note them before closing." : added.error ? "The agency is added, but it has no sign-in yet." : "Creating the sign-in…"}</DialogDescription>
          </DialogHeader>
          {added.issued && <IssuedDetails issued={added.issued} />}
          {added.error && <p role="alert" className="break-words text-body text-destructive">{added.error} Use Create sign-in on the agency's page after fixing it.</p>}
          <DialogFooter className="gap-2">
            <Button size="control" variant="primary" onClick={finish} disabled={pending}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open onOpenChange={open => { if (!open && !create.isPending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="break-words">{parent ? `Add a sub-agency of ${parent.agency_name}` : "Add agency"}</DialogTitle>
          <DialogDescription>It is active straight away. Add more people from its Users tab.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {FIELDS.map(([key, label, type, max]) => (
            <FieldShell key={key} id={`agency-${key}`} label={key === "city" ? `${label} (optional)` : label} error={errors[key]}
              className={key === "agency_name" ? "sm:col-span-2" : undefined}>
              <Input id={`agency-${key}`} type={type} value={form[key]} maxLength={max} aria-invalid={errors[key] ? true : undefined}
                aria-describedby={errors[key] ? `agency-${key}-error` : undefined}
                onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} />
            </FieldShell>
          ))}
        </div>
        {mayCreateLogin && (
          <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-foreground">
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                checked={login.create} onChange={event => setLogin(current => ({ ...current, create: event.target.checked }))} />
              Create sign-in for the contact person
            </label>
            {login.create && <IncludePassword checked={login.includePassword} onChange={includePassword => setLogin(current => ({ ...current, includePassword }))} />}
          </div>
        )}
        {errors.form && <p role="alert" className="text-body text-destructive">{errors.form}</p>}
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={create.isPending}>Cancel</Button>
          <Button size="control" variant="primary" onClick={() => void save()} disabled={create.isPending}>{create.isPending ? "Saving…" : "Add agency"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
