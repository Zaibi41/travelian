import { Notice } from "@/components/ui/feedback";

/** Group fares can't be cancelled through the supplier's API, so group bookings have no Cancel action. */
export const GROUP_NO_CANCEL_TEXT = "Cancellation is not available for group fares. Unpaid holds lapse at the supplier's expiry.";

export function GroupNoCancelNotice() {
  return (
    <p role="note" className="rounded-md border border-border bg-muted px-3 py-2 text-body text-foreground">{GROUP_NO_CANCEL_TEXT}</p>
  );
}

/** A booking the gateway cannot cancel at the supplier (manual_release_notice: its wording says who releases the seats).
 *  Amber while the hold runs, red once it has ended with the seats not released. */
export function ManualReleaseNotice({ text, held }: { text?: string | null; held?: boolean }) {
  if (!text) return null;
  return <Notice tone={held ? "action" : "critical"} title="This booking can't be cancelled from Travelian">{text}</Notice>;
}
