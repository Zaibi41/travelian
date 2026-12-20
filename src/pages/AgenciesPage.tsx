import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { TabbedAdminPage } from "@/components/admin/TabbedAdminPage";
import { ReasonDialog } from "@/components/admin/ReasonDialog";
import { AgencyForm } from "@/components/admin/agencies/AgencyForm";
import { ApprovalProviders, PROVIDERS_LOADING, type ProviderChoice } from "@/components/admin/agencies/ApprovalProviders";
import { AgencyTable } from "@/components/admin/agencies/AgencyTable";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice, Panel } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { useRole } from "@/contexts/RoleContext";
import { canEditModule } from "@/lib/admin-modules";
import { agencyPath, useAgencies, useAgencyActions, type Agency } from "@/lib/admin-agencies";
import { formatDateTime } from "@/lib/admin-bookings/format";

// Agencies (B2B): the agencies Travelian works with, from travelian-api-gateway. Agencies: the approved ones, top level
// (sub-agencies are on their agency's page). Pending requests: agencies that signed up on the website, to approve or
// reject. Super Admin and Admin; what an Admin may change depends on the Agencies module.

export default function AgenciesPage() {
  const { currentRole, modules } = useRole();
  const canEdit = currentRole === "super_admin" || canEditModule(modules, "b2b");
  return (
    <TabbedAdminPage title="Agencies" basePath="/admin/agencies" tabs={[
      { id: "agencies", label: "Agencies", render: () => <AgencyList canEdit={canEdit} /> },
      { id: "requests", label: "Pending requests", render: () => <Requests canEdit={canEdit} /> },
    ]} />
  );
}

function SearchBox({ label }: { label: string }) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const [value, setValue] = useState(q);
  useEffect(() => setValue(q), [q]);
  const apply = (next: string) => {
    const query = new URLSearchParams(params);
    if (next.trim()) query.set("q", next.trim()); else query.delete("q");
    setParams(query, { replace: true });
  };
  return (
    <form role="search" className="w-full md:max-w-sm" onSubmit={event => { event.preventDefault(); apply(value); }}>
      <label htmlFor="agency-search" className="sr-only">{label}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input id="agency-search" type="search" value={value} maxLength={100} placeholder="Name, city or email" className="pl-9"
          onChange={event => setValue(event.target.value)} onBlur={() => { if (value.trim() !== q) apply(value); }} />
      </div>
    </form>
  );
}

function AgencyList({ canEdit }: { canEdit: boolean }) {
  const [params] = useSearchParams();
  const q = params.get("q") ?? "";
  const query = useAgencies("agencies", q);
  const [adding, setAdding] = useState(false);
  const agencies = query.data ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchBox label="Search agencies" />
        {canEdit && <Button size="control" variant="primary" onClick={() => setAdding(true)}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />Add agency</Button>}
      </div>
      {query.isLoading && <LoadingCards count={3} label="Loading agencies" />}
      {query.error && (
        <Notice tone="critical" title="Agencies couldn't be loaded" role="alert">
          {query.error.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
        </Notice>
      )}
      {query.isSuccess && agencies.length === 0 && (
        <EmptyState title={q ? "No agencies match your search" : "No agencies yet"}>
          {q ? "Check the spelling or clear the search." : canEdit ? "Click Add agency, or approve one under Pending requests." : "Agencies appear here once they are added."}
        </EmptyState>
      )}
      {agencies.length > 0 && <AgencyTable agencies={agencies} caption="Agencies" />}
      {adding && <AgencyForm onClose={() => setAdding(false)} />}
    </div>
  );
}

function Requests({ canEdit }: { canEdit: boolean }) {
  const query = useAgencies("requests");
  const { review } = useAgencyActions();
  const [action, setAction] = useState<{ agency: Agency; kind: "approve" | "reject" } | null>(null);
  const requests = query.data ?? [];
  const [providers, setProviders] = useState<ProviderChoice>({ codes: [], problem: null });
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <p className="text-body text-muted-foreground">Agencies that signed up on the website. Approve to make them active; their sign-up becomes the Agency Owner.</p>
      {query.isLoading && <LoadingCards count={2} label="Loading requests" />}
      {query.error && <Notice tone="critical" title="Requests couldn't be loaded" role="alert">{query.error.message}</Notice>}
      {query.isSuccess && requests.length === 0 && <EmptyState title="No pending requests">New website sign-ups appear here.</EmptyState>}
      {requests.map(agency => (
        <Panel key={agency.agency_id} as="article" data-testid="agency-request" className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <Link to={agencyPath(agency.agency_id)} className="block truncate text-body font-semibold text-foreground hover:underline" title={agency.agency_name}>{agency.agency_name}</Link>
            <p className="truncate text-table text-muted-foreground">{[agency.contact_name, agency.contact_email, agency.contact_phone].filter(Boolean).join(" · ")}</p>
            <p className="text-table text-muted-foreground">
              Signed up {formatDateTime(agency.submitted_at)}{agency.application_status === "more_information_required" ? " · More information asked" : ""}
            </p>
          </div>
          {canEdit && agency.application_status === "pending_review" && (
            <div className="flex shrink-0 gap-2">
              <Button size="control" variant="primary" onClick={() => { setProviders({ codes: [], problem: PROVIDERS_LOADING }); setAction({ agency, kind: "approve" }); }} aria-label={`Approve ${agency.agency_name}`}>Approve</Button>
              <Button size="control" variant="outline" onClick={() => setAction({ agency, kind: "reject" })} aria-label={`Reject ${agency.agency_name}`}>Reject</Button>
            </div>
          )}
        </Panel>
      ))}
      {action && (
        <ReasonDialog title={`${action.kind === "approve" ? "Approve" : "Reject"} ${action.agency.agency_name}?`}
          description={action.kind === "approve" ? "The agency becomes active and its sign-up becomes the Agency Owner." : "The agency can't book. It stays in the history."}
          confirm={action.kind === "approve" ? "Approve" : "Reject"} danger={action.kind === "reject"} onClose={() => setAction(null)}
          onConfirm={async reason => {
            if (action.kind === "approve" && providers.problem) throw new Error(providers.problem);
            await review.mutateAsync({ agency: action.agency, action: action.kind, reason, providerCodes: action.kind === "approve" ? providers.codes : undefined });
            toast.success(`${action.agency.agency_name} ${action.kind === "approve" ? "approved" : "rejected"}.`);
          }}>
          {action.kind === "approve" && <ApprovalProviders agencyId={action.agency.agency_id} onChange={setProviders} />}
        </ReasonDialog>
      )}
    </div>
  );
}
