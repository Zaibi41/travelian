import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { IncludePassword } from "@/components/admin/agencies/OwnerSignIn";
import { StaffIssuedDetails } from "@/components/admin/StaffSignIn";
import { useAgencies } from "@/lib/admin-agencies";
import { ROLE_LABELS, useStaffLoginActions, type GatewayRole, type StaffLoginIssued } from "@/lib/admin-users";
import { gatewayPost } from "@/lib/gateway/client";

const STAFF: GatewayRole[] = ["super_admin", "admin", "staff"];
const AGENCY: GatewayRole[] = ["agency_owner", "agency_staff"];

/** Add user. A person with a verified Travelian account gets the role; anyone else is emailed an invite with a temporary
 *  password and listed straight away. With `agency`, only agency roles for that agency. A Super Admin adding Admin or
 *  Staff (issue 426) sees the temporary password once and can include it in the email; only a Super Admin may add
 *  Travelian staff (the gateway enforces it). */
export function InviteUserDialog({ isSuperAdmin, agency, onClose }: { isSuperAdmin: boolean; agency?: { id: string; name: string }; onClose: () => void }) {
  const queryClient = useQueryClient();
  const roles = agency ? AGENCY : [...(isSuperAdmin ? STAFF : []), ...AGENCY];
  const [form, setForm] = useState({ email: "", name: "", role: (agency || !isSuperAdmin ? "agency_staff" : "staff") as GatewayRole, agencyId: agency?.id ?? "", reason: "", phone: "" });
  const [includePassword, setIncludePassword] = useState(false);
  const [issued, setIssued] = useState<StaffLoginIssued | null>(null);
  const { createStaff } = useStaffLoginActions();
  const teamLogin = !agency && isSuperAdmin && (form.role === "admin" || form.role === "staff");
  const [error, setError] = useState<string | null>(null);
  const agencyRole = AGENCY.includes(form.role);
  const agencies = useAgencies("agencies");
  const invite = useMutation({
    mutationFn: () => gatewayPost("/v1/admin/users/invite", {
      email: form.email.trim(), name: form.name.trim(), role: form.role as "staff", agency_id: agencyRole ? form.agencyId : null, reason: form.reason.trim(),
    }, { unavailableMessage: "Nothing was saved: the server didn't answer. Try again in a minute." }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      void queryClient.invalidateQueries({ queryKey: ["agencies"] });
    },
  });
  const save = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setError("Enter the person's email address.");
    if (!form.name.trim()) return setError("Enter the person's name.");
    if (agencyRole && !form.agencyId) return setError("Choose the agency.");
    if (!form.reason.trim()) return setError("Write a reason. It is saved in the audit log.");
    if (teamLogin && form.phone.trim() && !/^\+[1-9][0-9]{7,14}$/.test(form.phone.trim())) return setError("Enter the phone number with its country code, for example +923001234567.");
    setError(null);
    try {
      if (teamLogin) {
        const result = await createStaff.mutateAsync({
          email: form.email.trim(), name: form.name.trim(), phone: form.phone.trim() || null, role: form.role as "admin" | "staff",
          include_password_in_email: includePassword, reason: form.reason.trim(),
        });
        if (result.existing_account) {
          toast.success(`${form.name.trim()} already had an account and is now ${ROLE_LABELS[form.role]}.`);
          onClose();
        } else setIssued(result);
        return;
      }
      const user = await invite.mutateAsync();
      toast.success(`${user.display_name || user.email} added as ${ROLE_LABELS[user.role]}. New people get an email with a temporary password.`);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
    }
  };
  const set = (key: keyof typeof form) => (value: string) => setForm(current => ({ ...current, [key]: value }));
  return (
    <Dialog open onOpenChange={open => { if (!open && !invite.isPending && !createStaff.isPending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md" onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="break-words">{issued ? "Sign-in details" : agency ? `Add a user to ${agency.name}` : "Add user"}</DialogTitle>
          <DialogDescription>
            {issued ? "Note them before closing."
              : teamLogin ? <>They get an email with the sign-in link and their username.<span className="max-sm:hidden"> You see the temporary password once, and they choose their own at first sign-in.</span></>
                : <>Someone new gets an email with a temporary password<span className="max-sm:hidden"> and chooses their own at first sign-in</span>.</>}
          </DialogDescription>
        </DialogHeader>
        {issued ? <StaffIssuedDetails issued={issued} /> : <div className="flex flex-col gap-3">
          <FieldShell id="invite-email" label="Email"><Input id="invite-email" type="email" value={form.email} maxLength={254} onChange={event => set("email")(event.target.value)} /></FieldShell>
          <FieldShell id="invite-name" label="Full name"><Input id="invite-name" value={form.name} maxLength={200} onChange={event => set("name")(event.target.value)} /></FieldShell>
          <LabeledSelect id="invite-role" label="Role" value={form.role} onChange={set("role")} options={roles.map(role => ({ value: role, label: ROLE_LABELS[role] }))} />
          {agencyRole && !agency && (
            <LabeledSelect id="invite-agency" label="Agency" value={form.agencyId || "none"} onChange={value => set("agencyId")(value === "none" ? "" : value)}
              options={[{ value: "none", label: agencies.isLoading ? "Loading…" : "Choose the agency" }, ...(agencies.data ?? []).map(a => ({ value: a.agency_id, label: a.agency_name }))]} />
          )}
          {teamLogin && (
            <FieldShell id="invite-phone" label="Phone (optional)" hint="With country code, for example +923001234567.">
              <Input id="invite-phone" type="tel" value={form.phone} maxLength={16} onChange={event => set("phone")(event.target.value)} />
            </FieldShell>
          )}
          <FieldShell id="invite-reason" label="Reason" hint="Saved in the audit log.">
            <Textarea id="invite-reason" value={form.reason} maxLength={1000} onChange={event => set("reason")(event.target.value)} />
          </FieldShell>
          {teamLogin && <IncludePassword checked={includePassword} onChange={setIncludePassword} />}
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        </div>}
        <DialogFooter className="gap-2">
          {issued ? <Button size="control" variant="primary" onClick={onClose}>Done</Button> : <>
            <Button size="control" variant="outline" onClick={onClose} disabled={invite.isPending || createStaff.isPending}>Cancel</Button>
            <Button size="control" variant="primary" onClick={() => void save()} disabled={invite.isPending || createStaff.isPending}>
              {invite.isPending || createStaff.isPending ? "Saving…" : "Add user"}
            </Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
