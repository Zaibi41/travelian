import { useId, useState } from "react";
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

// Booking > Fare tab (travelian issue 495): the airline's reissue, void and penalty charges, each its own entry. The sale is not
// changed; the gateway checks the Finance and cost permissions and takes the charges off the profit.
const TYPES = { reissue: "Reissue", void: "Void", penalty: "Penalty" } as const;
type ChargeType = keyof typeof TYPES;
const NONE = "none";

/** "-500" corrects an earlier entry. */
function signedPaisa(input: string): number | null {
  const text = input.trim();
  const paisa = rupeesToPaisa(text.replace(/^-/, ""));
  return paisa === null ? null : text.startsWith("-") ? -paisa : paisa;
}

export function ServicingCharges({ reference }: { reference: string }) {
  const [adding, setAdding] = useState(false);
  const finance = useQuery({ queryKey: ["finance", "booking", reference], queryFn: ({ signal }) => fetchBookingFinance(reference, { signal }), retry: false });
  // Without the Finance or cost permission the gateway refuses or leaves the charges out: nothing is shown.
  if (!finance.data?.supplier_charges) return null;
  const charges = finance.data.supplier_charges.filter(charge => charge.source in TYPES);
  return (
    <section aria-labelledby="servicing-charges-title" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="servicing-charges-title" className="text-section font-semibold">Airline charges and fees</h2>
        <Button size="control" type="button" variant="outline" onClick={() => setAdding(true)}><Plus aria-hidden="true" /> Record charge</Button>
      </div>
      {charges.length === 0 ? <p className="text-body text-muted-foreground">No reissue, void or penalty charges.</p> : (
        <ul className="flex flex-col divide-y divide-border">
          {charges.map(charge => (
            <li key={charge.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2">
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-body font-semibold">{TYPES[charge.source as ChargeType]}</p>
                <p className="break-words text-label text-muted-foreground">
                  {[charge.reason, charge.supplier_reference, formatDateTime(charge.recorded_at)].filter(Boolean).join(" · ")}
                </p>
              </div>
              <p className="text-body font-semibold tabular-nums">{formatMoney(charge.amount)}</p>
            </li>
          ))}
        </ul>
      )}
      {adding && <ChargeDialog reference={reference} onClose={() => setAdding(false)} />}
    </section>
  );
}

function ChargeDialog({ reference, onClose }: { reference: string; onClose: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [type, setType] = useState<string>(NONE);
  const [amount, setAmount] = useState("");
  const [airlineReference, setAirlineReference] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const paisa = signedPaisa(amount);
  const ready = type !== NONE && paisa !== null && !!reason.trim();
  const save = useMutation({
    mutationFn: () => addSupplierCharge(reference, {
      charge_type: type as ChargeType, amount_minor: paisa!, reason: reason.trim(), supplier_reference: airlineReference.trim() || null,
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
          <DialogDescription>Saved as its own entry and taken from the supplier balance. The sale is not changed and the customer or agency is not charged.</DialogDescription>
        </DialogHeader>
        <form id={id} className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); setTouched(true); if (ready) save.mutate(); }}>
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
