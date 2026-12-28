// #463: the Upcoming / Held / Past filter on My Bookings, from what the saved booking holds: its status, its hold time
// and its travel date (a flight's departure; a hotel's check-out). A flight record has no return date.
import { format } from "date-fns";
import type { BookingRecord } from "@/lib/booking-store";

export const BOOKING_GROUPS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "held", label: "Held" },
  { id: "past", label: "Past" },
] as const;

export type BookingGroup = (typeof BOOKING_GROUPS)[number]["id"];

/** "2026-12-29" for a stored travel date ("2026-12-29" or "Dec 29, 2026"); empty when unreadable. */
function travelDay(value?: string) {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : format(date, "yyyy-MM-dd");
}

/**
 * Past: cancelled or expired, a hold whose time has passed, or travel before today.
 * Held: otherwise on hold or waiting for payment.
 * Upcoming: everything else (requests, payment received, confirmed, ticket issued), including an unreadable date.
 */
export function bookingGroup(booking: BookingRecord, now: Date = new Date()): BookingGroup {
  if (booking.status === "cancelled" || booking.status === "expired") return "past";
  // A booking saved only in this browser was never held with an airline (it shows as a request).
  const held = Boolean(booking.gateway) && (booking.status === "held" || booking.status === "pending_payment");
  if (held && booking.holdExpiresAt && new Date(booking.holdExpiresAt).getTime() <= now.getTime()) return "past";
  const day = travelDay(booking.hotel?.checkOut ?? booking.flight?.date);
  if (day && day < format(now, "yyyy-MM-dd")) return "past";
  return held ? "held" : "upcoming";
}
