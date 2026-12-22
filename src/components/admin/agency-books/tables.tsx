import type { ReactNode } from "react";
import { TABLE } from "@/components/ui/classes";
import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, type BooksDue, type BooksExpense, type BooksSale, type LedgerRow } from "@/lib/agency-books";
import { dayLabel, rs } from "./shared";

interface Column<T> { head: string; cell: (row: T) => ReactNode; right?: boolean; wide?: boolean }

/** One table for the four screens and for Super Admin's read-only view; `actions` is left out when read only. */
function BooksTable<T>({ label, rows, columns, actions, keyOf }: {
  label: string; rows: T[]; columns: Column<T>[]; actions?: (row: T) => ReactNode; keyOf: (row: T, index: number) => string;
}) {
  return (
    <div className={cn(TABLE.wrap, "relative")}>
      <table className={cn(TABLE.table, "min-w-[48rem]")}>
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className={TABLE.headRow}>
            {columns.map(column => <th key={column.head} scope="col" className={cn(TABLE.th, column.right && "text-right")}>{column.head}</th>)}
            {actions && <th scope="col" className={TABLE.th}><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={keyOf(row, index)} className={TABLE.row}>
              {columns.map(column => (
                <td key={column.head} className={cn(TABLE.td, column.right && "whitespace-nowrap text-right tabular-nums", column.wide && "min-w-[10rem] max-w-[16rem]")}>{column.cell(row)}</td>
              ))}
              {actions && <td className={cn(TABLE.td, "whitespace-nowrap text-right")}><span className="flex justify-end gap-1">{actions(row)}</span></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Cut = ({ text, under }: { text?: string | null; under?: string | null }) => (
  <>
    <span className="block truncate" title={text ?? undefined}>{text || "—"}</span>
    {under && <span className="block truncate text-label text-muted-foreground" title={under}>{under}</span>}
  </>
);

const day = (value: string) => <span className="whitespace-nowrap tabular-nums">{dayLabel(value)}</span>;

export function SalesTable({ rows, actions }: { rows: BooksSale[]; actions?: (row: BooksSale) => ReactNode }) {
  return <BooksTable label="Ticket sales" rows={rows} actions={actions} keyOf={row => row.id} columns={[
    { head: "#", cell: row => row.number },
    { head: "Date", cell: row => day(row.sold_on) },
    { head: "Passenger", wide: true, cell: row => <Cut text={row.passenger_name} under={row.customer_name} /> },
    { head: "Route", wide: true, cell: row => <Cut text={row.route} under={[row.pnr, row.supplier_name].filter(Boolean).join(" · ")} /> },
    { head: "Sale", right: true, cell: row => rs(row.sale_minor) },
    { head: "Cost", right: true, cell: row => (row.cost_minor == null ? "—" : rs(row.cost_minor)) },
    { head: "Profit", right: true, cell: row => (row.profit_minor == null ? "—" : rs(row.profit_minor)) },
    { head: "Due", right: true, cell: row => rs(row.due_minor) },
  ]} />;
}

export function DuesTable({ rows, actions }: { rows: BooksDue[]; actions?: (row: BooksDue) => ReactNode }) {
  return <BooksTable label="Customer dues, longest outstanding first" rows={rows} actions={actions} keyOf={row => row.id} columns={[
    { head: "Sale", cell: row => `#${row.number}` },
    { head: "Date", cell: row => day(row.sold_on) },
    { head: "Passenger", wide: true, cell: row => <Cut text={row.passenger_name} under={row.route} /> },
    { head: "Customer", wide: true, cell: row => <Cut text={row.customer_name} under={row.customer_phone} /> },
    { head: "Sale price", right: true, cell: row => rs(row.sale_minor) },
    { head: "Received", right: true, cell: row => rs(row.received_minor) },
    { head: "Due", right: true, cell: row => <span className="font-semibold">{rs(row.due_minor)}</span> },
    { head: "Days", right: true, cell: row => row.days_outstanding },
  ]} />;
}

export function ExpenseTable({ rows, actions }: { rows: BooksExpense[]; actions?: (row: BooksExpense) => ReactNode }) {
  return <BooksTable label="Expenses" rows={rows} actions={actions} keyOf={row => row.id} columns={[
    { head: "Date", cell: row => day(row.spent_on) },
    { head: "Category", cell: row => CATEGORY_LABEL[row.category] ?? row.category },
    { head: "Note", wide: true, cell: row => <Cut text={row.note} /> },
    { head: "Paid from", wide: true, cell: row => <Cut text={row.account_name} /> },
    { head: "Amount", right: true, cell: row => <span className="font-semibold">{rs(row.amount_minor)}</span> },
  ]} />;
}

export function LedgerTable({ rows, actions }: { rows: LedgerRow[]; actions?: (row: LedgerRow) => ReactNode }) {
  return <BooksTable label="Ledger, newest first" rows={rows} actions={actions} keyOf={(row, index) => row.id ?? `${row.date}-${index}`} columns={[
    { head: "Date", cell: row => day(row.date) },
    { head: "Account", wide: true, cell: row => <Cut text={row.account_name} /> },
    { head: "Details", wide: true, cell: row => <span className="block break-words">{row.description}</span> },
    { head: "Money in", right: true, cell: row => (row.in_minor ? rs(row.in_minor) : "—") },
    { head: "Money out", right: true, cell: row => (row.out_minor ? rs(row.out_minor) : "—") },
    { head: "Balance", right: true, cell: row => <span className="font-semibold">{rs(row.balance_minor)}</span> },
  ]} />;
}
