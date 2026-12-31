import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Plus, Trash2, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimeField } from "@/components/ui/date-time-field";
import { Notice, Panel } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PersonTypeahead } from "@/components/admin/people/PersonTypeahead";
import { PersonFormDialog } from "@/components/admin/people/PersonDialogs";
import { moneyOrDash } from "@/components/admin/finance/FinanceShared";
import { useRole } from "@/contexts/RoleContext";
import {
  CHANNEL_LABEL, NO_PLATFORM, NO_PLATFORM_LABEL, SOURCE_TYPE_LABEL, SUPPLIER_PAYMENT_LABEL, correctTicketSale, previewTicketSale,
  previewTicketSaleCorrection, saveTicketSale, type SaleOptions, type SourceType, type TicketSale,
} from "@/lib/finance/ops-api";
import { fetchPerson } from "@/lib/saved-people/api";
import { fullName } from "@/lib/saved-people/states";
import { cn } from "@/lib/utils";
import type { TicketPrefill } from "@/lib/pnr-converter";
import { TripChoice } from "./TripChoice";
import {
  NONE, STEPS, blank, earliestStep, firstMissing, fromPrefill, fromSale, paisaOr0, passenger, personFields, pnrTotal, problemStep, rupees, todayPkt, toRequest,
  type Amounts, type DocumentType, type Draft, type PassengerDraft, type Payment, type Step,
} from "./sale-draft";

// The Ticket Sale Entry form (issue 583): four tabs and a "This sale" summary. Every tab stays mounted, so nothing typed
// is lost on the way between them; Save opens the first tab that still needs something.

/** The Channel choices on phones (issue 467): equal cells, 44px or more, long labels wrap. */
const CHOICE = "max-sm:h-auto max-sm:min-h-11 max-sm:min-w-0 max-sm:whitespace-normal max-sm:break-words max-sm:px-2 max-sm:py-1 max-sm:text-center";
const STEP_TAB = "min-h-11 min-w-0 whitespace-normal rounded-none border-b-2 border-transparent px-1.5 text-body data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-none";
/** The "Purchased from" select's value for Travelian — Direct (nothing chosen yet is ""). */
const DIRECT = "direct";
const SOURCE_TYPES: SourceType[] = ["own_airline_id", "b2b_partner", "group_supplier"];
const DOCUMENT_LABEL: Record<DocumentType, string> = { PSPT: "Passport", NATI: "CNIC" };

/** The request 300 ms after typing stops (the preview follows it). */
function useSettled<T>(value: T, delay = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setSettled(value), delay); return () => window.clearTimeout(timer); }, [value, delay]);
  return settled;
}

const amountError = (text: string) => (paisaOr0(text) === null ? "Enter an amount in rupees." : undefined);

