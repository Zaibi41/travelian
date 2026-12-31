import { useId, useState } from "react";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { useQuery } from "@tanstack/react-query";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Notice } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { paisaToInput, rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { pktDay } from "@/lib/finance/date-range";
import { formatDate } from "@/lib/format-date";
import { searchCustomers } from "@/lib/saved-people/api";
import type { TicketPrefill } from "@/lib/pnr-converter";
import {
  CATEGORY_LABEL, addSale, receivePayment, saveExpense, updateSale, uploadReceipt, useBooksOptions, useOwnBookings,
  type BooksExpense, type BooksSale, type SaleFields,
} from "@/lib/agency-books";
import { FormDialog, rs } from "./shared";
import { TripChoice, type Trip } from "@/components/admin/ticket-sales/TripChoice";

const NONE = "none";

function TextField({ label, value, onChange, type, max, maxLength, inputMode }: {
  label: string; value: string; onChange: (value: string) => void; type?: string; max?: string; maxLength?: number; inputMode?: "decimal" | "numeric";
}) {
  const id = useId();
  return (
    <FieldShell id={id} label={label}>
      {type === "date" ? <DatePickerField id={id} appearance="admin" value={value} max={max} onChange={date => onChange(date ?? "")} /> : <Input id={id} type={type} max={max} maxLength={maxLength} inputMode={inputMode} value={value} onChange={event => onChange(event.target.value)} />}
    </FieldShell>
  );
}

function useAccountChoices({ receiving = false } = {}) {
  const options = useBooksOptions();
  const all = options.data?.accounts ?? [];
  // "cash" stands for a Cash account that doesn't exist yet: only money received on a sale may go to it (issue 546).
  const accounts = all.filter(account => receiving || account.id !== "cash").map(account => ({ value: account.id, label: account.name }));
  const first = { value: NONE, label: options.isPending ? "Loading…" : accounts.length ? "Choose the account" : "Add an account first" };
  const isCash = (id: string) => all.some(account => account.id === id && account.kind === "cash");
  return { options, list: [first, ...accounts], accounts, isCash };
}

function CashNote({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <FieldShell id={id} label="Cash note (optional)">
      <Input id={id} value={value} maxLength={200} placeholder="Who gave the cash" onChange={event => onChange(event.target.value)} />
    </FieldShell>
  );
}

/** "" → nothing entered; anything that isn't an amount → NaN. */
function amountOf(text: string) {
  if (!text.trim()) return null;
  if (/^0+(\.0{1,2})?$/.test(text.trim())) return 0;
  return rupeesToPaisa(text) ?? Number.NaN;
}

export function SaleDialog({ editing, prefill = null, onClose }: { editing: BooksSale | null; prefill?: TicketPrefill | null; onClose: () => void }) {
  const id = useId();
  const today = pktDay(new Date());
  const { list, isCash } = useAccountChoices({ receiving: true });
  const bookings = useOwnBookings(!editing);
  const [booking, setBooking] = useState(NONE);
  const [draft, setDraft] = useState(() => ({
    sold_on: editing?.sold_on ?? today, passenger_name: editing?.passenger_name ?? prefill?.passengers[0] ?? "", passengers: String(editing?.passengers ?? (prefill?.passengers.length || 1)),
    route: editing?.route ?? prefill?.route.slice(0, 200) ?? "", airline: editing?.airline ?? "", pnr: editing?.pnr ?? prefill?.pnr ?? "", ticket_number: editing?.ticket_number ?? "",
    travel_date: editing?.travel_date ?? prefill?.travelDate ?? "",
    trip: (editing ? editing.trip_type : prefill?.returnDate ? "return" : "one_way") as Trip, return_date: editing?.return_date ?? prefill?.returnDate ?? "", supplier_name: editing?.supplier_name ?? "", note: editing?.note ?? "",
    sale: editing ? paisaToInput(editing.sale_minor) : "", cost: editing?.cost_minor != null ? paisaToInput(editing.cost_minor) : "",
    received: "", account: NONE, cashNote: "",
  }));
  const set = (patch: Partial<typeof draft>) => setDraft(current => ({ ...current, ...patch }));
  const [customer, setCustomer] = useState(editing?.customer_person_id ? { id: editing.customer_person_id, name: editing.customer_name ?? "Customer" } : null);
  const [search, setSearch] = useState("");
  const found = useQuery({
    queryKey: ["agency-books", "own", "customer-search", search.trim()], enabled: search.trim().length >= 2,
    queryFn: ({ signal }) => searchCustomers(search, { signal }),
  });

  const fill = (reference: string) => {
    setBooking(reference);
    const chosen = bookings.data?.items.find(item => item.reference === reference);
    if (!chosen) return;
    set({
      passenger_name: chosen.customer_name ?? "", passengers: String(chosen.passengers), route: chosen.route ?? "", airline: chosen.airline ?? "",
      pnr: chosen.pnr ?? "", travel_date: chosen.travel_date ?? "", trip: "one_way", return_date: "", cost: chosen.price_minor != null ? paisaToInput(chosen.price_minor) : "",
    });
  };

  const sale = amountOf(draft.sale);
  const cost = amountOf(draft.cost);
  const received = amountOf(draft.received);
  const check = () => {
    if (!draft.sold_on || draft.sold_on > today) return "Enter the date of the sale (not in the future).";
    if (!draft.passenger_name.trim()) return "Enter the passenger's name.";
    if (!/^\d+$/.test(draft.passengers) || Number(draft.passengers) < 1 || Number(draft.passengers) > 100) return "Enter the number of passengers.";
    if (draft.trip === "return" && !draft.return_date) return "Enter the return date, or choose One-way.";
    if (draft.trip === "return" && draft.travel_date && draft.return_date < draft.travel_date) return "The return date is before the travel date. Choose a return date on or after it.";
    if (!sale) return "Enter the sale price in rupees.";
    if (Number.isNaN(cost)) return "Enter the cost in rupees, or leave it empty.";
    if (Number.isNaN(received)) return "Enter the amount received in rupees, or leave it empty.";
    if (received && draft.account === NONE) return "Choose the account the money went into.";
    return null;
  };
  const save = () => {
    const fields: SaleFields = {
      sold_on: draft.sold_on, passenger_name: draft.passenger_name, customer_person_id: customer?.id ?? null, passengers: Number(draft.passengers),
      route: draft.route || null, airline: draft.airline || null, pnr: draft.pnr || null, ticket_number: draft.ticket_number || null,
      travel_date: draft.travel_date || null, trip_type: draft.trip,
      return_date: draft.trip === "return" ? draft.return_date : null, supplier_name: draft.supplier_name || null, sale_minor: sale!, cost_minor: cost, note: draft.note || null,
    };
    return editing ? updateSale(editing.id, fields) : addSale({
      ...fields, booking_reference: booking === NONE ? null : booking, received_minor: received ?? 0, account_id: draft.account === NONE ? null : draft.account,
      cash_note: isCash(draft.account) ? draft.cashNote.trim() || null : null,
    });
  };

  return (
    <FormDialog title={editing ? `Edit ticket sale #${editing.number}` : "New ticket sale"} submit={editing ? "Save changes" : "Save sale"}
      saved={editing ? "Sale updated." : "Sale saved."} check={check} onSave={save} onClose={onClose}>
      {!editing && (
        <LabeledSelect id={`${id}-booking`} label="Fill from a Travelian booking (optional)" value={booking} onChange={value => { if (value) fill(value); }}
          options={[{ value: NONE, label: bookings.isPending ? "Loading…" : "Not a Travelian booking" }, ...(bookings.data?.items ?? []).map(item => (
            { value: item.reference, label: [item.reference, item.customer_name, item.route].filter(Boolean).join(" · ") }))]} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Date of sale" type="date" max={today} value={draft.sold_on} onChange={sold_on => set({ sold_on })} />
        <TextField label="Passenger name" maxLength={200} value={draft.passenger_name} onChange={passenger_name => set({ passenger_name })} />
      </div>
      {customer ? (
        <div className="flex min-w-0 items-center justify-between gap-2 text-body">
          <span className="truncate">Customer: <strong>{customer.name}</strong></span>
          <Button type="button" size="control-sm" variant="outline" onClick={() => setCustomer(null)}>Remove</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <TextField label="Customer from your list (optional)" value={search} onChange={setSearch} />
          {found.data?.results.map(person => (
            <Button key={person.id} type="button" variant="ghost" size="control" className="justify-start truncate"
              onClick={() => { setCustomer({ id: person.id, name: `${person.first_name} ${person.last_name}`.trim() }); setSearch(""); }}>
              {`${person.first_name} ${person.last_name}`.trim()} {person.phone ? `· ${person.phone}` : ""}
            </Button>
          ))}
        </div>
      )}
      <TripChoice value={draft.trip} onChange={trip => set(trip === "one_way" ? { trip, return_date: "" } : { trip })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Route" maxLength={200} value={draft.route} onChange={route => set({ route })} />
        <TextField label="Passengers" inputMode="numeric" value={draft.passengers} onChange={passengers => set({ passengers })} />
        <TextField label="Airline" maxLength={120} value={draft.airline} onChange={airline => set({ airline })} />
        <TextField label="Travel date" type="date" value={draft.travel_date} onChange={travel_date => set({ travel_date })} />
        {draft.trip === "return" && <TextField label="Return date" type="date" value={draft.return_date} onChange={return_date => set({ return_date })} />}
        <TextField label="PNR" maxLength={40} value={draft.pnr} onChange={pnr => set({ pnr })} />
        <TextField label="Ticket number" maxLength={120} value={draft.ticket_number} onChange={ticket_number => set({ ticket_number })} />
        <TextField label="Your supplier (optional)" maxLength={120} value={draft.supplier_name} onChange={supplier_name => set({ supplier_name })} />
        <TextField label="Your cost (Rs, optional)" inputMode="decimal" value={draft.cost} onChange={value => set({ cost: value })} />
        <TextField label="Sale price (Rs)" inputMode="decimal" value={draft.sale} onChange={value => set({ sale: value })} />
        {!editing && <TextField label="Received now (Rs)" inputMode="decimal" value={draft.received} onChange={value => set({ received: value })} />}
      </div>
      {!editing && <LabeledSelect id={`${id}-account`} label="Money went into" value={draft.account} onChange={account => { if (account) set({ account }); }} options={list} />}
      {!editing && isCash(draft.account) && <CashNote value={draft.cashNote} onChange={cashNote => set({ cashNote })} />}
      {!!editing?.cash_receipts?.length && (
        <div className="flex flex-col gap-1 text-body">
          <span className="font-medium">Received in cash</span>
          <ul>
            {editing.cash_receipts.map((receipt, index) => (
              <li key={index} className="break-words">{rs(receipt.amount_minor)} · {receipt.account_name} · {formatDate(receipt.entry_date)}{receipt.note ? ` · ${receipt.note}` : ""}</li>
            ))}
          </ul>
        </div>
      )}
      <FieldShell id={`${id}-note`} label="Note (optional)"><Textarea id={`${id}-note`} rows={2} maxLength={500} value={draft.note} onChange={event => set({ note: event.target.value })} /></FieldShell>
    </FormDialog>
  );
}

export function PaymentDialog({ sale, onClose }: { sale: BooksSale; onClose: () => void }) {
  const id = useId();
  const today = pktDay(new Date());
  const { list, isCash } = useAccountChoices({ receiving: true });
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState(paisaToInput(sale.due_minor));
  const [date, setDate] = useState(today);
  const [account, setAccount] = useState(NONE);
  const paisa = rupeesToPaisa(amount);
  return (
    <FormDialog title={`Payment for sale #${sale.number}`} description={`${sale.passenger_name}: ${rs(sale.due_minor)} still due.`} submit="Record payment"
      saved="Payment recorded." onClose={onClose}
      check={() => !paisa ? "Enter the amount in rupees." : paisa > sale.due_minor ? "That is more than what's due."
        : !date || date > today ? "Enter the date received (not in the future)." : account === NONE ? "Choose the account the money went into." : null}
      onSave={() => receivePayment(sale.id, { amount_minor: paisa!, received_on: date, account_id: account, note: isCash(account) ? note.trim() || null : null })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Amount (Rs)" inputMode="decimal" value={amount} onChange={setAmount} />
        <TextField label="Date received" type="date" max={today} value={date} onChange={setDate} />
      </div>
      <LabeledSelect id={`${id}-account`} label="Money went into" value={account} onChange={value => { if (value) setAccount(value); }} options={list} />
      {isCash(account) && <CashNote value={note} onChange={setNote} />}
    </FormDialog>
  );
}

export function ExpenseDialog({ editing, onClose }: { editing: BooksExpense | null; onClose: () => void }) {
  const id = useId();
  const today = pktDay(new Date());
  const { options, list, accounts } = useAccountChoices();
  // An expense being edited keeps its account even if that account has since been switched off.
  if (editing && !accounts.some(account => account.value === editing.account_id)) list.push({ value: editing.account_id, label: editing.account_name });
  const [date, setDate] = useState(editing?.spent_on ?? today);
  const [category, setCategory] = useState(editing?.category ?? NONE);
  const [amount, setAmount] = useState(editing ? paisaToInput(editing.amount_minor) : "");
  const [account, setAccount] = useState(editing?.account_id ?? NONE);
  const [note, setNote] = useState(editing?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const paisa = rupeesToPaisa(amount);
  return (
    <FormDialog title={editing ? "Edit expense" : "New expense"} submit={editing ? "Save changes" : "Save expense"} saved="Expense saved." onClose={onClose}
      check={() => !date || date > today ? "Enter the date (not in the future)." : category === NONE ? "Choose the category."
        : !paisa ? "Enter the amount in rupees." : account === NONE ? "Choose the account it was paid from." : null}
      onSave={async () => saveExpense(editing?.id ?? null, {
        spent_on: date, category, amount_minor: paisa!, account_id: account, note: note.trim() || null,
        receipt_key: file ? await uploadReceipt(file) : null,
      })}>
      {options.error && <Notice tone="critical">{options.error.message}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Date" type="date" max={today} value={date} onChange={setDate} />
        <LabeledSelect id={`${id}-category`} label="Category" value={category} onChange={value => { if (value) setCategory(value); }}
          options={[{ value: NONE, label: "Choose the category" }, ...(options.data?.categories ?? []).map(value => ({ value, label: CATEGORY_LABEL[value] ?? value }))]} />
        <TextField label="Amount (Rs)" inputMode="decimal" value={amount} onChange={setAmount} />
        <LabeledSelect id={`${id}-account`} label="Paid from" value={account} onChange={value => { if (value) setAccount(value); }} options={list} />
      </div>
      <FieldShell id={`${id}-receipt`} label={editing?.has_receipt ? "Replace the receipt (optional)" : "Receipt (optional)"}>
        <Input id={`${id}-receipt`} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={event => setFile(event.target.files?.[0] ?? null)} />
      </FieldShell>
      <FieldShell id={`${id}-note`} label="Note (optional)"><Textarea id={`${id}-note`} rows={2} maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></FieldShell>
    </FormDialog>
  );
}
