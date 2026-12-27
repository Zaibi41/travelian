import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { InviteUserDialog } from "@/components/admin/InviteUserDialog";
import { StaffResetDialog, StaffSignInState, useResendStaffDetails } from "@/components/admin/StaffSignIn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Chip, EmptyState, LoadingCards, Notice, Panel } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Tag } from "@/components/ui/status-badge";
import { useRole } from "@/contexts/RoleContext";
import { isInternalRole } from "@/lib/admin-navigation";
import {
  PROTECTED_ROLES, ROLE_LABELS, isTeamLoginRole, USERS_PAGE_SIZE, useAdminUsers, useUserActions, userLabel,
  type AdminUser, type Audience, type GatewayRole,
} from "@/lib/admin-users";

// Users > Users (internal roles). Data: travelian-api-gateway only. Each user has exactly one role. Actions: Edit
// (role), Reset password, Disable / Enable, and Delete (Super Admin only; refused when the user has work recorded,
// so history is kept). The gateway decides who may change whom
// (an Admin can't change Super Admin or Admin accounts) and writes every change to the audit log.
// People appear after they sign in once; agency users are added inside their agency (Agencies).

const AUDIENCES: { id: Audience; label: string }[] = [
  { id: "staff", label: "Travelian staff" },
  { id: "agency", label: "Agency users" },
  { id: "all", label: "All" },
];

const STAFF_ROLES: GatewayRole[] = ["super_admin", "admin", "staff"];
const AGENCY_ROLES: GatewayRole[] = ["agency_owner", "agency_staff"];

type Action =
  | { kind: "role"; user: AdminUser }
  | { kind: "reset"; user: AdminUser }
  | { kind: "teamReset"; user: AdminUser }
  | { kind: "authenticator"; user: AdminUser }
  | { kind: "status"; user: AdminUser }
  | { kind: "delete"; user: AdminUser };

export default function UsersPage() {
  const { currentRole } = useRole();
  if (!isInternalRole(currentRole)) {
    return (
      <Notice title="Not built yet">Agency users aren't available here yet.</Notice>
    );
  }
  return <StaffUsers />;
}

