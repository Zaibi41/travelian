import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/admin-search/date-display", async (original) => ({ ...(await original<object>()), todayIso: () => "2026-11-29" }));

import { parseFlightSearch } from "./flights";
import { parseGroupSearch } from "./group-ticketing";
import { parseHotelSearch } from "./hotels";

const params = (query: string) => new URLSearchParams(query);

describe("a date from an old or shared link that has passed is dropped", () => {
  it("flights: departure before today is dropped; today and later stay; a return before the departure is dropped", () => {
    expect(parseFlightSearch(params("from=LHE&to=DXB&date=2026-11-24")).date).toBeUndefined();
    expect(parseFlightSearch(params("date=2026-11-29")).date).toBe("2026-11-29");
    expect(parseFlightSearch(params("trip=roundtrip&date=2026-12-05&return=2026-12-10")).returnDate).toBe("2026-12-10");
    expect(parseFlightSearch(params("trip=roundtrip&date=2026-12-05&return=2026-12-01")).returnDate).toBeUndefined();
    expect(parseFlightSearch(params("trip=roundtrip&date=2026-11-20&return=2026-11-25")).returnDate).toBeUndefined();
  });

  it("group ticketing and hotels too", () => {
    expect(parseGroupSearch(params("date=2026-11-28")).date).toBeUndefined();
    expect(parseGroupSearch(params("date=2026-12-01")).date).toBe("2026-12-01");
    const hotel = parseHotelSearch(params("in=2026-11-20&out=2026-11-29"));
    expect([hotel.checkIn, hotel.checkOut]).toEqual([undefined, undefined]);
    const later = parseHotelSearch(params("in=2026-11-29&out=2026-12-02"));
    expect([later.checkIn, later.checkOut]).toEqual(["2026-11-29", "2026-12-02"]);
  });
});
