import { useId, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Button } from "@/components/ui/button";
import { LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { StatusBadge, Tag } from "@/components/ui/status-badge";
import { ChargesCard } from "@/components/admin/bookings/ServicingCharges";
import { Fact, FinanceForbidden, FinancePageHeader, isForbidden } from "@/components/admin/finance/FinanceShared";
import { useRole } from "@/contexts/RoleContext";
import { isAgencyRole } from "@/lib/admin-navigation";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { formatDate } from "@/lib/format-date";
import { paisaToInput, rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { CHANNEL_LABEL, SOURCE_TYPE_LABEL, TICKET_STATUS_LABEL, addTicketSaleCharge, fetchSaleOptions, fetchTicketSale, recordFeePayment, roleName, type TicketSaleDetail } from "@/lib/finance/ops-api";
import { VoidDialog } from "@/pages/TicketSaleEntryPage";

// One Ticket Sale Entry, read only (issue 472): what a manual entry in a Bookings list opens. The gateway sends only what
// this viewer may see, says whether Edit and Void apply (Super Admin), and refuses agency roles.
const STATE = {
  confirmed: { severity: "fine", label: "Confirmed" }, pending: { severity: "action", label: "Waiting for Finance" },
  rejected: { severity: "critical", label: "Rejected" }, reversed: { severity: "critical", label: "Reversed" }, deleted: { severity: "critical", label: "Voided" },
} as const;

export default function TicketSaleDetailsPage() {
  const agencyRole = isAgencyRole(useRole().currentRole);
  if (agencyRole) return <Navigate to="/admin/finance/ticket-sales" replace />;
  return <Details />;
}

function Details() {
  const number = Number(useParams().number);
  const navigate = useNavigate();
  const fromApp = useLocation().key !== "default";
  const [voiding, setVoiding] = useState(false);
  const valid = Number.isInteger(number) && number > 0;
  const entry = useQuery({ queryKey: ["finance", "ticket-sale", number], queryFn: ({ signal }) => fetchTicketSale(number, { signal }), enabled: valid, refetchOnMount: "always", retry: 1 });
  const data = entry.data;
  const title = `Ticket Sale Entry ${valid ? `TSE-${number}` : ""}`.trim();
  const back = (
    <Button type="button" variant="ghost" size="control" className="-ml-3 self-start" onClick={() => (fromApp ? navigate(-1) : navigate("/admin/bookings"))}>
      <ArrowLeft aria-hidden="true" /> Back
    </Button>
  );
  return (
    <div className="flex min-w-0 flex-col gap-4 animate-fade-in">
      {back}
      <FinancePageHeader title={title} description="A ticket sold outside the booking flow and entered by hand."
        action={data && (data.editable || data.can_void) ? (
          <div className="flex flex-wrap gap-2">
            {data.editable && <Button asChild variant="primary" size="control"><Link to="/admin/finance/ticket-sales" state={{ edit: data.editable }}><Pencil aria-hidden="true" /> Edit</Link></Button>}
            {data.can_void && <Button type="button" variant="destructive" size="control" onClick={() => setVoiding(true)}><Ban aria-hidden="true" /> Void</Button>}
          </div>
        ) : undefined} />
      {!valid && <Notice tone="critical">There is no entry with that number.</Notice>}
      {valid && entry.isPending && <LoadingCards count={2} label="Loading the entry" itemClassName="h-48" />}
      {isForbidden(entry.error) ? <FinanceForbidden>This entry isn't available for your role.</FinanceForbidden>
        : entry.error && !data && (
          <Notice tone="critical" role="alert">
            {entry.error.message} <button type="button" className="font-semibold underline" onClick={() => void entry.refetch()}>Try again</button>
          </Notice>
        )}
      {data && <Entry data={data} />}
      {voiding && data && <VoidDialog sale={data} onClose={() => setVoiding(false)} />}
    </div>
  );
}

/** "2027-01-14" → "14 Jan 2027". */
const money = (value: TicketSaleDetail["sale"]) => formatMoney(value);
const when = (value?: string | null) => (value ? formatDateTime(value) : "—");
const GRID = "grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4";

function Charges({ id, servicing }: { id: string; servicing: NonNullable<TicketSaleDetail["servicing"]> }) {
  const queryClient = useQueryClient();
  return (
    <ChargesCard payer={servicing.charge_payer} canRecord={servicing.can_record || !!servicing.can_correct} description="Saved as its own entry. The ticket sale entry is not changed."
      paidByBank={servicing.paid_by_bank && servicing.can_record} owed={servicing.owed_to_supplier}
      charges={servicing.charges.map(charge => ({ ...charge, type: charge.charge_type }))}
      save={async body => {
        await addTicketSaleCharge(id, body);
        await queryClient.invalidateQueries({ queryKey: ["finance"] });
      }} />
  );
}

/** A voided entry can't be edited: the customer's payment of its fee is recorded here (travelian#495). */
function FeePayment({ id, due }: { id: string; due: TicketSaleDetail["due"] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="control" className="self-start" onClick={() => setOpen(true)}>Record payment</Button>
      {open && <FeePaymentDialog id={id} due={due} onClose={() => setOpen(false)} />}
    </>
  );
}

function FeePaymentDialog({ id, due, onClose }: { id: string; due: TicketSaleDetail["due"]; onClose: () => void }) {
  const form = useId();
  const queryClient = useQueryClient();
  const options = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }) });
  const [amount, setAmount] = useState(paisaToInput(due.amount_minor));
  const [account, setAccount] = useState("none");
  const [reference, setReference] = useState("");
  const [touched, setTouched] = useState(false);
  const paisa = rupeesToPaisa(amount);
  const problem = !paisa ? "Enter the amount received." : account === "none" ? "Choose the account the money was received into." : null;
  const save = useMutation({
    mutationFn: () => recordFeePayment(id, { amount_minor: paisa!, account_id: account, reference: reference.trim() || null }),
    onSuccess: () => {
      toast.success("Payment recorded.");
      void queryClient.invalidateQueries({ queryKey: ["finance"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>The customer's payment of the fee on this voided entry ({money(due)} due). The entry is not changed.</DialogDescription>
        </DialogHeader>
        <form id={form} className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); setTouched(true); if (!problem) save.mutate(); }}>
          <FieldShell id={`${form}-amount`} label="Amount (Rs)"><Input id={`${form}-amount`} inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} /></FieldShell>
          <LabeledSelect id={`${form}-account`} label="Received into" value={account} onChange={setAccount}
            options={[{ value: "none", label: options.isPending ? "Loading…" : "Choose the account" }, ...(options.data?.accounts ?? []).map(a => ({ value: a.id, label: a.detail === "personal" ? `${a.name} (personal)` : a.name }))]} />
          <FieldShell id={`${form}-reference`} label="Transaction reference (optional)"><Input id={`${form}-reference`} value={reference} maxLength={120} onChange={event => setReference(event.target.value)} /></FieldShell>
          {touched && problem && <Notice tone="critical">{problem}</Notice>}
          {save.error && <Notice tone="critical">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={form} variant="primary" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Entry({ data }: { data: TicketSaleDetail }) {
  const several = data.passengers.length > 1;
  return (
    <>
      <Panel className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge severity={STATE[data.state].severity}>{STATE[data.state].label}</StatusBadge>
          <Tag>{TICKET_STATUS_LABEL[data.ticket_status]}</Tag>
          {data.corrects_number != null && <Link className="inline-flex min-h-11 items-center text-label font-medium text-primary underline" to={`/admin/finance/ticket-sales/${data.corrects_number}`}>Corrects TSE-{data.corrects_number}</Link>}
          {data.corrected_by_number != null && <Link className="inline-flex min-h-11 items-center text-label font-medium text-primary underline" to={`/admin/finance/ticket-sales/${data.corrected_by_number}`}>Replaced by TSE-{data.corrected_by_number}</Link>}
        </div>
        {data.rejected_reason && <Notice tone="critical" title="Rejected">{data.rejected_reason}</Notice>}
        <dl className={GRID}>
          <Fact label="PNR">{data.final_pnr ?? data.pnr ?? "—"}</Fact>
          <Fact label="Entry number">TSE-{data.number}</Fact>
          <Fact label="Customer">{data.customer_name}</Fact>
          <Fact label="Channel">{data.agency_name ?? CHANNEL_LABEL[data.channel]}</Fact>
          <Fact label="Route">{data.route ?? "—"}</Fact>
          <Fact label="Travel date">{data.departure_at ? formatDateTime(data.departure_at) : data.travel_date ? formatDate(data.travel_date) : "—"}</Fact>
          {(data.airline || data.flight_number) && <Fact label="Flight">{[data.airline, data.flight_number].filter(Boolean).join(" · ")}</Fact>}
          {data.return_date && <Fact label="Return date">{data.return_departure_at ? formatDateTime(data.return_departure_at) : formatDate(data.return_date)}</Fact>}
          {data.return_flight_number && <Fact label="Return flight">{data.return_flight_number}</Fact>}
          <Fact label="Booked on (PKT)">{when(data.booked_at)}</Fact>
          <Fact label="Issued on (PKT)">{when(data.issued_at)}</Fact>
          {data.ticketing_deadline && <Fact label="Ticketing deadline (PKT)">{when(data.ticketing_deadline)}</Fact>}
          {data.purchased_from && (
            <Fact label="Purchased from">{data.purchased_from}{data.supplier_type && <span className="block text-label font-normal text-muted-foreground">{SOURCE_TYPE_LABEL[data.supplier_type]}</span>}</Fact>
          )}
          {data.supplier_booking_ref && <Fact label="Supplier booking reference">{data.supplier_booking_ref}</Fact>}
          {data.cost && <Fact label="Cost">{money(data.cost)}</Fact>}
          <Fact label="Sale">{money(data.sale)}</Fact>
          <Fact label="Received">{money(data.received)}</Fact>
          {data.due.amount_minor > 0 && <Fact label="Still due">{money(data.due)}</Fact>}
          {data.servicing_charged && <Fact label="Reissue, void and penalty charges">{money(data.servicing_charged)}</Fact>}
          {data.fee_received && <Fact label="Fee payments received">{money(data.fee_received)}</Fact>}
          {data.profit && <Fact label="Profit">{money(data.profit)}</Fact>}
          {data.payment_account && <Fact label="Customer paid into">{data.payment_account}</Fact>}
          {data.cash_note && <Fact label="Cash note" className="break-words">{data.cash_note}</Fact>}
          {data.notes && <Fact label="Notes" className="sm:col-span-2 lg:col-span-4">{data.notes}</Fact>}
        </dl>
        {data.can_record_fee_payment && <FeePayment id={data.id} due={data.due} />}
      </Panel>
      {data.servicing && (data.state !== "deleted" || data.servicing.charges.length > 0) && <Charges id={data.id} servicing={data.servicing} />}
      <Panel className="flex flex-col gap-2">
        <PanelHeader title={several ? `Passengers (${data.passengers.length})` : "Passenger"} />
        <ul className="divide-y divide-border">
          {data.passengers.map((passenger, index) => (
            <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-body">
              <span className="min-w-0 break-words font-medium">{passenger.name}</span>
              <span className="text-label tabular-nums text-muted-foreground">
                {[passenger.ticket_number && `Ticket ${passenger.ticket_number}`, passenger.cost && `Cost ${money(passenger.cost)}`, `Sale ${money(passenger.sale)}`].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className="flex flex-col gap-2">
        <PanelHeader title="Change history" />
        {!data.history.length && <p className="text-label text-muted-foreground">No changes recorded.</p>}
        <ol className="divide-y divide-border">
          {data.history.map((event, index) => (
            <li key={index} className="py-2 text-body">
              <p className="font-medium">{event.label}{event.number !== data.number && ` (TSE-${event.number})`}</p>
              <p className="break-words text-label text-muted-foreground">
                {[formatDateTime(event.at), event.by_name, event.by_role && roleName(event.by_role)].filter(Boolean).join(" · ")}
              </p>
              {event.reason && <p className="break-words text-label">Reason: {event.reason}</p>}
            </li>
          ))}
        </ol>
      </Panel>
    </>
  );
}
