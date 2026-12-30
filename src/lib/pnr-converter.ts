// PNR to itinerary (issue 475). The gateway reads the pasted text; this page shows what it returns and hands it to the
// flight search (Share quote) and to Ticket Sale Entry. The text stays in memory only: never in the address or storage.

import { gatewayPost, gatewayPostFile } from "@/lib/gateway/client";
import { saveFile } from "@/lib/admin-bookings/api";
import { writeFlightSearch, type FlightSearch } from "@/lib/admin-search/flights";
import type { components } from "@/lib/gateway/schema";

export type PnrConversion = components["schemas"]["PnrConversion"];
export type PnrFlight = components["schemas"]["PnrFlight"];
export type PnrPassenger = components["schemas"]["PnrPassenger"];
export type PnrTimeLimit = components["schemas"]["PnrTimeLimit"];
export type PnrInvoice = components["schemas"]["PnrInvoice"];

export const PNR_CONVERTER_PATH = "/admin/quotations/pnr-converter";
/** The gateway's limit on the pasted text. */
export const PNR_TEXT_LIMIT = 20_000;

export const TRIP_LABEL = { one_way: "One-way", round_trip: "Round-trip", multi_city: "Multi-city" } as const;
export const PASSENGER_LABEL = { adult: "Adult", child: "Child", infant: "Infant" } as const;

/** What Ticket Sale Entry is filled with. */
export interface TicketPrefill {
  pnr: string;
  route: string;
  travelDate: string;
  /** The way back, for a return trip; "" for a one-way one. */
  returnDate: string;
  passengers: string[];
}

const UNAVAILABLE = "The converter can't be reached right now. Try again in a minute.";

export const convertPnr = (text: string) => gatewayPost("/v1/agent-tools/pnr/convert", { text }, { unavailableMessage: UNAVAILABLE });

export async function downloadPnrItinerary(text: string, format: "pdf" | "png", pnr?: string | null) {
  const file = await gatewayPostFile("/v1/agent-tools/pnr/itinerary", { text }, format === "png" ? "image/png" : "application/pdf",
    { unavailableMessage: "The itinerary can't be made right now. Try again in a minute." }, { format });
  saveFile(file, `${(pnr ?? "").replace(/[^A-Za-z0-9]/g, "") || "flight"}-itinerary.${format}`);
}

/** Which time zone the time limit was read in: always said, never assumed silently. */
export function timeLimitZoneNote(limit: PnrTimeLimit) {
  const zone = limit.stated_zone;
  if (!zone) return "The text gives no time zone, so Pakistan time is assumed.";
  if (zone === "Pakistan time") return "The text says Pakistan time.";
  if (zone === "local time") return "The text says local time without naming the place; Pakistan time is assumed. Check it.";
  return limit.time ? `The text says ${zone}; shown here in Pakistan time.` : `The text says ${zone} but gives no time. Check the date in Pakistan time.`;
}

const INVOICE_UNAVAILABLE = "The invoice can't be made right now. Try again in a minute.";

export const nextInvoiceNumber = async () =>
  (await gatewayPost("/v1/agent-tools/pnr/invoice-number", undefined as never, { unavailableMessage: INVOICE_UNAVAILABLE })).invoice_number;

export async function downloadPnrInvoice(body: PnrInvoice) {
  const file = await gatewayPostFile("/v1/agent-tools/pnr/invoice", body, "application/pdf", { unavailableMessage: INVOICE_UNAVAILABLE });
  saveFile(file, `${body.invoice_number.replace(/[^A-Za-z0-9_-]/g, "-")}.pdf`);
}

export const ticketPrefill = (result: PnrConversion): TicketPrefill => ({
  pnr: result.pnr ?? "", route: result.route ?? "", travelDate: result.travel_date ?? "",
  // The way back is the first flight of the last journey.
  returnDate: result.trip_type === "round_trip" ? result.flights.find(flight => flight.journey === result.flights[result.flights.length - 1].journey)?.departure_local.slice(0, 10) ?? "" : "",
  passengers: result.passengers.map(person => person.name),
});

/** The flight search (New Booking) for the converted trip, where a fare is picked and Share quote used. A reason when the
 *  search can't take it. `today`: yyyy-mm-dd. */
export function quoteSearch(result: PnrConversion, today: string): { search: string } | { reason: string } {
  if (!result.flights.length) return { reason: "No flights to quote." };
  if (result.flights.some(flight => !flight.origin.city || !flight.destination.city)) return { reason: "Correct the unknown airport code to search for a quote." };
  const journeys = new Map<number, PnrFlight[]>();
  for (const flight of result.flights) journeys.set(flight.journey, [...(journeys.get(flight.journey) ?? []), flight]);
  const legs = [...journeys.values()].map(flights => ({
    from: flights[0].origin.code, to: flights[flights.length - 1].destination.code, date: flights[0].departure_local.slice(0, 10),
  }));
  if (legs.some(leg => leg.date < today)) return { reason: "The travel date has passed, so there is no fare to quote." };
  if (legs.length > 4) return { reason: "The flight search takes at most 4 flights." };
  const count = (type: PnrPassenger["type"]) => result.passengers.filter(person => person.type === type).length;
  const travelers = { adults: Math.max(1, count("adult")), children: count("child"), infants: count("infant") };
  if (travelers.adults > 9 || travelers.children > 8 || travelers.infants > 8) return { reason: "The flight search takes fewer travelers than this booking has." };
  const trip = result.trip_type === "round_trip" ? "roundtrip" : result.trip_type === "multi_city" ? "multicity" : "oneway";
  const search: FlightSearch = {
    trip, ...legs[0], returnDate: trip === "roundtrip" ? legs[1]?.date : undefined, legs: trip === "multicity" ? legs : undefined,
    ...travelers, cabin: "economy",
  };
  return { search: `?${writeFlightSearch(new URLSearchParams({ tab: "flights" }), search)}` };
}

const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");

/** An invented booking (Amadeus-style), dated a few weeks after `now` so every button works on it. */
export function sampleText(now = new Date()) {
  const day = (after: number) => {
    const date = new Date(now.getTime() + after * 86_400_000);
    return `${String(date.getUTCDate()).padStart(2, "0")}${MONTHS[date.getUTCMonth()]}`;
  };
  return [
    "RP/SAMPLE0100/SAMPLE0100            AB/SU   SAMPLE",
    "1.SAMPLE/ADAM MR   2.SAMPLE/BELLA MRS(INF/DANI/05MAY26)",
    "3.SAMPLE/CARA MISS(CHD/10JAN18)",
    `4  EK 601 Y ${day(30)} 5 KHIDXB HK3  0300 0400`,
    `5  EK 001 Y ${day(30)} 5 DXBLHR HK3  0745 1145`,
    `6  EK 002 Y ${day(44)} 5 LHRDXB HK3  1400 0040+1`,
    `7  EK 600 Y ${day(45)} 6 DXBKHI HK3  0300 0600`,
  ].join("\n");
}
