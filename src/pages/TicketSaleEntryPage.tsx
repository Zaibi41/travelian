import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ListChecks, Pencil, Ticket } from "lucide-react";
import { toast } from "sonner";
import { MoreActions } from "@/components/admin/MoreActions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { EmptyState, LoadingCards, Notice, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { StatusBadge, Tag } from "@/components/ui/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TABLE } from "@/components/ui/classes";
import { FinanceForbidden, FinancePageHeader, isForbidden, moneyOrDash } from "@/components/admin/finance/FinanceShared";
import { SaleForm } from "@/components/admin/ticket-sales/SaleForm";
import { pktLocal } from "@/components/admin/ticket-sales/sale-draft";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { formatDateAndTime } from "@/lib/format-date";
import {
  CHANNEL_LABEL, NO_PLATFORM, NO_PLATFORM_LABEL, SOURCE_TYPE_LABEL, TICKET_STATUS_LABEL, confirmTicketSale, fetchSaleOptions,
  fetchTicketPdfLink, fetchTicketSales, fetchTicketWhatsApp, recordFinalPnr, rejectTicketSale,
  roleName, uploadTicketPdf, voidTicketSale, type TicketSale,
} from "@/lib/finance/ops-api";
import { cn } from "@/lib/utils";
import type { TicketPrefill } from "@/lib/pnr-converter";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimeField } from "@/components/ui/date-time-field";

// Finance > Ticket Sale Entry: a ticket sold outside the booking flow (replaces the Excel sheet). The gateway works out the
// totals and profit and what saving will do ("This entry will also"), checks the negative-balance block (D52), and decides
// who saves it confirmed (Finance, D55) and who submits it for Finance to confirm. Editing and voiding a saved entry is
// Super Admin only: the gateway refuses anyone else and says (can_edit) whether to show the buttons. An edit to a confirmed
// entry's money reverses it and saves a corrected entry; the gateway decides that and works out what it will do.
// Issue 583: two top tabs, New sale (the tabbed form, components/admin/ticket-sales) and All sales (the list and filters).
const SALES_KEY = ["finance", "ticket-sales"];
/** Links to an entry or to a filtered list open All sales. */
const LIST_PARAMS = ["entry", "state", "platform", "issued_from", "issued_to"];
const VIEW_TAB = "min-h-11 rounded-md border border-border bg-card px-4 text-body data-[state=active]:border-primary data-[state=active]:bg-primary/10 data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-none";

