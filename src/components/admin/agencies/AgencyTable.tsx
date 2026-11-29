import { Link } from "react-router-dom";
import { Panel } from "@/components/admin/ui/feedback";
import { Tag } from "@/components/admin/ui/StatusBadge";
import { agencyPath, rupees, type Agency } from "@/lib/admin-agencies";

/** Agency name, City, Wallet balance, Status (Active / Blocked), View. One card per agency on a phone. */
export function AgencyTable({ agencies, caption }: { agencies: Agency[]; caption: string }) {
  return (
    <Panel padded={false} className="overflow-hidden">
      <table className="w-full table-fixed text-table">
        <caption className="sr-only">{caption}</caption>
        <thead className="hidden border-b border-border bg-muted/40 text-left text-label text-muted-foreground md:table-header-group">
          <tr>
            <th scope="col" className="w-[34%] px-4 py-3 font-semibold">Agency name</th>
            <th scope="col" className="w-[18%] px-4 py-3 font-semibold">City</th>
            <th scope="col" className="w-[18%] px-4 py-3 text-right font-semibold">Wallet balance</th>
            <th scope="col" className="w-[14%] px-4 py-3 font-semibold">Status</th>
            <th scope="col" className="w-[16%] px-4 py-3 text-right font-semibold"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {agencies.map(agency => (
            <tr key={agency.agency_id} data-testid="agency-row" className="flex flex-col gap-1.5 px-4 py-3 md:table-row md:p-0">
              <td className="min-w-0 md:px-4 md:py-3">
                <Link to={agencyPath(agency.agency_id)} className="block truncate font-semibold text-foreground hover:text-primary hover:underline" title={agency.agency_name}>{agency.agency_name}</Link>
                {agency.sub_agency_count > 0 && <span className="text-label text-muted-foreground">{agency.sub_agency_count} sub-{agency.sub_agency_count === 1 ? "agency" : "agencies"}</span>}
              </td>
              <td className="min-w-0 truncate text-muted-foreground md:px-4 md:py-3" title={agency.city ?? undefined}>{agency.city ?? <span className="md:sr-only">No city</span>}</td>
              <td className="tabular-nums md:px-4 md:py-3 md:text-right"><span className="md:sr-only">Wallet balance: </span>{rupees(agency.wallet_balance_minor)}</td>
              <td className="md:px-4 md:py-3"><Tag tone={agency.agency_status === "active" ? "teal" : "neutral"}>{agency.agency_status === "active" ? "Active" : "Blocked"}</Tag></td>
              <td className="md:px-4 md:py-3 md:text-right">
                <Link to={agencyPath(agency.agency_id)} aria-label={`View ${agency.agency_name}`}
                  className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-body font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">View</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
