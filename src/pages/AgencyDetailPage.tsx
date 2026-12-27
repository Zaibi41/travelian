import AgencyBooksView from "@/components/admin/agency-books/AgencyBooksView";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Plus } from "lucide-react";
import { toast } from "sonner";
import { TabbedAdminPage } from "@/components/admin/TabbedAdminPage";
import { InviteUserDialog } from "@/components/admin/InviteUserDialog";
import { ReasonDialog } from "@/components/admin/ReasonDialog";
import { AgencyAccess } from "@/components/admin/agencies/AgencyAccess";
import { AgencyPricing } from "@/components/admin/agencies/AgencyPricing";
import { AgencyForm } from "@/components/admin/agencies/AgencyForm";
import { AgencyTable } from "@/components/admin/agencies/AgencyTable";
import { WelcomeEmail } from "@/components/admin/agencies/WelcomeEmail";
import { OwnerActions, OwnerSignInPanel, SignInState } from "@/components/admin/agencies/OwnerSignIn";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { Tag } from "@/components/ui/status-badge";
import { useRole } from "@/contexts/RoleContext";
import { canEditModule } from "@/lib/admin-modules";
import { BookingsTable } from "@/pages/AdminBookingsPage";
import { DashboardErrorNotice } from "@/components/admin/dashboard/DashboardStates";
import { useBookings } from "@/lib/admin-bookings/use-bookings";
import { parseBookingsFilters } from "@/lib/admin-bookings/query-params";
import { agencyPath, rupees, useAgencies, useAgency, useAgencyActions, useAgencyUsers, useOwnerLogins, type Agency } from "@/lib/admin-agencies";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { fetchAgencyWalletStatement } from "@/lib/finance/ops-api";

// One agency (Agencies > View): Profile, Users, Sub-agencies, Wallet, Bookings, Access, Pricing. Data: travelian-api-gateway.

const STATUS_LABEL = { active: "Active", suspended: "Blocked" } as const;
const APPLICATION_LABEL = { pending_review: "Waiting for approval", more_information_required: "More information asked", approved: "Approved", rejected: "Rejected" } as const;

export default function AgencyDetailPage() {
  const { agencyId = "" } = useParams();
  const { currentRole, modules } = useRole();
  const canEdit = currentRole === "super_admin" || canEditModule(modules, "b2b");
  const query = useAgency(agencyId);
  // Pricing rules show margins: Super Admin and Admin only (who see cost and supplier names; the gateway checks again).
  const seesPricing = currentRole === "super_admin" || currentRole === "admin";
  const back = <Link to="/admin/agencies" className="inline-flex min-h-11 items-center gap-1.5 text-body font-medium text-primary hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden="true" />All agencies</Link>;
  if (query.isLoading) return <div className="flex flex-col gap-3">{back}<LoadingCards count={3} label="Loading the agency" /></div>;
  if (query.error || !query.data) {
    return (
      <div className="flex flex-col gap-3">
        {back}
        <Notice tone="critical" title="This agency couldn't be loaded" role="alert">
          {query.error?.message ?? "Agency not found."} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
        </Notice>
      </div>
    );
  }
  const agency = query.data;
  const approved = agency.application_status === "approved";
  // Sign-ins are made and reset by Super Admin and Admin only; the gateway checks again.
  const managesLogins = canEdit && (currentRole === "super_admin" || currentRole === "admin");
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {back}
      <TabbedAdminPage title={agency.agency_name} label="Agency" basePath={agencyPath(agency.agency_id)}
        actions={<Tag tone={agency.agency_status === "active" ? "teal" : "neutral"}>{approved ? STATUS_LABEL[agency.agency_status] : APPLICATION_LABEL[agency.application_status]}</Tag>}
        tabs={[
          { id: "profile", label: "Profile", render: () => (
            <div className="flex min-w-0 flex-col gap-3">
              <Profile agency={agency} canEdit={canEdit} isSuperAdmin={currentRole === "super_admin"} />
              {approved && <OwnerSignInPanel agency={agency} canManage={managesLogins} />}
              {approved && <WelcomeEmail agency={agency} canEdit={canEdit} />}
            </div>
          ) },
          { id: "users", label: "Users", render: () => <Users agency={agency} canEdit={canEdit && approved} managesLogins={managesLogins && approved} /> },
          ...(agency.parent_agency_id ? [] : [{ id: "sub-agencies", label: "Sub-agencies", render: () => <SubAgencies agency={agency} canEdit={canEdit && approved} /> }]),
          { id: "wallet", label: "Wallet", render: () => <Wallet agency={agency} /> },
          { id: "bookings", label: "Bookings", render: () => <Bookings agency={agency} /> },
          { id: "access", label: "Access", render: () => <AgencyAccess agency={agency} canEdit={canEdit} /> },
          // The agency's own records (issue 443): Super Admin only, read only.
          ...(currentRole === "super_admin" ? [{ id: "ledger", label: "Ledger", render: () => <AgencyBooksView agencyId={agency.agency_id} /> }] : []),
          ...(seesPricing ? [{ id: "pricing", label: "Pricing", render: () => <AgencyPricing agency={agency} canEdit={canEdit} /> }] : []),
        ]} />
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-label text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-body text-foreground">{children}</dd></div>;
}

