import { describe, expect, it } from "vitest";
import { buildIndex, type Airport } from "./airports";
import type { FareView, FlightView, JourneyView } from "./flights";
import { resultRows, type GroupInventory } from "./group-ticketing";
import { flightShareMessage, groupShareMessage, whatsappShareUrl } from "./share";

const airport = (iata: string, city: string): Airport => ({ iata, name: `${city} Airport`, city, country: "X", countryCode: "XX", type: "large" });
const AIRPORTS = buildIndex([airport("LHE", "Lahore"), airport("DXB", "Dubai"), airport("DOH", "Doha")]);
const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });

const journey: JourneyView = { direction: "outbound", origin: "LHE", destination: "DXB", flights: [] };
const flight: FlightView = {
  id: "f2", airline_code: "QR", airline_name: "Qatar Airways", flight_number: "QR629", departure_local: "2026-12-05T04:10",
  arrival_local: "2026-12-05T11:00", duration_minutes: 470, stops: 1, stop_cities: ["DOH"], fares: [],
} as FlightView;
const fare: FareView = {
  id: "q", name: "Economy Classic", baggage: "7+30 kg", baggage_detail: "7 kg hand carry + 30 kg checked", meal: "Meal included",
  selling_price: rs(132_400), booking_mode: "request", supplier: "sooperfare", supplier_cost: rs(131_000),
} as FareView;
const ONE = { trip: "oneway" as const, adults: 1, children: 0, infants: 0 };

describe("Share on WhatsApp (#112)", () => {
  it("the flight details with the price, in plain lines", () => {
    expect(flightShareMessage({ journey, flight, fare }, ONE, AIRPORTS)).toBe([
      "Flight details from Travelian",
      "",
      "Qatar Airways QR629",
      "Lahore (LHE) to Dubai (DXB)",
      "Departs: Sat 5 Dec 2026, 04:10",
      "Arrives: Sat 5 Dec 2026, 11:00",
      "Duration: 07h 50m · 1 stop via Doha",
      "Fare: Economy Classic",
      "Baggage: 7 kg hand carry + 30 kg checked",
      "Meal: Meal included",
      "Price: Rs 132,400",
    ].join("\n"));
  });

  it("with the gateway's flight-by-flight times: where the passenger stays and for how long", () => {
    const withSegments = { ...flight, segments: [
      { origin: "LHE", destination: "DOH", departure_local: "2026-12-05T04:10", arrival_local: "2026-12-05T06:00", duration_minutes: 230 },
      { origin: "DOH", destination: "DXB", departure_local: "2026-12-05T08:45", arrival_local: "2026-12-05T11:00", duration_minutes: 75, layover_minutes: 165 },
    ] };
    expect(flightShareMessage({ journey, flight: withSegments, fare }, ONE, AIRPORTS)).toContain("Duration: 07h 50m · 1 stop via Doha (02h 45m)");
  });

  it("never includes the provider, supplier cost or margin", () => {
    const text = flightShareMessage({ journey, flight, fare }, ONE, AIRPORTS);
    expect(text).not.toMatch(/sooperfare|131,000|supplier|margin/i);
  });

  it("more than one traveler: the gateway's price says per adult (no maths on the page)", () => {
    expect(flightShareMessage({ journey, flight, fare }, { ...ONE, adults: 2, children: 1 }, AIRPORTS)).toContain("Price: Rs 132,400 per adult");
  });

  it("missing meal, baggage, price and airport names: clean fallbacks, never null or undefined", () => {
    const bare = { ...fare, meal: null, baggage: null, baggage_detail: null, selling_price: null } as FareView;
    const text = flightShareMessage({ journey, flight: { ...flight, duration_minutes: null, stops: null, airline_name: null }, fare: bare }, ONE, null);
    expect(text).toContain("QR QR629");
    expect(text).toContain("LHE to DXB");
    expect(text).toContain("Meal: No Meal"); // #198: missing meal data is "No Meal"
    expect(text).toContain("Baggage: Check with airline");
    expect(text).not.toMatch(/Price:|Duration:|null|undefined/);
  });

  it("round trip says which flight it is", () => {
    const back = { ...journey, direction: "return" as const, origin: "DXB", destination: "LHE" };
    expect(flightShareMessage({ journey: back, flight, fare }, { ...ONE, trip: "roundtrip" }, AIRPORTS)).toContain("\nReturn flight\nQatar Airways QR629\nDubai (DXB) to Lahore (LHE)");
  });

  it("opens WhatsApp with the whole message encoded", () => {
    const url = whatsappShareUrl("A & B\nRs 1,000");
    expect(url).toBe("https://wa.me/?text=A%20%26%20B%0ARs%201%2C000");
  });
});

