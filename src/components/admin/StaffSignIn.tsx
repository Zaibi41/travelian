import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Tag } from "@/components/ui/status-badge";
import { IncludePassword, IssuedDetails } from "@/components/admin/agencies/OwnerSignIn";
import { userLabel, useStaffLoginActions, type AdminUser, type StaffLoginIssued } from "@/lib/admin-users";
import { formatDateTime } from "@/lib/admin-bookings/format";

// A Travelian team member's sign-in (issue 426), for a Super Admin: whether they have signed in, a new temporary
// password (shown once, kept nowhere) and the sign-in details sent again. The gateway makes the password and checks the role.

/** Tags under a person's name: signed in yet, and a temporary password still to be replaced. */
export function StaffSignInState({ user }: { user: AdminUser }) {
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      {user.signed_in === false && <Tag tone="neutral">Not signed in yet</Tag>}
      {user.temporary_password === "open" && user.temporary_password_expires_at && <Tag>Temporary password until {formatDateTime(user.temporary_password_expires_at)}</Tag>}
      {user.temporary_password === "expired" && <Tag>Temporary password expired: reset it</Tag>}
    </span>
  );
}

/** Shows the details once, after adding or resetting. `issued` must carry a temporary password. */
export function StaffIssuedDetails({ issued }: { issued: StaffLoginIssued }) {
  if (!issued.temporary_password || !issued.expires_at) return null;
  return <IssuedDetails issued={{ ...issued, temporary_password: issued.temporary_password, expires_at: issued.expires_at }} recipient="them" />;
}

/** Confirm, then show the new temporary password once. */
export function StaffResetDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const { resetStaff } = useStaffLoginActions();
  const [includePassword, setIncludePassword] = useState(false);
  const [issued, setIssued] = useState<StaffLoginIssued | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = userLabel(user);
  const confirm = async () => {
    setError(null);
    try {
      setIssued(await resetStaff.mutateAsync({ userId: user.user_id, includePassword }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
    }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !resetStaff.isPending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md" onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="break-words">{issued ? "Sign-in details" : `Reset password for ${label}?`}</DialogTitle>
          <DialogDescription className="break-words">
            {issued ? "Note them before closing." : "A new temporary password is made. Their current password stops working."}
          </DialogDescription>
        </DialogHeader>
        {issued ? <StaffIssuedDetails issued={issued} /> : <IncludePassword checked={includePassword} onChange={setIncludePassword} />}
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          {issued ? <Button size="control" variant="primary" onClick={onClose}>Done</Button> : <>
            <Button size="control" variant="outline" onClick={onClose} disabled={resetStaff.isPending}>Cancel</Button>
            <Button size="control" variant="destructive" onClick={() => void confirm()} disabled={resetStaff.isPending}>
              {resetStaff.isPending ? "Saving…" : "Reset password"}
            </Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ResendStaffDetailsButton({ user }: { user: AdminUser }) {
  const { sendStaffDetails } = useStaffLoginActions();
  const label = userLabel(user);
  const send = () => sendStaffDetails.mutate({ userId: user.user_id }, {
    onSuccess: result => result.sent ? toast.success("Sign-in details sent.") : toast.error(`Not sent. ${result.error}`),
    onError: error => toast.error(error.message),
  });
  return (
    <Button size="control" variant="outline" onClick={send} disabled={sendStaffDetails.isPending} aria-label={`Resend sign-in details to ${label}`}>
      {sendStaffDetails.isPending ? "Sending…" : "Resend sign-in details"}
    </Button>
  );
}
