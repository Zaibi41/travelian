import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Textarea } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { useRole } from "@/contexts/RoleContext";
import { formatMoney } from "@/lib/admin-bookings/format";
import { canAccessAdminPath, isAgencyRole } from "@/lib/admin-navigation";
import type { TicketPrefill } from "@/lib/pnr-converter";
import { acceptQuotation, getQuoteTerms, quotationError, recordQuotationReceived, saveQuoteTerms, type Quotation } from "@/lib/quotations";
import { Check, Field } from "./ManualFields";
import { minorToRs, rsToMinor } from "./manualQuoteForm";

const TICKET_SALES_PATH = "/admin/finance/ticket-sales";

const ticketPrefill = (quotation: Quotation): TicketPrefill => ({
  pnr: "", route: quotation.flights.length ? `${quotation.flights[0].origin}-${quotation.flights.map(flight => flight.destination).join("-")}` : "",
  travelDate: quotation.trip.departure_date,
  returnDate: quotation.trip.multi_city ? "" : quotation.trip.return_date ?? "", passengers: quotation.customer_name ? [quotation.customer_name] : [],
});

/** Accept a manual quotation: it is only marked Accepted. Nothing is held, booked or charged. */
export function AcceptManualDialog({ quotation, onClose }: { quotation: Quotation; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { currentRole, modules } = useRole();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The agency's own Ticket Sale Entry page takes nothing prefilled.
  const canEnterSale = !isAgencyRole(currentRole) && canAccessAdminPath(currentRole, TICKET_SALES_PATH, modules);
  const accept = async () => {
    setPending(true);
    setError(null);
    try {
      await acceptQuotation(quotation.id, false);
      void queryClient.invalidateQueries({ queryKey: ["quotations"] });
      setDone(true);
    } catch (cause) {
      setError(quotationError(cause));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{done ? "Quotation accepted" : "Accept quotation"}</DialogTitle>
          <DialogDescription className="break-words">
            {done ? "Nothing was held, booked or charged."
              : `Total ${formatMoney(quotation.total)}. It is marked Accepted. Nothing is held, booked or charged.`}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" size="control" variant="outline" onClick={onClose} disabled={pending}>{done ? "Done" : "Cancel"}</Button>
          {!done && <Button type="button" size="control" variant="primary" disabled={pending} onClick={() => void accept()}>{pending ? "Accepting…" : "Accept"}</Button>}
          {done && canEnterSale && (
            <Button asChild size="control" variant="primary">
              <Link to={TICKET_SALES_PATH} state={{ prefill: ticketPrefill(quotation) }}>Open Ticket Sale Entry</Link>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Amount received on a saved manual quotation. Only shown: nothing is posted to a ledger or wallet. */
export function ReceivedDialog({ quotation, onClose }: { quotation: Quotation; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(quotation.received?.amount_minor ? minorToRs(quotation.received.amount_minor) : "");
  const [show, setShow] = useState(quotation.show_balance ?? false);
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const minor = amount.trim() ? rsToMinor(amount) : 0;
    setFieldError(minor === null ? "Enter the amount in Rs, 0 or more." : undefined);
    if (minor === null) return;
    setPending(true);
    setError(null);
    try {
      await recordQuotationReceived(quotation.id, minor, show);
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
        <form noValidate onSubmit={event => void save(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Amount received</DialogTitle>
            <DialogDescription>Total {formatMoney(quotation.total)}. This is only shown on the quotation: nothing is posted to a ledger or wallet.</DialogDescription>
          </DialogHeader>
          <Field id="received" label="Amount received (Rs)" inputMode="decimal" value={amount} onChange={setAmount} error={fieldError} />
          <Check label="Print the amount received and balance due" checked={show} onChange={setShow} />
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button type="submit" size="control" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The terms printed at the foot of manual quotations: an agency's own, or Travelian's. */
export function QuoteTermsDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["quotation-terms"], queryFn: ({ signal }) => getQuoteTerms(signal), gcTime: 0 });
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const value = typed ?? query.data?.quote_terms ?? "";
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await saveQuoteTerms(value.trim() || null);
      void queryClient.invalidateQueries({ queryKey: ["quotation-terms"] });
      onClose();
    } catch (cause) {
      setError(quotationError(cause));
      setPending(false);
    }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <form noValidate onSubmit={event => void save(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Quote terms</DialogTitle>
            <DialogDescription>Printed at the foot of the image and PDF of quotes made with New quote.</DialogDescription>
          </DialogHeader>
          {query.error ? <p role="alert" className="text-body text-destructive">{quotationError(query.error, "The terms couldn't be loaded. Close and try again.")}</p>
            : query.isPending ? <Skeleton className="h-28" aria-label="Loading the terms" aria-busy="true" /> : (
              <FieldShell id="quote-terms" label="Terms (up to 300 characters)">
                <Textarea id="quote-terms" rows={5} maxLength={300} value={value} onChange={event => setTyped(event.target.value)} />
              </FieldShell>
            )}
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button type="submit" size="control" variant="primary" disabled={pending || !query.data}>{pending ? "Saving…" : "Save terms"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