const PROFILE_FIELDS = [
  ["agency_name", "Agency name", "text", 200], ["contact_name", "Contact person", "text", 200],
  ["contact_email", "Email", "email", 254], ["contact_phone", "Phone", "tel", 20], ["city", "City", "text", 100],
] as const;
type ProfileKey = (typeof PROFILE_FIELDS)[number][0];

// Super Admin edits name, contact person, email, phone and city; the gateway checks the formats, the duplicates and the role.
function ProfileEditor({ agency, onClose }: { agency: Agency; onClose: () => void }) {
  const { editProfile } = useAgencyActions();
  const [form, setForm] = useState<Record<ProfileKey, string>>({
    agency_name: agency.agency_name, contact_name: agency.contact_name ?? "", contact_email: agency.contact_email ?? "",
    contact_phone: agency.contact_phone ?? "", city: agency.city ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<ProfileKey | "form", string>>>({});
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
      await editProfile.mutateAsync({
        agency, change: { agency_name: form.agency_name.trim(), contact_name: form.contact_name.trim(), contact_email: form.contact_email.trim(), contact_phone: phone, city: form.city.trim() || null },
      });
      toast.success("Agency details saved.");
      onClose();
    } catch (cause) {
      setErrors({ form: cause instanceof Error ? cause.message : "Nothing was saved. Try again." });
    }
  };
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PROFILE_FIELDS.map(([key, label, type, max]) => (
          <FieldShell key={key} id={`agency-edit-${key}`} label={label} error={errors[key]}>
            <Input id={`agency-edit-${key}`} type={type} value={form[key]} maxLength={max} aria-invalid={errors[key] ? true : undefined}
              aria-describedby={errors[key] ? `agency-edit-${key}-error` : undefined}
              onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} />
          </FieldShell>
        ))}
        <Fact label="Since">{formatDateTime(agency.submitted_at)}</Fact>
      </div>
      {errors.form && <p role="alert" className="text-body text-destructive">{errors.form}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="control" variant="primary" disabled={editProfile.isPending}>{editProfile.isPending ? "Saving…" : "Save changes"}</Button>
        <Button type="button" size="control" variant="outline" onClick={onClose} disabled={editProfile.isPending}>Cancel</Button>
      </div>
    </form>
  );
}

