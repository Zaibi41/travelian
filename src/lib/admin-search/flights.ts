// Live flight search on travelian-api-gateway (/v1/live-ticketing/flights/search, Southair).
// The gateway decides what each role receives (D23): opaque IDs and the selling price;
// supplier name and cost only with permission. This page shows the selling price only.
import { todayIso } from "@/lib/admin-search/date-display";

import { gatewayPost, type GatewayOptions } from "@/lib/gateway/client";
import { baggageFilterOptions, baggageText, underBaggageLabel } from "@/lib/baggage";
import { refundStatus } from "@/lib/fare-refund";
import { getAirlineNameFromCarrier, normalizeAirlineName } from "@/lib/airline-normalization";
import type { components } from "@/lib/gateway/schema";

type Schemas = components["schemas"];
export type FlightSearchView = Schemas["FlightSearchView"];
export type JourneyView = Schemas["JourneyView"];
export type FlightView = Schemas["FlightView"];
export type FareView = Schemas["FareView"];
export type FlightMoney = Schemas["FlightMoney"];
export type ItineraryView = Schemas["ItineraryView"];
export type ItineraryFareView = Schemas["ItineraryFareView"];

const UNAVAILABLE = "Flight search can't run right now. The flight supplier isn't responding; try again in a few minutes.";

/** One flight of a multi-city search. */
export interface SearchLeg {
  from?: string;
  to?: string;
  /** yyyy-mm-dd */
  date?: string;
}
export const MIN_LEGS = 2;
export const MAX_LEGS = 4;

export interface FlightSearch {
  trip: "oneway" | "roundtrip" | "multicity";
  /** Multi-city only: the flights in order (from/to/date above are the first one's). */
  legs?: SearchLeg[];
  from?: string;
  to?: string;
  /** yyyy-mm-dd */
  date?: string;
  returnDate?: string;
  adults: number;
  children: number;
  infants: number;
  /** Cabin Class sent to the gateway; Economy when the link has none. */
  cabin: FlightCabin;
}

export const FLIGHT_CABINS = [
  { value: "economy", label: "Economy" }, { value: "premium_economy", label: "Premium Economy" },
  { value: "business", label: "Business" }, { value: "first", label: "First" },
] as const;
export type FlightCabin = (typeof FLIGHT_CABINS)[number]["value"];
const isCabin = (value: string | null): value is FlightCabin => FLIGHT_CABINS.some(cabin => cabin.value === value);

const CODE = /^[A-Z]{3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const count = (value: string | null, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export function parseFlightSearch(params: URLSearchParams): FlightSearch {
  const code = (key: string) => {
    const value = params.get(key)?.trim().toUpperCase();
    return value && CODE.test(value) ? value : undefined;
  };
  // A date from an old or shared link that has passed is dropped, so the form asks for a new one.
  const today = todayIso();
  const date = (key: string) => {
    const value = params.get(key) ?? "";
    return DATE.test(value) && value >= today ? value : undefined;
  };
  const returnAfter = (value: string | undefined, departure: string) => (value && value >= departure ? value : undefined);
  const tripParam = params.get("trip");
  const trip = tripParam === "roundtrip" || tripParam === "multicity" ? tripParam : "oneway";
  // Multi-city: legs=LHE-DXB-2026-12-20,DXB-KHI-2026-12-27 (2 to 4 flights; a missing part stays empty for the form).
  const legs = trip === "multicity" ? parseLegs(params.get("legs"), today) : undefined;
  return {
    trip,
    legs,
    from: legs ? legs[0].from : code("from"),
    to: legs ? legs[0].to : code("to"),
    date: legs ? legs[0].date : date("date"),
    returnDate: trip === "roundtrip" ? returnAfter(date("return"), date("date") ?? today) : undefined,
    adults: count(params.get("adults"), 1, 9, 1),
    children: count(params.get("children"), 0, 8, 0),
    infants: count(params.get("infants"), 0, 8, 0),
    cabin: isCabin(params.get("cabin")) ? params.get("cabin") as FlightCabin : "economy",
  };
}

function parseLegs(value: string | null, today: string): SearchLeg[] {
  const legs = (value ?? "").split(",").slice(0, MAX_LEGS).map((part): SearchLeg => {
    const [from = "", to = "", ...day] = part.trim().toUpperCase().split("-");
    const when = day.join("-");
    return { from: CODE.test(from) ? from : undefined, to: CODE.test(to) ? to : undefined, date: DATE.test(when) && when >= today ? when : undefined };
  });
  while (legs.length < MIN_LEGS) legs.push({});
  return legs;
}

export function writeFlightSearch(params: URLSearchParams, search: FlightSearch): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of ["trip", "from", "to", "date", "return", "legs", "adults", "children", "infants", "cabin"]) next.delete(key);
  if (search.trip !== "oneway") next.set("trip", search.trip);
  if (search.trip === "multicity") {
    next.set("legs", (search.legs ?? []).map(leg => `${leg.from ?? ""}-${leg.to ?? ""}-${leg.date ?? ""}`).join(","));
  } else {
    if (search.from) next.set("from", search.from);
    if (search.to) next.set("to", search.to);
    if (search.date) next.set("date", search.date);
  }
  if (search.trip === "roundtrip" && search.returnDate) next.set("return", search.returnDate);
  if (search.adults !== 1) next.set("adults", String(search.adults));
  if (search.children) next.set("children", String(search.children));
  if (search.infants) next.set("infants", String(search.infants));
  if (search.cabin !== "economy") next.set("cabin", search.cabin);
  return next;
}

