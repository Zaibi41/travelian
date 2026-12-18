import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input } from "@/components/ui/field";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { acceptQuotation, markupToMinor, priceChange, quotationError, reviseQuotation, type Money, type Quotation, type QuotationAccepted } from "@/lib/quotations";

const routeOf = (quotation: Quotation) => `${quotation.trip.origin} → ${quotation.trip.destination}`;
const minorToRs = (minor: number) => (minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2));

/** Revise: a new markup, valid-until time or customer name, and optionally the fare's current price. It goes back to a draft. */
export function ReviseDialog({ quotation, onClose }: { quotation: Quotation; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [customer, setCustomer] = useState(quotation.customer_name ?? "");
  const [markup, setMarkup] = useState(minorToRs(quotation.markup.amount_minor));
  const [validUntil, setValidUntil] = useState("");
  const [refresh, setRefresh] = useState(false);
  const [errors, setErrors] = useState<{ markup?: string; validUntil?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const markupMinor = markupToMinor(markup);
    const until = validUntil ? new Date(validUntil) : null;
    const next = {
      markup: markupMinor === null ? "Enter the markup as an amount in Rs, 0 or more." : undefined,
      validUntil: until && !Number.isFinite(until.getTime()) ? "Choose a valid date and time." : undefined,
    };
    setErrors(next);
    if (next.markup || next.validUntil) return;
    setPending(true);
    setError(null);
    try {
      await reviseQuotation(quotation.id, {
        customer_name: customer.trim() || null, markup_minor: markupMinor ?? 0, refresh_price: refresh,
        ...(until ? { valid_until: until.toISOString() } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: ["quotations"] });
      onClose();
    } catch (cause) {
      setError(quotationError(cause));
      setPending(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <form onSubmit={event => void save(event)} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Revise quotation</DialogTitle>
            <DialogDescription className="break-words">{routeOf(quotation)}. It goes back to Draft; share it again after saving.</DialogDescription>
          </DialogHeader>
          <FieldShell id="revise-customer" label="Customer name (optional)">
            <Input id="revise-customer" value={customer} maxLength={120} autoComplete="off" onChange={event => setCustomer(event.target.value)} />
          </FieldShell>
          <FieldShell id="revise-markup" label="Markup (Rs)" error={errors.markup}>
            <Input id="revise-markup" inputMode="decimal" value={markup} onChange={event => setMarkup(event.target.value)}
              aria-invalid={errors.markup ? true : undefined} aria-describedby={errors.markup ? "revise-markup-error" : undefined} />
          </FieldShell>
          <FieldShell id="revise-valid-until" label="Valid until" hint={`Now ${formatDateTime(quotation.valid_until)}. Leave empty to keep it. At most 30 days.`} error={errors.validUntil}>
            <Input id="revise-valid-until" type="datetime-local" value={validUntil} onChange={event => setValidUntil(event.target.value)}
              aria-invalid={errors.validUntil ? true : undefined} aria-describedby={errors.validUntil ? "revise-valid-until-error" : "revise-valid-until-hint"} />
          </FieldShell>
          <label className="flex min-h-11 items-center gap-2 text-body">
            <input type="checkbox" checked={refresh} onChange={event => setRefresh(event.target.checked)} className="h-4 w-4 accent-primary" />
            Use the fare's current price
          </label>
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button type="submit" size="control" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Accept: the gateway searches the same flights and fare again. If the price changed, nothing is accepted until the new price is accepted. */
export function AcceptDialog({ quotation, onClose }: { quotation: Quotation; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState<{ quoted: Money; current: Money; total: Money } | null>(null);
  const [done, setDone] = useState<QuotationAccepted | null>(null);

  const accept = async (acceptPriceChange: boolean) => {
    setPending(true);
    setError(null);
    try {
      setDone(await acceptQuotation(quotation.id, acceptPriceChange));
      setChanged(null);
      void queryClient.invalidateQueries({ queryKey: ["quotations"] });
    } catch (cause) {
      const change = priceChange(cause);
      if (change) setChanged(change);
      else setError(quotationError(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{done ? "Quotation accepted" : "Accept quotation"}</DialogTitle>
          <DialogDescription className="break-words">{routeOf(quotation)}{quotation.customer_name ? ` · ${quotation.customer_name}` : ""}</DialogDescription>
        </DialogHeader>
        {done ? (
          <p className="text-body">
            The fare is confirmed at <span className="font-semibold tabular-nums">{formatMoney(done.revalidation.current_total)}</span> in total.
          </p>
        ) : changed ? (
          <div role="alert" className="flex flex-col gap-1 rounded-md border border-status-action/40 bg-status-action-soft px-3 py-2 text-body text-status-action-text">
            <p className="font-semibold">The fare changed since this quotation was made.</p>
            <p className="tabular-nums">Fare: {formatMoney(changed.quoted)} → {formatMoney(changed.current)}</p>
            <p className="tabular-nums">New total with your markup: {formatMoney(changed.total)}</p>
          </div>
        ) : (
          <p className="text-body text-muted-foreground">The fare is checked with the supplier again before it is accepted. Total now: <span className="font-semibold tabular-nums text-foreground">{formatMoney(quotation.total)}</span>.</p>
        )}
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          {done ? <Button type="button" size="control" variant="primary" onClick={onClose}>Done</Button> : (
            <>
              <Button type="button" size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
              <Button type="button" size="control" variant="primary" disabled={pending} onClick={() => void accept(Boolean(changed))}>
                {pending ? "Checking the fare…" : changed ? "Accept the new price" : "Accept"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
