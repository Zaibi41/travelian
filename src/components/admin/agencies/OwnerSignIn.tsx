import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Panel, PanelHeader } from "@/components/ui/feedback";
import { Tag } from "@/components/ui/status-badge";
import { useOwnerLoginActions, useOwnerLogins, type Agency, type AgencyOwnerLogin, type IssuedLogin } from "@/lib/admin-agencies";
import { formatDateTime } from "@/lib/admin-bookings/format";

// An agency owner's sign-in (issue 426): create it, issue a new temporary password, send the details again, and whether
// they have signed in. The gateway makes the password; it is shown here once and kept nowhere.

/** The sign-in details, right after the gateway made the temporary password. */
export function IssuedDetails({ issued, recipient = "the agent" }: { issued: Pick<IssuedLogin, "username" | "sign_in_url" | "email_sent" | "email_error"> & { temporary_password: string; expires_at: string }; recipient?: string }) {
  const facts = [["Sign-in link", issued.sign_in_url], ["Username", issued.username], ["Temporary password", issued.temporary_password]] as const;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(facts.map(([label, value]) => `${label}: ${value}`).join("\n"));
      toast.success("Sign-in details copied.");
    } catch {
      toast.error("Couldn't copy. Select the details and copy them.");
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <dl className="flex flex-col gap-2 rounded-md border border-border p-3">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-label text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 select-all break-all text-body font-medium text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-body text-foreground">
        {`The password is shown only now. Share it with ${recipient}, for example on WhatsApp. It expires ${formatDateTime(issued.expires_at)} if they don't update it.`}
      </p>
      {issued.email_sent && <p className="text-body text-muted-foreground">The email to {issued.username} was sent.</p>}
      {issued.email_error && <p role="alert" className="text-body text-destructive">Email not sent. {issued.email_error}</p>}
      <div>
        <Button size="control" variant="outline" onClick={() => void copy()}><Copy className="mr-2 h-4 w-4" aria-hidden="true" />Copy sign-in details</Button>
      </div>
    </div>
  );
}

export function IncludePassword({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-foreground">
      <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        checked={checked} onChange={event => onChange(event.target.checked)} />
      Include the temporary password in the email
    </label>
  );
}

/** Confirm, then show the new temporary password once. Without `owner` it creates the owner sign-in, with it resets. */
function IssueDialog({ agency, owner, onClose }: { agency: Agency; owner?: AgencyOwnerLogin; onClose: () => void }) {
  const { createLogin, resetLogin } = useOwnerLoginActions();
  const [includePassword, setIncludePassword] = useState(false);
  const [issued, setIssued] = useState<IssuedLogin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = createLogin.isPending || resetLogin.isPending;
  const confirm = async () => {
    setError(null);
    try {
      setIssued(owner
        ? await resetLogin.mutateAsync({ agencyId: agency.agency_id, userId: owner.user_id, includePassword })
        : await createLogin.mutateAsync({ agencyId: agency.agency_id, includePassword }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
    }
  };
  const who = owner?.display_name || owner?.email || agency.contact_name || "the contact person";
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md" onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="break-words">{issued ? "Sign-in details" : owner ? `Reset password for ${who}?` : "Create sign-in"}</DialogTitle>
          <DialogDescription className="break-words">
            {issued ? "Note them before closing." : owner
              ? "A new temporary password is made. Their current password stops working."
              : `${who} (${agency.contact_email ?? "no email saved"}) becomes the Agency Owner and gets a welcome email.`}
          </DialogDescription>
        </DialogHeader>
        {issued ? <IssuedDetails issued={issued} /> : <IncludePassword checked={includePassword} onChange={setIncludePassword} />}
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          {issued ? <Button size="control" variant="primary" onClick={onClose}>Done</Button> : <>
            <Button size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button size="control" variant={owner ? "destructive" : "primary"} onClick={() => void confirm()} disabled={pending}>
              {pending ? "Saving…" : owner ? "Reset password" : "Create sign-in"}
            </Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SignInState({ owner }: { owner: AgencyOwnerLogin }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {owner.signed_in !== null && <Tag tone={owner.signed_in ? "teal" : "neutral"}>{owner.signed_in ? "Signed in" : "Not signed in yet"}</Tag>}
      {owner.temporary_password === "open" && <Tag>Temporary password until {formatDateTime(owner.temporary_password_expires_at!)}</Tag>}
      {owner.temporary_password === "expired" && <Tag>Temporary password expired: reset it</Tag>}
    </span>
  );
}

/** Profile tab: each owner and whether they have signed in; Create sign-in for an agency that has none. */
export function OwnerSignInPanel({ agency, canManage }: { agency: Agency; canManage: boolean }) {
  const query = useOwnerLogins(agency.agency_id);
  const [creating, setCreating] = useState(false);
  if (!Array.isArray(query.data)) return null;
  return (
    <Panel as="section" aria-labelledby="owner-sign-in" className="flex min-w-0 flex-col gap-2">
      <PanelHeader id="owner-sign-in" title="Owner sign-in" />
      {query.data.map(owner => (
        <div key={owner.user_id} className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 truncate text-body text-foreground" title={owner.email ?? undefined}>{owner.email ?? owner.display_name ?? "Email not saved yet"}</p>
          <SignInState owner={owner} />
        </div>
      ))}
      {query.data.length === 0 && <p className="text-body text-foreground">No sign-in yet: the agent can't use the portal.</p>}
      {query.data.length === 0 && canManage && agency.agency_status === "active" && (
        <div><Button size="control" variant="primary" onClick={() => setCreating(true)}>Create sign-in</Button></div>
      )}
      {creating && <IssueDialog agency={agency} onClose={() => setCreating(false)} />}
    </Panel>
  );
}

/** Users tab, on an Agency Owner's row. */
export function OwnerActions({ agency, owner }: { agency: Agency; owner: AgencyOwnerLogin }) {
  const { sendDetails } = useOwnerLoginActions();
  const [resetting, setResetting] = useState(false);
  const label = owner.display_name || owner.email || "this owner";
  const send = () => sendDetails.mutate({ agencyId: agency.agency_id, userId: owner.user_id }, {
    onSuccess: result => result.sent ? toast.success("Sign-in details sent.") : toast.error(`Not sent. ${result.error}`),
    onError: error => toast.error(error.message),
  });
  if (!owner.active || agency.agency_status !== "active") return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="control" variant="outline" onClick={send} disabled={sendDetails.isPending} aria-label={`Resend sign-in details to ${label}`}>
        {sendDetails.isPending ? "Sending…" : "Resend sign-in details"}
      </Button>
      <Button size="control" variant="outline" onClick={() => setResetting(true)} aria-label={`Reset password for ${label}`}>Reset password</Button>
      {resetting && <IssueDialog agency={agency} owner={owner} onClose={() => setResetting(false)} />}
    </div>
  );
}
