import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, Plus, Search, Share2 } from "lucide-react";
import { toast } from "sonner";
import { MoreActions } from "@/components/admin/MoreActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Skeleton } from "@/components/ui/skeleton";
import { SimplePagination as Pagination } from "@/components/ui/simple-pagination";
import { DashboardErrorNotice } from "@/components/admin/dashboard/DashboardStates";
import { SEARCH_FIELD } from "@/components/admin/ui/search-form";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { bookingDetailPath } from "@/lib/admin-bookings/tabs";
import {
  COPY_NOTE, copyQuotationImage, copyQuotationMessage, downloadQuotationImage, downloadQuotationPdf, listQuotations, MESSAGE_COPIED, MESSAGE_COPY_FAILED, prepareImageShare, quotationImages, QUOTATION_FILTER_LABEL, QUOTATION_FILTERS, QUOTATIONS_PAGE_SIZE,
  quotationError, sendQuotation, SHARE_NOTE, shareImageOnWhatsApp, type PreparedShare, type Quotation, type QuotationFilter,
} from "@/lib/quotations";
import { QuotationStatus } from "./QuotationStatus";
import { AcceptDialog, ReviseDialog } from "./QuotationDialogs";
import { AcceptManualDialog, QuoteTermsDialog, ReceivedDialog } from "./ManualDialogs";
import { ManualQuoteDialog } from "./ManualQuoteDialog";
import { useRole } from "@/contexts/RoleContext";
import { Tag } from "@/components/ui/status-badge";
import { formatDate } from "@/lib/format-date";

const ANY = "all";
const TH = "h-table-header px-2.5 font-semibold text-foreground";
const TD = "px-2.5 py-2 align-top";

/** The booking made from an accepted quotation (the gateway sends its reference once it is recorded). */
function BookingLink({ quotation }: { quotation: Quotation }) {
  if (!quotation.booking_id) return null;
  return <Link to={bookingDetailPath(quotation.booking_id)} className="block truncate text-label font-medium text-teal hover:underline" title={`Booking ${quotation.booking_id}`}>Booking {quotation.booking_id}</Link>;
}

const routeOf = (quotation: Quotation) => quotation.package?.name ?? `${quotation.trip.origin} → ${quotation.trip.destination}`;
const tripLine = (quotation: Quotation) => [quotation.trip.departure_date, quotation.trip.return_date].filter(Boolean).map(date => formatDate(date)).join(" – ");

const SOURCE_LABEL = { search: "Search", group: "Group", manual: "Manual" } as const;

/** Where the quote came from, and what it is for. */
function Badges({ quotation }: { quotation: Quotation }) {
  const source = quotation.source ?? (quotation.product === "group" ? "group" : "search");
  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      <Tag tone="neutral">{SOURCE_LABEL[source]}</Tag>
      <Tag tone="neutral">{quotation.product === "umrah" ? "Umrah" : "Flight"}</Tag>
    </span>
  );
}