function Profile({ agency, canEdit, isSuperAdmin }: { agency: Agency; canEdit: boolean; isSuperAdmin: boolean }) {
  const [editing, setEditing] = useState(false);
  const { setCity, review, remove } = useAgencyActions();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [city, setCityText] = useState(agency.city ?? "");
  const [error, setError] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);
  const active = agency.agency_status === "active";
  const saveCity = async () => {
    setError(null);
    try {
      await setCity.mutateAsync({ agency, city: city.trim() });
      toast.success("City saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
    }
  };
  return (
    <div className="flex flex-col gap-section-gap">
      <Panel as="section" aria-labelledby="agency-profile" className="flex flex-col gap-4">
        <PanelHeader id="agency-profile" title="Profile"
          action={isSuperAdmin && !editing ? <Button size="control" variant="outline" onClick={() => setEditing(true)}>Edit profile</Button> : undefined} />
        {editing ? <ProfileEditor agency={agency} onClose={() => setEditing(false)} /> : <>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label="Contact person">{agency.contact_name ?? "—"}</Fact>
          <Fact label="Email">{agency.contact_email ? <a href={`mailto:${agency.contact_email}`} className="text-primary hover:underline">{agency.contact_email}</a> : "—"}</Fact>
          <Fact label="Phone">{agency.contact_phone ?? "—"}</Fact>
          {agency.parent_agency_id && <Fact label="Sub-agency of"><Link to={agencyPath(agency.parent_agency_id)} className="text-primary hover:underline">{agency.parent_agency_name}</Link></Fact>}
          <Fact label="Since">{formatDateTime(agency.submitted_at)}</Fact>
          <Fact label="Approval">{APPLICATION_LABEL[agency.application_status]}</Fact>
          {isSuperAdmin && <Fact label="City">{agency.city ?? "—"}</Fact>}
        </dl>
        {!isSuperAdmin && <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <FieldShell id="agency-city" label="City" error={error ?? undefined} className="sm:max-w-xs sm:flex-1">
            <Input id="agency-city" value={city} maxLength={100} disabled={!canEdit} onChange={event => setCityText(event.target.value)} />
          </FieldShell>
          {canEdit && <Button size="control" variant="outline" disabled={city.trim() === (agency.city ?? "") || setCity.isPending} onClick={() => void saveCity()}>{setCity.isPending ? "Saving…" : "Save city"}</Button>}
        </div>}
        </>}
      </Panel>
      {canEdit && agency.application_status === "approved" && (
        <Panel as="section" aria-labelledby="agency-access" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="agency-access" className="text-section font-semibold text-foreground">{active ? "Block this agency" : "This agency is blocked"}</h2>
            <p className="text-body text-muted-foreground">{active ? "Its people can't search or book until it's unblocked. Its bookings and wallet are kept." : "Unblock it so its people can search and book again."}</p>
          </div>
          <Button size="control" variant={active ? "destructive" : "primary"} onClick={() => setBlocking(true)}>{active ? "Block" : "Unblock"}</Button>
        </Panel>
      )}
      {isSuperAdmin && (
        <Panel as="section" aria-labelledby="agency-delete" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="agency-delete" className="text-section font-semibold text-foreground">Delete this agency</h2>
            <p className="text-body text-muted-foreground">Removes the agency, its users and their sign-in accounts for good. Not possible once it has bookings, money or other records.</p>
          </div>
          <Button size="control" variant="destructive" onClick={() => setDeleting(true)}>Delete agency</Button>
        </Panel>
      )}
      {deleting && (
        <ReasonDialog title={`Delete ${agency.agency_name}?`}
          description="The agency, its users and their sign-in accounts are deleted for good. This can't be undone."
          confirm="Delete agency" danger onClose={() => setDeleting(false)}
          onConfirm={async reason => {
            await remove.mutateAsync({ agency, reason });
            toast.success(`${agency.agency_name} is deleted.`);
            navigate("/admin/agencies");
          }} />
      )}
      {blocking && (
        <ReasonDialog title={`${active ? "Block" : "Unblock"} ${agency.agency_name}?`}
          description={active ? "Its people can't search or book until it's unblocked." : "Its people can search and book again."}
          confirm={active ? "Block" : "Unblock"} danger={active} onClose={() => setBlocking(false)}
          onConfirm={async reason => {
            await review.mutateAsync({ agency, action: active ? "suspend" : "reactivate", reason });
            toast.success(`${agency.agency_name} is ${active ? "blocked" : "active again"}.`);
          }} />
      )}
    </div>
  );
}

const ROLE_LABEL: Record<string, string> = { agency_owner: "Agency Owner", agency_staff: "Agency Staff", customer: "Customer" };

