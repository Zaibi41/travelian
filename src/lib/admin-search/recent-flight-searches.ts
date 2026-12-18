// The flight searches this person made before, newest first, for the "Your recent searches" card on Search > Flights.
// Kept in this browser only, one list per signed-in user (localStorage); a blocked or full storage simply means no list.
import { format, isValid, parseISO } from "date-fns";
import { getSession } from "@/lib/auth-session";
import { FLIGHT_CABINS, isCompleteFlightSearch, legsComplete, tripLegs, type FlightSearch } from "@/lib/admin-search/flights";
import { todayIso } from "@/lib/admin-search/date-display";

export const MAX_RECENT_FLIGHT_SEARCHES = 8;
const TRIPS = ["oneway", "roundtrip", "multicity"] as const;
const keyFor = () => `travelian.recentFlightSearches.admin.v1.${getSession()?.email?.toLowerCase() ?? "anonymous"}`;

const text = (value: unknown) => typeof value === "string" ? value : undefined;
const isCode = (value: unknown): value is string => typeof value === "string" && /^[A-Z]{3}$/.test(value);
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** A stored entry that is still a complete search; anything else (old format, edited by hand) is dropped. */
function clean(raw: unknown): FlightSearch | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const trip = TRIPS.find(value => value === item.trip);
  const cabin = FLIGHT_CABINS.find(value => value.value === item.cabin)?.value;
  const adults = Number(item.adults), children = Number(item.children), infants = Number(item.infants);
  if (!trip || !cabin || !Number.isInteger(adults) || !Number.isInteger(children) || !Number.isInteger(infants) || adults < 1) return null;
  const legs = Array.isArray(item.legs) ? item.legs.map(leg => ({ from: text((leg as { from?: unknown })?.from), to: text((leg as { to?: unknown })?.to), date: text((leg as { date?: unknown })?.date) })) : undefined;
  const search: FlightSearch = { trip, from: text(item.from), to: text(item.to), date: text(item.date), returnDate: text(item.returnDate), legs, adults, children, infants, cabin };
  const codes = tripLegs(search).flatMap(leg => [leg.from, leg.to]);
  if (!codes.every(isCode) || !tripLegs(search).every(leg => isDay(leg.date))) return null;
  if (trip === "multicity" ? !legsComplete(legs) : !isCompleteFlightSearch(search)) return null;
  return search;
}

const same = (a: FlightSearch, b: FlightSearch) => JSON.stringify(a) === JSON.stringify(b);

/** Newest first; a search whose first flight is already in the past can't be run again, so it isn't listed. */
export function readRecentFlightSearches(): FlightSearch[] {
  try {
    const raw = window.localStorage.getItem(keyFor());
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    const today = todayIso();
    return list.map(clean).filter((item): item is FlightSearch => !!item && (tripLegs(item)[0].date ?? "") >= today).slice(0, MAX_RECENT_FLIGHT_SEARCHES);
  } catch {
    return [];
  }
}

export function rememberFlightSearch(search: FlightSearch) {
  const entry = clean(search);
  if (!entry) return;
  try {
    const next = [entry, ...readRecentFlightSearches().filter(item => !same(item, entry))].slice(0, MAX_RECENT_FLIGHT_SEARCHES);
    window.localStorage.setItem(keyFor(), JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode, blocked or full): nothing to remember.
  }
}

const day = (iso?: string) => { const date = iso ? parseISO(iso) : null; return date && isValid(date) ? format(date, "EEE, d MMM yyyy") : ""; };
const shortDay = (iso?: string) => { const date = iso ? parseISO(iso) : null; return date && isValid(date) ? format(date, "d MMM") : ""; };

export const TRIP_LABEL = { oneway: "One-way", roundtrip: "Round-trip", multicity: "Multi-city" } as const;

/** What a tile shows: the route, the date(s) and "One-way · 3 Travelers · Economy". */
export function describeFlightSearch(search: FlightSearch) {
  const legs = tripLegs(search);
  const route = search.trip === "multicity"
    ? [legs[0].from, ...legs.map(leg => leg.to)].join(" → ")
    : `${search.from} ${search.trip === "roundtrip" ? "⇄" : "→"} ${search.to}`;
  const dates = search.trip === "roundtrip" ? `${shortDay(search.date)} – ${day(search.returnDate)}`
    : search.trip === "multicity" ? `${shortDay(legs[0].date)} – ${day(legs[legs.length - 1].date)}` : day(search.date);
  const travelers = search.adults + search.children + search.infants;
  const cabin = FLIGHT_CABINS.find(item => item.value === search.cabin)?.label ?? "Economy";
  return { route, dates, details: [TRIP_LABEL[search.trip], `${travelers} ${travelers === 1 ? "Traveler" : "Travelers"}`, cabin] };
}
