import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { FilterSelect } from "@/components/ui/filter-select";
import { SimplePagination as Pagination } from "@/components/ui/simple-pagination";
import { Tag } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { DATE_FILTERS, dateFilterFromParam, dateRange } from "@/lib/finance/date-range";
import { useSystemErrors, type ErrorEvent } from "@/lib/system";

// System > Logs > Errors. Filters live in the URL.
const PAGE_SIZE = 50;
const AREA_LABEL: Record<ErrorEvent["area"], string> = { search: "Search", booking: "Booking", payment: "Payment", supplier: "Supplier" };
const AREAS = Object.keys(AREA_LABEL) as ErrorEvent["area"][];

export default function SystemErrorsPage() {
  const [params, setParams] = useSearchParams();
  const date = dateFilterFromParam(params.get("date"));
  const area = AREAS.find(value => value === params.get("area"));
  const page = Math.max(1, Number(params.get("page")) || 1);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all" || (key === "page" && value === "1")) next.delete(key); else next.set(key, value);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const errors = useSystemErrors({ ...dateRange(date), area, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const items = errors.data?.items ?? [];
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <PageHeading className="text-page-title font-bold font-display">Errors</PageHeading>
        <p className="text-body text-muted-foreground">Search, booking, payment and supplier errors, kept for 90 days.</p>
      </div>
      <Card className="rounded-xl shadow-card">
        <CardContent className="flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect id="errors-date" label="Date" value={date} options={[...DATE_FILTERS]} onChange={value => update("date", value)} />
            <FilterSelect id="errors-area" label="Area" value={area ?? "all"} onChange={value => update("area", value)}
              options={[{ value: "all", label: "All" }, ...AREAS.map(value => ({ value, label: AREA_LABEL[value] }))]} />
          </div>
          {errors.isPending && <LoadingCards count={4} label="Loading errors" itemClassName="h-12" />}
          {errors.error && <Notice tone="critical">{errors.error.message}</Notice>}
          {errors.data && items.length === 0 && (
            <EmptyState title={date !== "all" || area ? "No errors match these filters." : "No errors recorded."}>
              {date !== "all" || area ? "Try All dates or All areas." : "Errors appear here as soon as one happens."}
            </EmptyState>
          )}
          {items.length > 0 && (
            <>
              <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Errors">
                {items.map(item => <ErrorRow key={item.id} item={item} />)}
              </ul>
              <Pagination page={page} pages={Math.max(1, Math.ceil((errors.data?.total ?? 0) / PAGE_SIZE))} onPage={next => update("page", String(next))} label="Error pages" />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ErrorRow({ item }: { item: ErrorEvent }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="space-y-2 p-3 text-body">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-40 shrink-0 tabular-nums text-muted-foreground">{formatDateTime(item.at)}</span>
        <Tag>{AREA_LABEL[item.area]}</Tag>
        <span className="min-w-0 flex-1 basis-60 break-words text-foreground">{item.message}</span>
        {item.booking_reference && <Link to={`/admin/bookings/${encodeURIComponent(item.booking_reference)}`} className="font-medium text-primary underline-offset-2 hover:underline">{item.booking_reference}</Link>}
        {item.detail && <Button variant="outline" size="control-sm" aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? "Hide details" : "View details"}</Button>}
      </div>
      {open && <pre className="whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-helper text-foreground">{item.detail}</pre>}
    </li>
  );
}