function StaffUsers() {
  const { currentRole, currentUser, mfa } = useRole();
  const [params, setParams] = useSearchParams();
  const audience = (AUDIENCES.find(a => a.id === params.get("audience"))?.id ?? "staff") as Audience;
  const q = params.get("q") ?? "";
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);
  const query = useAdminUsers(audience, q);
  const users = query.data ?? [];
  const [action, setAction] = useState<Action | null>(null);
  const [inviting, setInviting] = useState(false);
  const isSuperAdmin = currentRole === "super_admin";
  const resend = useResendStaffDetails();

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: key === "q" });
  };

  // An Admin can't act on Super Admin or Admin accounts; the gateway refuses it too.
  // Admin and Staff users get a temporary password from a Super Admin (issue 426); anyone else keeps the emailed-code reset.
  const teamLogin = (user: AdminUser) => isSuperAdmin && isTeamLoginRole(user.role);
  const canManage = (user: AdminUser) => isSuperAdmin || !PROTECTED_ROLES.includes(user.role);
  // Lost phone (issue 383), only while authenticator sign-in is on: a Super Admin for Travelian users, Super Admin or
  // Admin for agency users. Nobody resets their own.
  const canResetAuthenticator = (user: AdminUser) => !!mfa && user.email !== currentUser.email
    && (AGENCY_ROLES.includes(user.role) || (isSuperAdmin && STAFF_ROLES.includes(user.role)));

  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-body text-muted-foreground">Add a person with Add user, or change someone's role with Edit. Each person has one role.</p>
        <Button size="control" variant="primary" onClick={() => setInviting(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />Add user</Button>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {AUDIENCES.map(entry => (
            <Chip key={entry.id} pressed={audience === entry.id} onClick={() => setParam("audience", entry.id === "staff" ? null : entry.id)}>
              {entry.label}
            </Chip>
          ))}
        </div>
        <form role="search" className="w-full md:max-w-sm" onSubmit={event => { event.preventDefault(); setParam("q", search.trim() || null); }}>
          <label htmlFor="users-search" className="sr-only">Search users</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="users-search" type="search" value={search} onChange={event => setSearch(event.target.value)}
              onBlur={() => { if (search.trim() !== q) setParam("q", search.trim() || null); }}
              placeholder="Name, email or agency" className="pl-9" maxLength={100} />
          </div>
        </form>
      </div>

      {query.isLoading && <LoadingCards count={3} label="Loading users" />}
      {query.error && (
        <Notice tone="critical" title="Users couldn't be loaded" role="alert">
          {query.error.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
        </Notice>
      )}
      {query.isSuccess && users.length === 0 && (
        <EmptyState title={q ? "No users match your search" : audience === "agency" ? "No agency users yet" : "No users yet"}>
          {q ? "Check the spelling or clear the search." : audience === "agency"
            ? "Agency users are added inside their agency in Agencies."
            : "Click Add user to invite someone."}
        </EmptyState>
      )}

      {users.length > 0 && (
        <Panel padded={false} className="overflow-hidden">
          <table className="w-full table-fixed text-table">
            <caption className="sr-only">Users</caption>
            <thead className="hidden border-b border-border bg-muted/40 text-left text-label text-muted-foreground lg:table-header-group">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Name</th>
                <th scope="col" className="w-40 px-4 py-3 font-semibold">Role</th>
                <th scope="col" className="w-[20%] px-4 py-3 font-semibold">Agency</th>
                <th scope="col" className="w-24 px-4 py-3 font-semibold">Status</th>
                <th scope="col" className="w-40 px-4 py-3 text-right font-semibold"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map(user => {
                const manage = canManage(user);
                const label = userLabel(user);
                return (
                  <tr key={user.user_id} data-testid="user-row" className="flex flex-col gap-2 px-4 py-3 lg:table-row lg:p-0">
                    <td className="min-w-0 lg:px-4 lg:py-3">
                      <p className={user.display_name || user.email ? "truncate font-semibold text-foreground" : "truncate italic text-muted-foreground"} title={label}>{label}</p>
                      {user.display_name && user.email && <p className="truncate text-table text-muted-foreground" title={user.email}>{user.email}</p>}
                      {teamLogin(user) && <StaffSignInState user={user} />}
                    </td>
                    <td className="lg:px-4 lg:py-3"><Tag tone={STAFF_ROLES.includes(user.role) ? "navy" : "neutral"}>{ROLE_LABELS[user.role]}</Tag></td>
                    <td className={user.agency_name ? "min-w-0 truncate text-muted-foreground lg:px-4 lg:py-3" : "hidden lg:table-cell lg:px-4 lg:py-3"} title={user.agency_name ?? undefined}>
                      {user.agency_name}
                    </td>
                    <td className="lg:px-4 lg:py-3"><Tag tone={user.active ? "teal" : "neutral"}>{user.active ? "Active" : "Disabled"}</Tag></td>
                    <td className="lg:px-4 lg:py-3">
                      <div className="flex gap-2 lg:justify-end">
                        <Button size="control" variant="outline" disabled={!manage} onClick={() => setAction({ kind: "role", user })}
                          aria-label={`Edit ${label}`} title={manage ? undefined : "Only a Super Admin can change this account"}>Edit</Button>
                        {/* Not modal: the dialogs opened from here then take focus and clicks normally. */}
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger asChild>
                            <Button size="control" variant="outline" className="w-11 shrink-0 px-0" aria-label={`More actions for ${label}`} title="More actions">
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="min-w-56" data-scroll-into-view>
                            <DropdownMenuItem className="min-h-11" disabled={!manage || !user.active}
                              onSelect={() => setAction({ kind: teamLogin(user) ? "teamReset" : "reset", user })}>Reset password</DropdownMenuItem>
                            {teamLogin(user) && user.active && (
                              <DropdownMenuItem className="min-h-11" disabled={resend.sending} onSelect={() => resend.send(user)}>Resend sign-in details</DropdownMenuItem>
                            )}
                            {canResetAuthenticator(user) && (
                              <DropdownMenuItem className="min-h-11" onSelect={() => setAction({ kind: "authenticator", user })}>Reset authenticator</DropdownMenuItem>
                            )}
                            <DropdownMenuItem className={`min-h-11 ${user.active ? "text-destructive focus:text-destructive" : ""}`} disabled={!manage}
                              onSelect={() => setAction({ kind: "status", user })}>{user.active ? "Disable" : "Enable"}</DropdownMenuItem>
                            {isSuperAdmin && user.email !== currentUser.email && <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="min-h-11 text-destructive focus:text-destructive" onSelect={() => setAction({ kind: "delete", user })}>Delete</DropdownMenuItem>
                            </>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
      {users.length >= USERS_PAGE_SIZE && (
        <p className="text-helper text-muted-foreground">Showing the first {USERS_PAGE_SIZE}. Search to find someone else.</p>
      )}

      {action?.kind === "teamReset" && <StaffResetDialog user={action.user} onClose={() => setAction(null)} />}
      <ActionDialog action={action?.kind === "teamReset" ? null : action} isSuperAdmin={isSuperAdmin} onClose={() => setAction(null)} />
      {inviting && <InviteUserDialog isSuperAdmin={isSuperAdmin} onClose={() => setInviting(false)} />}
    </div>
  );
}

function ActionDialog({ action, isSuperAdmin, onClose }: { action: Action | null; isSuperAdmin: boolean; onClose: () => void }) {
  const { changeRole, setActive, resetPassword, resetAuthenticator, deleteUser } = useUserActions();
  const [reason, setReason] = useState("");
  const [role, setRole] = useState<GatewayRole>("staff");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setReason("");
    setError(null);
    if (action?.user) setRole(action.user.role);
  }, [action]);
  const roleOptions = useMemo(() => [...STAFF_ROLES, ...AGENCY_ROLES, "customer" as GatewayRole]
    .filter(r => isSuperAdmin || !PROTECTED_ROLES.includes(r))
    .map(r => ({ value: r, label: ROLE_LABELS[r] })), [isSuperAdmin]);
  const pending = changeRole.isPending || setActive.isPending || resetPassword.isPending || resetAuthenticator.isPending || deleteUser.isPending;
  if (!action) return null;
  const { user } = action;
  const label = userLabel(user);

  const submit = async () => {
    if (action.kind === "role" && role === user.role) {
      setError("Choose a different role, or Cancel.");
      return;
    }
    if (!reason.trim()) {
      setError("Write a reason. It is saved in the audit log.");
      return;
    }
    setError(null);
    try {
      if (action.kind === "delete") {
        await deleteUser.mutateAsync({ user, reason: reason.trim() });
        toast.success(`${label} is deleted. Their email can sign up again.`);
      } else if (action.kind === "role") {
        await changeRole.mutateAsync({ user, role, reason: reason.trim() });
        toast.success(`${label} is now ${ROLE_LABELS[role]}.`);
      } else if (action.kind === "status") {
        await setActive.mutateAsync({ user, active: !user.active, reason: reason.trim() });
        toast.success(user.active ? `${label} is disabled and can't use Travelian.` : `${label} is enabled again.`);
      } else if (action.kind === "authenticator") {
        await resetAuthenticator.mutateAsync({ user, reason: reason.trim() });
        toast.success(`Authenticator reset. ${label} signs in with their password and sets it up again.`);
      } else {
        await resetPassword.mutateAsync({ user, reason: reason.trim() });
        toast.success(`Password reset sent. ${label} gets an email code and chooses a new password at sign-in.`);
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change wasn't saved. Try again.");
    }
  };

  const title = action.kind === "delete" ? `Delete ${label}?` : action.kind === "authenticator" ? `Reset authenticator for ${label}?` : action.kind === "role" ? `Edit ${label}` : action.kind === "reset" ? `Reset password for ${label}?`
    : user.active ? `Disable ${label}?` : `Enable ${label}?`;
  const description = action.kind === "delete" ? "Their record and sign-in account are deleted for good. This can't be undone. A user with bookings, money or other work recorded can't be deleted: disable them instead."
    : action.kind === "authenticator" ? "Check who is asking first (for example, call the agency owner). Their authenticator is turned off and they set it up again. Say in the reason how you checked."
    : action.kind === "role" ? "Each person has one role. Agency roles need the person to be added inside their agency first."
    : action.kind === "reset" ? "Cognito emails them a code; they choose a new password at their next sign-in. Their current password stops working."
      : user.active ? "They can't use Travelian until enabled again. Their bookings and history are kept."
        : "They can sign in and use Travelian again with their role.";
  const confirm = action.kind === "delete" ? "Delete user" : action.kind === "authenticator" ? "Reset authenticator" : action.kind === "role" ? "Save role" : action.kind === "reset" ? "Send reset" : user.active ? "Disable" : "Enable";

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {action.kind === "role" && (
            <LabeledSelect id="user-role" label="Role" value={role} options={roleOptions} onChange={value => setRole(value as GatewayRole)} />
          )}
          <FieldShell id="user-action-reason" label="Reason" hint="Saved in the audit log." error={error ?? undefined}>
            <Textarea id="user-action-reason" value={reason} maxLength={1000} onChange={event => setReason(event.target.value)}
              aria-invalid={error ? true : undefined} aria-describedby={error ? "user-action-reason-error" : "user-action-reason-hint"} />
          </FieldShell>
        </div>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button size="control" variant={action.kind === "delete" || (action.kind === "status" && user.active) ? "destructive" : "primary"} onClick={() => void submit()} disabled={pending}>
            {pending ? "Saving…" : confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