/** The Quotations menu page: the quotations this role may see (an agency its own; back office all), newest first. */
export function QuotationsList() {
  const [params, setParams] = useSearchParams();
  const status = QUOTATION_FILTERS.find(value => value === params.get("status"));
  const q = params.get("q")?.trim() || undefined;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const change = (patch: { status?: QuotationFilter | null; q?: string | null; page?: number }) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries({ status: patch.status, q: patch.q })) {
      if (value === undefined) continue;
      if (value) next.set(key, value); else next.delete(key);
    }
    if (patch.page && patch.page > 1) next.set("page", String(patch.page)); else next.delete("page");
    setParams(next, { replace: true });
  };

  const [search, setSearch] = useState(q ?? "");
  useEffect(() => setSearch(q ?? ""), [q]);
  const query = useQuery({
    queryKey: ["quotations", { status, q, page }],
    queryFn: ({ signal }) => listQuotations({ status, q, page }, signal),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
  });
  const data = query.data;
  const isMobile = useIsMobile();
  const [revising, setRevising] = useState<Quotation | null>(null);
  const [accepting, setAccepting] = useState<Quotation | null>(null);
  const [receiving, setReceiving] = useState<Quotation | null>(null);
  const [creating, setCreating] = useState(false);
  const [terms, setTerms] = useState(false);
  const { currentRole } = useRole();
  // The gateway decides; this only hides a button that would be refused.
  const setsTerms = ["agency_owner", "super_admin", "admin"].includes(currentRole);

  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <h1 className="mr-auto font-display text-page-title font-bold text-foreground">Quotations</h1>
        {setsTerms && <Button type="button" size="control" variant="outline" onClick={() => setTerms(true)}>Quote terms</Button>}
        <Button type="button" size="control" variant="primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden="true" />New quote</Button>
      </div>
      {/* Issue 467: on phones each label sits beside its 44px field, so the list starts on the first screen. */}
      <section aria-label="Filters" className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] max-md:gap-2 max-md:[&>*]:flex-row max-md:[&>*]:items-center max-md:[&>*]:gap-2 max-md:[&_label]:w-12 max-md:[&_label]:shrink-0">
        <form role="search" className="flex min-w-0 flex-col gap-1" onSubmit={event => { event.preventDefault(); change({ q: search.trim() || null, page: 1 }); }}>
          <label htmlFor="quotations-search" className="text-label font-medium text-muted-foreground">Search</label>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="quotations-search" value={search} maxLength={80} placeholder="Customer or agency name" className={cn(SEARCH_FIELD, "pl-9 max-md:h-11")}
              onChange={event => setSearch(event.target.value)} onBlur={() => (search.trim() || undefined) !== q && change({ q: search.trim() || null, page: 1 })} />
          </div>
        </form>
        <LabeledSelect triggerClassName={cn(SEARCH_FIELD, "max-md:h-11")} id="quotations-filter-status" label="Status" value={status ?? ANY}
          options={[{ value: ANY, label: "All" }, ...QUOTATION_FILTERS.map(value => ({ value, label: QUOTATION_FILTER_LABEL[value] }))]}
          onChange={value => change({ status: value === ANY ? null : (value as QuotationFilter), page: 1 })} />
      </section>

      {query.error && !data ? (
        <DashboardErrorNotice message={quotationError(query.error, "Quotations couldn't be loaded. They will load when the service responds.")} />
      ) : !data ? (
        <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card px-card py-3.5 shadow-card" aria-busy="true" aria-label="Loading quotations">
          {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-table-row rounded-sm" />)}
        </div>
      ) : (
        <section aria-label="Quotations" className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
          {query.error && <DashboardErrorNotice message={quotationError(query.error)} />}
          {data.items.length === 0 ? (
            <p className="py-2 text-body text-muted-foreground">
              {q || status ? "No quotations match these filters." : "No quotations yet. Choose New quote, or open New Booking, search flights and choose Share quote on a fare."}
            </p>
          ) : isMobile ? (
            <ul className="flex flex-col gap-2.5">
              {data.items.map(quotation => (
                <li key={quotation.id} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3 text-table">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <span className="min-w-0"><span className="block truncate font-semibold text-foreground" title={routeOf(quotation)}>{routeOf(quotation)}</span>
                      <span className="block truncate text-label text-muted-foreground">{tripLine(quotation)}</span>
                      <Badges quotation={quotation} /></span>
                    <span className="shrink-0"><QuotationStatus quotation={quotation} /></span>
                  </div>
                  <BookingLink quotation={quotation} />
                  <span className="block truncate text-foreground" title={quotation.customer_name ?? undefined}>{quotation.customer_name ?? "—"}</span>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                    <div className="flex min-w-0 flex-col"><dt className="text-label text-muted-foreground">Total</dt><dd className="font-semibold tabular-nums text-foreground">{formatMoney(quotation.total)}</dd></div>
                    <div className="flex min-w-0 flex-col"><dt className="text-label text-muted-foreground">Valid until</dt><dd className="tabular-nums text-foreground">{formatDateTime(quotation.valid_until)}</dd></div>
                    <div className="col-span-2 flex min-w-0 flex-col"><dt className="text-label text-muted-foreground">Quoted by</dt><dd className="truncate text-foreground" title={quotation.quoted_by}>{quotation.quoted_by}</dd></div>
                  </dl>
                  <Actions quotation={quotation} onRevise={setRevising} onAccept={setAccepting} onReceived={setReceiving} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[56rem] border-collapse text-table">
                <thead>
                  <tr className="bg-muted text-left">
                    <th scope="col" className={TH}>Route</th>
                    <th scope="col" className={TH}>Customer</th>
                    <th scope="col" className={TH}>Quoted by</th>
                    <th scope="col" className={TH}>Total</th>
                    <th scope="col" className={TH}>Valid until</th>
                    <th scope="col" className={TH}>Status</th>
                    <th scope="col" className={cn(TH, "text-right")}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(quotation => (
                    <tr key={quotation.id} className="border-t border-border">
                      <td className={cn(TD, "max-w-[14rem]")}><span className="block truncate font-semibold text-foreground" title={routeOf(quotation)}>{routeOf(quotation)}</span>
                        <span className="block truncate text-label text-muted-foreground">{tripLine(quotation)}</span>
                        <Badges quotation={quotation} /></td>
                      <td className={cn(TD, "max-w-[12rem]")}><span className="block truncate" title={quotation.customer_name ?? undefined}>{quotation.customer_name ?? "—"}</span></td>
                      <td className={cn(TD, "max-w-[10rem]")}><span className="block truncate" title={quotation.quoted_by}>{quotation.quoted_by}</span></td>
                      <td className={cn(TD, "whitespace-nowrap font-semibold tabular-nums")}>{formatMoney(quotation.total)}</td>
                      <td className={cn(TD, "whitespace-nowrap tabular-nums")}>{formatDateTime(quotation.valid_until)}</td>
                      <td className={TD}><QuotationStatus quotation={quotation} /><BookingLink quotation={quotation} /></td>
                      <td className={cn(TD, "w-px whitespace-nowrap")}><Actions quotation={quotation} onRevise={setRevising} onAccept={setAccepting} onReceived={setReceiving} align="end" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={page} pages={Math.max(1, Math.ceil(data.total / QUOTATIONS_PAGE_SIZE))} onPage={next => change({ page: next })} label="Quotation pages" />
        </section>
      )}
      {revising && (revising.manual ? <ManualQuoteDialog editing={revising} onClose={() => setRevising(null)} />
        : <ReviseDialog quotation={revising} onClose={() => setRevising(null)} />)}
      {accepting && (accepting.source === "manual" ? <AcceptManualDialog quotation={accepting} onClose={() => setAccepting(null)} />
        : <AcceptDialog quotation={accepting} onClose={() => setAccepting(null)} />)}
      {receiving && <ReceivedDialog quotation={receiving} onClose={() => setReceiving(null)} />}
      {creating && <ManualQuoteDialog onClose={() => setCreating(false)} />}
      {terms && <QuoteTermsDialog onClose={() => setTerms(false)} />}
    </div>
  );
}

/** Share, Copy, Image and PDF for anyone who can see the quotation; Mark as sent, Revise and Accept only where the gateway says it can be changed. */
function Actions({ quotation, onRevise, onAccept, onReceived, align = "start" }: { quotation: Quotation; onRevise: (quotation: Quotation) => void; onAccept: (quotation: Quotation) => void; onReceived: (quotation: Quotation) => void; align?: "start" | "end" }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (name: string, job: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    try {
      await job();
      if (done) toast.success(done);
      if (name === "send") void queryClient.invalidateQueries({ queryKey: ["quotations"] });
    } catch (error) {
      toast.error(quotationError(error, "That didn't work. Try again."));
    } finally {
      setBusy(null);
    }
  };
  // The image made for Share, kept for a second tap; a revised quotation makes a new one.
  const prepared = useRef<{ revision: number; share: PreparedShare } | null>(null);
  const preparedShare = async () => {
    if (prepared.current?.revision !== quotation.revision) prepared.current = { revision: quotation.revision, share: await prepareImageShare(quotation.id) };
    return prepared.current.share;
  };
  const copyImage = async () => {
    const outcome = await copyQuotationImage(async () =>
      prepared.current?.revision === quotation.revision ? prepared.current.share.files : quotationImages(quotation.id));
    (outcome === "copied" ? toast.success : toast.info)(COPY_NOTE[outcome]);
  };
  const copyMessage = async () => {
    if (await copyQuotationMessage(async () => (await preparedShare()).text)) toast.success(MESSAGE_COPIED);
    else toast.error(MESSAGE_COPY_FAILED);
  };
  const share = async () => {
    const outcome = await shareImageOnWhatsApp(preparedShare);
    const note = SHARE_NOTE[outcome];
    if (note) toast.info(note);
  };
  const open = quotation.status === "draft" || quotation.status === "sent";
  // A group quotation is booked from Group Ticketing: the gateway refuses Accept for it, so it is not offered.
  const canAccept = quotation.can_change && open && quotation.product !== "group";
  return (
    <div className={cn("flex gap-1.5", align === "end" && "justify-end")}>
      {canAccept ? (
        <Button type="button" size="control-sm" variant="primary" disabled={busy !== null} aria-label={`Accept quotation ${routeOf(quotation)}`}
          onClick={() => onAccept(quotation)}><Check className="h-3.5 w-3.5" aria-hidden="true" />Accept</Button>
      ) : (
        <Button type="button" size="control-sm" variant="outline" disabled={busy !== null} aria-label={`Share quotation ${routeOf(quotation)} on WhatsApp`}
          onClick={() => void run("share", share)}><Share2 className="h-3.5 w-3.5" aria-hidden="true" />Share</Button>
      )}
      <MoreActions sheetOnPhone name={`quotation ${routeOf(quotation)}`} actions={[
        canAccept && { label: "Share on WhatsApp", disabled: busy !== null, onSelect: () => void run("share", share) },
        { label: "Copy image", disabled: busy !== null, onSelect: () => void run("copy", copyImage) },
        { label: "Copy message", disabled: busy !== null, onSelect: () => void run("message", copyMessage) },
        { label: "Download image", disabled: busy !== null, onSelect: () => void run("image", () => downloadQuotationImage(quotation.id)) },
        { label: "Download PDF", disabled: busy !== null, onSelect: () => void run("pdf", () => downloadQuotationPdf(quotation.id)) },
        quotation.can_change && quotation.status === "draft" && { label: "Mark as sent", disabled: busy !== null, onSelect: () => void run("send", () => sendQuotation(quotation.id), "Marked as sent.") },
        quotation.can_change && quotation.status !== "accepted" && { label: "Revise", disabled: busy !== null, onSelect: () => onRevise(quotation) },
        quotation.can_change && quotation.source === "manual" && { label: "Amount received", disabled: busy !== null, onSelect: () => onReceived(quotation) },
      ]} />
    </div>
  );
}