describe("Share a group fare (issue 331)", () => {
  const leg = (direction: string, flight_number: string, origin: string, destination: string, departure_date: string, departure_time: string, arrival_time: string) =>
    ({ direction, flight_number, origin, destination, departure_date, departure_time, arrival_time, arrival_date: departure_date });
  const group = { sector: "LHE - JED", airline: "Airblue", tickets: [{
    id: "t1", departure_date: "2027-01-05", departure_time: "06:40", sector: "LHE - JED", airline: "Airblue", flight_number: "PA1", remaining: 9,
    baggage: "30", hand_carry: "7", meal: "Yes", selling_price: rs(150_000), supplier_cost: rs(140_000), margin: rs(10_000),
    group_source: { provider_name: "Skypass", supplier_pnr: "I3LIL5", supplier_group_id: "77" },
    legs: [leg("outbound", "PA1", "LHE", "DXB", "2027-01-05", "06:40", "09:00"), leg("outbound", "PA2", "DXB", "JED", "2027-01-05", "11:00", "13:00"),
      leg("return", "PA9", "JED", "LHE", "2027-01-20", "20:00", "03:00")],
  }] } as unknown as GroupInventory;

  it("each leg with its own date, time and route; selling price per adult; no supplier, PNR, cost or margin", () => {
    const message = groupShareMessage(resultRows([group])[0], "+92 324 4440014");
    expect(message).toContain("PA1: LHE to DXB\nDeparts: Tue 5 Jan 2027, 06:40\nArrives: 09:00");
    expect(message).toContain("PA2: DXB to JED");
    expect(message).toContain("Return flight\nPA9: JED to LHE\nDeparts: Wed 20 Jan 2027, 20:00");
    expect(message).toContain("Non-refundable and non-changeable");
    expect(message).toContain("Price per adult: Rs 150,000");
    expect(message).toContain("subject to availability");
    expect(message).toContain("+92 324 4440014");
    expect(message).not.toMatch(/Skypass|I3LIL5|PNR|77|140,000|10,000|supplier/i);
  });

  const oneWay = (legs: unknown[]) => ({ ...group, tickets: [{ ...group.tickets[0], legs }] }) as unknown as GroupInventory;

  it("one-way direct: a single flight, no outbound/return headings", () => {
    const message = groupShareMessage(resultRows([oneWay([leg("outbound", "PA1", "LHE", "JED", "2027-01-05", "06:40", "09:00")])])[0], "+92 324 4440014");
    expect(message).toContain("PA1: LHE to JED\nDeparts: Tue 5 Jan 2027, 06:40\nArrives: 09:00");
    expect(message).not.toMatch(/Return flight|Outbound flight|Skypass|I3LIL5|140,000/);
  });

  it("connecting one-way: every leg listed with its own date, time and route", () => {
    const message = groupShareMessage(resultRows([oneWay([
      leg("outbound", "PA1", "LHE", "DXB", "2027-01-05", "06:40", "09:00"), leg("outbound", "PA2", "DXB", "JED", "2027-01-05", "11:00", "13:00")])])[0], "+92 324 4440014");
    expect(message).toContain("PA1: LHE to DXB");
    expect(message).toContain("PA2: DXB to JED\nDeparts: Tue 5 Jan 2027, 11:00\nArrives: 13:00");
    expect(message).not.toContain("Return flight");
  });
});
