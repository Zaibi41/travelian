import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { Switch } from "@/components/ui/switch";
import { Tag } from "@/components/ui/status-badge";
import { useAgencyAccess, useSetAgencyAccess, type Agency, type AgencyProvider } from "@/lib/admin-agencies";

// Agencies > one agency > Access (issue 378): the providers this agency may search and book, per product. The gateway
// enforces it; this tab only shows and changes the switches. Only a Live provider can be turned on.

const PRODUCTS = [["flights", "Flights"], ["groups", "Group Ticketing"], ["hotels", "Hotels"]] as const;

export function AgencyAccess({ agency, canEdit }: { agency: Agency; canEdit: boolean }) {
  const query = useAgencyAccess(agency.agency_id);
  const change = useSetAgencyAccess(agency.agency_id);
  const [turningOff, setTurningOff] = useState<AgencyProvider | null>(null);
  const approved = agency.application_status === "approved";

  if (query.isLoading) return <LoadingCards count={3} label="Loading access" />;
  if (!query.data) {
    return (
      <Notice tone="critical" title="Access couldn't be loaded" role="alert">
        {query.error?.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
      </Notice>
    );
  }
  const turnOn = (provider: AgencyProvider) => change.mutate({ code: provider.code, allowed: true }, {
    onSuccess: () => toast.success(`${provider.name} is on for ${agency.agency_name}.`), onError: error => toast.error(error.message),
  });
  return (
    <div className="flex flex-col gap-section-gap">
      <p className="text-body text-muted-foreground">The providers {agency.agency_name} can search and book. A change applies at once.</p>
      {PRODUCTS.map(([product, title]) => (
        <Panel key={product} as="section" aria-labelledby={`access-${product}`} className="flex flex-col gap-2">
          <PanelHeader id={`access-${product}`} title={title} />
          <ul className="divide-y divide-border">
            {query.data.providers.filter(provider => provider.product === product).map(provider => (
              <li key={provider.code} className="flex min-w-0 items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate text-body font-semibold text-foreground" title={provider.name}>{provider.name}</span>
                {provider.status === "testing" && <Tag>Testing</Tag>}
                <label className="flex min-h-11 items-center gap-2 text-body text-foreground">
                  <Switch checked={provider.allowed} aria-label={`${provider.name} on or off`}
                    disabled={!canEdit || change.isPending || (!provider.allowed && (provider.status !== "live" || !approved))}
                    onCheckedChange={on => on ? turnOn(provider) : setTurningOff(provider)} />
                  <span aria-hidden="true" className="w-7">{provider.allowed ? "On" : "Off"}</span>
                </label>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      {turningOff && (
        <ConfirmDialog title={`Turn off ${turningOff.name}?`} confirm="Turn off"
          description={`${agency.agency_name} can no longer search or book it. Bookings already made keep working.`}
          onConfirm={async () => { await change.mutateAsync({ code: turningOff.code, allowed: false }); toast.success(`${turningOff.name} is off for ${agency.agency_name}.`); }}
          onClose={() => setTurningOff(null)} />
      )}
    </div>
  );
}
