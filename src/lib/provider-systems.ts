import { airportTimestamp } from "@/lib/airport-time";
import type { TravelianFlight } from "@/lib/travelian-api";
import { BAGGAGE_UNKNOWN, baggageText, underBaggageLabel } from "@/lib/baggage";
import { normalizeAirlineName } from "@/lib/airline-normalization";
import { groupJourneys, legArrivalDate } from "@/lib/group-journeys";
import {
  type GroupTicket,
  groupTicketOriginCode,
  groupTicketDestinationCode,
  groupReturnBaggage,
} from "@/lib/group-ticketing";

/** The group ticketing suppliers, as their fares name them. */
const GROUP_PROVIDERS = ["skypass", "alhaider", "dhilluandsahi", "dhillon", "travelntours", "sahi"];

function normalizeProviderName(raw?: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

/**
 * Checks if a given provider ID, name, or raw supplier identifier is a Group Ticketing provider.
 */
export function isGroupTicketingProvider(providerIdOrName?: string): boolean {
  if (!providerIdOrName) return false;
  let normalized = normalizeProviderName(providerIdOrName);

  // If providerIdOrName is a base64 ID (e.g. YWxoYWlkZXI6MzM2MQ), try to decode prefix
  if (providerIdOrName.includes(":") || /^[A-Za-z0-9+/=]{10,}$/.test(providerIdOrName)) {
    try {
      const decoded = typeof atob === "function" ? atob(providerIdOrName) : "";
      if (decoded.includes(":")) {
        normalized = normalizeProviderName(decoded.split(":")[0]);
      }
    } catch {
      // not base64
    }
  }

  return GROUP_PROVIDERS.some(provider => normalized.includes(provider));
}

export function decodeGroupTicketId(id: string): string {
  try {
    const decoded = typeof atob === "function" ? atob(id) : "";
    if (decoded.includes(":")) {
      const [prov, num] = decoded.split(":");
      return `${prov.toLowerCase()}-${num}`;
    }
  } catch {
    // ignore
  }
  return id;
}

/**
 * Converts a GroupTicket from `/group-ticketing/groups` into a TravelianFlight object
 * for seamless display in the live flights search results.
 */
export function groupTicketToFlight(group: GroupTicket): TravelianFlight {
  const originCode = groupTicketOriginCode(group) || "";
  const destinationCode = groupTicketDestinationCode(group) || "";
  const firstLeg = group.itinerary?.[0];
  const lastLeg = group.itinerary && group.itinerary.length > 0
    ? group.itinerary[group.itinerary.length - 1]
    : undefined;

  const decodedOfferId = decodeGroupTicketId(group.id);
  const journeys = groupJourneys(group);
  const outboundJourney = journeys.find((journey) => journey.direction === "outbound");
  // #175: a return fare's return flights are a second journey, not a stop of the outbound one.
  const returnJourney = journeys.find((journey) => journey.direction === "return");
  const returnLegs = new Set(returnJourney?.legs ?? []);
  const outboundLast = outboundJourney?.legs[outboundJourney.legs.length - 1];

  // Resolve provider
  let providerId = group.provider;
  if (!providerId && group.id) {
    try {
      const decoded = typeof atob === "function" ? atob(group.id) : "";
      if (decoded.includes(":")) {
        providerId = decoded.split(":")[0];
      }
    } catch {
      // ignore
    }
  }
  if (!providerId) {
    const slug = String(group.categorySlug || "").toLowerCase();
    const label = String(group.categoryLabel || "").toLowerCase();
    if (slug.includes("1") || label.includes("alhaider") || label === "ah") {
      providerId = "alhaider";
    } else if (slug.includes("2") || label.includes("dhillon") || label.includes("dhillu") || label === "d&s") {
      providerId = "dhilluandsahi";
    } else if (slug.includes("3") || label.includes("skypass") || label === "sp") {
      providerId = "skypass";
    } else if (slug.includes("4") || label.includes("travel")) {
      providerId = "travelntours";
    } else {
      providerId = "skypass";
    }
  }

  const depTime = firstLeg?.departureTime
    ? `${group.departureDate || firstLeg.flightDate || ""} ${firstLeg.departureTime}`.trim()
    : (group.departureDate || "");
  const arrivalLeg = returnJourney && outboundLast ? outboundLast : lastLeg;
  const arrTime = arrivalLeg?.arrivalTime
    ? `${legArrivalDate(arrivalLeg) || group.departureDate || ""} ${arrivalLeg.arrivalTime}`.trim()
    : (group.departureDate || "");
  const returnFirst = returnJourney?.legs[0];
  const returnLast = returnJourney?.legs[returnJourney.legs.length - 1];

  // Each time with its airport's offset: a length is never one airport's clock minus another's.
  const stamps = (from: string, leaves: string, to: string, lands: string) => ({
    departureTimestamp: airportTimestamp(leaves, from), arrivalTimestamp: airportTimestamp(lands, to),
  });

  const segments = (group.itinerary || []).map((leg) => ({
    departureTime: `${leg.flightDate || ""} ${leg.departureTime || ""}`.trim(),
    arrivalTime: `${legArrivalDate(leg) || ""} ${leg.arrivalTime || ""}`.trim(),
    origin: leg.origin || originCode,
    destination: leg.destination || destinationCode,
    departureAirport: leg.origin,
    arrivalAirport: leg.destination,
    flightNumber: leg.flightNumber || group.flightNumber || "Group Flight",
    baggage: leg.baggage || group.baggage || undefined,
    ...stamps(leg.origin || originCode, `${leg.flightDate || ""} ${leg.departureTime || ""}`.trim(),
      leg.destination || destinationCode, `${legArrivalDate(leg) || ""} ${leg.arrivalTime || ""}`.trim()),
    ...(returnJourney ? { direction: returnLegs.has(leg) ? "return" as const : "outbound" as const } : {}),
  }));
  // issue 441: a return with another allowance shows both directions, never one total for the two.
  const byDirection = groupReturnBaggage(group);
  const bothWays = byDirection?.map(way => `${way.label}: ${way.baggage.detail}`).join(". ");

  const fareNum =
    typeof group.fare === "number"
      ? group.fare
      : parseFloat(String(group.fare || 0).replace(/[^0-9.]/g, "")) || 0;

  return {
    flightId: `group-${decodedOfferId}`,
    provider: providerId,
    offerId: decodedOfferId,
    airline: normalizeAirlineName(group.airlineName || "Airline"),
    airlineImage: group.airlineLogo,
    flightNumber: group.flightNumber || firstLeg?.flightNumber || "Group Flight",
    origin: originCode,
    destination: returnJourney ? String(outboundJourney?.destination || destinationCode).toUpperCase() : destinationCode,
    departureTime: depTime,
    arrivalTime: arrTime,
    ...stamps(originCode, depTime, returnJourney ? String(outboundJourney?.destination || destinationCode) : destinationCode, arrTime),
    ...(returnFirst && returnLast ? {
      returnDepartureTime: `${returnFirst.flightDate || ""} ${returnFirst.departureTime || ""}`.trim(),
      returnArrivalTime: `${legArrivalDate(returnLast) || ""} ${returnLast.arrivalTime || ""}`.trim(),
      returnDepartureTimestamp: airportTimestamp(`${returnFirst.flightDate || ""} ${returnFirst.departureTime || ""}`.trim(), returnFirst.origin),
      returnArrivalTimestamp: airportTimestamp(`${legArrivalDate(returnLast) || ""} ${returnLast.arrivalTime || ""}`.trim(), returnLast.destination),
    } : {}),
    price: fareNum,
    currency: group.currency || "PKR",
    seats: Number(group.seatsAvailable) || 1,
    status: "scheduled",
    class: "economy",
    fareBrand: "Group Ticket",
    baggage: group.baggage || firstLeg?.baggage || undefined,
    meal: "No Meal", // #198
    // #175: the outbound journey's stops (a return fare's way back is not a stop).
    stops: outboundJourney ? outboundJourney.stops : Math.max(0, (group.itinerary?.length || 1) - 1),
    segments,
    // #152: where a connecting group fare changes planes (layovers[i] follows segments[i], outbound only).
    ...(outboundJourney?.connections.length ? {
      layovers: outboundJourney.connections.map((stop, index) => ({
        location: stop.airport, duration: stop.duration || null, nextFlightNumber: outboundJourney.legs[index + 1]?.flightNumber || null,
      })),
    } : {}),
    refundable: false,
    ...(group.needsPassportIssueDate ? { needsPassportIssueDate: true } : {}),
    ...(group.testFlight ? { testFlight: true } : {}),
    fareOptions: [
      {
        tier: "Group Fare",
        price: {
          currency: group.currency || "PKR",
          total: fareNum,
        },
        bags: byDirection ? byDirection.map(way => way.baggage.short).join(" / ") : group.baggage || BAGGAGE_UNKNOWN,
        bagsDetail: bothWays ? `${bothWays}.` : group.baggageDetail,
        ...(byDirection ? { legBags: byDirection.map(way => ({ label: way.label, bags: way.baggage.short, bagsDetail: way.baggage.detail })) } : {}),
        // gateway#105: the searched travelers' total where every type is priced; else adult fares only.
        ...(group.partyTotal ? { allTravelersTotal: group.partyTotal } : {}),
        ...(group.onlyAdultFares ? { onlyAdultFares: true } : {}),
        change: group.terms || "Subject to Travelian terms",
        refund: group.cancellationRules || "Non-refundable",
        amenities: [
          ...(byDirection?.map(way => `${way.label} baggage: ${underBaggageLabel(way.baggage.short)}`)
            ?? [`Baggage: ${underBaggageLabel(baggageText(group.baggage, group.baggageDetail).short)}`]),
          group.seatsAvailable ? `${group.seatsAvailable} seats available` : "Limited seats available",
        ],
      },
    ],
  };
}
