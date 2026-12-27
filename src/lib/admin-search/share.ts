// Share on WhatsApp (#331): one group fare as a plain message for the customer, with its price. (Flight fares are shared
// as a quotation image, issue 376.)
// Customer-facing: only what the customer may see (airline, flight, route, times, fare, baggage, meal and the selling
// price the gateway sent); never the provider, supplier cost or margin. The page computes no money: the price is the
// gateway's selling price per adult, as sent.

import { format, parseISO } from "date-fns";
import { formatMoney } from "@/lib/admin-bookings/format";
import { returnBaggage, underBaggageLabel } from "@/lib/baggage";
import { GROUP_FARE_REFUND } from "@/lib/group-fare-terms";
import type { GroupResultRow } from "./group-ticketing";

const clean = (value: unknown) => {
  const text = String(value ?? "").trim();
  return /^(null|undefined)$/i.test(text) ? "" : text;
};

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
    ...(returnBaggage(row.baggage, back?.baggage) ?? [{ label: "", baggage: row.baggage }])
      .map(way => `${way.label ? `${way.label} baggage` : "Baggage"}: ${baggage(way.baggage.known, way.baggage.detail, way.baggage.short)}`),
    `Meal: ${meal(row.meal)}`,
    `${GROUP_FARE_REFUND} and non-changeable`,
    ...(price ? [`Price per adult: ${price}`] : []),
    "",
    "Price and seats are subject to availability.",
    `Travelian WhatsApp: ${contact}`,
  ].filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
}