function Users({ agency, canEdit, managesLogins }: { agency: Agency; canEdit: boolean; managesLogins: boolean }) {
  const query = useAgencyUsers(agency.agency_id);
  const logins = useOwnerLogins(agency.agency_id);
  const ownerOf = (userId: string) => (Array.isArray(logins.data) ? logins.data.find(owner => owner.user_id === userId) : undefined);
  const [adding, setAdding] = useState(false);
  const users = query.data ?? [];
  return (
    <div className="flex flex-col gap-section-gap">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-body text-muted-foreground">The people who use this agency's account. Each has one role.</p>
        {canEdit && <Button size="control" variant="primary" onClick={() => setAdding(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />Add user</Button>}
      </div>
      {query.isLoading && <LoadingCards count={2} label="Loading users" />}
      {query.error && <Notice tone="critical" title="Users couldn't be loaded" role="alert">{query.error.message}</Notice>}
      {query.isSuccess && users.length === 0 && <EmptyState title="No users yet">{canEdit ? "Click Add user to give someone access to this agency." : "No one uses this agency's account yet."}</EmptyState>}
      {users.length > 0 && (
        <Panel padded={false} className="divide-y divide-border">
          {users.map(user => { const owner = ownerOf(user.user_id); return (
            <div key={user.user_id} data-testid="agency-user" className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground">{user.display_name || user.email || "Name not saved yet"}</p>
                {user.display_name && user.email && <p className="truncate text-table text-muted-foreground">{user.email}</p>}
                {owner && <div className="mt-1"><SignInState owner={owner} /></div>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Tag tone="navy">{ROLE_LABEL[user.role] ?? user.role}</Tag>
                {!user.active && <Tag>Disabled</Tag>}
                {owner && managesLogins && <OwnerActions agency={agency} owner={owner} />}
              </div>
            </div>
          ); })}
        </Panel>
      )}
      {adding && <InviteUserDialog isSuperAdmin={false} agency={{ id: agency.agency_id, name: agency.agency_name }} onClose={() => setAdding(false)} />}
    </div>
  );
}

function SubAgencies({ agency, canEdit }: { agency: Agency; canEdit: boolean }) {
  const query = useAgencies("agencies", "", agency.agency_id);
  const [adding, setAdding] = useState(false);
  const subs = query.data ?? [];
  return (
    <div className="flex flex-col gap-section-gap">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-body text-muted-foreground">Branches or partner offices that book under {agency.agency_name}.</p>
        {canEdit && <Button size="control" variant="primary" onClick={() => setAdding(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />Add sub-agency</Button>}
      </div>
      {query.isLoading && <LoadingCards count={2} label="Loading sub-agencies" />}
      {query.error && <Notice tone="critical" title="Sub-agencies couldn't be loaded" role="alert">{query.error.message}</Notice>}
      {query.isSuccess && subs.length === 0 && <EmptyState title="No sub-agencies yet">{canEdit ? "Click Add sub-agency to add one." : "None have been added."}</EmptyState>}
      {subs.length > 0 && <AgencyTable agencies={subs} caption={`Sub-agencies of ${agency.agency_name}`} />}
      {adding && <AgencyForm parent={agency} onClose={() => setAdding(false)} />}
    </div>
  );
}

function Wallet({ agency }: { agency: Agency }) {
  const query = useQuery({ queryKey: ["agencies", "wallet", agency.agency_id], queryFn: ({ signal }) => fetchAgencyWalletStatement(agency.agency_id, { signal }), retry: false });
  const forbidden = (query.error as { status?: number } | null)?.status === 403;
  const entries = [...(query.data?.entries ?? [])].reverse();
  return (
    <div className="flex flex-col gap-section-gap">
      <Panel as="section" aria-labelledby="wallet-balance" className="flex flex-col gap-1">
        <h2 id="wallet-balance" className="text-label text-muted-foreground">Wallet balance</h2>
        <p className="font-display text-kpi font-bold tabular-nums text-foreground">{query.data ? formatMoney(query.data.wallet.balance) : rupees(agency.wallet_balance_minor)}</p>
        {query.data?.wallet.last_deposit_at && <p className="text-table text-muted-foreground">Last top-up {formatDateTime(query.data.wallet.last_deposit_at)}</p>}
        <p className="text-table text-muted-foreground">Record a top-up or an adjustment in <Link to="/admin/wallet" className="font-medium text-primary hover:underline">Finance › Wallets</Link>.</p>
      </Panel>
      {query.isLoading && <LoadingCards count={2} label="Loading wallet history" />}
      {forbidden && <Notice title="History needs Finance access">Ask a Super Admin for the Finance permission to see top-ups and payments.</Notice>}
      {query.error && !forbidden && <Notice tone="critical" title="Wallet history couldn't be loaded" role="alert">{query.error.message}</Notice>}
      {query.isSuccess && entries.length === 0 && <EmptyState title="No wallet history yet">Top-ups and adjustments appear here.</EmptyState>}
      {entries.length > 0 && (
        <Panel padded={false} as="section" aria-label="Wallet history" className="divide-y divide-border">
          {entries.map((entry, index) => (
            <div key={index} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><Tag>{entry.kind === "deposit" ? "Top-up" : "Adjustment"}</Tag><span className="truncate text-body">{entry.reason ?? entry.reference ?? ""}</span></div>
                <p className="text-table text-muted-foreground">{formatDateTime(entry.at)}{entry.account ? ` · into ${entry.account}` : ""}</p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className="font-semibold">{entry.amount.amount_minor > 0 ? "+" : ""}{formatMoney(entry.amount)}</p>
                <p className="text-table text-muted-foreground">Balance {formatMoney(entry.balance_after)}</p>
              </div>
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}

/** Every booking this agency made, listed here (the same list and columns as Bookings, with this agency as the filter). */
function Bookings({ agency }: { agency: Agency }) {
  const [page, setPage] = useState(1);
  const filters = { ...parseBookingsFilters(new URLSearchParams()), agency: agency.agency_id, page };
  const bookings = useBookings(undefined, filters);
  if (bookings.error && !bookings.data) return <DashboardErrorNotice message={bookings.error instanceof Error ? bookings.error.message : "The bookings couldn't be loaded. Try again in a moment."} />;
  return <BookingsTable data={bookings.data} loading={bookings.isPending} flights={false} filters={filters} onPage={setPage} onClearSearch={() => undefined} />;
}
