import { rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { NO_PLATFORM, type SaleRequest, type SourceType, type TicketSale } from "@/lib/finance/ops-api";
import type { PersonSummary } from "@/lib/saved-people/api";
import { fullName } from "@/lib/saved-people/states";
import type { TicketPrefill } from "@/lib/pnr-converter";
import type { Trip } from "./TripChoice";

// Ticket Sale Entry form (issue 583): what is typed, and the request the gateway gets. The gateway works out every total,
// decides what an Old sale and a Sale date change, and masks document numbers; nothing of that is done here.

/** "Not chosen" for the partner, bank account and paid-into selects. */
export const NONE = "none";
export type Source = SourceType | typeof NO_PLATFORM;
export type Payment = NonNullable<SaleRequest["supplier_payment"]>;
export type Amounts = NonNullable<SaleRequest["amounts"]>;
export type Status = TicketSale["ticket_status"];
type PassengerBody = NonNullable<SaleRequest["passengers"]>[number];
export type DocumentType = NonNullable<PassengerBody["document_type"]>;

export interface PassengerDraft {
  key: number; name: string; ticket: string; cost: string; sale: string;
  personId: string | null; documentType: DocumentType | ""; documentNumber: string; documentExpiry: string;
}
export interface Draft {
  channel: SaleRequest["channel"]; partner: string; customer: { id: string | null; name: string } | null;
  saleDate: string; oldSale: boolean;
  trip: Trip; route: string; travelDate: string; returnDate: string; pnr: string;
  airline: string; flightNumber: string; departure: string; returnFlight: string; returnDeparture: string;
  passengers: PassengerDraft[];
  sourceType: Source | null; supplier: string; payment: Payment; paidFrom: string; paidReference: string;
  /** issue 314: several passengers priced each (per_passenger) or as one Total for PNR (the gateway splits it). */
  amounts: Amounts; totalCost: string; totalSale: string;
  received: string; account: string; supplierRef: string; notes: string; cashNote: string;
  /** Editing an entry that is on hold: the ticket has been issued now. */
  completeHold: boolean;
}

let nextKey = 1;
export const passenger = (over: Partial<PassengerDraft> = {}): PassengerDraft =>
  ({ key: nextKey++, name: "", ticket: "", cost: "", sale: "", personId: null, documentType: "", documentNumber: "", documentExpiry: "", ...over });

/** An instant → "YYYY-MM-DDTHH:mm" in Pakistan time (UTC+5, no daylight saving) for a datetime-local field. */
export const pktLocal = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3_600_000).toISOString().slice(0, 16);
export const todayPkt = () => pktLocal(new Date().toISOString()).slice(0, 10);

export const blank = (): Draft => ({
  channel: "direct", partner: NONE, customer: null, saleDate: todayPkt(), oldSale: false, trip: "one_way", route: "", travelDate: "", returnDate: "", pnr: "",
  airline: "", flightNumber: "", departure: "", returnFlight: "", returnDeparture: "", passengers: [passenger()], sourceType: null, supplier: NONE,
  payment: "balance", paidFrom: NONE, paidReference: "", amounts: "per_passenger", totalCost: "", totalSale: "", received: "", account: NONE,
  supplierRef: "", notes: "", cashNote: "", completeHold: false,
});

export const rupees = (minor: number) => (minor ? String(minor / 100) : "");

const saleDay = (sale: TicketSale) => {
  if (sale.sale_date) return sale.sale_date;
  const at = sale.issued_at ?? sale.booked_at ?? sale.submitted_at;
  return at ? pktLocal(at).slice(0, 10) : todayPkt();
};

/** A saved entry as the form's starting point for an edit. */
export function fromSale(sale: TicketSale): Draft {
  const people: (Partial<NonNullable<TicketSale["passengers"]>[number]> & { name: string; cost: TicketSale["cost"]; sale: TicketSale["sale"] })[] =
    sale.passengers?.length ? sale.passengers : [{ name: sale.passenger_name, cost: sale.cost, sale: sale.sale }];
  return {
    ...blank(),
    channel: sale.channel, partner: sale.agency_id ?? NONE, customer: { id: sale.customer_person_id ?? null, name: sale.passenger_name },
    saleDate: saleDay(sale), oldSale: !!sale.old_sale,
    trip: sale.trip_type ?? "one_way", route: sale.route ?? "", travelDate: sale.travel_date ?? "", returnDate: sale.return_date ?? "", pnr: sale.pnr ?? "",
    airline: sale.airline ?? "", flightNumber: sale.flight_number ?? "", departure: sale.departure_at ? pktLocal(sale.departure_at) : "",
    returnFlight: sale.return_flight_number ?? "", returnDeparture: sale.return_departure_at ? pktLocal(sale.return_departure_at) : "",
    passengers: people.map(p => passenger({
      name: p.name, ticket: p.ticket_number ?? "", cost: rupees(p.cost.amount_minor), sale: rupees(p.sale.amount_minor),
      personId: p.person_id ?? null, documentType: p.document_type ?? "", documentNumber: p.document_number ?? "", documentExpiry: p.document_expiry ?? "",
    })),
    sourceType: sale.supplier_id ? sale.supplier_type ?? null : NO_PLATFORM, supplier: sale.supplier_id ?? NONE,
    payment: sale.supplier_payment ?? "balance", paidFrom: sale.supplier_paid_account_id ?? NONE, paidReference: sale.supplier_paid_reference ?? "",
    amounts: sale.amounts === "total" && people.length > 1 ? "total" : "per_passenger",
    totalCost: rupees(sale.cost.amount_minor), totalSale: rupees(sale.sale.amount_minor),
    received: rupees(sale.received.amount_minor), account: sale.payment_account_id ?? NONE,
    supplierRef: sale.supplier_booking_ref ?? "", notes: sale.notes ?? "", cashNote: sale.cash_note ?? "",
  };
}

