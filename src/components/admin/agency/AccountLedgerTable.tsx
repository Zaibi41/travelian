import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";

export type LedgerRow = { at: string; kind: "booking" | "payment" | "cancellation" | "refund"; reference: string; note?: string | null; debit_minor: number; credit_minor: number; balance_minor: number };

const KIND_LABEL = { booking: "Booking", payment: "Payment", cancellation: "Cancelled", refund: "Refund" } as const;
const NOTE_LABEL: Record<string, string> = { flight: "Flight", group: "Group Ticketing", hotel: "Hotel", wallet: "Wallet", bank_transfer: "Bank transfer", jazzcash: "JazzCash", "1link": "1Link", payfast: "Card", alfalah: "Card", cancelled: "Cancelled", expired: "Expired" };
const rs = (amount_minor: number) => formatMoney({ amount_minor, currency: "PKR" });

/** An agency's complete account with Travelian, newest first. Debit = charged to the agency; credit = paid or taken off.
 *  Balance is what the agency owes after that line (a minus is owed to the agency). Used by the agency and by Finance. */
export function AccountLedgerTable({ rows, label }: { rows: LedgerRow[]; label: string }) {
  if (rows.length === 0) return <p className="rounded-xl border border-border bg-card p-4 text-body text-muted-foreground">No bookings or payments yet.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full text-left text-body">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="border-b border-border">
            {["When", "Type", "Booking", "Debit", "Credit", "Balance"].map((name, index) => <th key={name} scope="col" className={`h-table-header px-2.5 font-semibold text-foreground ${index > 2 ? "text-right" : ""}`}>{name}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.at}-${row.kind}-${row.reference}-${index}`} className="border-b border-border last:border-0">
              <td className="whitespace-nowrap px-2.5 py-2">{formatDateTime(row.at)}</td>
              <td className="px-2.5 py-2">{KIND_LABEL[row.kind]}{row.note ? <span className="block text-label text-muted-foreground">{NOTE_LABEL[row.note] ?? row.note}</span> : null}</td>
              <td className="max-w-40 truncate px-2.5 py-2" title={row.reference}>{row.reference}</td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{row.debit_minor ? rs(row.debit_minor) : "—"}</td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{row.credit_minor ? rs(row.credit_minor) : "—"}</td>
              <td className="whitespace-nowrap px-2.5 py-2 text-right font-semibold tabular-nums">{rs(row.balance_minor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
