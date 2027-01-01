import { format } from "date-fns";
import { Clock } from "lucide-react";
import { useCountdown } from "@/components/admin/search/FlightsSearch";
import { expiryPill } from "@/components/admin/ui/expiry-pill";
import { formatDateTime, formatTimeLeft, isOpenHold } from "@/lib/admin-bookings/format";
import type { BookingStatuses } from "@/lib/admin-bookings/types";

/** "2h 15m left" that counts down live; the last minute in seconds, then "Expired". */
export function useTimeLeft(expiresAt?: string | null) {
  const countdown = useCountdown(expiresAt ?? undefined);
  if (!expiresAt || !countdown || !Number.isFinite(countdown.seconds)) return null;
  const { seconds } = countdown;
  return { over: seconds === 0, label: seconds > 0 && seconds < 120 ? `${Math.floor(seconds / 60) ? "1m " : ""}${seconds % 60}s left` : formatTimeLeft(expiresAt) };
}

/** A booking's hold expiry, highlighted while the hold is open: amber counting down, red once over. A booking that isn't
 *  on hold (issued, cancelled, expired) shows its plain date, or a dash where only the time left is shown.
 *  `show`: the date with the time left ("both") or the time left alone ("left"). `compact` writes the short form
 *  "2 Jan, 15:00 · 1d left"; with "left" it puts the short date before the time left. */
export function HoldExpiry({ expiresAt, statuses, show, compact = false }: { expiresAt?: string | null; statuses: BookingStatuses; show: "both" | "left"; compact?: boolean }) {
  const open = isOpenHold(statuses.booking);
  const left = useTimeLeft(open ? expiresAt : null);
  if (!left) return <>{show === "both" ? formatDateTime(expiresAt) : "—"}</>;
  const short = compact ? `${format(new Date(expiresAt!), "d MMM, HH:mm")} · ${left.label.replace(/^(\d+[dh]) \d+[hm] left$/, "$1 left")}` : null;
  // Paid in full past the hold time (a group fare waiting for its final PNR): not an expired hold.
  if (left.over && statuses.payment === "paid") return <>{show === "both" ? formatDateTime(expiresAt) : short ?? left.label}</>;
  return (
    <span className={expiryPill(left.over)}>
      <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0">{short ?? (show === "both" ? `${formatDateTime(expiresAt)} (${left.label})` : left.label)}</span>
    </span>
  );
}
