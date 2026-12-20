import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lastActive, markActive, useIdleSignOut } from "./idle-session";

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-20T10:00:00Z")); });
afterEach(() => vi.useRealTimers());
const minutes = (n: number) => vi.advanceTimersByTime(n * 60_000);

describe("idle sign-out", () => {
  it("does nothing when no limit is set", () => {
    const onIdle = vi.fn();
    renderHook(() => useIdleSignOut(null, onIdle));
    minutes(600);
    expect(onIdle).not.toHaveBeenCalled();
    expect(lastActive()).toBeNull();
  });
  it("signs out once after the limit, and activity (here or in another tab) postpones it", () => {
    const onIdle = vi.fn();
    renderHook(() => useIdleSignOut(10, onIdle));
    minutes(8);
    window.dispatchEvent(new Event("keydown"));
    minutes(8);
    markActive(); // another tab
    minutes(8);
    expect(onIdle).not.toHaveBeenCalled();
    minutes(3);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
  it("a tap after the computer slept past the limit does not revive the session", () => {
    const onIdle = vi.fn();
    renderHook(() => useIdleSignOut(10, onIdle));
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
    window.dispatchEvent(new Event("pointerdown"));
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});
