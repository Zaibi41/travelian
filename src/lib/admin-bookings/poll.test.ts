import { describe, expect, it } from "vitest";
import { pollAtExpiry } from "./poll";

const now = Date.parse("2026-11-30T10:00:00Z");
const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();

describe("pollAtExpiry", () => {
  it("is every minute when nothing is about to expire", () => {
    expect(pollAtExpiry([], now)).toBe(60_000);
    expect(pollAtExpiry([null, undefined, "bad", at(3600)], now)).toBe(60_000);
  });
  it("loads right after the next hold ends", () => {
    expect(pollAtExpiry([at(3600), at(20)], now)).toBe(21_000);
  });
  it("asks often just after an expiry, then goes back to every minute", () => {
    expect(pollAtExpiry([at(-5)], now)).toBe(10_000);
    expect(pollAtExpiry([at(-6 * 60)], now)).toBe(60_000);
  });
});
