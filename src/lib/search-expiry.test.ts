import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { searchDeadline, useDeadlinePassed } from "./search-expiry";

describe("search expiry (issue 394)", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-20T09:00:00Z")); });
  afterEach(() => vi.useRealTimers());

  it("counts the gateway's seconds from when the answer arrived, else uses expires_at, else never expires", () => {
    const received = Date.now();
    expect(searchDeadline(received, { expires_in_seconds: 600, expires_at: "2020-01-01T00:00:00Z" })).toBe(received + 600_000);
    expect(searchDeadline(received, { expires_at: "2026-12-20T09:10:00Z" })).toBe(received + 600_000);
    expect(searchDeadline(received, {})).toBeNull();
    expect(searchDeadline(received, undefined)).toBeNull();
  });

  it("passes at the deadline", () => {
    const { result } = renderHook(() => useDeadlinePassed(Date.parse("2026-12-20T09:10:00Z")));
    act(() => { vi.advanceTimersByTime(599_000); });
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current).toBe(true);
  });

  it.each([["visibilitychange", document], ["focus", window], ["pageshow", window]] as const)(
    "shows at once on %s when no timer ran (background tab, sleeping computer)", (name, target) => {
      const deadline = Date.now() + 600_000;
      const { result } = renderHook(() => useDeadlinePassed(deadline));
      vi.setSystemTime(new Date("2026-12-20T11:00:00Z"));  // the clock moved, no tick fired
      act(() => { target.dispatchEvent(new Event(name)); });
      expect(result.current).toBe(true);
    });
});