/** The searched flights in order: multi-city's legs, or a round trip's outbound and return. */
export function tripLegs(search: FlightSearch): SearchLeg[] {
  if (search.trip === "multicity") return search.legs ?? [];
  const out = { from: search.from, to: search.to, date: search.date };
  return search.trip === "roundtrip" ? [out, { from: search.to, to: search.from, date: search.returnDate }] : [out];
}

/** Every multi-city flight has From, To (a different airport) and a date on or after the flight before. */
export function legsComplete(legs: SearchLeg[] = []) {
  return legs.length >= MIN_LEGS && legs.length <= MAX_LEGS && legs.every((leg, index) =>
    Boolean(leg.from && leg.to && leg.date && leg.from !== leg.to && (index === 0 || leg.date >= (legs[index - 1].date ?? ""))));
}

export function isCompleteFlightSearch(search: FlightSearch): search is FlightSearch & { from: string; to: string; date: string } {
  if (search.trip === "multicity") return legsComplete(search.legs) && search.infants <= search.adults;
  if (!search.from || !search.to || !search.date || search.from === search.to) return false;
  if (search.infants > search.adults) return false;
  if (search.trip === "roundtrip") return Boolean(search.returnDate && search.returnDate >= search.date);
  return true;
}

export const searchFlights = (search: FlightSearch & { from: string; to: string; date: string }, options?: GatewayOptions) =>
  gatewayPost(
    "/v1/live-ticketing/flights/search",
    {
      origin: search.from, destination: search.to, departure_date: search.date,
      return_date: search.trip === "roundtrip" ? search.returnDate ?? null : null,
      adults: search.adults, children: search.children, infants: search.infants,
      cabin: search.cabin, currency: "PKR",
      ...(search.trip === "multicity" && search.legs
        ? { legs: search.legs.map(leg => ({ origin: leg.from!, destination: leg.to!, departure_date: leg.date! })) }
        : {}),
    },
    { unavailableMessage: UNAVAILABLE, ...options },
  );

// ---------- result filters (display only) ----------

export type StopsFilter = "any" | "nonstop" | "one" | "two_plus";
export type TimeFilter = "any" | "morning" | "afternoon" | "evening" | "night";
export type RefundFilter = "any" | "refundable" | "non_refundable";
export type SortOrder = "price" | "price_desc" | "duration" | "duration_desc" | "departure" | "arrival";

/** The sort options, as the public results page offers them (plus arrival). Display order only. */
export const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "price", label: "Price, low to high" },
  { value: "price_desc", label: "Price, high to low" },
  { value: "duration", label: "Shortest duration" },
  { value: "duration_desc", label: "Longest duration" },
  { value: "departure", label: "Departure, early to late" },
  { value: "arrival", label: "Arrival, early to late" },
];

export interface ResultFilters {
  airline: string;
  stops: StopsFilter;
  time: TimeFilter;
  refund: RefundFilter;
  /** "any", or a baggage short form from the results ("7 kg", "7+20 kg", "Baggage: check with airline"). */
  baggage: string;
  /** "any" or a PriceBand value ("lo-hi" in minor units). */
  price: string;
  /** "any" or a provider name the gateway sent (only to roles that may see it). */
  provider: string;
  /** "only": just the Travelian Test fares (issue 380), offered when the results have some. */
  test: "any" | "only";
  sort: SortOrder;
}