export default function TicketSaleEntryPage() {
  const options = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }) });
  // The entry details page's Edit button brings the entry to change (issue 472).
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const handedOver = (location.state as { edit?: TicketSale } | null)?.edit ?? null;
  // A converted PNR (issue 475) brings the PNR, route, travel date and passenger names; the entry is checked and saved here.
  const [prefill] = useState(() => (location.state as { prefill?: TicketPrefill } | null)?.prefill ?? null);
  const [editing, setEditing] = useState<TicketSale | null>(handedOver);
  // Used once: a reload or Back must not reopen the edit with the entry as it was.
  useEffect(() => { if (handedOver || (location.state as { prefill?: unknown } | null)?.prefill) navigate(location.pathname + location.search, { replace: true, state: null }); }, [handedOver, location.state, location.pathname, location.search, navigate]);
  if (isForbidden(options.error)) return <div className="min-w-0 space-y-6"><FinancePageHeader title="Ticket Sale Entry" description="Record a ticket sold outside the booking flow." /><FinanceForbidden /></div>;
  const finance = options.data?.is_finance ?? false;
  const asked = params.get("view");
  const view = asked === "all" || (!asked && LIST_PARAMS.some(key => params.has(key))) ? "all" : "new";
  const setView = (next: string) => setParams(current => { const to = new URLSearchParams(current); to.set("view", next); return to; }, { replace: true });
  return (
    <div className="min-w-0 space-y-6 animate-fade-in">
      <FinancePageHeader title="Ticket Sale Entry"
        description={finance ? "Record a ticket sold outside the booking flow. Saving it updates the supplier balance, the account and Customer Dues at once."
          : "Record a ticket sold outside the booking flow. It goes to Finance to confirm; nothing changes until they do."} />
      <Tabs value={view} onValueChange={setView}>
        <TabsList aria-label="Sales" className="h-auto gap-2 bg-transparent p-0">
          <TabsTrigger value="new" className={VIEW_TAB}>New sale</TabsTrigger>
          <TabsTrigger value="all" className={VIEW_TAB}>All sales</TabsTrigger>
        </TabsList>
        {/* Both stay mounted: what is typed in a new sale survives a look at All sales. */}
        <TabsContent value="new" forceMount hidden={view !== "new"} className="mt-4">
          {options.isPending && <LoadingCards count={2} label="Loading the form" itemClassName="h-64" />}
          {options.error && <Notice tone="critical">{options.error.message}</Notice>}
          {options.data && <SaleForm key={editing?.id ?? "new"} options={options.data} editing={editing} prefill={prefill} active={view === "new"} onDone={() => setEditing(null)} />}
        </TabsContent>
        <TabsContent value="all" forceMount hidden={view !== "all"} className="mt-4">
          {options.data && <SalesList onEdit={sale => { setEditing(sale); setView("new"); }} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** "13 Dec 2026, 14:30" in Pakistan time, wherever the browser is. */
const pktDateTime = (iso: string) => formatDateAndTime(iso, "Asia/Karachi");

/** issue 317: Booked on and Issued on (or, on hold, the ticketing deadline: red once it has passed). Pakistan time. */
function SaleDates({ sale }: { sale: TicketSale }) {
  const passed = sale.ticket_status === "on_hold" && !!sale.ticketing_deadline && new Date(sale.ticketing_deadline) <= new Date();
  return (
    <>
      <span className="block"><span className="text-muted-foreground">Booked </span>{sale.booked_at ? pktDateTime(sale.booked_at) : "—"}</span>
      {sale.issued_at && <span className="block"><span className="text-muted-foreground">Issued </span>{pktDateTime(sale.issued_at)}</span>}
      {sale.ticket_status === "on_hold" && sale.ticketing_deadline && (
        <span className={cn("block", passed && "font-semibold text-status-critical-text")}>
          <span className={passed ? undefined : "text-muted-foreground"}>{passed ? "Deadline passed " : "Deadline "}</span>{pktDateTime(sale.ticketing_deadline)}
        </span>
      )}
    </>
  );
}

const STATE_BADGE: Record<Exclude<TicketSale["state"], "reversed" | "deleted">, { label: string; severity: "fine" | "action" | "critical" }> = {
  confirmed: { label: "Confirmed", severity: "fine" }, pending: { label: "Waiting for Finance", severity: "action" }, rejected: { label: "Rejected", severity: "critical" },
};

function SaleState({ sale }: { sale: TicketSale }) {
  if (sale.state === "reversed" || sale.state === "deleted") {
    return (
      <>
        <Tag>{sale.state === "reversed" ? "Reversed" : "Voided"}</Tag>
        {sale.corrected_by_number != null && <span className="mt-0.5 block text-label text-muted-foreground">Replaced by #{sale.corrected_by_number}</span>}
        {sale.correction_reason && <span className="mt-0.5 block max-w-[12rem] truncate text-label text-muted-foreground" title={sale.correction_reason}>{sale.correction_reason}</span>}
      </>
    );
  }
  return (
    <>
      <StatusBadge severity={STATE_BADGE[sale.state].severity}>{STATE_BADGE[sale.state].label}</StatusBadge>
      {sale.corrects_number != null && <span className="mt-0.5 block text-label text-muted-foreground">Corrects #{sale.corrects_number}</span>}
      {sale.rejected_reason && <span className="mt-0.5 block max-w-[12rem] truncate text-label text-muted-foreground" title={sale.rejected_reason}>{sale.rejected_reason}</span>}
    </>
  );
}

function SalesList({ onEdit }: { onEdit: (sale: TicketSale) => void }) {
  const [params, setParams] = useSearchParams();
  const filter = (["pending", "confirmed", "rejected", "voided"] as const).find(value => value === params.get("state")) ?? "all";
  const platform = params.get("platform") || "all";
  const issuedFrom = params.get("issued_from") ?? "";
  const issuedTo = params.get("issued_to") ?? "";
  const highlighted = Number(params.get("entry")) || null;
  const suppliers = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }) }).data?.suppliers ?? [];
  const sales = useQuery({
    queryKey: [...SALES_KEY, filter, platform, issuedFrom, issuedTo],
    queryFn: ({ signal }) => fetchTicketSales(filter === "all" ? undefined : filter, platform === "all" ? undefined : platform,
      { from: issuedFrom || undefined, to: issuedTo || undefined }, { signal }),
  });
  const [rejecting, setRejecting] = useState<TicketSale | null>(null);
  const [voiding, setVoiding] = useState<TicketSale | null>(null);
  const [recording, setRecording] = useState<TicketSale | null>(null);
  const canEdit = sales.data?.can_edit ?? false;
  const queryClient = useQueryClient();
  const confirm = useMutation({
    mutationFn: (sale: TicketSale) => confirmTicketSale(sale.id),
    onSuccess: sale => { toast.success(`Ticket Sale Entry #${sale.number} confirmed.`); void queryClient.invalidateQueries({ queryKey: ["finance"] }); },
    onError: error => toast.error(error.message),
  });
  const items = sales.data?.items ?? [];
  const setParam = (key: string) => (value: string) => setParams(current => { const next = new URLSearchParams(current); if (!value || value === "all") next.delete(key); else next.set(key, value); next.delete("entry"); return next; }, { replace: true });
  return (
    <section aria-labelledby="sales-heading" className="space-y-3">
      <PanelHeader id="sales-heading" title={sales.data?.can_confirm ? "Ticket sales" : "Your entries"}
        action={
          <div className="flex flex-wrap items-end gap-3">
            <LabeledSelect id="sales-platform" label="Purchased from" value={platform} onChange={setParam("platform")} triggerClassName="h-control w-60 max-w-full"
              options={[{ value: "all", label: "All" }, { value: NO_PLATFORM, label: NO_PLATFORM_LABEL }, ...suppliers.map(supplier => ({ value: supplier.id, label: supplier.name }))]} />
            <FieldShell id="sales-issued-from" label="Issued from">
              <DatePickerField id="sales-issued-from" appearance="admin" className="w-40" value={issuedFrom} max={issuedTo || undefined} onChange={value => setParam("issued_from")(value ?? "")} />
            </FieldShell>
            <FieldShell id="sales-issued-to" label="Issued to">
              <DatePickerField id="sales-issued-to" appearance="admin" className="w-40" value={issuedTo} min={issuedFrom || undefined} onChange={value => setParam("issued_to")(value ?? "")} />
            </FieldShell>
            <LabeledSelect id="sales-state" label="Show" value={filter} onChange={setParam("state")} triggerClassName="h-control w-44"
              options={[{ value: "all", label: "All" }, { value: "pending", label: "Waiting for Finance" }, { value: "confirmed", label: "Confirmed" }, { value: "rejected", label: "Rejected" }, { value: "voided", label: "Voided" }]} />
          </div>} />
      {sales.isPending && <LoadingCards count={3} label="Loading ticket sales" itemClassName="h-12" />}
      {sales.error && <Notice tone="critical">{sales.error.message}</Notice>}
      {sales.data && items.length === 0 && <EmptyState title="No ticket sales here yet." />}
      {items.length > 0 && (
        <div className={cn(TABLE.wrap, "relative")}>
          <table className={cn(TABLE.table, "stack-rows-lg lg:min-w-[72rem]")}>
            <thead>
              <tr className={TABLE.headRow}>
                {["#", "Customer", "Channel", "Route / PNR", "Purchased from", "Cost", "Sale", "Received", "Profit", "Status", "Booked / Issued (PKT)", "Entry created", ""].map(column => (
                  <th key={column || "actions"} scope="col" className={cn(TABLE.th, ["Cost", "Sale", "Received", "Profit"].includes(column) && "text-right", column === "Route / PNR" && "sticky left-0 z-10 bg-muted")}>{column || <span className="sr-only">Actions</span>}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map(sale => (
                <tr key={sale.id} className={cn(TABLE.row, highlighted === sale.number && "bg-accent/60", sale.state === "reversed" && "text-muted-foreground")} aria-current={highlighted === sale.number ? "true" : undefined}>
                  <td data-label="#" className={cn(TABLE.td, "tabular-nums")}>{sale.number}</td>
                  <td data-label="Customer" className={cn(TABLE.td, "max-w-[12rem]")}>
                    <span className="block truncate" title={sale.passenger_name}>{sale.passenger_name}</span>
                    {(sale.passengers?.length ?? 0) > 1 && <span className="block text-label text-muted-foreground">{sale.passengers!.length} passengers</span>}
                  </td>
                  <td data-label="Channel" className={cn(TABLE.td, "max-w-[10rem] truncate")} title={sale.agency_name ?? undefined}>{sale.agency_name ?? CHANNEL_LABEL[sale.channel]}</td>
                  <td data-label="Route / PNR" className={cn(TABLE.td, "sticky left-0 z-10 max-w-[9rem] sm:max-w-[14rem]", highlighted === sale.number ? "bg-accent" : "bg-card")}>
                    {/* Phones: the PNR on its own line, so the narrow pinned column never cuts it off (issue 472). */}
                    <span className="flex flex-col sm:block sm:truncate" title={[sale.route, sale.final_pnr ?? sale.pnr].filter(Boolean).join(" · ") || undefined}>
                      {sale.route && <span className="truncate">{sale.route}</span>}
                      {sale.route && (sale.final_pnr ?? sale.pnr) && <span className="hidden sm:inline"> · </span>}
                      {(sale.final_pnr ?? sale.pnr) && <span className="truncate">{sale.final_pnr ?? sale.pnr}</span>}
                      {!sale.route && !(sale.final_pnr ?? sale.pnr) && "—"}
                    </span>
                    {sale.supplier_booking_ref && <span className="block truncate text-label text-muted-foreground" title={sale.supplier_booking_ref}>Supplier ref {sale.supplier_booking_ref}</span>}
                    {(sale.flight_number || sale.departure_at) && (
                      <span className="block truncate text-label text-muted-foreground">
                        {[sale.flight_number, sale.departure_at && formatDateTime(sale.departure_at)].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </td>
                  <td data-label="Purchased from" className={cn(TABLE.td, "max-w-[12rem]")}>
                    {(() => { const name = sale.supplier_name ?? (sale.supplier_id ? "—" : NO_PLATFORM_LABEL); return <span className="block truncate" title={name}>{name}</span>; })()}
                    {sale.supplier_type && <span className="block text-label text-muted-foreground">{SOURCE_TYPE_LABEL[sale.supplier_type]}</span>}
                    <span className="flex flex-wrap gap-1">
                      {sale.ticket_status !== "issued" && <Tag>{TICKET_STATUS_LABEL[sale.ticket_status]}</Tag>}
                      {sale.supplier_payment === "unpaid" && <Tag>Not paid yet</Tag>}
                    </span>
                  </td>
                  <td data-label="Cost" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(sale.cost)}</td>
                  <td data-label="Sale" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(sale.sale)}</td>
                  <td data-label="Received" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(sale.received)}</td>
                  <td data-label="Profit" className={cn(TABLE.td, "whitespace-nowrap text-right font-semibold tabular-nums", sale.profit.amount_minor < 0 && "text-status-critical-text")}>{moneyOrDash(sale.profit)}</td>
                  <td data-label="Status" className={TABLE.td}><SaleState sale={sale} /></td>
                  <td data-label="Booked / Issued (PKT)" className={cn(TABLE.td, "whitespace-nowrap text-label")}><SaleDates sale={sale} /></td>
                  <td data-label="Entry created" className={cn(TABLE.td, "whitespace-nowrap text-label text-muted-foreground")}>{formatDateTime(sale.submitted_at)}<br />{roleName(sale.submitted_by_role)}</td>
                  <td className={cn(TABLE.td, "whitespace-nowrap text-right")}>
                    <SaleActions sale={sale} canConfirm={!!sales.data?.can_confirm} canEdit={canEdit} confirming={confirm.isPending}
                      onConfirm={() => confirm.mutate(sale)} onReject={() => setRejecting(sale)} onRecord={() => setRecording(sale)}
                      onEdit={() => onEdit(sale)} onVoid={() => setVoiding(sale)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!sales.data?.can_confirm && sales.data && <p className="flex items-center gap-1.5 text-label text-muted-foreground"><ListChecks className="h-4 w-4" aria-hidden="true" /> Only the entries you submitted are shown.</p>}
      {rejecting && <RejectDialog sale={rejecting} onClose={() => setRejecting(null)} />}
      {voiding && <VoidDialog sale={voiding} onClose={() => setVoiding(null)} />}
      {recording && <FinalPnrDialog sale={recording} onClose={() => setRecording(null)} />}
    </section>
  );
}

function RejectDialog({ sale, onClose }: { sale: TicketSale; onClose: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const save = useMutation({
    mutationFn: () => rejectTicketSale(sale.id, reason.trim()),
    onSuccess: () => { toast.success(`Ticket Sale Entry #${sale.number} rejected.`); void queryClient.invalidateQueries({ queryKey: ["finance"] }); onClose(); },
  });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reject Ticket Sale Entry #{sale.number}?</DialogTitle>
          <DialogDescription>Nothing was deducted or recorded for it. The person who submitted it sees the reason.</DialogDescription>
        </DialogHeader>
        <form id={id} onSubmit={event => { event.preventDefault(); setTouched(true); if (reason.trim()) save.mutate(); }}>
          <FieldShell id={`${id}-reason`} label="Reason" error={touched && !reason.trim() ? "Say why it's rejected." : undefined}>
            <Input id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
          </FieldShell>
          {save.error && <Notice tone="critical" className="mt-3">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="destructive" disabled={save.isPending}>{save.isPending ? "Rejecting…" : "Reject entry"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VoidDialog({ sale, onClose }: { sale: Pick<TicketSale, "id" | "number">; onClose: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const save = useMutation({
    mutationFn: () => voidTicketSale(sale.id, reason.trim()),
    onSuccess: () => { toast.success(`Ticket Sale Entry #${sale.number} voided.`); void queryClient.invalidateQueries({ queryKey: ["finance"] }); onClose(); },
  });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void Ticket Sale Entry #{sale.number}?</DialogTitle>
          <DialogDescription>
            It comes out of every balance: the supplier balance, the payment account, Customer Dues and profit.
            It stays under Voided, and the audit log keeps the reason.
          </DialogDescription>
        </DialogHeader>
        <form id={id} onSubmit={event => { event.preventDefault(); setTouched(true); if (reason.trim()) save.mutate(); }}>
          <FieldShell id={`${id}-reason`} label="Reason" error={touched && !reason.trim() ? "Say why it's voided." : undefined}>
            <Input id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
          </FieldShell>
          {save.error && <Notice tone="critical" className="mt-3">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="destructive" disabled={save.isPending}>{save.isPending ? "Voiding…" : "Void entry"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Now as "YYYY-MM-DDTHH:mm" in Pakistan time: the latest "Ticket issued on" the field accepts. */
const nowPkt = () => pktLocal(new Date().toISOString());
/** A datetime field's value as the gateway reads it (no zone: Pakistan time). */
const pktValue = (local: string) => (local ? `${local}:00` : null);

/** Opens a new tab at once (so the browser doesn't block it as a pop-up), then sends it to the gateway's link. */
async function openInNewTab(link: () => Promise<string>) {
  const tab = window.open("", "_blank");
  try {
    const url = await link();
    if (tab) {
      tab.opener = null;
      tab.location.replace(url);
    } else {
      window.location.assign(url);
    }
  } catch (error) {
    tab?.close();
    toast.error(error instanceof Error ? error.message : "It couldn't be opened right now. Try again in a moment.");
  }
}

/** One entry's actions: the next step stays as a button, everything else is under "⋯". */
function SaleActions({ sale, canConfirm, canEdit, confirming, onConfirm, onReject, onRecord, onEdit, onVoid }: {
  sale: TicketSale; canConfirm: boolean; canEdit: boolean; confirming: boolean;
  onConfirm: () => void; onReject: () => void; onRecord: () => void; onEdit: () => void; onVoid: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const openLink = async (link: () => Promise<string>) => { setBusy(true); await openInNewTab(link); setBusy(false); };
  const live = sale.state === "confirmed" || sale.state === "pending";
  const confirmable = canConfirm && sale.state === "pending";
  const pnr = live && (sale.supplier_type === "group_supplier" || sale.ticket_status === "awaiting_final_pnr");
  const editable = canEdit && live;
  const main = confirmable ? "confirm" : pnr && sale.ticket_status === "awaiting_final_pnr" ? "pnr" : editable ? "edit" : null;
  return (
    <span className="flex justify-end gap-1">
      {main === "confirm" && <Button size="control-sm" variant="primary" onClick={onConfirm} disabled={confirming}><CheckCircle2 aria-hidden="true" /> Confirm</Button>}
      {main === "pnr" && (
        <Button size="control-sm" variant="primary" onClick={onRecord} aria-label={`${sale.final_pnr ? "Update" : "Record"} final PNR for entry #${sale.number}`}><Ticket aria-hidden="true" /> Final PNR</Button>
      )}
      {main === "edit" && <Button size="control-sm" variant="outline" onClick={onEdit} aria-label={`Edit entry #${sale.number}`}><Pencil aria-hidden="true" /> Edit</Button>}
      <MoreActions name={`entry #${sale.number}`} actions={[
        confirmable && { label: "Reject", onSelect: onReject },
        pnr && main !== "pnr" && { label: `${sale.final_pnr ? "Update" : "Record"} final PNR`, onSelect: onRecord },
        sale.final_pnr && live && { label: "Send on WhatsApp", disabled: busy, onSelect: () => void openLink(async () => (await fetchTicketWhatsApp(sale.id)).url) },
        sale.has_ticket_pdf && { label: "Open ticket PDF", disabled: busy, onSelect: () => void openLink(async () => (await fetchTicketPdfLink(sale.id)).url) },
        editable && main !== "edit" && { label: "Edit", onSelect: onEdit },
        canEdit && sale.state !== "reversed" && sale.state !== "deleted" && { label: "Void", destructive: true, onSelect: onVoid },
      ]} />
    </span>
  );
}

function FinalPnrDialog({ sale, onClose }: { sale: TicketSale; onClose: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const passengers = sale.passengers ?? [];
  const [finalPnr, setFinalPnr] = useState(sale.final_pnr ?? "");
  // issue 317: recording the final PNR issues the ticket, so it needs Issued on (Pakistan time).
  const becomesIssued = sale.ticket_status === "awaiting_final_pnr";
  const [issuedAt, setIssuedAt] = useState(sale.issued_at ? pktLocal(sale.issued_at) : "");
  const [tickets, setTickets] = useState<Record<number, string>>(() => Object.fromEntries(passengers.map(p => [p.position, p.ticket_number ?? ""])));
  const [file, setFile] = useState<File | null>(null);
  const [touched, setTouched] = useState(false);
  const problem = !/^[A-Za-z0-9]{5,20}$/.test(finalPnr.trim()) ? "Enter the final PNR (5 to 20 letters and numbers)." : null;
  const issuedProblem = becomesIssued && !issuedAt ? "Enter when the ticket was issued." : null;
  const save = useMutation({
    mutationFn: async () => {
      const key = file ? await uploadTicketPdf(file) : null;
      return recordFinalPnr(sale.id, {
        final_pnr: finalPnr.trim().toUpperCase(), ticket_pdf_key: key, issued_at: pktValue(issuedAt),
        tickets: passengers.map(p => ({ position: p.position, ticket_number: tickets[p.position]?.trim() || null })),
      });
    },
    onSuccess: saved => {
      toast.success(`Final PNR ${saved.final_pnr} saved on entry #${saved.number}.`);
      void queryClient.invalidateQueries({ queryKey: ["finance"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Final PNR for entry #{sale.number}</DialogTitle>
          <DialogDescription>
            From the supplier, usually about a day before departure. Saving it marks the ticket Issued; no money moves.
            Then send it to the passenger on WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <form id={id} className="flex min-h-0 flex-col gap-3 overflow-y-auto" onSubmit={event => { event.preventDefault(); setTouched(true); if (!problem && !issuedProblem) save.mutate(); }}>
          <FieldShell id={`${id}-pnr`} label="Final PNR" error={touched && problem ? problem : undefined}>
            <Input id={`${id}-pnr`} value={finalPnr} maxLength={20} onChange={event => setFinalPnr(event.target.value)} />
          </FieldShell>
          {(becomesIssued || sale.issued_at) && (
            <FieldShell id={`${id}-issued`} label="Ticket issued on (PKT)" error={touched && issuedProblem ? issuedProblem : undefined}>
              <DateTimeField id={`${id}-issued`} timeLabel="Ticket issued time" value={issuedAt} min={sale.booked_at ? pktLocal(sale.booked_at) : undefined} max={nowPkt()}
                onChange={setIssuedAt} />
            </FieldShell>
          )}
          {passengers.map(p => (
            <FieldShell key={p.position} id={`${id}-t${p.position}`} label={<span className="block truncate" title={p.name}>Ticket number: {p.name}</span>}>
              <Input id={`${id}-t${p.position}`} value={tickets[p.position] ?? ""} maxLength={30} onChange={event => setTickets(current => ({ ...current, [p.position]: event.target.value }))} />
            </FieldShell>
          ))}
          <FieldShell id={`${id}-pdf`} label={sale.has_ticket_pdf ? "Replace the ticket PDF (optional)" : "Ticket PDF (optional)"}>
            <Input id={`${id}-pdf`} type="file" accept="application/pdf" onChange={event => setFile(event.target.files?.[0] ?? null)} />
          </FieldShell>
          {save.error && <Notice tone="critical">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="primary" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save final PNR"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
