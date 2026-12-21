import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GATEWAY_FLIGHT_PROVIDER, gatewayItineraryOffers, gatewayOffers, searchFlights } from "./travelian-api";
import { isGroupTicketingProvider } from "./provider-systems";
import { clearSession, setSession } from "./auth-session";

const fare = (id: string, name: string, rupees: number) => ({ id, name, baggage: "20 kg checked", selling_price: { amount_minor: rupees * 100, currency: "PKR" } });
const flight = (id: string, code: string, number: string, dep: string, fares: ReturnType<typeof fare>[]) => ({
  id, airline_code: code, airline_name: code === "PA" ? "Airblue" : "PIA", flight_number: number,
  departure_local: dep, arrival_local: dep.replace(/T(\d\d)/, (_, h) => `T${String(Number(h) + 2).padStart(2, "0")}`), duration_minutes: 120, stops: 0, fares,
});

describe("flights through the gateway", () => {
  beforeEach(() => vi.stubEnv("VITE_TRAVELIAN_GATEWAY_BASE_URL", "https://api.example.test"));
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("one-way: one offer per priced flight, fares as options, cheapest first", () => {
    const offers = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "KHI", destination: "LHE", flights: [
      flight("f1", "PA", "PA400", "2026-12-12T08:00", [fare("a", "Xtra", 25050), fare("b", "Value", 22050)]),
      flight("f2", "PK", "PK302", "2026-12-12T09:00", [{ id: "c", name: "Lite" } as never]),
    ] }] }, "Economy");
    expect(offers).toHaveLength(1); // a flight without a selling price is not offered
    expect(offers[0]).toMatchObject({ provider: GATEWAY_FLIGHT_PROVIDER, flightNumber: "PA400", duration: "2h 0m", fareBrand: "Value", price: { total: 22050 } });
    expect(offers[0].fareOptions?.map((o) => o.tier)).toEqual(["Value", "Xtra"]);
  });

  it("marks a flight whose fares are all Travelian test fares, and no other (travelian#432)", () => {
    const test = (id: string, name: string) => ({ ...fare(id, name, 20), test: true });
    const offers = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "KHI", destination: "LHE", flights: [
      flight("t1", "PA", "PA901", "2026-12-12T07:00", [test("a", "TEST Success"), test("b", "TEST Price change")]),
      flight("r1", "PK", "PK302", "2026-12-12T09:00", [fare("c", "Value", 22050)]),
    ] }] }, "Economy");
    const [first, second] = offers;
    expect(first.price.total).toBe(20);
    expect(first).toMatchObject({ testFlight: true });
    expect(first.fareOptions?.every((option) => option.test)).toBe(true);
    expect(second.testFlight).toBeUndefined();
    expect(second.fareOptions?.[0].test).toBeUndefined();
  });

  it("keeps the supplier's hold time on a fare when it sends one (gateway#227)", () => {
    const offers = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "KHI", destination: "LHE", flights: [
      flight("f1", "PK", "PK302", "2026-12-12T09:00", [Object.assign(fare("a", "Value", 22050), { time_limit: "1 hours for domestic" }), fare("b", "Xtra", 25050)]),
    ] }] }, "Economy");
    expect(offers[0].fareOptions?.map((o) => o.holdTime)).toEqual(["1 hours for domestic", undefined]);
  });

  it("round trip: pairs each outbound with the cheapest return of the same airline only", () => {
    const offers = gatewayOffers({ search_id: "s", status: "complete", journeys: [
      { direction: "outbound", origin: "KHI", destination: "LHE", flights: [flight("o1", "PA", "PA400", "2026-12-12T08:00", [fare("a", "Value", 22050)]),
                                                                            flight("o2", "PK", "PK302", "2026-12-12T09:00", [fare("b", "Lite", 24000)])] },
      { direction: "return", origin: "LHE", destination: "KHI", flights: [flight("r1", "PA", "PA401", "2026-12-15T11:00", [fare("c", "Value", 23000)]),
                                                                          flight("r2", "PA", "PA407", "2026-12-15T19:00", [fare("d", "Value", 21000)])] },
    ] }, "Economy");
    expect(offers).toHaveLength(1); // PIA has no return on PIA: not offered as a round trip
    expect(offers[0]).toMatchObject({ flightNumber: "PA400", returnDepartureTime: "2026-12-15T19:00", price: { total: 22050 + 21000 } });
  });

  it("keeps each flight of a connection and where and how long the passenger stays (#37, #83, #84)", () => {
    const twoStops = { ...flight("f1", "EY", "EY254 / EY11 / EY19", "2026-12-12T03:00", [fare("a", "Saver", 90000)]), stops: 2, stop_cities: ["AUH", "DOH"],
      duration_minutes: 900, segments: [
        { flight_number: "EY254", origin: "LHE", destination: "AUH", departure_local: "2026-12-12T03:00", arrival_local: "2026-12-12T05:30", duration_minutes: 210 },
        { flight_number: "EY11", origin: "AUH", destination: "DOH", departure_local: "2026-12-12T08:15", arrival_local: "2026-12-12T08:30", duration_minutes: 75, layover_minutes: 165 },
        { flight_number: "EY19", origin: "DOH", destination: "LHR", departure_local: "2026-12-12T10:00", arrival_local: "2026-12-12T15:00", duration_minutes: 420, layover_minutes: 90 },
      ] };
    const [offer] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "LHE", destination: "LHR", flights: [twoStops] }] }, "Economy");
    expect(offer.stops).toBe(2);
    expect(offer.segments?.map((s) => [s.flightNumber, s.origin, s.destination, s.duration])).toEqual([
      ["EY254", "LHE", "AUH", "3h 30m"], ["EY11", "AUH", "DOH", "1h 15m"], ["EY19", "DOH", "LHR", "7h 0m"]]);
    expect(offer.layovers).toEqual([
      { location: "AUH", duration: "2h 45m", arrivalTime: "2026-12-12T05:30", departureTime: "2026-12-12T08:15", nextFlightNumber: "EY11" },
      { location: "DOH", duration: "1h 30m", arrivalTime: "2026-12-12T08:30", departureTime: "2026-12-12T10:00", nextFlightNumber: "EY19" }]);
  });

  it("each flight of a connection has its own airline, and a codeshare names the airline that flies it", () => {
    const tk = { ...flight("f1", "TK", "TK715 / TK8050", "2026-12-05T06:00", [fare("a", "Economy", 150000)]), airline_name: "Turkish Airlines",
      stops: 1, stop_cities: ["IST"], segments: [
        { flight_number: "TK715", airline_code: "TK", airline_name: "Turkish Airlines", origin: "LHE", destination: "IST", departure_local: "2026-12-05T06:00", arrival_local: "2026-12-05T10:30" },
        { flight_number: "TK8050", airline_code: "TK", operating_code: "EY", operating_name: "Etihad Airways", origin: "IST", destination: "AUH",
          departure_local: "2026-12-05T13:55", arrival_local: "2026-12-05T19:25", layover_minutes: 205 },
      ] };
    const [offer] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "LHE", destination: "AUH", flights: [tk] }] }, "Economy");
    expect(offer.segments?.map((s) => [s.carrier, s.airline, s.operatingCarrier, s.operatingAirline])).toEqual([
      ["TK", "Turkish Airlines", null, null], ["TK", "Turkish Airlines", "EY", "Etihad Airways"]]);
    const mixed = { ...flight("f2", "PK", "PK303 / EY11", "2026-12-05T06:00", [fare("a", "Economy", 150000)]), stops: 1, stop_cities: ["AUH"], segments: [
      { flight_number: "PK303", airline_code: "PK", origin: "LHE", destination: "AUH" }, { flight_number: "EY11", airline_code: "EY", origin: "AUH", destination: "LHR" }] };
    const [both] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "LHE", destination: "LHR", flights: [mixed] }] }, "Economy");
    expect(both.segments?.map((s) => [s.carrier, s.airline])).toEqual([["PK", "PIA"], ["EY", "Etihad Airways"]]);
  });

  it("without flight-by-flight detail: the stop city alone, and one segment with the flight's own duration", () => {
    const oneStop = { ...flight("f1", "PA", "PA200", "2026-12-12T08:00", [fare("a", "Value", 22050)]), stops: 1, stop_cities: ["MUX"] };
    const [offer] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "KHI", destination: "LHE", flights: [oneStop] }] }, "Economy");
    expect(offer.layovers).toEqual([{ location: "MUX" }]);
    expect(offer.segments).toHaveLength(1);
    expect(offer.segments?.[0]).toMatchObject({ origin: "KHI", destination: "LHE", duration: "2h 0m" });
    const [direct] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "KHI", destination: "LHE",
      flights: [flight("f2", "PA", "PA400", "2026-12-12T08:00", [fare("a", "Value", 22050)])] }] }, "Economy");
    expect(direct.layovers).toEqual([]);
  });

  it("round trip: outbound and return flights in order; the stays listed are the outbound's", () => {
    const out = { ...flight("o1", "EY", "EY254 / EY11", "2026-12-12T03:00", [fare("a", "Saver", 90000)]), stops: 1, stop_cities: ["AUH"], segments: [
      { flight_number: "EY254", origin: "LHE", destination: "AUH", departure_local: "2026-12-12T03:00", arrival_local: "2026-12-12T05:30" },
      { flight_number: "EY11", origin: "AUH", destination: "LHR", departure_local: "2026-12-12T08:15", arrival_local: "2026-12-12T12:30", layover_minutes: 165 }] };
    const back = { ...flight("r1", "EY", "EY12 / EY255", "2026-12-20T09:00", [fare("b", "Saver", 80000)]), stops: 1, stop_cities: ["AUH"], segments: [
      { flight_number: "EY12", origin: "LHR", destination: "AUH", departure_local: "2026-12-20T09:00", arrival_local: "2026-12-20T19:00" },
      { flight_number: "EY255", origin: "AUH", destination: "LHE", departure_local: "2026-12-20T21:00", arrival_local: "2026-12-21T01:30", layover_minutes: 120 }] };
    const [offer] = gatewayOffers({ search_id: "s", status: "complete", journeys: [
      { direction: "outbound", origin: "LHE", destination: "LHR", flights: [out] },
      { direction: "return", origin: "LHR", destination: "LHE", flights: [back] }] }, "Economy");
    expect(offer.segments?.map((s) => s.flightNumber)).toEqual(["EY254", "EY11", "EY12", "EY255"]);
    expect(offer.layovers?.map((l) => [l.location, l.duration])).toEqual([["AUH", "2h 45m"]]);
  });

  it("searches the gateway's public route with the trip, never the old API, and keeps airport times", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ search_id: "s1", status: "complete", journeys: [
      { direction: "outbound", origin: "KHI", destination: "LHE", flights: [flight("f1", "PA", "PA400", "2026-12-12T08:00", [fare("a", "Value", 22050)])] },
    ] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await searchFlights({ tripType: "oneway", from: "Karachi (KHI)", to: "LHE", departureDate: "2026-12-12", cabin: "Economy", currency: "PKR",
      passengers: { adults: 2, children: 1, infants: 0 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.example.test/v1/public/flights/search");
    expect(JSON.parse(init.body)).toMatchObject({ origin: "KHI", destination: "LHE", departure_date: "2026-12-12", return_date: null, adults: 2, children: 1, cabin: "economy" });
    expect(result.flights[0]).toMatchObject({ provider: "travelian", flightNumber: "PA400", departureTime: "2026-12-12 08:00", price: 22050 });
  });

  it("round trip: each fare keeps the outbound and the return baggage separately for the Baggage tab (#123)", () => {
    const bag = (id: string, name: string, rupees: number, baggage: string, baggage_detail: string) =>
      ({ id, name, baggage, baggage_detail, selling_price: { amount_minor: rupees * 100, currency: "PKR" } });
    const [offer] = gatewayOffers({ search_id: "s", status: "complete", journeys: [
      { direction: "outbound", origin: "KHI", destination: "LHE", flights: [flight("o1", "PA", "PA400", "2026-12-12T08:00", [
        bag("a", "Value", 22050, "7 kg", "7 kg hand carry only, no checked bag"), bag("b", "Flexi", 25050, "7+20 kg", "7 kg hand carry + 20 kg checked")])] },
      { direction: "return", origin: "LHE", destination: "KHI", flights: [flight("r1", "PA", "PA401", "2026-12-15T11:00", [
        bag("c", "Value", 21000, "7+30 kg", "7 kg hand carry + 30 kg checked")])] },
    ] }, "Economy");
    expect(offer.fareOptions?.map((o) => [o.tier, o.bags, o.legBags])).toEqual([
      ["Value", "7 kg / 7+30 kg", [{ label: "Outbound", bags: "7 kg", bagsDetail: "7 kg hand carry only, no checked bag" },
                                   { label: "Return", bags: "7+30 kg", bagsDetail: "7 kg hand carry + 30 kg checked" }]],
      ["Flexi", "7+20 kg / 7+30 kg", [{ label: "Outbound", bags: "7+20 kg", bagsDetail: "7 kg hand carry + 20 kg checked" },
                                       { label: "Return", bags: "7+30 kg", bagsDetail: "7 kg hand carry + 30 kg checked" }]],
    ]);
    const [oneWay] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "KHI", destination: "LHE",
      flights: [flight("o1", "PA", "PA400", "2026-12-12T08:00", [fare("a", "Value", 22050)])] }] }, "Economy");
    expect(oneWay.fareOptions?.[0].legBags).toBeUndefined(); // one flight: the fare's own baggage is all there is
  });

  it("round trip: every outbound + return fare pair, so the website can offer a fare per direction", () => {
    const bag = (id: string, name: string, rupees: number, baggage: string, refundable?: boolean) =>
      ({ id, name, baggage, refundable, selling_price: { amount_minor: rupees * 100, currency: "PKR" } });
    const [offer] = gatewayOffers({ search_id: "s", status: "complete", journeys: [
      { direction: "outbound", origin: "LHE", destination: "DXB", flights: [flight("o1", "PA", "PA410", "2026-12-23T02:10", [
        bag("ov", "Value", 68698, "7 kg", true), bag("of", "Flexi", 70446, "7+20 kg", true)])] },
      { direction: "return", origin: "DXB", destination: "LHE", flights: [flight("r1", "PA", "PA411", "2026-12-31T15:45", [
        bag("rv", "Value", 44840, "7 kg", false), bag("rf", "Flexi", 46588, "7+20 kg", true)])] },
    ] }, "Economy");
    // The fares offered so far (each outbound fare with the cheapest return) are unchanged.
    expect(offer.fareOptions?.map((o) => o.gatewayFareIds)).toEqual([["ov", "rv"], ["of", "rv"]]);
    expect(offer.fareCombos?.map((o) => [o.tier, o.gatewayFareIds, o.price.total, o.refundable])).toEqual([
      ["Value", ["ov", "rv"], 68698 + 44840, false],
      ["Value + Flexi", ["ov", "rf"], 68698 + 46588, true],
      ["Flexi + Value", ["of", "rv"], 70446 + 44840, false],
      ["Flexi", ["of", "rf"], 70446 + 46588, true],
    ]);
    // Each direction keeps its own price, so the website can show a fare per sector.
    expect(offer.fareCombos?.[1].legFares).toMatchObject([{ tier: "Value", bags: "7 kg checked", price: 68698 }, { tier: "Flexi", bags: "7+20 kg", price: 46588 }]);
    const [oneWay] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "LHE", destination: "DXB",
      flights: [flight("o1", "PA", "PA410", "2026-12-23T02:10", [fare("a", "Value", 68698)])] }] }, "Economy");
    expect(oneWay.fareCombos).toBeUndefined();
  });

  it("round trip (SooperFare pairs): every pair the gateway sells, mixed fares included; multi-city keeps one fare on every flight", () => {
    const leg = (name: string, baggage: string) => ({ name, baggage });
    const sell = (id: string, ids: string[], name: string, rupees: number, legs: ReturnType<typeof leg>[]) =>
      ({ id, fare_ids: ids, name, selling_price: { amount_minor: rupees * 100, currency: "PKR" }, legs });
    const view = { search_id: "s", status: "complete" as const, journeys: [], itineraries: [{ id: "i1",
      flights: [flight("o", "PA", "PA410", "2026-12-23T02:10", []), flight("r", "PA", "PA411", "2026-12-31T15:45", [])],
      fares: [sell("a", ["v1", "v2"], "Value", 113538, [leg("Value", "7 kg"), leg("Value", "7 kg")]),
              sell("b", ["v1", "f2"], "Value + Flexi", 115286, [leg("Value", "7 kg"), leg("Flexi", "7+20 kg")])] }] };
    const legs = [{ origin: "LHE", destination: "DXB" }, { origin: "DXB", destination: "LHE" }];
    const [roundTrip] = gatewayItineraryOffers(view, "Economy", legs, true);
    expect(roundTrip.fareOptions?.map((o) => o.tier)).toEqual(["Value"]);
    expect(roundTrip.fareCombos?.map((o) => [o.gatewayFareIds, o.price.total, o.legFares?.map((item) => item.tier)])).toEqual([
      [["v1", "v2"], 113538, ["Value", "Value"]], [["v1", "f2"], 115286, ["Value", "Flexi"]]]);
    const [multiCity] = gatewayItineraryOffers(view, "Economy", legs);
    expect(multiCity.fareCombos).toBeUndefined();

    // The gateway's part of the pair's price for each direction (LHE-DXB alone) is kept for the fare tiles.
    const priced = { ...view, itineraries: [{ ...view.itineraries[0], fares: [{ ...view.itineraries[0].fares[0], legs: [
      { name: "Value", baggage: "7 kg", selling_price: { amount_minor: 6_869_800, currency: "PKR" }, total_price: { amount_minor: 13_739_600, currency: "PKR" } },
      { name: "Value", baggage: "7 kg", selling_price: { amount_minor: 4_484_000, currency: "PKR" } }] }] }] };
    const [pair] = gatewayItineraryOffers(priced, "Economy", legs, true);
    expect(pair.fareCombos?.[0].legFares).toMatchObject([{ price: 68698, allTravelersTotal: 137396 }, { price: 44840 }]);
    expect(pair.fareCombos?.[0].legFares?.[1].allTravelersTotal).toBeUndefined();
  });

  describe("signed in (admin and agency screens, #130)", () => {
    beforeEach(() => setSession({ email: "agency@example.invalid", name: "Agency", groups: ["agency_owner"], accessToken: "agency-token",
      createdAt: new Date().toISOString(), expiresAt: Date.now() + 60_000 }));
    afterEach(() => clearSession());
    const input = { tripType: "roundtrip" as const, from: "KHI", to: "Lahore (LHE)", departureDate: "2026-12-12", returnDate: "2026-12-15",
      cabin: "Premium Economy", currency: "PKR", passengers: { adults: 2, children: 0, infants: 1 } };
    // A super admin's answer: supplier fields present. Agency roles never get them (the gateway leaves them out); either
    // way the mapped flights carry none of them.
    const answer = { search_id: "s2", expires_at: "2026-12-12T08:15:00Z", status: "complete", providers: [{ name: "sooperfare", status: "responded" }], journeys: [
      { direction: "outbound", origin: "KHI", destination: "LHE", flights: [flight("o1", "PA", "PA400", "2026-12-12T08:00", [
        { ...fare("a", "Value", 22050), supplier: "sooperfare", supplier_cost: { amount_minor: 2_100_000, currency: "PKR" } } as ReturnType<typeof fare>])] },
      { direction: "return", origin: "LHE", destination: "KHI", flights: [flight("r1", "PA", "PA401", "2026-12-15T11:00", [fare("c", "Value", 23000)])] },
    ] };

    it("searches the signed-in route with the user's token, never the public route or the old API", async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(answer), { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const result = await searchFlights(input, undefined, { signedIn: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.example.test/v1/live-ticketing/flights/search");
      expect(init.method).toBe("POST");
      expect(init.headers.Authorization).toBe("Bearer agency-token");
      expect(JSON.parse(init.body)).toEqual({ origin: "KHI", destination: "LHE", departure_date: "2026-12-12", return_date: "2026-12-15",
        adults: 2, children: 0, infants: 1, cabin: "premium_economy", currency: "PKR" });
      expect(result.searchId).toBe("s2");
      expect(result.flights).toHaveLength(1);
      expect(result.flights[0]).toMatchObject({ provider: GATEWAY_FLIGHT_PROVIDER, flightNumber: "PA400", price: 22050 + 23000, gatewaySearchId: "s2" });
      expect(result.flights[0].fareOptions?.[0]).toMatchObject({ tier: "Value", gatewayFareIds: ["a", "c"] });
      expect(JSON.stringify(result)).not.toMatch(/sooperfare|supplier|2100000|"providers"/i);
    });

    it("shows the gateway's sentence when the search fails, and a role refusal as a refusal", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "Search access denied." }), { status: 403 })));
      await expect(searchFlights(input, undefined, { signedIn: true })).rejects.toMatchObject({ kind: "forbidden" });
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "Pick a later date." }), { status: 422 })));
      await expect(searchFlights(input, undefined, { signedIn: true })).rejects.toThrow("Pick a later date.");
    });

    it("an unavailable answer has no flights", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ search_id: "s3", expires_at: "2026-12-12T08:15:00Z", status: "unavailable", journeys: [] }), { status: 200 })));
      expect((await searchFlights(input, undefined, { signedIn: true })).flights).toEqual([]);
    });

    it("without a session nothing is sent", async () => {
      clearSession();
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      await expect(searchFlights(input, undefined, { signedIn: true })).rejects.toMatchObject({ kind: "unauthorized" });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("multi-city: sends every flight, and each itinerary is one offer with whole-trip fares and one fare id per flight", async () => {
      const multi = { search_id: "m1", expires_at: "2026-12-12T08:15:00Z", status: "complete", journeys: [], itineraries: [{
        id: "i1", flights: [{ ...flight("a", "PA", "PA410", "2026-12-20T08:00", []), stops: 0 }, { ...flight("b", "PA", "PA211", "2026-12-27T09:00", []), stops: 1 }],
        fares: [
          { id: "m", fare_ids: ["v1", "x2"], name: "Value + Flexi", selling_price: { amount_minor: 11_000_000, currency: "PKR" },
            legs: [{ name: "Value", baggage: "20 kg" }, { name: "Flexi", baggage: "20 kg" }] },
          { id: "x", fare_ids: ["x1", "x2"], name: "Flexi", selling_price: { amount_minor: 12_000_000, currency: "PKR" }, legs: [{ name: "Flexi", baggage: "20 kg" }, { name: "Flexi", baggage: "20 kg" }] },
          { id: "v", fare_ids: ["v1", "v2"], name: "Value", selling_price: { amount_minor: 10_470_200, currency: "PKR" },
            total_price: { amount_minor: 20_940_400, currency: "PKR" }, passenger_prices: [{ type: "ADT", count: 2, selling_each: { amount_minor: 10_470_200, currency: "PKR" } }],
            legs: [{ name: "Value", baggage: "20 kg" }, { name: "Value", baggage: "30 kg" }] },
        ] }] };
      const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(multi), { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);
      const result = await searchFlights({ ...input, tripType: "multicity", segments: [
        { from: "Lahore (LHE)", to: "DXB", date: "2026-12-20" }, { from: "DXB", to: "Karachi (KHI)", date: "2026-12-27" }] }, undefined, { signedIn: true });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ origin: "LHE", destination: "DXB", departure_date: "2026-12-20", return_date: null,
        legs: [{ origin: "LHE", destination: "DXB", departure_date: "2026-12-20" }, { origin: "DXB", destination: "KHI", departure_date: "2026-12-27" }] });
      expect(result.flights).toHaveLength(1);
      const [offer] = result.flights;
      expect(offer).toMatchObject({ origin: "LHE", destination: "KHI", flightNumber: "PA410 / PA211", stops: 1, price: 104702, gatewaySearchId: "m1" });
      expect(offer.segments?.map((segment) => [segment.origin, segment.destination])).toEqual([["LHE", "DXB"], ["DXB", "KHI"]]);
      expect(offer.fareOptions?.map((option) => [option.tier, option.gatewayFareIds])).toEqual([["Value", ["v1", "v2"]], ["Flexi", ["x1", "x2"]]]);
      expect(offer.fareOptions?.[0]).toMatchObject({ bags: "20 kg checked / 30 kg checked", allTravelersTotal: 209404, travelerCount: 2 });
      expect(offer.fareOptions?.[0].legBags?.map((leg) => leg.label)).toEqual(["Flight 1", "Flight 2"]);
    });

    it("round trip: SooperFare's pairs are offers at the pair's own price, next to other suppliers' outbound + return", async () => {
      const pair = { id: "p1", flights: [{ ...flight("qo", "QR", "QR629", "2026-12-25T04:00", []), airline_name: "Qatar Airways" },
                                         { ...flight("qr", "QR", "QR628", "2026-12-30T20:00", []), airline_name: "Qatar Airways" }],
        fares: [{ id: "e", fare_ids: ["e1", "e2"], name: "Economy Classic", selling_price: { amount_minor: 28_373_200, currency: "PKR" },
                  legs: [{ name: "Economy Classic", baggage: "30 kg" }, { name: "Economy Classic", baggage: "30 kg" }] }] };
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...answer, itineraries: [pair] }), { status: 200 })));
      const result = await searchFlights(input, undefined, { signedIn: true });
      const qatar = result.flights.find((item) => item.flightNumber === "QR629");
      expect(qatar).toMatchObject({ origin: "KHI", destination: "LHE", price: 283732, returnDepartureTime: "2026-12-30 20:00" });
      expect(qatar?.fareOptions?.[0]).toMatchObject({ gatewayFareIds: ["e1", "e2"] });
      expect(qatar?.fareOptions?.[0].legBags?.map((leg) => leg.label)).toEqual(["Outbound", "Return"]);
      expect(result.flights.find((item) => item.flightNumber === "PA400")).toMatchObject({ price: 22050 + 23000 });
    });

    it("multi-city with a missing flight is refused before any call", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      await expect(searchFlights({ ...input, tripType: "multicity", segments: [{ from: "LHE", to: "DXB", date: "2026-12-20" }] }, undefined, { signedIn: true }))
        .rejects.toThrow(/at least two flights/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it("#113: keeps the gateway's total for all travelers; a round trip adds its two totals; none when a leg has none", () => {
    const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
    const total = (id: string, name: string, adult: number, child: number) => ({
      ...fare(id, name, adult), total_price: money(adult * 2 + child),
      passenger_prices: [{ type: "ADT" as const, count: 2, selling_each: money(adult) }, { type: "CHD" as const, count: 1, selling_each: money(child) }],
    });
    const [oneWay] = gatewayOffers({ search_id: "s", status: "complete", journeys: [{ direction: "outbound", origin: "KHI", destination: "LHE",
      flights: [flight("o1", "PA", "PA400", "2026-12-10T08:00", [total("a", "Value", 21828, 19174), fare("b", "Xtra", 25000)])] }] }, "Economy");
    expect(oneWay.fareOptions?.[0]).toMatchObject({ tier: "Value", price: { total: 21828 }, allTravelersTotal: 62830, travelerCount: 3 });
    expect(oneWay.fareOptions?.[1].allTravelersTotal).toBeUndefined(); // the gateway sent no total: none is made up

    const [roundTrip] = gatewayOffers({ search_id: "s", status: "complete", journeys: [
      { direction: "outbound", origin: "KHI", destination: "LHE", flights: [flight("o1", "PA", "PA400", "2026-12-10T08:00", [total("a", "Value", 21828, 19174)])] },
      { direction: "return", origin: "LHE", destination: "KHI", flights: [flight("r1", "PA", "PA401", "2026-12-15T11:15", [total("c", "Value", 23746, 20613)])] },
    ] }, "Economy");
    expect(roundTrip.fareOptions?.[0]).toMatchObject({ price: { total: 21828 + 23746 }, allTravelersTotal: 62830 + 68105, travelerCount: 3 });

    const [mixed] = gatewayOffers({ search_id: "s", status: "complete", journeys: [
      { direction: "outbound", origin: "KHI", destination: "LHE", flights: [flight("o1", "PA", "PA400", "2026-12-10T08:00", [total("a", "Value", 21828, 19174)])] },
      { direction: "return", origin: "LHE", destination: "KHI", flights: [flight("r1", "PA", "PA401", "2026-12-15T11:15", [fare("c", "Value", 23746)])] },
    ] }, "Economy");
    expect(mixed.fareOptions?.[0].allTravelersTotal).toBeUndefined();
  });

  it("#300: keeps the gateway's base fare / taxes split; a round trip adds both; none when a leg has none", () => {
    const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
    const split = (id: string, name: string, total: number, base?: number) => ({
      ...fare(id, name, total), total_price: money(total), passenger_prices: [{ type: "ADT" as const, count: 1, selling_each: money(total) }],
      ...(base ? { base_total: money(base), taxes_total: money(total - base) } : {}),
    });
    const journeys = (back?: number) => ({ search_id: "s", status: "complete" as const, journeys: [
      { direction: "outbound" as const, origin: "LHE", destination: "KHI", flights: [flight("o1", "PK", "PK305", "2026-12-25T08:00", [split("a", "Value", 29696, 19220)])] },
      ...(back === undefined ? [] : [{ direction: "return" as const, origin: "KHI", destination: "LHE",
        flights: [flight("r1", "PK", "PK304", "2026-12-30T08:00", [split("c", "Value", 30000, back || undefined)])] }]),
    ] });
    expect(gatewayOffers(journeys(), "Economy")[0].fareOptions?.[0]).toMatchObject({ allTravelersBase: 19220, allTravelersTaxes: 10476 });
    expect(gatewayOffers(journeys(20000), "Economy")[0].fareOptions?.[0]).toMatchObject({ allTravelersBase: 39220, allTravelersTaxes: 20476 });
    expect(gatewayOffers(journeys(0), "Economy")[0].fareOptions?.[0].allTravelersBase).toBeUndefined();
  });

  it("issue 328: keeps the gateway's saving on a discounted fare; a round trip adds both; none without a discount", () => {
    const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
    const priced = (id: string, name: string, total: number, saving?: number) => ({
      ...fare(id, name, total), total_price: money(total), passenger_prices: [{ type: "ADT" as const, count: 1, selling_each: money(total) }],
      ...(saving ? { original_total: money(total + saving), saving: money(saving) } : {}),
    });
    const out = { direction: "outbound" as const, origin: "LHE", destination: "KHI",
      flights: [flight("o1", "PK", "PK305", "2026-12-25T08:00", [priced("a", "Value", 29120, 576), priced("b", "Flexi", 31000)])] };
    const [oneWay] = gatewayOffers({ search_id: "s", status: "complete", journeys: [out] }, "Economy");
    expect(oneWay.fareOptions?.[0]).toMatchObject({ allTravelersTotal: 29120, saving: 576 });
    expect(oneWay.fareOptions?.[1].saving).toBeUndefined(); // no discount: nothing to show
    const [roundTrip] = gatewayOffers({ search_id: "s", status: "complete", journeys: [
      { ...out, flights: [flight("o1", "PK", "PK305", "2026-12-25T08:00", [priced("a", "Value", 29120, 576)])] },
      { direction: "return", origin: "KHI", destination: "LHE", flights: [flight("r1", "PK", "PK304", "2026-12-30T08:00", [priced("c", "Value", 30000, 600)])] },
    ] }, "Economy");
    expect(roundTrip.fareOptions?.[0]).toMatchObject({ allTravelersTotal: 59120, saving: 1176 });
  });

  it("the gateway label is never taken for a group fare", () => {
    expect(isGroupTicketingProvider(GATEWAY_FLIGHT_PROVIDER)).toBe(false);
  });
});
