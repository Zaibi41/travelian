import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Notice } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { addSupplierCharge, fetchBookingFinance } from "@/lib/finance/api";
import { fetchSaleOptions } from "@/lib/finance/ops-api";
import type { components } from "@/lib/gateway/schema";

// Booking > Fare tab and Ticket Sale Entry details (travelian issue 495): the airline's reissue, void and penalty charges, each
// its own entry. The sale is not changed. The gateway decides who pays (agency wallet, Customer Dues or Travelian), words it,
// checks the Finance and cost permissions and works out the profit.
const TYPES = { reissue: "Reissue", void: "Void", penalty: "Penalty" } as const;
type ChargeType = keyof typeof TYPES;
const NONE = "none";

/** "-500" corrects an earlier entry. */
function signedPaisa(input: string): number | null {
  const text = input.trim();
  const paisa = rupeesToPaisa(text.replace(/^-/, ""));
  return paisa === null ? null : text.startsWith("-") ? -paisa : paisa;
}

export type ChargePayer = components["schemas"]["ChargePayerView"];
export type ChargeRow = {
  id: string; type: ChargeType; amount: components["schemas"]["BookingMoney"]; reason?: string | null; supplier_reference?: string | null;
  recorded_at: string; charged_to?: "agency" | "customer" | null; charged_to_name?: string | null;
};
export type ChargeInput = {
  charge_type: ChargeType; amount_minor: number; reason: string; supplier_reference: string | null;
  paid_account_id?: string; paid_reference?: string;
};

export function ServicingCharges({ reference }: { reference: string }) {
  const finance = useQuery({ queryKey: ["finance", "booking", reference], queryFn: ({ signal }) => fetchBookingFinance(reference, { signal }), retry: false });
  // Without the Finance or cost permission the gateway refuses or leaves the charges out: nothing is shown.
  if (!finance.data?.supplier_charges) return null;
  const payer = finance.data.charge_payer ?? undefined;
  return (
    <ChargesCard payer={payer} canRecord
      charges={finance.data.supplier_charges.filter(charge => charge.source in TYPES).map(charge => ({ ...charge, type: charge.source as ChargeType }))}
      description={payer ? "Saved as its own entry and taken from the supplier balance. The sale is not changed."
        : "Saved as its own entry and taken from the supplier balance. The sale is not changed and the customer or agency is not charged."}
      save={body => addSupplierCharge(reference, body)} />
  );
}

/** "Charged to Karachi Travels", or nothing when the gateway doesn't say who pays. */
function chargedTo(charge: ChargeRow, payer: ChargePayer | undefined): string | null {
  if (charge.charged_to) return `${charge.amount.amount_minor < 0 ? "Returned to" : "Charged to"} ${charge.charged_to_name ?? `the ${charge.charged_to}`}`;
  return payer ? "Travelian's cost" : null;
}