export function SaleForm({ options, editing, prefill, active, onDone }: {
  options: SaleOptions; editing: TicketSale | null; prefill: TicketPrefill | null; active: boolean; onDone: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const { currentRole } = useRole();
  // Shown to Super Admin and Admin only; the gateway refuses anyone else.
  const canOldSale = currentRole === "super_admin" || currentRole === "admin";
  const [draft, setDraft] = useState<Draft>(() => (editing ? fromSale(editing) : prefill ? fromPrefill(prefill) : blank()));
  const [step, setStep] = useState<Step>("customer");
  const [reason, setReason] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { if (editing && active) formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }, [editing, active]);
  /** Add new: for the customer, or for the passenger with this key. */
  const [adding, setAdding] = useState<"customer" | number | null>(null);
  const [moreOpen, setMoreOpen] = useState(() => !!(draft.supplierRef || draft.notes || draft.cashNote));
  const [touched, setTouched] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }));
  const setPassenger = (key: number, patch: Partial<PassengerDraft>) =>
    setDraft(current => ({ ...current, passengers: current.passengers.map(p => (p.key === key ? { ...p, ...patch } : p)) }));
  const pickCustomer = (customer: { id: string | null; name: string }, person?: Partial<PassengerDraft>) => setDraft(current => ({
    ...current, customer,
    // The first passenger starts as the customer.
    passengers: current.passengers.map((p, index) => (index === 0 && !p.name.trim() ? { ...p, ...(person ?? { name: customer.name }) } : p)),
  }));
  const request = useMemo(() => toRequest(draft, editing, canOldSale), [draft, editing, canOldSale]);
  const settled = useSettled(request);
  const preview = useQuery({
    queryKey: ["finance", "sale-preview", editing?.id ?? null, settled],
    queryFn: ({ signal }) => (editing ? previewTicketSaleCorrection(editing.id, settled!, { signal }) : previewTicketSale(settled!, { signal })),
    enabled: !!settled, placeholderData: previous => previous, staleTime: 5_000,
  });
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
  const choosePurchase = (value: string) => {
    if (!value) return;
    const supplier = options.suppliers.find(s => s.id === value);
    set({ sourceType: value === DIRECT ? NO_PLATFORM : supplier?.source_type ?? null, supplier: value === DIRECT ? NONE : value,
      payment: "balance", paidFrom: NONE, paidReference: "" });
  };
  const save = useMutation({
    mutationFn: () => (editing ? correctTicketSale(editing.id, { ...request!, reason: reason.trim() }) : saveTicketSale(request!)),
    onSuccess: sale => {
      toast.success(editing
        ? sale.id === editing.id ? `Ticket Sale Entry #${sale.number} updated.` : `Ticket Sale Entry #${editing.number} reversed and replaced by #${sale.number}.`
        : sale.state === "confirmed" ? `Ticket Sale Entry #${sale.number} saved.` : `Ticket Sale Entry #${sale.number} sent to Finance to confirm.`);
      void queryClient.invalidateQueries({ queryKey: ["finance"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setDraft(blank());
      setStep("customer");
      setMoreOpen(false);
      setTouched(false);
      if (editing) onDone();
    },
  });
  const problems = preview.data?.problems ?? [];
  const missing = firstMissing(draft, !!editing, reason);
  const group = draft.sourceType === "group_supplier";
  const platform = draft.sourceType && draft.sourceType !== NO_PLATFORM ? draft.sourceType : null; // a supplier's source type
  const purchase = draft.sourceType === NO_PLATFORM ? DIRECT : draft.supplier === NONE ? "" : draft.supplier;
  // An edit with nothing changed isn't an error: it says so quietly and Save waits for a change (issue 472).
  const unchanged = !!editing && (JSON.stringify(request) === JSON.stringify(toRequest(fromSale(editing), editing, canOldSale))
    || (problems.length === 1 && problems[0] === "Nothing has been changed."));
  // A new entry isn't told off before anything is filled in (issue 472): "details need correcting" waits for Save, and
  // the gateway's blocks (e.g. a balance that would go below zero) for an amount.
  const showErrors = !!editing || touched;
  const showProblems = showErrors || [draft.totalCost, draft.totalSale, draft.received, ...draft.passengers.flatMap(p => [p.cost, p.sale])].some(text => text.trim());
  const at = STEPS.findIndex(s => s.value === step);
  const submit = () => {
    if (step !== "purchase") { setStep(STEPS[at + 1].value); return; } // Enter on an earlier tab is Next
    setTouched(true);
    const target = unchanged ? null : earliestStep([...(missing ? [missing.step] : []), ...problems.map(problemStep)]);
    if (target) { setStep(target); return; }
    if (request && !unchanged && !preview.isFetching) save.mutate();
  };
  // A wrong typed date on another step stops the save; open that step so its message is seen (issue 596).
  useEffect(() => {
    const form = formRef.current;
    const open = (event: Event) => {
      const value = (event.target as HTMLElement).closest<HTMLElement>("[data-step]")?.dataset.step;
      if (value) setStep(value as Step);
    };
    form?.addEventListener("date-error-hidden", open);
    return () => form?.removeEventListener("date-error-hidden", open);
  }, []);
  const accountOptions = (empty: string) => [{ value: NONE, label: empty }, ...options.accounts.map(account => ({ value: account.id, label: account.detail === "personal" ? `${account.name} (personal)` : account.name }))];
  // An entry being edited can name a supplier that has since left the list.
  const gone = editing?.supplier_id && !options.suppliers.some(s => s.id === editing.supplier_id) ? { id: editing.supplier_id, name: editing.supplier_name ?? "Current supplier" } : null;
  const several = draft.passengers.length > 1;
  const total = pnrTotal(draft);
  const cash = !!options.cash_account && options.cash_account.id === draft.account;
  const summary = [
    { label: "Customer", value: draft.customer?.name || "—" },
    { label: "Route", value: draft.route.trim() || "—" },
    { label: "Passengers", value: String(draft.passengers.length) },
    { label: "Total cost", value: preview.data?.cost ? moneyOrDash(preview.data.cost) : "—" },
    { label: "Total sale", value: preview.data?.sale ? moneyOrDash(preview.data.sale) : "—" },
    { label: "Profit", value: preview.data ? moneyOrDash(preview.data.profit) : "—", critical: !!preview.data && preview.data.profit.amount_minor < 0 },
    { label: "Still due", value: preview.data ? moneyOrDash(preview.data.due) : "—" },
  ];
  const nav = (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
      {at > 0 ? <Button key="back" type="button" size="control" variant="outline" onClick={() => setStep(STEPS[at - 1].value)}>Back</Button> : <span />}
      {step !== "purchase" ? (
        <Button key="next" type="button" size="control" variant="primary" onClick={() => setStep(STEPS[at + 1].value)}>Next</Button>
      ) : (
        <Button key="save" size="control" type="submit" variant="primary" disabled={save.isPending || unchanged}>
          {save.isPending ? "Saving…" : editing ? "Save changes" : options.is_finance ? "Save entry" : "Submit for Finance to confirm"}
        </Button>
      )}
    </div>
  );
  const panel = (value: Step, children: React.ReactNode) => (
    <TabsContent value={value} forceMount hidden={step !== value} data-step={value} className="mt-4">
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </TabsContent>
  );
  return (
    <>
      <form ref={formRef} id={id} noValidate aria-label={editing ? `Edit Ticket Sale Entry #${editing.number}` : "Ticket Sale Entry"} className="scroll-mt-20 grid gap-card-gap lg:grid-cols-[minmax(0,1fr)_16rem] xl:grid-cols-[minmax(0,1fr)_22rem]" onSubmit={event => { event.preventDefault(); submit(); }}>
        <Panel className="flex min-w-0 flex-col gap-4 self-start">
          {editing && (
            <Notice tone="action" title={`Editing Ticket Sale Entry #${editing.number}`}>
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>Changes to the costs, sale prices, amount received, purchased from, how the supplier was paid, customer paid into or status reverse this entry and save a corrected one.</span>
                <Button type="button" variant="outline" size="control-sm" onClick={onDone} disabled={save.isPending}>Cancel edit</Button>
              </span>
            </Notice>
          )}
          <Tabs value={step} onValueChange={value => setStep(value as Step)}>
            <TabsList aria-label="Entry steps" className="grid h-auto w-full grid-cols-2 justify-start rounded-none border-b border-border bg-transparent p-0 sm:flex sm:flex-wrap">
              {STEPS.map(s => <TabsTrigger key={s.value} value={s.value} className={STEP_TAB}>{s.label}</TabsTrigger>)}
            </TabsList>

            {panel("customer", <>
              <div role="radiogroup" aria-label="Channel" className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
                {(["direct", "b2b", "other"] as const).map(value => (
                  <Button key={value} type="button" role="radio" aria-checked={draft.channel === value} size="control-sm" variant={draft.channel === value ? "secondary" : "outline"} className={CHOICE}
                    onClick={() => set({ channel: value })}>{CHANNEL_LABEL[value]}</Button>
                ))}
              </div>
              {draft.channel === "b2b" && (
                <LabeledSelect id={`${id}-partner`} label="B2B partner" value={draft.partner} onChange={partner => set({ partner })}
                  options={[{ value: NONE, label: options.partners.length ? "Choose the partner" : "No partners yet" }, ...options.partners.map(partner => ({ value: partner.id, label: partner.name }))]} />
              )}
              <div className="flex flex-col gap-1.5">
                <span className="text-label font-medium text-muted-foreground">Customer</span>
                {draft.customer ? (
                  <div className="flex min-h-control items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3">
                    <span className="truncate font-medium" title={draft.customer.name}>{draft.customer.name}</span>
                    <Button type="button" variant="ghost" size="control-sm" onClick={() => set({ customer: null })} aria-label="Change customer"><X aria-hidden="true" /> Change</Button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="min-w-0 flex-1">
                      <PersonTypeahead id={`${id}-customer`} label="Find customer" kind="customer" placeholder="Name, phone, email, or passport or CNIC number"
                        emptyText="No saved customer matches. Add them as new." onPick={person => pickCustomer({ id: person.id, name: fullName(person) }, personFields(person))} />
                    </div>
                    <Button size="control" type="button" variant="outline" onClick={() => setAdding("customer")}><UserPlus aria-hidden="true" /> Add new</Button>
                  </div>
                )}
                {touched && !draft.customer && <p className="text-label text-status-critical-text">Find the customer, or add them as new.</p>}
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <FieldShell id={`${id}-sale-date`} label="Sale date" className="sm:w-60">
                  <DatePickerField id={`${id}-sale-date`} appearance="admin" value={draft.saleDate} max={todayPkt()} onChange={value => { if (value) set({ saleDate: value }); }} />
                </FieldShell>
                {canOldSale && (
                  <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 text-body">
                    <Checkbox checked={draft.oldSale} onCheckedChange={checked => set({ oldSale: checked === true })} />
                    <span>Old sale: record only, don't change balances</span>
                  </label>
                )}
              </div>
            </>)}

            {panel("trip", <>
              {/* issue 565: switching back to One-way clears the way back. */}
              <TripChoice value={draft.trip} className={CHOICE}
                onChange={trip => set(trip === "one_way" ? { trip, returnDate: "", returnFlight: "", returnDeparture: "" } : { trip })} />
              {group ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FieldShell id={`${id}-pnr`} label="Group booking reference or temporary PNR"><Input id={`${id}-pnr`} value={draft.pnr} maxLength={20} onChange={event => set({ pnr: event.target.value })} /></FieldShell>
                    <FieldShell id={`${id}-route`} label="Route"><Input id={`${id}-route`} value={draft.route} maxLength={80} placeholder={draft.trip === "return" ? "LHE-JED-LHE" : "LHE-JED"} onChange={event => set({ route: event.target.value })} /></FieldShell>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <FieldShell id={`${id}-airline`} label="Airline"><Input id={`${id}-airline`} value={draft.airline} maxLength={80} onChange={event => set({ airline: event.target.value })} /></FieldShell>
                    <FieldShell id={`${id}-flight`} label="Flight number"><Input id={`${id}-flight`} value={draft.flightNumber} maxLength={12} placeholder="SV739" onChange={event => set({ flightNumber: event.target.value })} /></FieldShell>
                    <FieldShell id={`${id}-departure`} label="Departure date and time"><DateTimeField id={`${id}-departure`} timeLabel="Departure time" value={draft.departure} onChange={departure => set({ departure })} /></FieldShell>
                  </div>
                  {draft.trip === "return" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FieldShell id={`${id}-return-flight`} label="Return flight number"><Input id={`${id}-return-flight`} value={draft.returnFlight} maxLength={12} placeholder="SV738" onChange={event => set({ returnFlight: event.target.value })} /></FieldShell>
                      <FieldShell id={`${id}-return-departure`} label="Return departure date and time"><DateTimeField id={`${id}-return-departure`} timeLabel="Return departure time" value={draft.returnDeparture} min={draft.departure || undefined} onChange={returnDeparture => set({ returnDeparture })} /></FieldShell>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className={cn("grid gap-3", draft.trip === "return" ? "sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]" : "sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
                    <FieldShell id={`${id}-route`} label="Route" className={draft.trip === "return" ? "sm:col-span-2 xl:col-span-1" : undefined}>
                      <Input id={`${id}-route`} value={draft.route} maxLength={80} placeholder={draft.trip === "return" ? "LHE-DXB-LHE" : "LHE-DXB"} onChange={event => set({ route: event.target.value })} />
                    </FieldShell>
                    <FieldShell id={`${id}-travel-date`} label="Travel date">
                      <DatePickerField id={`${id}-travel-date`} appearance="admin" value={draft.travelDate} onChange={value => set({ travelDate: value ?? "" })} />
                    </FieldShell>
                    {draft.trip === "return" && (
                      <FieldShell id={`${id}-return-date`} label="Return date">
                        <DatePickerField id={`${id}-return-date`} appearance="admin" value={draft.returnDate} min={draft.travelDate || undefined} onChange={value => set({ returnDate: value ?? "" })} />
                      </FieldShell>
                    )}
                  </div>
                  <FieldShell id={`${id}-pnr`} label="PNR" className="sm:w-60"><Input id={`${id}-pnr`} value={draft.pnr} maxLength={20} placeholder="ABC123" onChange={event => set({ pnr: event.target.value })} /></FieldShell>
                </>
              )}
            </>)}

            {panel("passengers", <>
              {draft.passengers.map((p, index) => {
                const field = `${id}-p${p.key}`;
                return (
                  <div key={p.key} role="group" aria-label={`Passenger ${index + 1}`} className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3">
                    <div className="flex min-h-control items-center justify-between gap-2">
                      <h2 className="text-body font-semibold">Passenger {index + 1}</h2>
                      {several && (
                        <Button type="button" variant="ghost" size="control-icon" className="text-status-critical-text" aria-label={`Remove passenger ${index + 1}`}
                          onClick={() => removePassenger(p.key)}><Trash2 aria-hidden="true" /></Button>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                      <FieldShell id={`${field}-name`} label="Passenger" className="flex-1">
                        {/* A typed name is kept; choosing a saved person also fills the document. */}
                        <PersonTypeahead id={`${field}-name`} label="Passenger" kind="traveler" placeholder="Name or passport or CNIC number" emptyText="No saved person matches."
                          value={p.name} onType={name => setPassenger(p.key, { name, personId: null })} onPick={person => setPassenger(p.key, personFields(person))} />
                      </FieldShell>
                      <Button size="control" type="button" variant="outline" onClick={() => setAdding(p.key)}><UserPlus aria-hidden="true" /> Add new</Button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <LabeledSelect id={`${field}-type`} label="Document type" value={p.documentType || "PSPT"} onChange={type => { if (type) setPassenger(p.key, { documentType: type as DocumentType }); }}
                        options={(["PSPT", "NATI"] as const).map(value => ({ value, label: DOCUMENT_LABEL[value] }))} />
                      <FieldShell id={`${field}-number`} label="Document number">
                        <Input id={`${field}-number`} value={p.documentNumber} maxLength={40} autoComplete="off" onChange={event => setPassenger(p.key, { documentNumber: event.target.value })} />
                      </FieldShell>
                      <FieldShell id={`${field}-expiry`} label="Document expiry">
                        <DatePickerField id={`${field}-expiry`} appearance="admin" value={p.documentExpiry} onChange={value => setPassenger(p.key, { documentExpiry: value ?? "" })} />
                      </FieldShell>
                      <FieldShell id={`${field}-ticket`} label="Ticket number (optional)">
                        <Input id={`${field}-ticket`} value={p.ticket} maxLength={30} onChange={event => setPassenger(p.key, { ticket: event.target.value })} />
                      </FieldShell>
                    </div>
                  </div>
                );
              })}
              <div>
                <Button type="button" variant="ghost" size="control" className="px-2 text-primary" disabled={draft.passengers.length >= 30} onClick={() => set({ passengers: [...draft.passengers, passenger()] })}>
                  <Plus aria-hidden="true" /> Add passenger
                </Button>
              </div>
            </>)}

            {panel("purchase", <>
              <div className="grid items-start gap-3 sm:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <label htmlFor={`${id}-purchase`} className="text-label font-medium text-muted-foreground">Purchased from</label>
                  <Select value={purchase} onValueChange={choosePurchase}>
                    <SelectTrigger id={`${id}-purchase`} className="h-control w-full min-w-0 rounded-md border-border bg-card px-3 text-body shadow-none">
                      <span className="truncate"><SelectValue placeholder="Choose supplier" /></span>
                    </SelectTrigger>
                    <SelectContent className="max-h-72">
                      <SelectItem value={DIRECT} className="text-body">{NO_PLATFORM_LABEL}</SelectItem>
                      {SOURCE_TYPES.map(type => {
                        const suppliers = options.suppliers.filter(supplier => supplier.source_type === type);
                        return suppliers.length > 0 && (
                          <SelectGroup key={type}>
                            <SelectLabel className="text-label text-muted-foreground">{SOURCE_TYPE_LABEL[type]}</SelectLabel>
                            {suppliers.map(supplier => <SelectItem key={supplier.id} value={supplier.id} className="text-body"><span className="block max-w-[18rem] truncate">{supplier.name}</span></SelectItem>)}
                          </SelectGroup>
                        );
                      })}
                      {gone && <SelectItem value={gone.id} className="text-body">{gone.name}</SelectItem>}
                    </SelectContent>
                  </Select>
                  {touched && !draft.sourceType && <p className="text-label text-status-critical-text">Choose who the ticket was purchased from.</p>}
                </div>
                {platform === "own_airline_id" && (
                  <p className="self-end text-body text-muted-foreground">Paid from the airline ID's balance: the cost is deducted from it when the entry is saved.</p>
                )}
                {platform && platform !== "own_airline_id" && (
                  <LabeledSelect id={`${id}-payment`} label="How you paid the supplier" value={draft.payment} onChange={payment => { if (payment) set({ payment: payment as Payment }); }}
                    options={(["balance", "bank_transfer", "unpaid"] as const).map(value => ({ value, label: SUPPLIER_PAYMENT_LABEL[value] }))}
                    note={draft.payment === "balance" ? "Deducted from your wallet with this supplier." : draft.payment === "unpaid" ? "Added to Unpaid to supplier until Finance marks it paid." : undefined} />
                )}
              </div>
              {platform && platform !== "own_airline_id" && draft.payment === "bank_transfer" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <LabeledSelect id={`${id}-paid-from`} label="Bank account" value={draft.paidFrom} onChange={paidFrom => set({ paidFrom })} options={accountOptions("Choose the account")} />
                  <FieldShell id={`${id}-paid-ref`} label="Transaction reference">
                    <Input id={`${id}-paid-ref`} value={draft.paidReference} maxLength={120} onChange={event => set({ paidReference: event.target.value })} />
                  </FieldShell>
                </div>
              )}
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
              {!total && draft.passengers.map((p, index) => (
                <div key={p.key} role="group" aria-label={`Amounts for passenger ${index + 1}`} className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-1">
                    <span className="text-label font-medium text-muted-foreground">Passenger</span>
                    <span className="flex h-control min-w-0 items-center rounded-md border border-border bg-muted/30 px-3 text-body">
                      <span className="truncate" title={p.name.trim() || undefined}>{p.name.trim() || `Passenger ${index + 1}`}</span>
                    </span>
                  </div>
                  <FieldShell id={`${id}-p${p.key}-cost`} label="Cost (Rs)" error={amountError(p.cost)}>
                    <Input id={`${id}-p${p.key}-cost`} inputMode="decimal" value={p.cost} placeholder="0" onChange={event => setPassenger(p.key, { cost: event.target.value })} />
                  </FieldShell>
                  <FieldShell id={`${id}-p${p.key}-sale`} label="Sale price (Rs)" error={amountError(p.sale)}>
                    <Input id={`${id}-p${p.key}-sale`} inputMode="decimal" value={p.sale} placeholder="0" onChange={event => setPassenger(p.key, { sale: event.target.value })} />
                  </FieldShell>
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
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldShell id={`${id}-received`} label="Amount received (Rs)" error={amountError(draft.received)}><Input id={`${id}-received`} inputMode="decimal" value={draft.received} placeholder="0" onChange={event => set({ received: event.target.value })} /></FieldShell>
                <LabeledSelect id={`${id}-account`} label="Customer paid into" value={draft.account} onChange={account => { set({ account }); if (options.cash_account?.id === account) setMoreOpen(true); }}
                  options={[...accountOptions("Not received yet"), ...(options.cash_account ? [{ value: options.cash_account.id, label: options.cash_account.name }] : [])]} />
              </div>
              <div className="flex flex-col gap-3">
                <Button type="button" variant="ghost" size="control" className="self-start px-2" aria-expanded={moreOpen} aria-controls={`${id}-more`} onClick={() => setMoreOpen(open => !open)}>
                  <ChevronDown aria-hidden="true" className={cn("transition-transform duration-150 motion-reduce:transition-none", moreOpen && "rotate-180")} /> More details
                </Button>
                <div id={`${id}-more`} hidden={!moreOpen} className={cn("gap-3 sm:grid-cols-2", moreOpen && "grid")}>
                  <FieldShell id={`${id}-supplier-ref`} label="Supplier booking reference (optional)">
                    <Input id={`${id}-supplier-ref`} value={draft.supplierRef} maxLength={40} placeholder="SPA-ZCP" onChange={event => set({ supplierRef: event.target.value })} />
                  </FieldShell>
                  {cash && (
                    <FieldShell id={`${id}-cash-note`} label="Cash note (optional)">
                      <Input id={`${id}-cash-note`} value={draft.cashNote} maxLength={200} placeholder="Who gave the cash" onChange={event => set({ cashNote: event.target.value })} />
                    </FieldShell>
                  )}
                  <FieldShell id={`${id}-notes`} label="Notes (optional)" className="sm:col-span-2"><Textarea id={`${id}-notes`} value={draft.notes} maxLength={1000} rows={2} onChange={event => set({ notes: event.target.value })} /></FieldShell>
                </div>
              </div>
              {editing?.ticket_status === "on_hold" && (
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body">
                  <Checkbox checked={draft.completeHold} onCheckedChange={checked => set({ completeHold: checked === true })} />
                  <span>Ticket issued (this entry is on hold)</span>
                </label>
              )}
              {editing && (
                <FieldShell id={`${id}-reason`} label="Reason for the change" error={touched && !reason.trim() ? "Say why the entry is being changed." : undefined}>
                  <Input id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
                </FieldShell>
              )}
              <div aria-live="polite" className="border-t border-border pt-3">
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
            </>)}
          </Tabs>
          {unchanged ? step === "purchase" && <p className="text-label text-muted-foreground">No changes yet.</p>
            : showProblems && problems.length > 0 && (touched || step === "purchase") && <Notice tone="critical" title="Can't save yet">{problems.join(" ")}</Notice>}
          {touched && missing && <Notice tone="critical">{missing.message}</Notice>}
          {save.error && <Notice tone="critical">{save.error.message}</Notice>}
          {nav}
        </Panel>
        <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <Panel aria-live="polite" aria-label="This sale" role="region" className="flex flex-col gap-2">
            <h2 className="text-body font-semibold">This sale</h2>
            <dl className="flex flex-col">
              {summary.map(row => (
                <div key={row.label} className="flex items-baseline justify-between gap-3 border-b border-border py-2 last:border-b-0">
                  <dt className="shrink-0 text-body text-muted-foreground">{row.label}</dt>
                  <dd className={cn("min-w-0 truncate font-semibold tabular-nums", row.critical && "text-status-critical-text")} title={row.value}>{row.value}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </form>
      {/* Outside the form: its own Save must not submit the entry. */}
      <PersonFormDialog open={adding !== null} onOpenChange={open => { if (!open) setAdding(null); }} onSaved={async (personId, message) => {
        const target = adding;
        setAdding(null);
        toast.success(message);
        const apply = (name: string, fields: Partial<PassengerDraft>) => {
          if (typeof target === "number") setPassenger(target, fields);
          else pickCustomer({ id: personId, name }, fields);
        };
        try {
          const person = await fetchPerson(personId);
          apply(fullName(person), personFields(person));
        } catch {
          apply("Saved customer", { name: "Saved customer", personId });
        }
      }} />
    </>
  );
}
