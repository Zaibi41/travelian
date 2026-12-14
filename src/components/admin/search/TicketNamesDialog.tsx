import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Notice } from "@/components/ui/feedback";
import type { TicketNamePreview } from "@/lib/ticket-names/api";

// Issue 333: passengers whose passport has only one name. The gateway makes each ticket name from the airline's rule; staff
// confirm it here before the seats are held. No rule for an airline (or airlines that differ) stops the booking.
export function TicketNamesDialog({ preview, busy, onConfirm, onCancel }: {
  preview: TicketNamePreview | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!preview) return null;
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onCancel(); }}>
      <DialogContent className="flex max-h-[85vh] w-[calc(100%-2rem)] max-w-lg flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle className="text-section">Confirm ticket names</DialogTitle>
          <DialogDescription className="text-body">
            {preview.can_continue ? "These passengers have only one name on the passport. This is how it is written on the ticket." : "Nothing can be booked yet."}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1">
          {preview.warnings?.map(warning => <Notice key={warning} tone="action" title="UAE">{warning}</Notice>)}
          {preview.passengers.map(passenger => (
            <section key={passenger.position} aria-label={passenger.passport_name} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border px-card py-3">
              <p className="truncate text-body text-muted-foreground" title={passenger.passport_name}>Passport name: <span className="font-medium text-foreground">{passenger.passport_name}</span></p>
              {passenger.status === "ok"
                ? <p className="break-words text-section font-semibold text-foreground">{passenger.ticket_name}</p>
                : <Notice tone="critical">{passenger.message}</Notice>}
              {passenger.airlines.length > 1 && (
                <ul className="flex flex-col gap-0.5 text-label text-muted-foreground">
                  {passenger.airlines.map(airline => (
                    <li key={airline.airline_code} className="break-words">
                      {airline.airline_name ?? airline.airline_code}: {airline.rule_found ? airline.ticket_name : "no rule"}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        <DialogFooter className="gap-2">
          <Button size="control" type="button" variant="outline" disabled={busy} onClick={onCancel}>{preview.can_continue ? "Cancel" : "Close"}</Button>
          {preview.can_continue && (
            <Button size="control" type="button" variant="primary" disabled={busy} onClick={onConfirm}>{busy ? "Sending…" : "Confirm ticket names"}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
