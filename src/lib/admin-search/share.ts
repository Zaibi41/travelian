// Share on WhatsApp (#112): one fare of a search result as a plain message for the customer, with its price.
// Customer-facing: only what the customer may see (airline, flight, route, times, fare, baggage, meal and the selling
// price the gateway sent); never the provider, supplier cost or margin. The page computes no money: the price is the
// gateway's selling price as sent, per adult when more than one traveler is searched.

import { format, parseISO } from "date-fns";
import { formatMoney } from "@/lib/admin-bookings/format";
import { underBaggageLabel } from "@/lib/baggage";
import type { AirportIndex } from "./airports";
import { GROUP_FARE_REFUND } from "@/lib/group-fare-terms";
import type { GroupResultRow } from "./group-ticketing";
import { flightStays, stopsBelowLine } from "./stays";
import { airlineLabel, fareBaggage, formatDuration, type FareView, type FlightSearch, type FlightView, type JourneyView } from "./flights";

const clean = (value: unknown) => {
  const text = String(value ?? "").trim();
  return /^(null|undefined)$/i.test(text) ? "" : text;
};

/** "Lahore (LHE)", or the code when the airport list doesn't know it (or hasn't loaded). */
function airport(code: string, airports: AirportIndex | null) {
  const city = clean(airports?.byCode.get(code.toUpperCase())?.city);
  return city ? `${city} (${code})` : code;
}

function when(local?: string | null) {
  if (!local || local.length < 16) return null;
  const date = parseISO(local);
  return Number.isFinite(date.getTime()) ? `${format(date, "EEE d MMM yyyy")}, ${local.slice(11, 16)}` : null;
}

/** Whether the search is for more than one traveler (then the per-adult price says so). */
const severalTravelers = (request?: Pick<FlightSearch, "adults" | "children" | "infants">) =>
  Boolean(request && request.adults + request.children + request.infants > 1);

export function flightShareMessage(
  { journey, flight, fare }: { journey: JourneyView; flight: FlightView; fare: FareView },
  request: Pick<FlightSearch, "adults" | "children" | "infants" | "trip"> | undefined,
  airports: AirportIndex | null,
) {
  const baggage = fareBaggage(fare);
  const meal = clean(fare.meal);
  const departs = when(flight.departure_local);
  const arrives = when(flight.arrival_local);
  // Stops with where and how long the passenger stays (#89), as under the flight's line on the results.
  const trip = [formatDuration(flight.duration_minutes), stopsBelowLine(flight, flightStays(flight, airports))].filter(Boolean).join(" · ");
  const price = fare.selling_price ? `${formatMoney(fare.selling_price)}${severalTravelers(request) ? " per adult" : ""}` : null;
  return [
    "Flight details from Travelian",
    "",
    ...(request?.trip === "roundtrip" ? [journey.direction === "return" ? "Return flight" : "Outbound flight"] : []),
    [airlineLabel(flight), clean(flight.flight_number)].filter(Boolean).join(" "),
    `${airport(journey.origin, airports)} to ${airport(journey.destination, airports)}`,
    ...(departs ? [`Departs: ${departs}`] : []),
    ...(arrives ? [`Arrives: ${arrives}`] : []),
    ...(trip ? [`Duration: ${trip}`] : []),
    `Fare: ${fare.name}`,
    `Baggage: ${baggage.known ? baggage.detail : underBaggageLabel(baggage.short)}`,
    `Meal: ${meal || "No Meal"}`, // #198: missing meal data is "No Meal"
    ...(price ? [`Price: ${price}`] : []),
  ].join("\n");
}

/** WhatsApp's share link: opens WhatsApp (app or web) with the message, for staff to pick the customer. */
export const whatsappShareUrl = (message: string) => `https://wa.me/?text=${encodeURIComponent(message)}`;

const dayOf = (date?: string | null) => {
  const parsed = date ? parseISO(date) : null;
  return parsed && Number.isFinite(parsed.getTime()) ? format(parsed, "EEE d MMM yyyy") : "";
};
const hhmm = (time?: string | null) => clean(time).slice(0, 5);

/** One group fare as a WhatsApp message (issue 331). Customer-facing: never the supplier, PNR, group id, cost or margin;
 *  the price is the gateway's selling price per adult, as sent. `contact` is Travelian's WhatsApp number as shown on the site. */
export function groupShareMessage(row: GroupResultRow, contact: string) {
  const legs = row.legs.length ? row.legs : [{ direction: "outbound" as const, flightNumber: row.flightNumber, departureDate: row.departureDate, departureTime: row.departureTime, arrivalTime: row.arrivalTime, origin: row.sector?.split(" - ")[0], destination: row.sector?.split(" - ").at(-1) }];
  const hasReturn = legs.some(leg => leg.direction === "return");
  const legLines = legs.flatMap(leg => {
    const departs = [dayOf(leg.departureDate), hhmm(leg.departureTime)].filter(Boolean).join(", ");
    const arrives = [leg.arrivalDate && leg.arrivalDate !== leg.departureDate ? dayOf(leg.arrivalDate) : "", hhmm(leg.arrivalTime)].filter(Boolean).join(", ");
    const route = [clean(leg.origin), clean(leg.destination)].filter(Boolean).join(" to ");
    return [
      "",
      ...(hasReturn ? [leg.direction === "return" ? "Return flight" : "Outbound flight"] : []),
      [clean(leg.flightNumber), route].filter(Boolean).join(": "),
      ...(departs ? [`Departs: ${departs}`] : []),
      ...(arrives ? [`Arrives: ${arrives}`] : []),
    ];
  });
  const back = row.returnLeg;
  const baggage = (known: boolean, detail: string, short: string) => (known ? detail : underBaggageLabel(short));
  const meal = (value?: "Yes" | "No" | null) => (value === "Yes" ? "Meal" : "No Meal");
  const price = row.price ? formatMoney(row.price) : null;
  return [
    "Group fare from Travelian",
    clean(row.airline),
    ...legLines,
    "",
    `Baggage: ${baggage(row.baggage.known, row.baggage.detail, row.baggage.short)}`,
    ...(back ? [`Return baggage: ${baggage(back.baggage.known, back.baggage.detail, back.baggage.short)}`] : []),
    `Meal: ${meal(row.meal)}`,
    `${GROUP_FARE_REFUND} and non-changeable`,
    ...(price ? [`Price per adult: ${price}`] : []),
    "",
    "Price and seats are subject to availability.",
    `Travelian WhatsApp: ${contact}`,
  ].filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
}
