import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Notice } from "@/components/ui/feedback";
import { StatusBadge, Tag } from "@/components/ui/status-badge";
import { cancelAtSupplier, checkAtSupplier } from "@/lib/admin-bookings/api";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { GatewayError } from "@/lib/gateway/client";
import type { BookingDetail } from "@/lib/admin-bookings/types";
import { ReholdAtSupplier } from "./ReholdAtSupplier";

type Supplier = NonNullable<BookingDetail["supplier_booking"]>;

const CANCEL_STATE: Record<Supplier["cancel_state"], { label: string; severity?: "critical" | "action" | "fine" }> = {
  none: { label: "Not cancelled" },
  requested: { label: "Cancel requested, not confirmed yet", severity: "action" },
  confirmed: { label: "Cancelled at supplier", severity: "fine" },
  failed: { label: "Cancel failed", severity: "critical" },
};

/** The supplier's own booking (supplier-names permission; SooperFare or the test provider): its ids, cancel there, a read-only check, and Re-hold
 *  at SooperFare once the hold is gone (same fare; a new price is shown and needs the staff member's OK). */
export function SupplierBookingCard({ booking }: { booking: BookingDetail }) {
  const supplier = booking.supplier_booking!;
  // The gateway names the supplier: SooperFare, or the Travelian Test provider (issue 380).
  const name = supplier.supplier;
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const done = (state: Supplier) => {
    setProblem(null);
    setNote(state.cancel_state === "confirmed" ? `${name} confirms the booking is cancelled.`
      : state.cancel_state === "requested" ? `${name} accepted the cancel request but still shows the booking as active. Check again later.`
      : `Checked with ${name}.`);
    void queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
  };
  const failed = (error: unknown, fallback: string) => setProblem(error instanceof GatewayError ? error.message : fallback);
  const cancel = useMutation({
    mutationFn: () => cancelAtSupplier(booking.booking_id),
    onSuccess: state => { setConfirming(false); done(state as Supplier); },
    onError: error => { setConfirming(false); failed(error, "The cancel couldn't be sent. Nothing was changed."); },
  });
  const check = useMutation({
    mutationFn: () => checkAtSupplier(booking.booking_id),
    onSuccess: state => done(state as Supplier),
    onError: error => failed(error, `${name} couldn't be checked. Nothing was changed.`),
  });
  const [reholdPending, setReholdPending] = useState(false);
  const state = supplier.cancel_state === "confirmed" ? { ...CANCEL_STATE.confirmed, label: `Cancelled at ${name}` } : CANCEL_STATE[supplier.cancel_state];
  const busy = cancel.isPending || check.isPending || reholdPending;
  return (
    <section aria-labelledby="supplier-booking-title" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card px-card py-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="supplier-booking-title" className="font-display text-section font-semibold text-brand-navy">{name} booking</h2>
        <Tag>Admin only</Tag>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-body sm:grid-cols-2">
        <div className="min-w-0"><dt className="text-label text-muted-foreground">{name} order ref</dt><dd className="font-mono font-semibold">{supplier.order_ref ?? "—"}</dd></div>
        <div className="min-w-0"><dt className="text-label text-muted-foreground">{name} booking ID</dt><dd className="truncate font-mono" title={supplier.booking_id}>{supplier.booking_id}</dd></div>
        <div className="min-w-0"><dt className="text-label text-muted-foreground">Cancel</dt><dd>{state.severity ? <StatusBadge severity={state.severity}>{state.label}</StatusBadge> : state.label}
          {supplier.cancel_at && <span className="ml-2 text-label text-muted-foreground">{formatDateTime(supplier.cancel_at)}</span>}</dd></div>
        {supplier.status_at_supplier && <div className="min-w-0"><dt className="text-label text-muted-foreground">Status at {name}</dt><dd>{supplier.status_at_supplier}</dd></div>}
      </dl>
      {supplier.cancel_message && <Notice tone="critical">{supplier.cancel_message}</Notice>}
      {supplier.can_rehold && (
        <Notice tone="action" title={`The ${name} hold is gone`}>
          PNR {booking.pnr ?? "—"} is no longer held, so it can't be issued. Re-hold the same flights and fare for these travelers; you'll see the price before anything changes.
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        {supplier.can_rehold && (
          <ReholdAtSupplier booking={booking} disabled={busy} onOpen={() => setProblem(null)} onPendingChange={setReholdPending}
            onHeld={message => { setProblem(null); setNote(message); }} />
        )}
        {supplier.can_cancel && supplier.cancel_state !== "confirmed" && (
          <Button size="control" type="button" className="h-11 sm:h-10" variant="outline" disabled={busy} onClick={() => { setProblem(null); setConfirming(true); }}>Cancel at {name}</Button>
        )}
        <Button size="control" type="button" className="h-11 sm:h-10" variant="outline" disabled={busy} onClick={() => check.mutate()}>{check.isPending ? "Checking…" : `Check with ${name}`}</Button>
      </div>
      {note && !problem && <p role="status" className="text-body text-muted-foreground">{note}</p>}
      {problem && <p role="alert" className="text-body text-status-critical-text">{problem}</p>}
      <Dialog open={confirming} onOpenChange={open => { if (!cancel.isPending) setConfirming(open); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel this booking at {name}?</DialogTitle>
            <DialogDescription>
              {name} is asked to cancel PNR {booking.pnr ?? "—"} ({supplier.order_ref ?? supplier.booking_id}). The seats may be released and can't be
              held again at this price. The booking shows as Cancelled only once {name} confirms it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button size="control" type="button" className="h-11 sm:h-10" variant="outline" disabled={cancel.isPending} onClick={() => setConfirming(false)}>Keep booking</Button>
            <Button size="control" type="button" className="h-11 sm:h-10" variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{cancel.isPending ? "Cancelling…" : `Cancel at ${name}`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
