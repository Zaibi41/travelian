import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/status-badge";
import { TABLE } from "@/components/ui/classes";
import { FinanceForbidden, FinancePageHeader, isForbidden, moneyOrDash } from "@/components/admin/finance/FinanceShared";
import { fetchPendingTickets } from "@/lib/finance/ops-api";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { cn } from "@/lib/utils";

// Finance > Pending Tickets (travelian#496): one list of tickets on hold, with no supplier charge, or unpaid. The gateway
// works out which and what is due, and leaves the supplier-charge check out for users without cost and margin.
export default function PendingTicketsPage() {
  const tickets = useQuery({ queryKey: ["finance", "pending-tickets"], queryFn: ({ signal }) => fetchPendingTickets({ signal }) });
  const items = tickets.data?.items ?? [];
  return (
    <div className="min-w-0 space-y-6 animate-fade-in">
      <FinancePageHeader title="Pending Tickets" description="Tickets that are on hold, have no supplier charge, or are unpaid. Oldest first." />
      {isForbidden(tickets.error) ? <FinanceForbidden /> : (
        <>
          {tickets.isPending && <LoadingCards count={3} label="Loading pending tickets" itemClassName="h-12" />}
          {tickets.error && <Notice tone="critical">{tickets.error.message}</Notice>}
          {tickets.data && items.length === 0 && <EmptyState title="No pending tickets.">Nothing is on hold, missing a supplier charge or unpaid.</EmptyState>}
          {items.length > 0 && (
            <>
              <p className="text-body">
                <span className="font-semibold tabular-nums">{items.length}</span> {items.length === 1 ? "ticket" : "tickets"} · Total due{" "}
                <span className="font-semibold tabular-nums">{moneyOrDash(tickets.data?.total_due)}</span>
              </p>
              <div className={cn(TABLE.wrap, "relative")}>
                <table className={cn(TABLE.table, "min-w-[56rem]")}>
                  <thead>
                    <tr className={TABLE.headRow}>
                      {["Reference", "Customer", "PNR", "Pending", "Total", "Amount due", "Created", "Hold until"].map(column => (
                        <th key={column} scope="col" className={cn(TABLE.th, ["Total", "Amount due"].includes(column) && "text-right")}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map(ticket => (
                      <tr key={`${ticket.kind}-${ticket.reference}`} className={TABLE.row}>
                        <td className={cn(TABLE.td, "whitespace-nowrap")}>
                          {ticket.kind === "booking"
                            ? <Link to={`/admin/bookings/${encodeURIComponent(ticket.reference)}`} className="text-primary underline-offset-2 hover:underline">{ticket.reference}</Link>
                            : <Link to={`/admin/finance/ticket-sales?entry=${encodeURIComponent(ticket.reference.replace(/^TSE-/, ""))}`} className="text-primary underline-offset-2 hover:underline">
                                Ticket Sale Entry #{ticket.reference.replace(/^TSE-/, "")}
                              </Link>}
                        </td>
                        <td className={cn(TABLE.td, "max-w-[14rem] truncate font-medium")} title={ticket.customer ?? undefined}>{ticket.customer ?? "—"}</td>
                        <td className={cn(TABLE.td, "whitespace-nowrap")}>{ticket.pnr ?? "—"}</td>
                        <td className={TABLE.td}>
                          <span className="flex flex-wrap gap-1">
                            {ticket.on_hold && <StatusBadge severity="action">On hold</StatusBadge>}
                            {ticket.no_supplier_charge && <StatusBadge severity="critical">No supplier charge</StatusBadge>}
                            {ticket.unpaid && <StatusBadge severity="action">Unpaid</StatusBadge>}
                          </span>
                        </td>
                        <td className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(ticket.total)}</td>
                        <td className={cn(TABLE.td, "whitespace-nowrap text-right font-semibold tabular-nums")}>{moneyOrDash(ticket.due)}</td>
                        <td className={cn(TABLE.td, "whitespace-nowrap")}>{formatDateTime(ticket.since)}</td>
                        <td className={cn(TABLE.td, "whitespace-nowrap")}>{ticket.hold_until ? formatDateTime(ticket.hold_until) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
