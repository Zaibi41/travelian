import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, ListChecks, Pencil, Plus, Ticket, Trash2, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { MoreActions } from "@/components/admin/MoreActions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { EmptyState, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { StatusBadge, Tag } from "@/components/ui/status-badge";
import { TABLE } from "@/components/ui/classes";
import { PersonTypeahead } from "@/components/admin/people/PersonTypeahead";
import { PersonFormDialog } from "@/components/admin/people/PersonDialogs";
import { FinanceForbidden, FinancePageHeader, isForbidden, moneyOrDash } from "@/components/admin/finance/FinanceShared";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { formatDateAndTime } from "@/lib/format-date";
import { rupeesToPaisa } from "@/lib/admin-bookings/payments";
import {
  CHANNEL_LABEL, NO_PLATFORM, NO_PLATFORM_LABEL, SOURCE_TYPE_LABEL, SUPPLIER_PAYMENT_LABEL, TICKET_STATUS_LABEL, confirmTicketSale, correctTicketSale, fetchSaleOptions,
  fetchTicketPdfLink, fetchTicketSales, fetchTicketWhatsApp, previewTicketSale, previewTicketSaleCorrection, recordFinalPnr, rejectTicketSale,
  roleName, saveTicketSale, uploadTicketPdf, voidTicketSale, type SaleRequest, type SourceType, type TicketSale,
} from "@/lib/finance/ops-api";
import { fetchPerson } from "@/lib/saved-people/api";
import { fullName } from "@/lib/saved-people/states";
import { cn } from "@/lib/utils";
import type { TicketPrefill } from "@/lib/pnr-converter";
import { TripChoice, type Trip } from "@/components/admin/ticket-sales/TripChoice";

// Finance > Ticket Sale Entry: a ticket sold outside the booking flow (replaces the Excel sheet). The gateway works out the
// totals and profit and what saving will do ("This entry will also"), checks the negative-balance block (D52), and decides
// who saves it confirmed (Finance, D55) and who submits it for Finance to confirm. Editing and voiding a saved entry is
// Super Admin only: the gateway refuses anyone else and says (can_edit) whether to show the buttons. An edit to a confirmed
// entry's money reverses it and saves a corrected entry; the gateway decides that and works out what it will do.
// Purchased from (issue 298): the source type, then the supplier from the supplier list; then how the supplier was paid.
// Group tickets also need their flight and wait for the final PNR (shown on the Dashboard until it is recorded).
// Travelian — Direct (no platform) (issue 252): no supplier, nothing deducted; stored as no supplier, like older entries.
const NONE = "none";
const SALES_KEY = ["finance", "ticket-sales"];
type Source = SourceType | typeof NO_PLATFORM;
const SOURCES: Source[] = [NO_PLATFORM, "own_airline_id", "b2b_partner", "group_supplier"];
const sourceLabel = (source: Source) => (source === NO_PLATFORM ? NO_PLATFORM_LABEL : SOURCE_TYPE_LABEL[source]);
/** The Channel and "Purchased from" choices on phones (issue 467): equal cells, 44px or more, long labels wrap. */
const CHOICE = "max-sm:h-auto max-sm:min-h-11 max-sm:min-w-0 max-sm:whitespace-normal max-sm:break-words max-sm:px-2 max-sm:py-1 max-sm:text-center";
type Payment = NonNullable<SaleRequest["supplier_payment"]>;
type Status = TicketSale["ticket_status"];

type Amounts = NonNullable<SaleRequest["amounts"]>;
interface PassengerDraft { key: number; name: string; ticket: string; cost: string; sale: string }
interface Draft {
  channel: SaleRequest["channel"]; partner: string; customer: { id: string | null; name: string } | null; travelDate: string; route: string; pnr: string;
  sourceType: Source | null; supplier: string; payment: Payment; paidFrom: string; paidReference: string;
  airline: string; flightNumber: string; departure: string;
  trip: Trip; returnDate: string; returnFlight: string; returnDeparture: string;
  passengers: PassengerDraft[]; received: string; account: string; cashNote: string; status: Status; notes: string;
  /** issue 314: several passengers priced each (per_passenger) or as one Total for PNR (the gateway splits it). */
  amounts: Amounts; totalCost: string; totalSale: string;
  /** issue 317: "YYYY-MM-DDTHH:mm" in Pakistan time. */
  bookedAt: string; issuedAt: string; deadline: string; supplierRef: string;
}
let nextKey = 1;
const passenger = (over: Partial<PassengerDraft> = {}): PassengerDraft => ({ key: nextKey++, name: "", ticket: "", cost: "", sale: "", ...over });
const blank = (): Draft => ({
  channel: "direct", partner: NONE, customer: null, travelDate: "", route: "", pnr: "", sourceType: null, supplier: NONE, payment: "balance",
  paidFrom: NONE, paidReference: "", airline: "", flightNumber: "", departure: "", trip: "one_way", returnDate: "", returnFlight: "", returnDeparture: "", passengers: [passenger()], received: "", account: NONE, cashNote: "",
  // Most entries are tickets just issued: both times start as now (issue 472); the person changes them when not.
  status: "issued", notes: "", bookedAt: nowPkt(), issuedAt: nowPkt(), deadline: "", supplierRef: "", amounts: "per_passenger", totalCost: "", totalSale: "",
});

