import { describe, expect, it } from "vitest";
import type { BookingRecord } from "@/lib/booking-store";
import { bookingGroup } from "./my-booking-groups";

const now = new Date(2026, 11, 28, 12, 0);
const booking = (over: Record<string, unknown>) => ({
  status: "held", flight: { date: "2026-12-29" }, gateway: { reference: "R", token: "t", live: true }, ...over,
}) as unknown as BookingRecord;

describe("My Bookings groups (#463)", () => {
  it.each([
    ["held", {}],
    ["held", { status: "pending_payment", holdExpiresAt: new Date(2026, 11, 28, 13, 0).toISOString() }],
    ["past", { holdExpiresAt: new Date(2026, 11, 28, 11, 0).toISOString() }],
    ["upcoming", { status: "requested" }],
    ["upcoming", { status: "payment_received" }],
    ["upcoming", { status: "ticket_issued", flight: { date: "Dec 28, 2026" } }],
    ["past", { status: "ticket_issued", flight: { date: "Dec 27, 2026" } }],
    ["past", { status: "cancelled" }],
    ["past", { status: "expired" }],
    ["upcoming", { gateway: undefined }],
    ["upcoming", { status: "confirmed", flight: { date: "TBA" } }],
    ["upcoming", { status: "confirmed", flight: undefined, hotel: { checkIn: "2026-12-26", checkOut: "2026-12-30" } }],
    ["past", { status: "confirmed", flight: undefined, hotel: { checkIn: "2026-12-20", checkOut: "2026-12-22" } }],
  ])("%s: %j", (group, over) => {
    expect(bookingGroup(booking(over), now)).toBe(group);
  });
});
