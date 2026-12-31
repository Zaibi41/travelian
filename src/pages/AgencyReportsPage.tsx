import { useState } from "react";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { formatMoney } from "@/lib/admin-bookings/format";
import { GatewayError } from "@/lib/gateway/client";
import { useAgencySales } from "@/lib/agency-reports";
import { DatePickerField } from "@/components/ui/date-picker-field";

const PRODUCT_LABEL = { flight: "Flights", group: "Group Tickets", hotel: "Hotels" } as const;
const iso = (date: Date) => date.toLocaleDateString("en-CA");
const rs = (amount_minor: number) => formatMoney({ amount_minor, currency: "PKR" });

/** Reports (agency): sales of the agency's own bookings between two dates, by day and product. */
export default function AgencyReportsPage() {
  const today = new Date();
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [to, setTo] = useState(iso(today));
  const [product, setProduct] = useState<"" | keyof typeof PRODUCT_LABEL>("");
  const report = useAgencySales(from, to, product);
  const invalid = Boolean(from && to && from > to);
  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <div>
        <h1 className="font-display text-page-title font-bold text-foreground">Reports</h1>
        <p className="text-body text-muted-foreground">Sales of your agency's bookings, by day and product.</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <FieldShell id="rep-from" label="From"><DatePickerField id="rep-from" appearance="admin" value={from} max={to || undefined} onChange={value => setFrom(value ?? "")} /></FieldShell>
        <FieldShell id="rep-to" label="To"><DatePickerField id="rep-to" appearance="admin" value={to} min={from || undefined} onChange={value => setTo(value ?? "")} /></FieldShell>
        <LabeledSelect id="rep-product" label="Product" value={product || "all"} onChange={value => setProduct(value === "all" ? "" : value as typeof product)}
          options={[{ value: "all", label: "All products" }, ...Object.entries(PRODUCT_LABEL).map(([value, label]) => ({ value, label }))]} />
      </div>
      {invalid && <p role="alert" className="text-body text-destructive">The end date is before the start date.</p>}
      {report.isFetching && !report.data && <LoadingCards count={2} label="Loading the report" itemClassName="h-20" />}
      {report.error && <Notice tone="critical" title="The report couldn't be loaded">{report.error instanceof GatewayError ? report.error.message : "Try again."}</Notice>}
      {report.data && (
        <>
          <dl className="grid gap-3 sm:grid-cols-3">
            {[["Bookings", String(report.data.bookings)], ["Sold", rs(report.data.sold_minor)], ["Cancelled or expired", String(report.data.cancelled)]].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border bg-card p-4"><dt className="text-label text-muted-foreground">{label}</dt><dd className="font-display text-section font-bold tabular-nums">{value}</dd></div>
            ))}
          </dl>
          {report.data.rows.length === 0 ? (
            <p className="rounded-xl border border-border bg-card p-4 text-body text-muted-foreground">No bookings between these dates.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-left text-body">
                <caption className="sr-only">Sales by day and product</caption>
                <thead><tr className="border-b border-border">{["Day", "Product", "Bookings", "Sold"].map((name, index) => <th key={name} scope="col" className={`h-table-header px-2.5 font-semibold text-foreground ${index > 1 ? "text-right" : ""}`}>{name}</th>)}</tr></thead>
                <tbody>
                  {report.data.rows.map(row => (
                    <tr key={`${row.day}-${row.product}`} className="border-b border-border last:border-0">
                      <td className="whitespace-nowrap px-2.5 py-2">{row.day}</td>
                      <td className="px-2.5 py-2">{PRODUCT_LABEL[row.product as keyof typeof PRODUCT_LABEL] ?? row.product}</td>
                      <td className="px-2.5 py-2 text-right tabular-nums">{row.bookings}</td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{rs(row.sold_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