export function fromPrefill({ pnr, route, travelDate, returnDate, passengers: names }: TicketPrefill): Draft {
  return { ...blank(), pnr, route: route.slice(0, 80), travelDate, trip: returnDate ? "return" : "one_way", returnDate,
    passengers: names.length ? names.slice(0, 30).map(name => passenger({ name })) : [passenger()] };
}

/** A picked saved person's name and document (the passport when there is one). */
export function personFields(person: Pick<PersonSummary, "id" | "first_name" | "last_name" | "documents">): Partial<PassengerDraft> {
  const documents = person.documents ?? [];
  const document = documents.find(d => d.id_type === "PSPT") ?? documents[0];
  return { name: fullName(person), personId: person.id, documentType: document?.id_type ?? "", documentNumber: document?.document_number ?? "",
    documentExpiry: document?.document_expiry ?? "" };
}

/** Rupees typed → paisa; empty or zero → 0; not a rupee amount → null. */
export const paisaOr0 = (text: string) => (!text.trim() || /^\s*0+(\.0{1,2})?\s*$/.test(text) ? 0 : rupeesToPaisa(text));

/** Total for PNR applies with more than one passenger; one passenger is always priced on its own row. */
export const pnrTotal = (draft: Draft) => draft.amounts === "total" && draft.passengers.length > 1;

/** New entries count as issued (a group ticket waits for its final PNR). An edit keeps the entry's status while
 *  Purchased from is unchanged, and an entry on hold stays so until it is completed. */
function ticketStatus(draft: Draft, editing: TicketSale | null): Status {
  const completing = editing?.ticket_status === "on_hold" && draft.completeHold;
  if (editing && !completing) {
    if (editing.ticket_status === "on_hold") return "on_hold";
    if ((editing.supplier_id ?? NONE) === draft.supplier) return editing.ticket_status;
  }
  return draft.sourceType === "group_supplier" ? "awaiting_final_pnr" : "issued";
}

/** Booked on and Issued on come from the Sale date (the gateway fills what isn't sent). An edit keeps the stored times
 *  unless the Sale date changes. */
function saleTimes(draft: Draft, editing: TicketSale | null, status: Status) {
  const deadline = status === "on_hold" ? editing?.ticketing_deadline ?? null : null;
  if (!editing) return { sale_date: draft.saleDate, booked_at: null, issued_at: null, ticketing_deadline: deadline };
  const moved = draft.saleDate !== saleDay(editing);
  const unstamped = !editing.booked_at || (status === "issued" && !editing.issued_at);
  return {
    sale_date: moved || unstamped ? draft.saleDate : null,
    booked_at: moved ? null : editing.booked_at ?? null,
    issued_at: !moved && status === "issued" ? editing.issued_at ?? null : null,
    ticketing_deadline: deadline,
  };
}

