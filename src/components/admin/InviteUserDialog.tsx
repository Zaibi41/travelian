import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { useAgencies } from "@/lib/admin-agencies";
import { ROLE_LABELS, type GatewayRole } from "@/lib/admin-users";
import { gatewayPost } from "@/lib/gateway/client";

const STAFF: GatewayRole[] = ["super_admin", "admin", "staff"];
const AGENCY: GatewayRole[] = ["agency_owner", "agency_staff"];

/** Add user. A person with a verified Travelian account gets the role; anyone else is emailed an invite with a temporary
 *  password and listed straight away. With `agency`, only agency roles for that agency. */
export function InviteUserDialog({ isSuperAdmin, agency, onClose }: { isSuperAdmin: boolean; agency?: { id: string; name: string }; onClose: () => void }) {
  const queryClient = useQueryClient();
  const roles = agency ? AGENCY : [...STAFF.filter(role => isSuperAdmin || (role !== "super_admin" && role !== "admin")), ...AGENCY];
  const [form, setForm] = useState({ email: "", name: "", role: (agency ? "agency_staff" : "staff") as GatewayRole, agencyId: agency?.id ?? "", reason: "" });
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
    setError(null);
    try {
      const user = await invite.mutateAsync();
      toast.success(`${user.display_name || user.email} added as ${ROLE_LABELS[user.role]}. New people get an email with a temporary password.`);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
    }
  };
  const set = (key: keyof typeof form) => (value: string) => setForm(current => ({ ...current, [key]: value }));
  return (
    <Dialog open onOpenChange={open => { if (!open && !invite.isPending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md" onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="break-words">{agency ? `Add a user to ${agency.name}` : "Add user"}</DialogTitle>
          <DialogDescription>Someone new gets an email with a temporary password and chooses their own at first sign-in.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <FieldShell id="invite-email" label="Email"><Input id="invite-email" type="email" value={form.email} maxLength={254} onChange={event => set("email")(event.target.value)} /></FieldShell>
          <FieldShell id="invite-name" label="Full name"><Input id="invite-name" value={form.name} maxLength={200} onChange={event => set("name")(event.target.value)} /></FieldShell>
          <LabeledSelect id="invite-role" label="Role" value={form.role} onChange={set("role")} options={roles.map(role => ({ value: role, label: ROLE_LABELS[role] }))} />
          {agencyRole && !agency && (
            <LabeledSelect id="invite-agency" label="Agency" value={form.agencyId || "none"} onChange={value => set("agencyId")(value === "none" ? "" : value)}
              options={[{ value: "none", label: agencies.isLoading ? "Loading…" : "Choose the agency" }, ...(agencies.data ?? []).map(a => ({ value: a.agency_id, label: a.agency_name }))]} />
          )}
          <FieldShell id="invite-reason" label="Reason" hint="Saved in the audit log.">
            <Textarea id="invite-reason" value={form.reason} maxLength={1000} onChange={event => set("reason")(event.target.value)} />
          </FieldShell>
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={invite.isPending}>Cancel</Button>
          <Button size="control" variant="primary" onClick={() => void save()} disabled={invite.isPending}>{invite.isPending ? "Saving…" : "Add user"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
