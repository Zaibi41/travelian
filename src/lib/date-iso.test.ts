import { describe, expect, it } from "vitest";
import { dayFirstToIso, isoToDayFirst, maskDayFirst } from "./date-iso";

describe("typed dates, day first (#155)", () => {
  it("adds the dashes as digits are typed", () => {
    expect(maskDayFirst("1")).toBe("1");
    expect(maskDayFirst("140")).toBe("14-0");
    expect(maskDayFirst("14031990")).toBe("14-03-1990");
    expect(maskDayFirst("14/03/1990999")).toBe("14-03-1990");
    expect(maskDayFirst("14-03-1990")).toBe("14-03-1990");
    expect(maskDayFirst("14 03 1990")).toBe("14-03-1990");
    expect(maskDayFirst("15/08/1990")).toBe("15-08-1990");
    expect(maskDayFirst("1/8/1990")).toBe("01-08-1990");
    expect(maskDayFirst("1/")).toBe("01-");
  });

  it("shows an ISO date day first", () => {
    expect(isoToDayFirst("2026-12-31")).toBe("31-12-2026");
    expect(isoToDayFirst("")).toBe("");
  });

  it("reads a whole real day, never month first", () => {
    expect(dayFirstToIso("14-03-1990")).toBe("1990-03-14");
    expect(dayFirstToIso("14/03/1990")).toBe("1990-03-14");
    expect(dayFirstToIso("14 03 1990")).toBe("1990-03-14");
    expect(dayFirstToIso("03-12-1990")).toBe("1990-12-03");
    expect(dayFirstToIso("31-02-1990")).toBeUndefined();
    expect(dayFirstToIso("14-13-1990")).toBeUndefined();
    expect(dayFirstToIso("14-03-19")).toBeUndefined();
  });
});
