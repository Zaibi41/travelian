import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingStatuses } from "@/lib/admin-bookings/types";
import { HoldExpiry } from "./HoldExpiry";

const held: BookingStatuses = { booking: "held", payment: "unpaid", issuance: "not_issued" };
const soon = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

describe("HoldExpiry", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("counts down live and turns to Expired by itself", () => {
    render(<HoldExpiry expiresAt={soon(50)} statuses={held} show="left" />);
    expect(screen.getByText("50s left").parentElement).toHaveClass("bg-status-action-soft");
    act(() => void vi.advanceTimersByTime(51_000));
    expect(screen.getByText("Expired").parentElement).toHaveClass("bg-status-critical-soft");
  });
  it("compact time left shows the exact expiry date and time first", () => {
    vi.setSystemTime(new Date(2027, 0, 1, 14, 0));
    const expiry = new Date(2027, 0, 2, 15, 0).toISOString();
    const { container, rerender } = render(<HoldExpiry expiresAt={expiry} statuses={held} show="left" compact />);
    expect(container).toHaveTextContent(/^2 Jan, 15:00 · 1d left$/);
    rerender(<HoldExpiry expiresAt={new Date(2027, 0, 1, 9, 0).toISOString()} statuses={{ ...held, payment: "paid" }} show="left" compact />);
    expect(container).toHaveTextContent(/^1 Jan, 09:00 · Expired$/);
    rerender(<HoldExpiry expiresAt={expiry} statuses={{ ...held, booking: "ticket_issued" }} show="left" compact />);
    expect(container).toHaveTextContent(/^—$/);
  });
  it("isn't highlighted when the booking isn't on hold, or is paid past its hold time", () => {
    const { container, rerender } = render(<HoldExpiry expiresAt={soon(50)} statuses={{ ...held, booking: "ticket_issued" }} show="left" />);
    expect(container).toHaveTextContent(/^—$/);
    rerender(<HoldExpiry expiresAt={soon(-50)} statuses={{ ...held, payment: "paid" }} show="both" />);
    expect(container.querySelector("span")).toBeNull();
  });
});