export function ChargesCard({ charges, payer, description, canRecord, paidByBank, owed, save }: {
  charges: ChargeRow[]; payer?: ChargePayer; description: string; canRecord: boolean; save: (body: ChargeInput) => Promise<unknown>;
  /** A new charge is transferred to the supplier's bank (not taken from a balance). */
  paidByBank?: boolean; owed?: components["schemas"]["BookingMoney"] | null;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <section aria-labelledby="servicing-charges-title" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="servicing-charges-title" className="text-section font-semibold">Airline charges and fees</h2>
        {canRecord && <Button size="control" type="button" variant="outline" onClick={() => setAdding(true)}><Plus aria-hidden="true" /> Record charge</Button>}
      </div>
      {charges.length === 0 ? <p className="text-body text-muted-foreground">No reissue, void or penalty charges.</p> : (
        <ul className="flex flex-col divide-y divide-border">
          {charges.map(charge => (
            <li key={charge.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2">
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-body font-semibold">{TYPES[charge.type]}</p>
                <p className="break-words text-label text-muted-foreground">
                  {[chargedTo(charge, payer), charge.reason, charge.supplier_reference, formatDateTime(charge.recorded_at)].filter(Boolean).join(" · ")}
                </p>
              </div>
              <p className="text-body font-semibold tabular-nums">{formatMoney(charge.amount)}</p>
            </li>
          ))}
        </ul>
      )}
      {owed && (
        <Notice tone="action">
          {formatMoney(owed)} still to be transferred to the supplier. Mark it paid under{" "}
          <Link className="font-medium underline" to="/admin/finance/supplier-balances">Supplier balances</Link>.
        </Notice>
      )}
      {adding && <ChargeDialog payer={payer} description={description} paidByBank={paidByBank} save={save} onClose={() => setAdding(false)} />}
    </section>
  );
}

function ChargeDialog({ payer, description, paidByBank, save: send, onClose }: {
  payer?: ChargePayer; description: string; paidByBank?: boolean; save: (body: ChargeInput) => Promise<unknown>; onClose: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [type, setType] = useState<string>(NONE);
  const [amount, setAmount] = useState("");
  const [airlineReference, setAirlineReference] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [paid, setPaid] = useState("unpaid");
  const [account, setAccount] = useState(NONE);
  const [transaction, setTransaction] = useState("");
  const paisa = signedPaisa(amount);
  const byBank = !!paidByBank && !amount.trim().startsWith("-"); // a minus moves no bank money
  const transferred = byBank && paid === "bank_transfer";
  const options = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }), enabled: transferred });
  const transferMissing = transferred && (account === NONE || !transaction.trim());
  const ready = type !== NONE && paisa !== null && !!reason.trim() && !transferMissing;
  const save = useMutation({
    mutationFn: () => send({
      charge_type: type as ChargeType, amount_minor: paisa!, reason: reason.trim(), supplier_reference: airlineReference.trim() || null,
      ...(transferred ? { paid_account_id: account, paid_reference: transaction.trim() } : {}),
    }),
    onSuccess: () => {
      toast.success("Charge recorded.");
      void queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
      void queryClient.invalidateQueries({ queryKey: ["finance"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record charge</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form id={id} className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); setTouched(true); if (ready) save.mutate(); }}>
          {payer && <Notice tone="info" title="Who pays">{amount.trim().startsWith("-") ? payer.correction_note : payer.note}</Notice>}
          <div>
            <LabeledSelect id={`${id}-type`} label="Type" value={type} onChange={setType}
              options={[{ value: NONE, label: "Choose" }, ...Object.entries(TYPES).map(([value, label]) => ({ value, label }))]} />
            {touched && type === NONE && <p role="alert" className="mt-1 text-label text-destructive">Choose reissue, void or penalty.</p>}
          </div>
          <FieldShell id={`${id}-amount`} label="Amount (Rs)" error={touched && paisa === null ? "Enter the amount. Use a minus to correct an earlier entry." : undefined}>
            <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} />
          </FieldShell>
          <FieldShell id={`${id}-reference`} label="Airline reference (optional)">
            <Input id={`${id}-reference`} value={airlineReference} maxLength={120} onChange={event => setAirlineReference(event.target.value)} />
          </FieldShell>
          <FieldShell id={`${id}-reason`} label="Reason" error={touched && !reason.trim() ? "Say why this charge is recorded." : undefined}>
            <Textarea id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
          </FieldShell>
          {byBank && (
            <LabeledSelect id={`${id}-paid`} label="Supplier payment" value={paid} onChange={setPaid}
              options={[{ value: "unpaid", label: "Not paid yet" }, { value: "bank_transfer", label: "Bank transfer" }]} />
          )}
          {transferred && (
            <>
              <LabeledSelect id={`${id}-account`} label="Bank account" value={account} onChange={setAccount}
                options={[{ value: NONE, label: options.isPending ? "Loading…" : "Choose the account" }, ...(options.data?.accounts ?? []).map(a => ({ value: a.id, label: a.detail === "personal" ? `${a.name} (personal)` : a.name }))]} />
              <FieldShell id={`${id}-transaction`} label="Transaction reference">
                <Input id={`${id}-transaction`} value={transaction} maxLength={120} onChange={event => setTransaction(event.target.value)} />
              </FieldShell>
              {touched && transferMissing && <Notice tone="critical">Choose the bank account and enter the transaction reference.</Notice>}
            </>
          )}
          {save.error && <Notice tone="critical">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="primary" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
