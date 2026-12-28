import { describe, expect, it } from "vitest";
import { formatDate, formatDateAndTime } from "./format-date";

describe("the app's date format (#467)", () => {
  it.each([
    ["2026-12-21", "21 Dec 2026"],
    ["2026-09-05", "5 Sep 2026"],
    ["2026-12-21T23:30", "21 Dec 2026"],
    ["2026-12-21 08:00:00", "21 Dec 2026"],
    ["Dec 29, 2026", "29 Dec 2026"],
    ["Date on request", "Date on request"],
  ])("%s → %s", (value, shown) => expect(formatDate(value)).toBe(shown));

  it("keeps the written time, converts a moment to the asked zone, and shows nothing for no value", () => {
    expect(formatDateAndTime("2026-12-21 08:05:00")).toBe("21 Dec 2026, 08:05");
    expect(formatDateAndTime("2026-12-21")).toBe("21 Dec 2026");
    expect(formatDateAndTime("2026-12-21T22:00:00Z", "Asia/Karachi")).toBe("22 Dec 2026, 03:00");
    expect(formatDate("2026-12-21T22:00:00Z", "Asia/Karachi")).toBe("22 Dec 2026");
    expect(formatDate(null)).toBe("");
    expect(formatDate(new Date(2026, 11, 21))).toBe("21 Dec 2026");
  });
});
