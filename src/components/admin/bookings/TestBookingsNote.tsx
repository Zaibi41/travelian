import { Info } from "lucide-react";

/** Test bookings are listed but left out of every count on purpose (issue 380); the page says so (issue 469).
 *  Nothing when there are none. */
export function TestBookingsNote({ count, where }: { count?: number | null; where: "in these numbers" | "on this page" }) {
  if (!count) return null;
  return (
    <p className="flex items-start gap-1.5 text-label text-muted-foreground">
      <Info aria-hidden="true" className="mt-px h-4 w-4 shrink-0 text-status-action" />
      <span>{count === 1 ? "1 test booking is" : `${count} test bookings are`} not counted {where}.</span>
    </p>
  );
}
