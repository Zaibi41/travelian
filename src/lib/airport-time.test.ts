import { describe, expect, it } from "vitest";
import { airportTimestamp, hasOffset } from "./airport-time";

const COUNTRIES: Record<string, string> = { LHE: "PK", JED: "SA", LHR: "GB", JFK: "US" };
const at = (local: string, airport: string) => airportTimestamp(local, airport, (code) => COUNTRIES[code]);
const hours = (from: string, to: string) => (new Date(to).getTime() - new Date(from).getTime()) / 3_600_000;

describe("airport timestamps", () => {
  it("counts the time difference between the two airports", () => {
    expect(at("2027-01-11 02:50", "JED")).toBe("2027-01-11T02:50+03:00");
    expect(hours(at("2027-01-11 02:50", "JED")!, at("2027-01-11 09:55", "LHE")!)).toBeCloseTo(5 + 5 / 60);
    expect(hours(at("2026-12-28 21:20", "LHE")!, at("2026-12-29 01:35", "JED")!)).toBeCloseTo(6.25);
  });

  it("follows summer time", () => {
    expect(at("2027-07-01 12:00", "LHR")).toBe("2027-07-01T12:00+01:00");
    expect(at("2027-01-01 12:00", "LHR")).toBe("2027-01-01T12:00+00:00");
  });

  it("is unknown for a country with several zones, an unknown airport or a missing time", () => {
    expect(at("2027-01-01 12:00", "JFK")).toBeUndefined();
    expect(at("2027-01-01 12:00", "ZZZ")).toBeUndefined();
    expect(at("2027-01-01", "LHE")).toBeUndefined();
    expect(hasOffset("2027-01-01 12:00")).toBe(false);
    expect(hasOffset("2027-01-01T12:00+05:00")).toBe(true);
  });
});