/** The request, or null while an amount isn't a number. `canOldSale`: only then is Old sale sent at all. */
export function toRequest(draft: Draft, editing: TicketSale | null, canOldSale: boolean): SaleRequest | null {
  const received = paisaOr0(draft.received);
  const total = pnrTotal(draft);
  const passengers = draft.passengers.map(p => {
    const number = p.documentNumber.trim();
    return {
      name: p.name.trim(), ticket_number: p.ticket.trim() || null,
      cost_minor: total ? 0 : paisaOr0(p.cost), sale_minor: total ? 0 : paisaOr0(p.sale),
      document_type: number || p.documentExpiry ? p.documentType || "PSPT" : p.documentType || null,
      document_number: number || null, document_expiry: p.documentExpiry || null, person_id: p.personId,
    };
  });
  const totalCost = total ? paisaOr0(draft.totalCost) : 0;
  const totalSale = total ? paisaOr0(draft.totalSale) : 0;
  if (received === null || totalCost === null || totalSale === null || passengers.some(p => p.cost_minor === null || p.sale_minor === null)) return null;
  const group = draft.sourceType === "group_supplier";
  const supplier = draft.supplier === NONE ? null : draft.supplier;
  const payment: Payment = draft.sourceType === "own_airline_id" ? "balance" : draft.payment;
  const status = ticketStatus(draft, editing);
  const back = draft.trip === "return";
  return {
    channel: draft.channel, agency_id: draft.channel === "b2b" && draft.partner !== NONE ? draft.partner : null,
    customer_person_id: draft.customer?.id ?? null, passenger_name: draft.customer?.name ?? null, travel_date: group ? null : draft.travelDate || null,
    route: draft.route.trim() || null, pnr: draft.pnr.trim().toUpperCase() || null, supplier_id: supplier,
    supplier_payment: supplier ? payment : null, supplier_paid_account_id: payment === "bank_transfer" && draft.paidFrom !== NONE ? draft.paidFrom : null,
    supplier_paid_reference: payment === "bank_transfer" ? draft.paidReference.trim() || null : null,
    airline: group ? draft.airline.trim() || null : null, flight_number: group ? draft.flightNumber.trim().toUpperCase() || null : null,
    departure_at: group && draft.departure ? `${draft.departure}:00` : null,
    trip_type: draft.trip, return_date: back && !group ? draft.returnDate || null : null,
    return_flight_number: back && group ? draft.returnFlight.trim().toUpperCase() || null : null,
    return_departure_at: back && group && draft.returnDeparture ? `${draft.returnDeparture}:00` : null,
    // Per passenger: the gateway totals the passengers' amounts. Total for PNR: these are the totals and the gateway splits them.
    amounts: total ? "total" : "per_passenger", cost_minor: totalCost, sale_minor: totalSale, passengers: passengers as NonNullable<SaleRequest["passengers"]>,
    received_minor: received, payment_account_id: draft.account === NONE ? null : draft.account,
    cash_note: draft.cashNote.trim() || null, ticket_status: status, notes: draft.notes.trim() || null,
    supplier_booking_ref: draft.supplierRef.trim() || null,
    ...saleTimes(draft, editing, status),
    ...(canOldSale ? { old_sale: draft.oldSale } : {}),
  };
}

export type Step = "customer" | "trip" | "passengers" | "purchase";
export const STEPS: { value: Step; label: string }[] = [
  { value: "customer", label: "1 · Customer" }, { value: "trip", label: "2 · Trip" },
  { value: "passengers", label: "3 · Passengers" }, { value: "purchase", label: "4 · Purchase & sale" },
];

/** issue 314: the passengers whose cost or sale price is still empty, by name or position. */
function amountsMissing(draft: Draft): string | null {
  if (pnrTotal(draft)) return !draft.totalCost.trim() || !draft.totalSale.trim() ? "Enter the total cost and sale price for the PNR." : null;
  const several = draft.passengers.length > 1;
  const names = draft.passengers.flatMap((p, index) => (!p.cost.trim() || !p.sale.trim()
    ? [p.name.trim() || (several ? `Passenger ${index + 1}` : "the passenger")] : []));
  if (!names.length) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Enter the cost and sale price for ${list}.`;
}

/** The first thing still missing, and the tab that has it. */
export function firstMissing(draft: Draft, editing: boolean, reason: string): { step: Step; message: string } | null {
  if (!draft.customer) return { step: "customer", message: "Find or add the customer." };
  if (draft.trip === "return" && draft.sourceType !== "group_supplier" && draft.travelDate && draft.returnDate && draft.returnDate < draft.travelDate) {
    return { step: "trip", message: "The return date can't be before the travel date." };
  }
  if (draft.passengers.some(p => !p.name.trim())) return { step: "passengers", message: "Enter each passenger's name." };
  if (!draft.sourceType) return { step: "purchase", message: "Choose who the ticket was purchased from." };
  const amounts = amountsMissing(draft);
  if (amounts) return { step: "purchase", message: amounts };
  return editing && !reason.trim() ? { step: "purchase", message: "Say why the entry is being changed." } : null;
}

/** The tab a gateway problem belongs to (anything about money or the purchase: Purchase & sale). */
export function problemStep(problem: string): Step {
  if (/channel|B2B partner|add the customer|Sale date/i.test(problem)) return "customer";
  if (/group ticket|return (date|flight|departure)/i.test(problem)) return "trip";
  if (/passenger's name|saved person|passengers\.$/i.test(problem)) return "passengers";
  return "purchase";
}

export const earliestStep = (steps: Step[]): Step | null => STEPS.find(step => steps.includes(step.value))?.value ?? null;