const rupees = (minor: number) => (minor ? String(minor / 100) : "");
/** The optional fields kept under "More details" (Route stays in view: supplier dues and group tracking show it). */
const hasMoreDetails = (draft: Draft) => !!(draft.travelDate || draft.supplierRef || draft.notes);

/** An instant → "YYYY-MM-DDTHH:mm" in Pakistan time (UTC+5, no daylight saving) for a datetime-local field. */
const pktLocal = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3_600_000).toISOString().slice(0, 16);

/** A saved entry as the form's starting point for an edit. */
function fromSale(sale: TicketSale): Draft {
  const people = sale.passengers?.length ? sale.passengers : [{ name: sale.passenger_name, ticket_number: null, cost: sale.cost, sale: sale.sale }];
  return {
    channel: sale.channel, partner: sale.agency_id ?? NONE, customer: { id: sale.customer_person_id ?? null, name: sale.passenger_name },
    travelDate: sale.travel_date ?? "", route: sale.route ?? "", pnr: sale.pnr ?? "", sourceType: sale.supplier_id ? sale.supplier_type ?? null : NO_PLATFORM, supplier: sale.supplier_id ?? NONE,
    payment: sale.supplier_payment ?? "balance", paidFrom: sale.supplier_paid_account_id ?? NONE, paidReference: sale.supplier_paid_reference ?? "",
    airline: sale.airline ?? "", flightNumber: sale.flight_number ?? "", departure: sale.departure_at ? pktLocal(sale.departure_at) : "",
    trip: sale.trip_type ?? "one_way", returnDate: sale.return_date ?? "", returnFlight: sale.return_flight_number ?? "",
    returnDeparture: sale.return_departure_at ? pktLocal(sale.return_departure_at) : "",
    passengers: people.map(p => passenger({ name: p.name, ticket: p.ticket_number ?? "", cost: rupees(p.cost.amount_minor), sale: rupees(p.sale.amount_minor) })),
    received: rupees(sale.received.amount_minor), account: sale.payment_account_id ?? NONE, cashNote: sale.cash_note ?? "", status: sale.ticket_status, notes: sale.notes ?? "",
    bookedAt: sale.booked_at ? pktLocal(sale.booked_at) : "", issuedAt: sale.issued_at ? pktLocal(sale.issued_at) : "",
    deadline: sale.ticketing_deadline ? pktLocal(sale.ticketing_deadline) : "", supplierRef: sale.supplier_booking_ref ?? "",
    amounts: sale.amounts === "total" && people.length > 1 ? "total" : "per_passenger",
    totalCost: rupees(sale.cost.amount_minor), totalSale: rupees(sale.sale.amount_minor),
  };
}

/** Now as "YYYY-MM-DDTHH:mm" in Pakistan time: the latest Booked on / Issued on a datetime field accepts. */
const nowPkt = () => pktLocal(new Date().toISOString());
/** A datetime field's value as the gateway reads it (no zone: Pakistan time). */
const pktValue = (local: string) => (local ? `${local}:00` : null);

/** Rupees typed → paisa; empty or zero → 0; not a rupee amount → null. */
const paisaOr0 = (text: string) => (!text.trim() || /^\s*0+(\.0{1,2})?\s*$/.test(text) ? 0 : rupeesToPaisa(text));

function fromPrefill({ pnr, route, travelDate, returnDate, passengers: names }: TicketPrefill): Draft {
  return { ...blank(), pnr, route: route.slice(0, 80), travelDate, trip: returnDate ? "return" : "one_way", returnDate, passengers: names.length ? names.slice(0, 30).map(name => passenger({ name })) : [passenger()] };
}

