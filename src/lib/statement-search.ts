import type { LedgerRow } from "@/components/admin/agency/AccountLedgerTable";

export type SearchableRow = LedgerRow & { pnrs?: string[]; passengers?: string[]; ticket_numbers?: string[] };

const pakistanDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" });
const plain = (value: string) => value.toLowerCase().replace(/[\s-]+/g, "");

/** Statement lines matching a PNR, ticket number, passenger name or booking reference, within the From/To days
 *  (Pakistan time, both included). Only hides lines: each keeps the balance the gateway gave it. */
export function searchStatement<Row extends SearchableRow>(rows: Row[], query: string, from: string, to: string): Row[] {
  const wanted = plain(query);
  return rows.filter(row => {
    const day = pakistanDay.format(new Date(row.at));
    if ((from && day < from) || (to && day > to)) return false;
    return !wanted || [row.reference, ...(row.pnrs ?? []), ...(row.passengers ?? []), ...(row.ticket_numbers ?? [])].some(value => plain(value).includes(wanted));
  });
}