export const DEFAULT_FILTERS: ResultFilters = { airline: "any", stops: "any", time: "any", refund: "any", baggage: "any", price: "any", provider: "any", test: "any", sort: "price" };

/** A fare's baggage as shown (#36): the gateway's short form and full words. */
export const fareBaggage = (fare: FareView) => baggageText(fare.baggage, fare.baggage_detail);

/** Baggage values present in the results (no invented options), in the short form, lightest first. */
export function baggageOptions(flights: FlightView[]) {
  return baggageFilterOptions(flights.flatMap(flight => flight.fares).map(fareBaggage)).map(option => ({ ...option, label: underBaggageLabel(option.label) }));
}

export interface PriceBand { value: string; label: string; min: number; max: number }

const rupees = (minor: number) => `Rs ${(minor / 100).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;

/** Up to three price bands spanning the real selling prices, in whole Rs 1,000 steps. */
export function priceBands(flights: FlightView[]): PriceBand[] {
  const prices = flights.flatMap(flight => flight.fares).map(fare => fare.selling_price?.amount_minor).filter((n): n is number => n != null);
  if (new Set(prices).size < 2) return [];
  const step = 100_000;  // Rs 1,000
  const low = Math.floor(Math.min(...prices) / step) * step;
  const high = Math.ceil((Math.max(...prices) + 1) / step) * step;
  const width = Math.max(step, Math.ceil((high - low) / 3 / step) * step);
  const bands: PriceBand[] = [];
  for (let min = low; min < high; min += width) {
    const max = Math.min(min + width, high);
    if (prices.some(price => price >= min && price < max)) bands.push({ value: `${min}-${max}`, label: `${rupees(min)} – ${rupees(max)}`, min, max });
  }
  return bands;
}

const inBand = (band: string, fare: FareView) => {
  if (band === "any") return true;
  const [min, max] = band.split("-").map(Number);
  const price = fare.selling_price?.amount_minor;
  return price != null && price >= min && price < max;
};

export const isRefundable = (fare: FareView) => {
  // The supplier's own answer when the gateway sends it, else the fare's refund text (same rule as the website).
  const status = refundStatus(fare.refundable, fare.refund);
  return status === null ? null : status === "refundable";
};

function hour(local?: string | null) {
  const match = /T(\d{2}):/.exec(local ?? "");
  return match ? Number(match[1]) : null;
}

function inWindow(time: TimeFilter, local?: string | null) {
  if (time === "any") return true;
  const h = hour(local);
  if (h === null) return false;
  if (time === "morning") return h >= 5 && h < 12;
  if (time === "afternoon") return h >= 12 && h < 17;
  if (time === "evening") return h >= 17 && h < 21;
  return h >= 21 || h < 5;
}

const finite = (value: number) => (Number.isFinite(value) ? value : -1);
const lowestPrice = (flight: FlightView) =>
  Math.min(...flight.fares.map(fare => fare.selling_price?.amount_minor ?? Number.POSITIVE_INFINITY));

/** Filters flights and their fare rows; a flight with no fare left is dropped. */
export function filterFlights(flights: FlightView[], filters: ResultFilters): FlightView[] {
  const kept = flights
    .filter(flight => filters.airline === "any" || (flight.airline_name ?? flight.airline_code) === filters.airline)
    .filter(flight => {
      if (filters.stops === "any") return true;
      if (flight.stops == null) return false;
      return filters.stops === "nonstop" ? flight.stops === 0 : filters.stops === "one" ? flight.stops === 1 : flight.stops >= 2;
    })
    .filter(flight => inWindow(filters.time, flight.departure_local))
    .map(flight => ({
      ...flight,
      fares: flight.fares
        .filter(fare => filters.refund === "any" || isRefundable(fare) === (filters.refund === "refundable"))
        .filter(fare => filters.baggage === "any" || fareBaggage(fare).short === filters.baggage)
        .filter(fare => inBand(filters.price, fare))
        .filter(fare => filters.provider === "any" || fare.supplier === filters.provider)
        .filter(fare => filters.test === "any" || Boolean(fare.test)),
    }))
    .filter(flight => flight.fares.length > 0);
  const byDeparture = (a: FlightView, b: FlightView) => (a.departure_local ?? "").localeCompare(b.departure_local ?? "");
  const byArrival = (a: FlightView, b: FlightView) => (a.arrival_local ?? "~").localeCompare(b.arrival_local ?? "~");
  const duration = (flight: FlightView) => flight.duration_minutes ?? Infinity;
  // Test fares (only test accounts are sent any) show at the top, whatever the sort (issue 380).
  const isTest = (flight: FlightView) => Number(flight.fares.some(fare => fare.test));
  return kept.sort((a, b) => {
    if (isTest(a) !== isTest(b)) return isTest(b) - isTest(a);
    if (filters.sort === "departure") return byDeparture(a, b);
    if (filters.sort === "arrival") return byArrival(a, b) || byDeparture(a, b);
    if (filters.sort === "duration") return duration(a) - duration(b) || byDeparture(a, b);
    if (filters.sort === "duration_desc") return (b.duration_minutes ?? -1) - (a.duration_minutes ?? -1) || byDeparture(a, b);
    // High to low by each flight's lowest fare (as on the public site); flights without a price stay last.
    if (filters.sort === "price_desc") return finite(lowestPrice(b)) - finite(lowestPrice(a)) || byDeparture(a, b);
    return lowestPrice(a) - lowestPrice(b) || byDeparture(a, b);
  });
}

export const airlineLabel = (flight: FlightView) => flight.airline_name ?? flight.airline_code ?? "Airline";

/** The airlines that fly a flight's connection, in order, each once (a codeshare counts as the airline that flies it). */
export function flightAirlines(flight: FlightView): { name: string; code: string }[] {
  const found: { name: string; code: string }[] = [];
  for (const segment of flight.segments ?? []) {
    const code = (segment.operating_code || segment.airline_code || "").toUpperCase();
    const sold = segment.airline_name || (segment.airline_code === flight.airline_code ? flight.airline_name : null);
    const name = normalizeAirlineName(segment.operating_code ? segment.operating_name : sold) || getAirlineNameFromCarrier(code) || code;
    if (!name || found.some(item => item.code === code || normalizeAirlineName(item.name) === normalizeAirlineName(name))) continue;
    found.push({ name, code });
  }
  return found;
}

/** One name per airline: both for a connection on two airlines, else the flight's own. */
export function airlineNames(flight: FlightView): string[] {
  const airlines = flightAirlines(flight);
  return airlines.length < 2 ? [airlineLabel(flight)] : airlines.map(airline => airline.name);
}

export function formatDuration(minutes?: number | null) {
  if (minutes == null) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

export function stopsLabel(flight: FlightView) {
  if (flight.stops == null) return null;
  if (flight.stops === 0) return "Non-stop";
  const via = flight.stop_cities.length ? ` via ${flight.stop_cities.join(", ")}` : "";
  return `${flight.stops} stop${flight.stops === 1 ? "" : "s"}${via}`;
}

export type RepriceView = Schemas["RepriceView"];

export const repriceFlights = (searchId: string, fareIds: string[], options?: GatewayOptions) =>
  gatewayPost("/v1/live-ticketing/flights/reprice", { search_id: searchId, fare_ids: fareIds }, {
    unavailableMessage: "The fare can't be revalidated right now. Try again in a few minutes.", ...options,
  });

export const PASSENGER_LABEL: Record<string, [string, string]> = { ADT: ["Adult", "Adults"], CHD: ["Child", "Children"], INF: ["Infant", "Infants"] };

export type HoldRequest = Schemas["HoldRequest"];
export type HoldPassenger = Schemas["HoldPassenger"];
export type HoldView = Schemas["HoldView"];

export type RequestView = Schemas["RequestView"];

/** Request to book (restricted airlines): saved for Travelian's team; the gateway never calls a supplier for it. */
export const requestFlight = (request: HoldRequest, options?: GatewayOptions) =>
  gatewayPost("/v1/live-ticketing/flights/requests", request, {
    unavailableMessage: "The request couldn't be sent right now. Try again.", ...options,
  });

export const holdFlight = (request: HoldRequest, options?: GatewayOptions) =>
  gatewayPost("/v1/live-ticketing/flights/bookings", request, {
    unavailableMessage: "The hold couldn't be placed right now. Check the booking list before trying again.", ...options,
  });

/** The website's fare calendar for the admin date picker and date price bar (lowest real selling price per adult per date,
 *  priced by the gateway for the signed-in channel and `provider`; ask again while `pending`). Same arguments as the website's call, so the shared hook takes either. */
export const adminFlightCalendar = (origin: string, destination: string, adults: number, cabin: string, signal?: AbortSignal, start?: string, provider?: string) =>
  gatewayPost("/v1/live-ticketing/flights/calendar", { origin, destination, adults, cabin: cabin as "economy" | "premium_economy" | "business" | "first", ...(start ? { start } : {}), ...(provider ? { provider } : {}) }, { signal });