/** issue 314: the passengers whose cost or sale price is still empty, by name or position. */
function amountsMissing(draft: Draft): string | null {
  if (pnrTotal(draft)) return null;
  const several = draft.passengers.length > 1;
  const names = draft.passengers.flatMap((p, index) => (!p.cost.trim() || !p.sale.trim()
    ? [p.name.trim() || (several ? `Passenger ${index + 1}` : "the passenger")] : []));
  if (!names.length) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Enter the cost and sale price for ${list}.`;
}

/** Total for PNR applies with more than one passenger; one passenger is always priced on its own row. */
const pnrTotal = (draft: Draft) => draft.amounts === "total" && draft.passengers.length > 1;

function toRequest(draft: Draft): SaleRequest | null {
  const received = paisaOr0(draft.received);
  const total = pnrTotal(draft);
  const passengers = draft.passengers.map(p => ({ name: p.name.trim(), ticket_number: p.ticket.trim() || null,
    cost_minor: total ? 0 : paisaOr0(p.cost), sale_minor: total ? 0 : paisaOr0(p.sale) }));
  const totalCost = total ? paisaOr0(draft.totalCost) : 0;
  const totalSale = total ? paisaOr0(draft.totalSale) : 0;
  if (received === null || totalCost === null || totalSale === null || passengers.some(p => p.cost_minor === null || p.sale_minor === null)) return null;
  const group = draft.sourceType === "group_supplier";
  const supplier = draft.supplier === NONE ? null : draft.supplier;
  const payment: Payment = draft.sourceType === "own_airline_id" ? "balance" : draft.payment;
  return {
    channel: draft.channel, agency_id: draft.channel === "b2b" && draft.partner !== NONE ? draft.partner : null,
    customer_person_id: draft.customer?.id ?? null, passenger_name: draft.customer?.name ?? null, travel_date: group ? null : draft.travelDate || null,
    route: draft.route.trim() || null, pnr: draft.pnr.trim().toUpperCase() || null, supplier_id: supplier,
    supplier_payment: supplier ? payment : null, supplier_paid_account_id: payment === "bank_transfer" && draft.paidFrom !== NONE ? draft.paidFrom : null,
    supplier_paid_reference: payment === "bank_transfer" ? draft.paidReference.trim() || null : null,
    airline: group ? draft.airline.trim() || null : null, flight_number: group ? draft.flightNumber.trim().toUpperCase() || null : null,
    departure_at: group && draft.departure ? `${draft.departure}:00` : null,
    trip_type: draft.trip, return_date: draft.trip === "return" && !group ? draft.returnDate || null : null,
    return_flight_number: draft.trip === "return" && group ? draft.returnFlight.trim().toUpperCase() || null : null,
    return_departure_at: draft.trip === "return" && group && draft.returnDeparture ? `${draft.returnDeparture}:00` : null,
    // Per passenger: the gateway totals the passengers' amounts. Total for PNR: these are the totals and the gateway splits them.
    amounts: total ? "total" : "per_passenger", cost_minor: totalCost, sale_minor: totalSale, passengers: passengers as NonNullable<SaleRequest["passengers"]>,
    received_minor: received, payment_account_id: draft.account === NONE ? null : draft.account,
    cash_note: draft.cashNote.trim() || null, ticket_status: draft.status, notes: draft.notes.trim() || null,
    booked_at: pktValue(draft.bookedAt), issued_at: draft.status === "issued" ? pktValue(draft.issuedAt) : null,
    ticketing_deadline: draft.status === "on_hold" ? pktValue(draft.deadline) : null, supplier_booking_ref: draft.supplierRef.trim() || null,
  };
}

/** The request 300 ms after typing stops (the preview follows it). */
function useSettled<T>(value: T, delay = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setSettled(value), delay); return () => window.clearTimeout(timer); }, [value, delay]);
  return settled;
}

export default function TicketSaleEntryPage() {
  const options = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }) });
  // The entry details page's Edit button brings the entry to change (issue 472).
  const location = useLocation();
  const navigate = useNavigate();
  const handedOver = (location.state as { edit?: TicketSale } | null)?.edit ?? null;
  // A converted PNR (issue 475) brings the PNR, route, travel date and passenger names; the entry is checked and saved here.
  const [prefill] = useState(() => (location.state as { prefill?: TicketPrefill } | null)?.prefill ?? null);
  const [editing, setEditing] = useState<TicketSale | null>(handedOver);
  // Used once: a reload or Back must not reopen the edit with the entry as it was.
  useEffect(() => { if (handedOver || (location.state as { prefill?: unknown } | null)?.prefill) navigate(location.pathname + location.search, { replace: true, state: null }); }, [handedOver, location.state, location.pathname, location.search, navigate]);
  if (isForbidden(options.error)) return <div className="min-w-0 space-y-6"><FinancePageHeader title="Ticket Sale Entry" description="Record a ticket sold outside the booking flow." /><FinanceForbidden /></div>;
  const finance = options.data?.is_finance ?? false;
  return (
    <div className="min-w-0 space-y-6 animate-fade-in">
      <FinancePageHeader title="Ticket Sale Entry"
        description={finance ? "Record a ticket sold outside the booking flow. Saving it updates the supplier balance, the account and Customer Dues at once."
          : "Record a ticket sold outside the booking flow. It goes to Finance to confirm; nothing changes until they do."} />
      {options.isPending && <LoadingCards count={2} label="Loading the form" itemClassName="h-64" />}
      {options.error && <Notice tone="critical">{options.error.message}</Notice>}
      {options.data && <SaleForm key={editing?.id ?? "new"} editing={editing} prefill={prefill} onDone={() => setEditing(null)} />}
      {options.data && <SalesList onEdit={setEditing} />}
    </div>
  );
}

function SaleForm({ editing, prefill, onDone }: { editing: TicketSale | null; prefill: TicketPrefill | null; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const options = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }) }).data!;
  const [draft, setDraft] = useState<Draft>(() => (editing ? fromSale(editing) : prefill ? fromPrefill(prefill) : blank()));
  const [reason, setReason] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { if (editing) formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }, [editing]);
  const [adding, setAdding] = useState(false);
  const [moreOpen, setMoreOpen] = useState(() => hasMoreDetails(draft));
  const [touched, setTouched] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }));
  const setPassenger = (key: number, patch: Partial<PassengerDraft>) =>
    setDraft(current => ({ ...current, passengers: current.passengers.map(p => (p.key === key ? { ...p, ...patch } : p)) }));
  const pickCustomer = (customer: { id: string | null; name: string }) => setDraft(current => ({
    ...current, customer,
    // The first passenger starts as the customer.
    passengers: current.passengers.map((p, index) => (index === 0 && !p.name.trim() ? { ...p, name: customer.name } : p)),
  }));
  /** issue 314: switching to Total for PNR starts from the totals the gateway worked out, if any; switching back keeps each row. */
  const chooseAmounts = (amounts: Amounts) => setDraft(current => ({
    ...current, amounts,
    ...(amounts === "total" && !current.totalCost.trim() && !current.totalSale.trim() && preview.data?.cost && preview.data?.sale
      ? { totalCost: rupees(preview.data.cost.amount_minor), totalSale: rupees(preview.data.sale.amount_minor) } : {}),
  }));
  /** Down to one passenger on a Total for PNR: the totals become that passenger's amounts. */
  const removePassenger = (key: number) => setDraft(current => {
    const passengers = current.passengers.filter(other => other.key !== key);
    if (passengers.length === 1 && current.amounts === "total") {
      return { ...current, amounts: "per_passenger", passengers: [{ ...passengers[0], cost: current.totalCost, sale: current.totalSale }] };
    }
    return { ...current, passengers };
  });
  const chooseSource = (sourceType: Source) => set({
    sourceType, supplier: NONE, payment: "balance", paidFrom: NONE, paidReference: "",
    status: sourceType === "group_supplier" ? "awaiting_final_pnr" : "issued",
  });
  const request = useMemo(() => toRequest(draft), [draft]);
  const settled = useSettled(request);
  const preview = useQuery({
    queryKey: ["finance", "sale-preview", editing?.id ?? null, settled],
    queryFn: ({ signal }) => (editing ? previewTicketSaleCorrection(editing.id, settled!, { signal }) : previewTicketSale(settled!, { signal })),
    enabled: !!settled, placeholderData: previous => previous, staleTime: 5_000,
  });
  const save = useMutation({
    mutationFn: () => (editing ? correctTicketSale(editing.id, { ...request!, reason: reason.trim() }) : saveTicketSale(request!)),
    onSuccess: sale => {
      toast.success(editing
        ? sale.id === editing.id ? `Ticket Sale Entry #${sale.number} updated.` : `Ticket Sale Entry #${editing.number} reversed and replaced by #${sale.number}.`
        : sale.state === "confirmed" ? `Ticket Sale Entry #${sale.number} saved.` : `Ticket Sale Entry #${sale.number} sent to Finance to confirm.`);
      void queryClient.invalidateQueries({ queryKey: ["finance"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setDraft(blank());
      setMoreOpen(false);
      setTouched(false);
      if (editing) onDone();
    },
  });
  const amountError = (text: string) => (paisaOr0(text) === null ? "Enter an amount in rupees." : undefined);
  const problems = preview.data?.problems ?? [];
  const group = draft.sourceType === "group_supplier";
  const platform = draft.sourceType && draft.sourceType !== NO_PLATFORM ? draft.sourceType : null; // a supplier's source type
  const noPurchase = !draft.sourceType || (!!platform && draft.supplier === NONE);
  const missing = !draft.customer ? "Find or add the customer."
    : noPurchase ? "Choose who the ticket was purchased from."
    : draft.passengers.some(p => !p.name.trim()) ? "Enter each passenger's name."
    : pnrTotal(draft) && (!draft.totalCost.trim() || !draft.totalSale.trim()) ? "Enter the total cost and sale price for the PNR."
    : amountsMissing(draft) ? amountsMissing(draft)
    : !draft.bookedAt ? "Enter when the ticket was booked (Booked on)."
    : draft.status === "issued" && !draft.issuedAt ? "Enter when the ticket was issued (Issued on)."
    : draft.status === "on_hold" && !draft.deadline ? "Enter the ticketing deadline for the ticket on hold."
    : editing && !reason.trim() ? "Say why the entry is being changed." : null;
  const finance = options.is_finance;
  // An edit with nothing changed isn't an error: it says so quietly and Save waits for a change (issue 472).
  const unchanged = !!editing && (JSON.stringify(request) === JSON.stringify(toRequest(fromSale(editing)))
    || (problems.length === 1 && problems[0] === "Nothing has been changed."));
  // A new entry isn't told off before anything is filled in (issue 472): "details need correcting" waits for Save, and
  // the gateway's blocks (e.g. a balance that would go below zero) for an amount.
  const showErrors = !!editing || touched;
  const showProblems = showErrors || [draft.totalCost, draft.totalSale, draft.received, ...draft.passengers.flatMap(p => [p.cost, p.sale])].some(text => text.trim());
  const submit = () => { setTouched(true); if (request && !unchanged && !missing && !problems.length && !preview.isFetching) save.mutate(); };
  const accountOptions = (empty: string) => [{ value: NONE, label: empty }, ...options.accounts.map(account => ({ value: account.id, label: account.detail === "personal" ? `${account.name} (personal)` : account.name }))];
  const suppliers = options.suppliers.filter(supplier => supplier.source_type === draft.sourceType);
  const statusOptions = (group ? ["awaiting_final_pnr", "on_hold", ...(draft.status === "issued" ? ["issued"] : [])] : ["issued", "on_hold"])
    .map(value => ({ value, label: value === "on_hold" ? "On hold (nothing paid to the supplier)" : TICKET_STATUS_LABEL[value as Status] }));
  const several = draft.passengers.length > 1;
  const total = pnrTotal(draft);
  return (
    <form ref={formRef} id={id} aria-label={editing ? `Edit Ticket Sale Entry #${editing.number}` : "Ticket Sale Entry"} className="scroll-mt-20 grid gap-card-gap lg:grid-cols-[minmax(0,1fr)_22rem]" onSubmit={event => { event.preventDefault(); submit(); }}>
      <Panel className="flex flex-col gap-4">
        {editing && (
          <Notice tone="action" title={`Editing Ticket Sale Entry #${editing.number}`}>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>Changes to the costs, sale prices, amount received, purchased from, how the supplier was paid, customer paid into or status reverse this entry and save a corrected one.</span>
              <Button type="button" variant="outline" size="control-sm" onClick={onDone} disabled={save.isPending}>Cancel edit</Button>
            </span>
          </Notice>
        )}
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="text-label font-medium text-muted-foreground">Channel</legend>
          <div role="radiogroup" aria-label="Channel" className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
            {(["direct", "b2b", "other"] as const).map(value => (
              <Button key={value} type="button" role="radio" aria-checked={draft.channel === value} size="control-sm" variant={draft.channel === value ? "secondary" : "outline"} className={CHOICE}
                onClick={() => set({ channel: value })}>{CHANNEL_LABEL[value]}</Button>
            ))}
          </div>
        </fieldset>
        {draft.channel === "b2b" && (
          <LabeledSelect id={`${id}-partner`} label="B2B partner" value={draft.partner} onChange={partner => set({ partner })}
            options={[{ value: NONE, label: options.partners.length ? "Choose the partner" : "No partners yet" }, ...options.partners.map(partner => ({ value: partner.id, label: partner.name }))]} />
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-label font-medium text-muted-foreground" id={`${id}-customer-label`}>Customer</span>
          {draft.customer ? (
            <div className="flex min-h-control items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3">
              <span className="truncate font-medium" title={draft.customer.name}>{draft.customer.name}</span>
              <Button type="button" variant="ghost" size="control-sm" onClick={() => set({ customer: null })} aria-label="Change customer"><X aria-hidden="true" /> Change</Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="min-w-0 flex-1">
                <PersonTypeahead id={`${id}-customer`} label="Find customer" kind="customer" placeholder="Name, phone, email, or passport or CNIC number"
                  emptyText="No saved customer matches. Add them as new." onPick={person => pickCustomer({ id: person.id, name: fullName(person) })} />
              </div>
              <Button size="control" type="button" variant="outline" onClick={() => setAdding(true)}><UserPlus aria-hidden="true" /> Add new</Button>
            </div>
          )}
          {touched && !draft.customer && <p className="text-label text-status-critical-text">Find the customer, or add them as new.</p>}
        </div>

        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="text-label font-medium text-muted-foreground">Purchased from</legend>
          <div role="radiogroup" aria-label="Purchased from" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {SOURCES.map(value => (
              <Button key={value} type="button" role="radio" aria-checked={draft.sourceType === value} size="control-sm" variant={draft.sourceType === value ? "secondary" : "outline"} className={CHOICE}
                onClick={() => chooseSource(value)}>{sourceLabel(value)}</Button>
            ))}
          </div>
          {platform && (
            <LabeledSelect id={`${id}-supplier`} label={SOURCE_TYPE_LABEL[platform]} value={draft.supplier} onChange={supplier => set({ supplier })}
              options={[{ value: NONE, label: suppliers.length ? "Choose from the list" : "None on the supplier list yet" }, ...suppliers.map(supplier => ({ value: supplier.id, label: supplier.name }))]} />
          )}
          {touched && noPurchase && <p className="text-label text-status-critical-text">Choose the source type, then who the ticket was purchased from.</p>}
        </fieldset>

        {platform && (
          <div className="flex flex-col gap-3">
            {platform === "own_airline_id" ? (
              <p className="text-body text-muted-foreground">Paid from the airline ID's balance: the cost is deducted from it when the entry is saved.</p>
            ) : (
              <LabeledSelect id={`${id}-payment`} label="How you paid the supplier" value={draft.payment} onChange={payment => set({ payment: payment as Payment })}
                options={(["balance", "bank_transfer", "unpaid"] as const).map(value => ({ value, label: SUPPLIER_PAYMENT_LABEL[value] }))}
                note={draft.payment === "balance" ? "Deducted from your wallet with this supplier." : draft.payment === "unpaid" ? "Added to Unpaid to supplier until Finance marks it paid." : undefined} />
            )}
            {platform !== "own_airline_id" && draft.payment === "bank_transfer" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <LabeledSelect id={`${id}-paid-from`} label="Bank account" value={draft.paidFrom} onChange={paidFrom => set({ paidFrom })} options={accountOptions("Choose the account")} />
                <FieldShell id={`${id}-paid-ref`} label="Transaction reference">
                  <Input id={`${id}-paid-ref`} value={draft.paidReference} maxLength={120} onChange={event => set({ paidReference: event.target.value })} />
                </FieldShell>
              </div>
            )}
          </div>
        )}

        {/* issue 565: switching back to One-way clears the way back. */}
        <TripChoice value={draft.trip} className={CHOICE}
          onChange={trip => set(trip === "one_way" ? { trip, returnDate: "", returnFlight: "", returnDeparture: "" } : { trip })} />
        {group ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <FieldShell id={`${id}-pnr`} label="Group booking reference or temporary PNR"><Input id={`${id}-pnr`} value={draft.pnr} maxLength={20} onChange={event => set({ pnr: event.target.value })} /></FieldShell>
              <FieldShell id={`${id}-route`} label="Route"><Input id={`${id}-route`} value={draft.route} maxLength={80} placeholder="LHE-JED" onChange={event => set({ route: event.target.value })} /></FieldShell>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <FieldShell id={`${id}-airline`} label="Airline"><Input id={`${id}-airline`} value={draft.airline} maxLength={80} onChange={event => set({ airline: event.target.value })} /></FieldShell>
              <FieldShell id={`${id}-flight`} label="Flight number"><Input id={`${id}-flight`} value={draft.flightNumber} maxLength={12} placeholder="SV739" onChange={event => set({ flightNumber: event.target.value })} /></FieldShell>
              <FieldShell id={`${id}-departure`} label="Departure date and time"><Input id={`${id}-departure`} type="datetime-local" value={draft.departure} onChange={event => set({ departure: event.target.value })} /></FieldShell>
            </div>
            {draft.trip === "return" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldShell id={`${id}-return-flight`} label="Return flight number"><Input id={`${id}-return-flight`} value={draft.returnFlight} maxLength={12} placeholder="SV738" onChange={event => set({ returnFlight: event.target.value })} /></FieldShell>
                <FieldShell id={`${id}-return-departure`} label="Return departure date and time"><Input id={`${id}-return-departure`} type="datetime-local" value={draft.returnDeparture} min={draft.departure || undefined} onChange={event => set({ returnDeparture: event.target.value })} /></FieldShell>
              </div>
            )}
          </>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldShell id={`${id}-route`} label="Route (optional)"><Input id={`${id}-route`} value={draft.route} maxLength={80} placeholder="LHE-JED" onChange={event => set({ route: event.target.value })} /></FieldShell>
            <FieldShell id={`${id}-pnr`} label="PNR (optional)"><Input id={`${id}-pnr`} value={draft.pnr} maxLength={20} onChange={event => set({ pnr: event.target.value })} /></FieldShell>
            {draft.trip === "return" && (
              <FieldShell id={`${id}-return-date`} label="Return date"><Input id={`${id}-return-date`} type="date" value={draft.returnDate} min={draft.travelDate || undefined} onChange={event => set({ returnDate: event.target.value })} /></FieldShell>
            )}
          </div>
        )}
        {/* The select reports "" while its options swap (source type changed): keep the status the source type set. */}
        <LabeledSelect id={`${id}-status`} label="Status" value={draft.status} onChange={status => { if (status) set({ status: status as Status }); }} options={statusOptions} />
        {/* issue 317: Pakistan time. Issued on only for an issued ticket; the ticketing deadline only for one on hold. */}
        <div className="grid gap-3 sm:grid-cols-3">
          <FieldShell id={`${id}-booked`} label="Booked on (PKT)">
            <Input id={`${id}-booked`} type="datetime-local" value={draft.bookedAt} max={nowPkt()} onChange={event => set({ bookedAt: event.target.value })} />
          </FieldShell>
          {draft.status === "issued" && (
            <FieldShell id={`${id}-issued`} label="Issued on (PKT)">
              <Input id={`${id}-issued`} type="datetime-local" value={draft.issuedAt} min={draft.bookedAt || undefined} max={nowPkt()}
                onChange={event => set({ issuedAt: event.target.value })} />
            </FieldShell>
          )}
          {draft.status === "on_hold" && (
            <FieldShell id={`${id}-deadline`} label="Ticketing deadline (PKT)">
              <Input id={`${id}-deadline`} type="datetime-local" value={draft.deadline} onChange={event => set({ deadline: event.target.value })} />
            </FieldShell>
          )}
        </div>

        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="text-label font-medium text-muted-foreground">Passengers</legend>
          {several && (
            <div role="radiogroup" aria-label="Amounts" className="flex flex-wrap gap-2">
              {(["per_passenger", "total"] as const).map(value => (
                <Button key={value} type="button" role="radio" aria-checked={draft.amounts === value} size="control-sm"
                  variant={draft.amounts === value ? "secondary" : "outline"} onClick={() => chooseAmounts(value)}>
                  {value === "total" ? "Total for PNR" : "Per passenger"}
                </Button>
              ))}
            </div>
          )}
          {draft.passengers.map((p, index) => (
            <div key={p.key} role="group" aria-label={`Passenger ${index + 1}`} className={cn("grid items-end gap-3",
              total ? "sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_auto]" : "sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]",
              several && "rounded-md border border-border p-3 sm:border-0 sm:p-0")}>
              <FieldShell id={`${id}-p${p.key}-name`} label={several ? `Passenger ${index + 1}` : "Passenger"}>
                <Input id={`${id}-p${p.key}-name`} value={p.name} maxLength={160} onChange={event => setPassenger(p.key, { name: event.target.value })} />
              </FieldShell>
              <FieldShell id={`${id}-p${p.key}-ticket`} label="Ticket number (optional)">
                <Input id={`${id}-p${p.key}-ticket`} value={p.ticket} maxLength={30} onChange={event => setPassenger(p.key, { ticket: event.target.value })} />
              </FieldShell>
              {!total && (
                <>
                  <FieldShell id={`${id}-p${p.key}-cost`} label="Cost (Rs)" error={amountError(p.cost)}>
                    <Input id={`${id}-p${p.key}-cost`} inputMode="decimal" value={p.cost} onChange={event => setPassenger(p.key, { cost: event.target.value })} />
                  </FieldShell>
                  <FieldShell id={`${id}-p${p.key}-sale`} label="Sale price (Rs)" error={amountError(p.sale)}>
                    <Input id={`${id}-p${p.key}-sale`} inputMode="decimal" value={p.sale} onChange={event => setPassenger(p.key, { sale: event.target.value })} />
                  </FieldShell>
                </>
              )}
              {several ? (
                <Button type="button" variant="ghost" size="control-icon" className="text-status-critical-text" aria-label={`Remove passenger ${index + 1}`}
                  onClick={() => removePassenger(p.key)}><Trash2 aria-hidden="true" /></Button>
              ) : <span className="hidden w-control sm:block" aria-hidden="true" />}
            </div>
          ))}
          {total && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FieldShell id={`${id}-total-cost`} label="Total cost for the PNR (Rs)" error={amountError(draft.totalCost)}>
                <Input id={`${id}-total-cost`} inputMode="decimal" value={draft.totalCost} onChange={event => set({ totalCost: event.target.value })} />
              </FieldShell>
              <FieldShell id={`${id}-total-sale`} label="Total sale price for the PNR (Rs)" error={amountError(draft.totalSale)}>
                <Input id={`${id}-total-sale`} inputMode="decimal" value={draft.totalSale} onChange={event => set({ totalSale: event.target.value })} />
              </FieldShell>
              <p className="text-label text-muted-foreground sm:col-span-2">Split equally across the {draft.passengers.length} passengers; any rounding difference goes to Passenger 1.</p>
            </div>
          )}
          <div>
            <Button type="button" variant="outline" size="control-sm" disabled={draft.passengers.length >= 30} onClick={() => set({ passengers: [...draft.passengers, passenger()] })}>
              <Plus aria-hidden="true" /> Add passenger
            </Button>
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <FieldShell id={`${id}-received`} label="Amount received (Rs, optional)" error={amountError(draft.received)}><Input id={`${id}-received`} inputMode="decimal" value={draft.received} onChange={event => set({ received: event.target.value })} /></FieldShell>
          <LabeledSelect id={`${id}-account`} label={paisaOr0(draft.received) ? "Customer paid into" : "Customer paid into (optional)"} value={draft.account} onChange={account => set({ account })}
            options={[...accountOptions("Not received yet"), ...(options.cash_account ? [{ value: options.cash_account.id, label: options.cash_account.name }] : [])]} />
          {options.cash_account?.id === draft.account && (
            <FieldShell id={`${id}-cash-note`} label="Cash note (optional)" className="sm:col-span-2">
              <Input id={`${id}-cash-note`} value={draft.cashNote} maxLength={200} placeholder="Who gave the cash" onChange={event => set({ cashNote: event.target.value })} />
            </FieldShell>
          )}
        </div>
        <div className="flex flex-col gap-3">
          <Button type="button" variant="ghost" size="control" className="self-start px-2" aria-expanded={moreOpen} aria-controls={`${id}-more`} onClick={() => setMoreOpen(open => !open)}>
            <ChevronDown aria-hidden="true" className={cn("transition-transform duration-150 motion-reduce:transition-none", moreOpen && "rotate-180")} /> More details (optional)
          </Button>
          <div id={`${id}-more`} hidden={!moreOpen} className={cn("gap-3 sm:grid-cols-2", moreOpen && "grid")}>
            {!group && <FieldShell id={`${id}-date`} label="Travel date (optional)"><Input id={`${id}-date`} type="date" value={draft.travelDate} onChange={event => set({ travelDate: event.target.value })} /></FieldShell>}
            <FieldShell id={`${id}-supplier-ref`} label="Supplier booking reference (optional)">
              <Input id={`${id}-supplier-ref`} value={draft.supplierRef} maxLength={40} placeholder="SPA-ZCP" onChange={event => set({ supplierRef: event.target.value })} />
            </FieldShell>
            <FieldShell id={`${id}-notes`} label="Notes (optional)" className="sm:col-span-2"><Textarea id={`${id}-notes`} value={draft.notes} maxLength={1000} rows={2} onChange={event => set({ notes: event.target.value })} /></FieldShell>
          </div>
        </div>
        {editing && (
          <FieldShell id={`${id}-reason`} label="Reason for the change" error={touched && !reason.trim() ? "Say why the entry is being changed." : undefined}>
            <Input id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
          </FieldShell>
        )}
      </Panel>
      <div className="flex flex-col gap-3 lg:sticky lg:top-20 lg:self-start">
        <Panel aria-live="polite" className="flex flex-col gap-3">
          {several && (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-label text-muted-foreground">Total cost</span>
                <span className="font-semibold tabular-nums">{preview.data?.cost ? moneyOrDash(preview.data.cost) : "—"}</span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-label text-muted-foreground">Total sale price</span>
                <span className="font-semibold tabular-nums">{preview.data?.sale ? moneyOrDash(preview.data.sale) : "—"}</span>
              </div>
            </>
          )}
          <div className={cn("flex items-baseline justify-between gap-2", several && "border-t border-border pt-2")}>
            <span className="text-label text-muted-foreground">Profit</span>
            <span className={cn("text-kpi-sm font-semibold tabular-nums", preview.data && preview.data.profit.amount_minor < 0 && "text-status-critical-text")}>
              {preview.data ? moneyOrDash(preview.data.profit) : "—"}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2">
            <span className="text-label text-muted-foreground">Still due from the customer</span>
            <span className="font-semibold tabular-nums">{preview.data ? moneyOrDash(preview.data.due) : "—"}</span>
          </div>
          <div className="border-t border-border pt-2">
            <h2 className="text-body font-semibold">{editing ? "Saving the changes will" : "This entry will also"}</h2>
            {!request ? <p className="text-label text-muted-foreground">Fix the amounts to see what saving will do.</p>
              : preview.error && !showErrors ? <p className="text-label text-muted-foreground">Fill in the details to see what saving will do.</p>
              : preview.error ? <p className="text-label text-status-critical-text">{preview.error.message}</p>
              : !preview.data ? <p className="text-label text-muted-foreground">Working it out…</p>
              : (
                <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-body">
                  {preview.data.effects.map(effect => <li key={effect} className="break-words">{effect}</li>)}
                </ul>
              )}
          </div>
          {unchanged ? <p className="text-label text-muted-foreground">No changes yet.</p>
            : showProblems && problems.length > 0 && <Notice tone="critical" title="Can't save yet">{problems.join(" ")}</Notice>}
          {touched && missing && <Notice tone="critical">{missing}</Notice>}
          {save.error && <Notice tone="critical">{save.error.message}</Notice>}
          <Button size="control" type="submit" variant="primary" disabled={save.isPending || unchanged} className="w-full">
            {save.isPending ? "Saving…" : editing ? "Save changes" : finance ? "Save entry" : "Submit for Finance to confirm"}
          </Button>
        </Panel>
      </div>
      <PersonFormDialog open={adding} onOpenChange={setAdding} onSaved={async (personId, message) => {
        setAdding(false);
        toast.success(message);
        try {
          const person = await fetchPerson(personId);
          pickCustomer({ id: personId, name: fullName(person) });
        } catch {
          pickCustomer({ id: personId, name: "Saved customer" });
        }
      }} />
    </form>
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
              <Input id="sales-issued-from" type="date" className="w-40" value={issuedFrom} max={issuedTo || undefined} onChange={event => setParam("issued_from")(event.target.value)} />
            </FieldShell>
            <FieldShell id="sales-issued-to" label="Issued to">
              <Input id="sales-issued-to" type="date" className="w-40" value={issuedTo} min={issuedFrom || undefined} onChange={event => setParam("issued_to")(event.target.value)} />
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
              <Input id={`${id}-issued`} type="datetime-local" value={issuedAt} min={sale.booked_at ? pktLocal(sale.booked_at) : undefined} max={nowPkt()}
                onChange={event => setIssuedAt(event.target.value)} />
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
