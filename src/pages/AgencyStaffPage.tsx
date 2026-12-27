import { useState } from "react";
import { KeyRound, Power, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldShell, Input } from "@/components/ui/field";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import StaffBooksAccess from "@/components/admin/agency-books/StaffBooksAccess";
import { useRole } from "@/contexts/RoleContext";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { GatewayError } from "@/lib/gateway/client";
import { useAddStaff, useAgencyStaff, useResetStaffPassword, useSetStaffActive } from "@/lib/agency-staff";

const ROLE_LABEL: Record<string, string> = { agency_owner: "Agency Owner", agency_staff: "Agency Staff" };
const reason = (error: unknown) => error instanceof GatewayError ? error.message : "That didn't work. Nothing was changed. Try again.";

/** Users (agency owner): the agency's own people. The owner adds Agency Staff (they get an emailed temporary password),
 *  switches them off or on, and resets a password. Owners can't be changed here. */
export default function AgencyStaffPage() {
  const { currentRole } = useRole();
  if (currentRole !== "agency_owner") {
    return (
      <div className="max-w-3xl space-y-2">
        <h1 className="font-display text-page-title font-bold">Users</h1>
        <p className="text-body text-muted-foreground">Only the agency owner can manage staff.</p>
      </div>
    );
  }
  return <StaffManager />;
}

function StaffManager() {
  const staff = useAgencyStaff();
  const add = useAddStaff();
  const setActive = useSetStaffActive();
  const reset = useResetStaffPassword();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!name.trim() || !email.trim()) { setError("Enter the staff member's name and email."); return; }
    add.mutate({ name: name.trim(), email: email.trim() }, {
      onSuccess: () => { setName(""); setEmail(""); toast.success("Staff member added. They were emailed a temporary password."); },
      onError: failure => setError(reason(failure)),
    });
  }

  return (
    <div className="flex max-w-4xl min-w-0 flex-col gap-section-gap animate-fade-in">
      <div>
        <h1 className="font-display text-page-title font-bold text-foreground">Users</h1>
        <p className="text-body text-muted-foreground">The people who work for your agency. Staff can search and book; only you manage this list.</p>
      </div>

      <Card className="rounded-xl">
        <CardHeader><CardTitle className="font-display text-section">Add staff member</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end" noValidate>
            <FieldShell id="staff-name" label="Name" className="sm:flex-1"><Input id="staff-name" value={name} onChange={event => setName(event.target.value)} maxLength={200} autoComplete="off" /></FieldShell>
            <FieldShell id="staff-email" label="Email" className="sm:flex-1"><Input id="staff-email" type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} autoComplete="off" /></FieldShell>
            <Button type="submit" size="control" variant="primary" className="gap-1.5" disabled={add.isPending}><UserPlus className="h-4 w-4" aria-hidden="true" />{add.isPending ? "Adding…" : "Add staff"}</Button>
          </form>
          {error && <p role="alert" className="mt-2 text-body text-destructive">{error}</p>}
        </CardContent>
      </Card>

      {staff.isPending && <LoadingCards count={2} label="Loading your staff" itemClassName="h-16" />}
      {staff.error && <Notice tone="critical" title="The staff list couldn't be loaded">{reason(staff.error)}</Notice>}
      {staff.data && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-left text-body max-md:block max-md:[&_tbody]:block max-md:[&_td]:block max-md:[&_td]:max-w-none max-md:[&_td]:py-1 max-md:[&_thead]:sr-only max-md:[&_tr]:block max-md:[&_tr]:py-2">
            <caption className="sr-only">Your agency's users</caption>
            <thead>
              <tr className="border-b border-border">
                {["Name", "Role", "Status", "Added", "Actions"].map(column => <th key={column} scope="col" className="h-table-header px-2.5 font-semibold text-foreground">{column}</th>)}
              </tr>
            </thead>
            <tbody>
              {staff.data.map(person => {
                const owner = person.role === "agency_owner";
                const busy = setActive.isPending && setActive.variables?.userId === person.user_id;
                return (
                  <tr key={person.user_id} className="border-b border-border last:border-0">
                    <td className="max-w-56 px-2.5 py-2"><span className="block truncate font-medium" title={person.display_name ?? undefined}>{person.display_name ?? "—"}</span><span className="block truncate text-label text-muted-foreground" title={person.email ?? undefined}>{person.email}</span></td>
                    <td className="whitespace-nowrap px-2.5 py-2">{ROLE_LABEL[person.role] ?? person.role}</td>
                    <td className="whitespace-nowrap px-2.5 py-2"><span className="text-muted-foreground md:hidden">Status: </span>{person.active ? "Active" : "Switched off"}</td>
                    <td className="whitespace-nowrap px-2.5 py-2"><span className="text-muted-foreground md:hidden">Added: </span>{formatDateTime(person.added_at)}</td>
                    <td className="px-2.5 py-2">
                      {owner ? <span className="text-label text-muted-foreground">—</span> : (
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="outline" size="control-sm" className="gap-1.5" disabled={busy}
                            onClick={() => setActive.mutate({ userId: person.user_id, active: !person.active }, { onError: failure => setError(reason(failure)) })}>
                            <Power className="h-4 w-4" aria-hidden="true" />{person.active ? "Switch off" : "Switch on"}
                          </Button>
                          <Button type="button" variant="outline" size="control-sm" className="gap-1.5" disabled={reset.isPending}
                            onClick={() => reset.mutate(person.user_id, { onSuccess: () => toast.success("A password reset code was emailed."), onError: failure => setError(reason(failure)) })}>
                            <KeyRound className="h-4 w-4" aria-hidden="true" />Reset password
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <StaffBooksAccess />
    </div>
  );
}
