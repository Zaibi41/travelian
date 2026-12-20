import { useEffect, useState } from "react";
import { useAgencyAccess } from "@/lib/admin-agencies";

// The approve dialog's provider picker (issue 413): a new agency has no providers, and the welcome email may only
// promise bookings for what is on, so staff pick them as part of approving. The gateway accepts Live providers only.

export interface ProviderChoice { codes: string[]; problem: string | null }

export const PROVIDERS_LOADING = "Providers are still loading. Try again in a moment.";
const PRODUCTS = [["flights", "Flights"], ["groups", "Group Ticketing"], ["hotels", "Hotels"]] as const;

export function ApprovalProviders({ agencyId, onChange }: { agencyId: string; onChange: (choice: ProviderChoice) => void }) {
  const query = useAgencyAccess(agencyId);
  const [codes, setCodes] = useState<string[]>([]);
  const live = query.data?.providers.filter(provider => provider.status === "live");
  const problem = !live ? (query.isError ? "The providers couldn't be loaded, so nothing was approved. Close this and try again." : PROVIDERS_LOADING)
    : live.length > 0 && codes.length === 0 ? "Pick at least one provider the agency may book." : null;
  useEffect(() => onChange({ codes, problem }), [codes, problem, onChange]);

  return (
    <fieldset className="min-w-0">
      <legend className="text-label font-medium text-foreground">Providers the agency may search and book</legend>
      {!live && <p className="mt-1 text-body text-muted-foreground" role="status">{query.isError ? "Couldn't load the providers." : "Loading providers…"}</p>}
      {live?.length === 0 && <p className="mt-1 text-body text-muted-foreground">No provider is Live, so none can be turned on yet.</p>}
      {PRODUCTS.map(([product, title]) => {
        const group = live?.filter(provider => provider.product === product) ?? [];
        return group.length === 0 ? null : (
          <div key={product} className="mt-2">
            <p className="text-label text-muted-foreground">{title}</p>
            <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
              {group.map(provider => (
                <label key={provider.code} className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 text-body text-foreground">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    checked={codes.includes(provider.code)}
                    onChange={event => setCodes(current => event.target.checked ? [...current, provider.code] : current.filter(code => code !== provider.code))} />
                  <span className="truncate" title={provider.name}>{provider.name}</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}
