import { GROUP_FARE_CUSTOMER_LINE } from "./group-fare-terms";
import { baggageText, groupBaggageText, returnBaggage, underBaggageLabel, type DirectionBaggage } from "@/lib/baggage";
import { normalizeAirlineName } from "@/lib/airline-normalization";
import { formatDate } from "@/lib/format-date";

export interface GroupTicketLeg {
  id?: string;
  sequence?: number;
  flightNumber?: string;
  flightDate?: string;
  /** The day it lands, when the supplier sends it (#152). */
  arrivalDate?: string;
  /** "outbound" or "return" as the gateway says (#152): a connection is outbound, not a return. */
  direction?: "outbound" | "return";
  origin?: string;
  destination?: string;
  baggage?: string;
  /** The leg's baggage in full words. */
  baggageDetail?: string;
  departureTime?: string;
  arrivalTime?: string;
}

export interface GroupTicketCollection {
  slug: string;
  publicLabel: string;
  supplierName: string;
  providerId: string;
  secretId: string;
  sortOrder?: number;
  enabled?: boolean;
}

const FALLBACK_GROUP_TICKET_COLLECTIONS: GroupTicketCollection[] = [
  {
    slug: "collection-1",
    publicLabel: "Group Collection 1",
    supplierName: "Al Haider",
    providerId: "alhaider",
    secretId: "travelian/providers/alhaider",
    sortOrder: 1,
    enabled: true,
  },
  {
    slug: "collection-2",
    publicLabel: "Group Collection 2",
    supplierName: "Dhillon & Sahi",
    providerId: "dhilluandsahi",
    secretId: "travelian/providers/dhilluandsahi",
    sortOrder: 2,
    enabled: true,
  },
  {
    slug: "collection-3",
    publicLabel: "Group Collection 3",
    supplierName: "skypass",
    providerId: "skypass",
    secretId: "travelian/providers/skypass",
    sortOrder: 3,
    enabled: true,
  },
  {
    slug: "collection-4",
    publicLabel: "Group Collection 4",
    supplierName: "Travel n Tours",
    providerId: "travelntours",
    secretId: "travelian/providers/travelntours",
    sortOrder: 4,
    enabled: true,
  },
];

let collectionLabelBySlug: Record<string, string> = Object.fromEntries(
  FALLBACK_GROUP_TICKET_COLLECTIONS.map((entry) => [entry.slug, entry.publicLabel]),
);
let collectionInternalBySlug: Record<string, string> = Object.fromEntries(
  FALLBACK_GROUP_TICKET_COLLECTIONS.map((entry) => [entry.slug, entry.supplierName]),
);

function normalizeCollectionSupplierName(name: string) {
  const trimmed = String(name || "").trim();
  if (/^sahi\s*skypass$/i.test(trimmed)) return "skypass";
  return trimmed;
}

function applyCollectionMaps(collections: Array<Pick<GroupTicketCollection, "slug" | "publicLabel" | "supplierName">>) {
  collectionLabelBySlug = Object.fromEntries(collections.map((entry) => [entry.slug, entry.publicLabel]));
  collectionInternalBySlug = Object.fromEntries(collections.map((entry) => [entry.slug, normalizeCollectionSupplierName(entry.supplierName)]));
}

export const GROUP_TICKET_COLLECTIONS = FALLBACK_GROUP_TICKET_COLLECTIONS;

export function setGroupTicketCollectionMaps(collections: GroupTicketCollection[]) {
  applyCollectionMaps(collections);
}

export function groupTicketSupplierInternalLabel(slug?: string) {
  if (slug && collectionInternalBySlug[slug]) {
    return collectionInternalBySlug[slug];
  }
  return undefined;
}

export function groupTicketCollectionLabel(group: GroupTicket) {
  return groupTicketCategoryLabel(group.categorySlug) || group.categoryLabel || "Group Collection";
}

export function groupTicketDisplayTitle(group: GroupTicket, index?: number) {
  const route = group.sector?.trim();
  if (route) return route;
  if (index !== undefined) return `Ticket ${index + 1}`;
  return "Group ticket";
}

export function groupTicketCategoryLabel(slug?: string, fallback?: string) {
  if (slug && collectionLabelBySlug[slug]) return collectionLabelBySlug[slug];
  if (fallback && collectionLabelBySlug[fallback]) return collectionLabelBySlug[fallback];
  return "Group Collection";
}

/** Public collection name only — never includes supplier name in parentheses. */
export function groupTicketPublicCollectionLabel(slug?: string, fallback?: string) {
  const label = (slug && collectionLabelBySlug[slug])
    || (fallback && collectionLabelBySlug[fallback])
    || (fallback && !collectionLabelBySlug[fallback] ? fallback : "")
    || groupTicketCategoryLabel(slug, fallback);
  return String(label)
    .replace(/\s*\(\s*sahi\s*skypass\s*\)/gi, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim() || "Group Collection";
}

export function maskCategoryForDisplay(category: GroupTicketCategory): GroupTicketCategory {
  return {
    ...category,
    label: groupTicketPublicCollectionLabel(category.slug, category.label),
  };
}

export function maskGroupTicketForDisplay(group: GroupTicket, index?: number): GroupTicket {
  return {
    ...group,
    categoryLabel: groupTicketPublicCollectionLabel(group.categorySlug, group.categoryLabel),
    provider: undefined,
    flightNumber: undefined,
    supplierRemarks: undefined,
    itinerary: group.itinerary?.map((leg) => ({ ...leg, flightNumber: undefined })),
    terms: group.terms ? "Available — confirm with Travelian before booking." : undefined,
    cancellationRules: group.cancellationRules ? "Subject to Travelian terms." : undefined,
    displayTitle: groupTicketDisplayTitle(group, index),
  };
}

export interface GroupTicket {
  id: string;
  provider?: string;
  categorySlug?: string;
  categoryLabel?: string;
  categoryImage?: string;
  airlineName?: string;
  airlineCode?: string;
  airlineLogo?: string;
  sector?: string;
  tripType?: "one-way" | "round-trip";
  itinerary?: GroupTicketLeg[];
  departureDate?: string;
  returnDate?: string;
  flightNumber?: string;
  /** Short form, hand carry first ("7+20 kg"; #36). */
  baggage?: string;
  /** Full words ("7 kg hand carry + 20 kg checked"). */
  baggageDetail?: string;
  seatsAvailable?: number | string;
  fare?: number | string;
  currency?: string;
  status?: string;
  terms?: string;
  cancellationRules?: string;
  supplierRemarks?: string;
  displayTitle?: string;
  /** The gateway says booking this fare needs every traveler's passport issue date. */
  needsPassportIssueDate?: boolean;
  /** gateway#105: the total for the travelers searched (adults, children, infants), in rupees; missing when a searched
   *  type has no supplier price. */
  partyTotal?: number;
  /** Children or infants were searched and the supplier prices this fare for adults only. */
  onlyAdultFares?: boolean;
  /** The Travelian test group: shown with a Test flight badge. */
  testFlight?: boolean;
}

export function groupTicketPrimaryDate(group: GroupTicket): string | undefined {
  const departure = group.departureDate?.trim();
  if (departure) {
    const normalized = normalizeGroupTicketDate(departure);
    if (normalized) return normalized;
  }
  for (const leg of group.itinerary || []) {
    const legDate = leg.flightDate?.trim();
    if (!legDate) continue;
    const normalized = normalizeGroupTicketDate(legDate);
    if (normalized) return normalized;
  }
  return undefined;
}

const AIRPORT_NAME_TO_CODE: Record<string, string> = {
  islamabad: "ISB",
  lahore: "LHE",
  karachi: "KHI",
  peshawar: "PEW",
  sialkot: "SKT",
  faisalabad: "LYP",
  dammam: "DMM",
  riyadh: "RUH",
  jeddah: "JED",
  medina: "MED",
  madinah: "MED",
  muscat: "MCT",
  dubai: "DXB",
  sharjah: "SHJ",
  "abu dhabi": "AUH",
};

export function normalizeGroupTicketDate(value?: string): string | undefined {
  const raw = String(value || "").trim();
  if (!raw) return undefined;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const slashMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const [, day, month, year] = slashMatch;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  const dashMatch = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dashMatch) {
    const [, day, month, year] = dashMatch;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  return undefined;
}

function airportCodeFromText(value?: string): string | undefined {
  const text = String(value || "").trim();
  if (!text) return undefined;
  const upper = text.toUpperCase();
  if (/^[A-Z]{3}$/.test(upper)) return upper;
  const lower = text.toLowerCase();
  for (const [name, code] of Object.entries(AIRPORT_NAME_TO_CODE)) {
    if (lower.includes(name)) return code;
  }
  return undefined;
}

function iataCodesFromSector(sector?: string) {
  return String(sector || "")
    .toUpperCase()
    .split("-")
    .map((part) => part.trim())
    .filter((part) => /^[A-Z]{3}$/.test(part));
}

export function groupTicketOriginCode(group: GroupTicket): string | undefined {
  const firstLeg = group.itinerary?.[0];
  const fromLeg = airportCodeFromText(firstLeg?.origin);
  if (fromLeg) return fromLeg;

  const sectorCodes = iataCodesFromSector(group.sector);
  if (sectorCodes.length) return sectorCodes[0];

  const sectorParts = String(group.sector || "").split("-").map((part) => part.trim()).filter(Boolean);
  return airportCodeFromText(sectorParts[0]);
}

export function groupTicketDestinationCode(group: GroupTicket): string | undefined {
  const isRoundtrip = group.tripType === "round-trip" || Boolean(group.returnDate);
  const legs = group.itinerary || [];

  // The gateway marks the return legs (#152): the destination is where the last outbound leg lands.
  if (legs.some((leg) => leg.direction)) {
    const outbound = legs.filter((leg) => leg.direction !== "return");
    const outboundDest = airportCodeFromText(outbound[outbound.length - 1]?.destination);
    if (outboundDest) return outboundDest;
  }

  if (isRoundtrip && legs.length >= 2) {
    const outboundDest = airportCodeFromText(legs[0]?.destination);
    if (outboundDest) return outboundDest;
  }

  const sectorCodes = iataCodesFromSector(group.sector);
  if (sectorCodes.length) {
    if (isRoundtrip && sectorCodes.length >= 3) {
      return sectorCodes[1];
    }
    return sectorCodes[sectorCodes.length - 1];
  }

  const lastLeg = legs[legs.length - 1];
  const fromLeg = airportCodeFromText(lastLeg?.destination);
  if (fromLeg && !isRoundtrip) return fromLeg;

  const sectorParts = String(group.sector || "").split("-").map((part) => part.trim()).filter(Boolean);
  if (isRoundtrip && sectorParts.length >= 3) {
    return airportCodeFromText(sectorParts[1]);
  }
  return airportCodeFromText(sectorParts[sectorParts.length - 1]);
}

export function getSupplierGCode(group: GroupTicket): string {
  const provider = String(group.provider || "").toLowerCase();
  const slug = String(group.categorySlug || "").toLowerCase();
  const label = String(group.categoryLabel || "").toLowerCase();
  const id = String(group.id || "").toLowerCase();

  // Al Haider (AH) -> G1
  if (
    provider.includes("alhaider") ||
    provider.includes("haider") ||
    slug.includes("collection-1") ||
    id.startsWith("alhaider") ||
    label.includes("al haider") ||
    label.includes("alhaider")
  ) {
    return "G1";
  }

  // Dhillon & Sahi (D&S) -> G2
  if (
    provider.includes("dhill") ||
    provider.includes("sahi") ||
    slug.includes("collection-2") ||
    id.startsWith("dhill") ||
    label.includes("dhillon") ||
    label.includes("dhillu")
  ) {
    return "G2";
  }

  // SkyPass (SP) -> G3
  if (
    provider.includes("skypass") ||
    slug.includes("collection-3") ||
    id.startsWith("skypass") ||
    label.includes("skypass")
  ) {
    return "G3";
  }

  // Travel n Tours -> G4
  if (
    provider.includes("travelntours") ||
    provider.includes("travel_n_tours") ||
    slug.includes("collection-4") ||
    id.startsWith("travelntours") ||
    label.includes("travel n tours")
  ) {
    return "G4";
  }

  return "G5";
}

export interface AvailableSector {
  /** The route as flown, e.g. "ISB-RUH", "ISB-MCT-RUH" (via Muscat) or "LHE-JED-LHE" (with its return). */
  sector: string;
  from: string;
  to: string;
  label: string;
  count: number;
}

/** Every airport a group fare flies through, in order, from its own flights: ["ISB", "MCT", "RUH"] (a stop in Muscat),
 *  ["LHE", "JED", "LHE"] (a return). Only the origin and destination when a flight's airport isn't a known code. */
export function groupTicketRoute(group: GroupTicket): string[] {
  const from = groupTicketOriginCode(group);
  const to = groupTicketDestinationCode(group);
  const fallback = from && to ? [from, to] : [];
  const legs = group.itinerary || [];
  if (!legs.length) return fallback;
  const codes: string[] = [];
  for (const leg of legs) {
    const origin = airportCodeFromText(leg.origin);
    const destination = airportCodeFromText(leg.destination);
    if (!origin || !destination) return fallback;
    if (codes[codes.length - 1] !== origin) codes.push(origin);
    codes.push(destination);
  }
  return codes.length >= 2 && codes[0] === from ? codes : fallback;
}

export function extractAvailableSectors(groups: GroupTicket[]): AvailableSector[] {
  const map = new Map<string, AvailableSector>();
  for (const group of groups) {
    const from = groupTicketOriginCode(group);
    const to = groupTicketDestinationCode(group);
    if (from && to && from !== to) {
      // One sector per route as flown: ISB-RUH, ISB-MCT-RUH and ISB-RUH-ISB are listed apart.
      const route = groupTicketRoute(group);
      const key = route.join("-");
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          sector: key,
          from,
          to,
          label: route.join(" → "),
          count: 1,
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Group Ticketing's tabs (travelian#553): one-way groups, or Umrah groups (the ones with a return). */
export type GroupTripTab = "oneway" | "umrah";
export const GROUP_TRIP_TABS = [{ id: "oneway", label: "One-way" }, { id: "umrah", label: "Umrah Groups" }] as const;
export const groupTripTab = (value: string | null | undefined): GroupTripTab | undefined =>
  value === "oneway" || value === "umrah" ? value : undefined;
export const tripTabOf = (ticket: GroupTicket): GroupTripTab =>
  ticket.tripType === "round-trip" || ticket.returnDate ? "umrah" : "oneway";

export type SectorGroups = Record<GroupTripTab, AvailableSector[]>;
export function sectorsByTab(tickets: GroupTicket[]): SectorGroups {
  return {
    umrah: extractAvailableSectors(tickets.filter(ticket => tripTabOf(ticket) === "umrah")),
    oneway: extractAvailableSectors(tickets.filter(ticket => tripTabOf(ticket) === "oneway")),
  };
}

export interface GroupTicketSearchFilters {
  from?: string;
  to?: string;
  dateFrom?: string;
}

export function filterGroupTickets(groups: GroupTicket[], filters: GroupTicketSearchFilters = {}): GroupTicket[] {
  const from = filters.from?.trim().toUpperCase();
  const to = filters.to?.trim().toUpperCase();
  const dateFrom = filters.dateFrom ? normalizeGroupTicketDate(filters.dateFrom) : undefined;
  if (!from && !to && !dateFrom) return groups;

  return groups.filter((group) => {
    if (dateFrom) {
      const date = groupTicketPrimaryDate(group);
      if (!date || date !== dateFrom) return false;
    }
    if (from) {
      const origin = groupTicketOriginCode(group);
      if (!origin || origin !== from) return false;
    }
    if (to) {
      const destination = groupTicketDestinationCode(group);
      if (!destination || destination !== to) return false;
    }
    return true;
  });
}

/** @deprecated Use filterGroupTickets instead */
export function filterGroupTicketsByDateRange(
  groups: GroupTicket[],
  dateFrom?: string,
  dateTo?: string,
): GroupTicket[] {
  if (!dateFrom && !dateTo) return groups;
  return groups.filter((group) => {
    const date = groupTicketPrimaryDate(group);
    if (!date) return false;
    const normalizedFrom = dateFrom ? normalizeGroupTicketDate(dateFrom) : undefined;
    const normalizedTo = dateTo ? normalizeGroupTicketDate(dateTo) : undefined;
    if (normalizedFrom && date < normalizedFrom) return false;
    if (normalizedTo && date > normalizedTo) return false;
    return true;
  });
}

export interface GroupTicketSearchParams {
  type?: GroupTripTab;
  dateFrom?: string;
  from?: string;
  to?: string;
  /** A sector picked from the list whose route is more than its origin and destination, e.g. "ISB-MCT-RUH". */
  route?: string;
  /** Travelers searched (issue 330): carried into the results and the booking form. */
  adults?: number;
  children?: number;
  infants?: number;
}

/** Travelers from the URL: 1 to 9 in all (as the Flights Travelers dropdown), infants at most one per adult. */
export function travelersFromParams(get: (key: string) => string | null | undefined) {
  const count = (key: string) => { const n = Number(get(key)); return Number.isInteger(n) && n > 0 ? n : 0; };
  const adults = Math.min(9, Math.max(1, count("adults")));
  const children = Math.min(9 - adults, count("children"));
  const infants = Math.min(adults, 9 - adults - children, count("infants"));
  return { adults, children, infants };
}

export function parseGroupTicketSearchParams(searchParams: URLSearchParams): GroupTicketSearchParams {
  return {
    ...travelersFromParams((key) => searchParams.get(key)),
    dateFrom: searchParams.get("dateFrom") || searchParams.get("date") || undefined,
    from: searchParams.get("from") || undefined,
    to: searchParams.get("to") || undefined,
    route: searchParams.get("route") || undefined,
    type: groupTripTab(searchParams.get("type")),
  };
}

export function buildGroupTicketSearchParams(values: GroupTicketSearchParams): URLSearchParams {
  const params = new URLSearchParams();
  if (values.from) params.set("from", values.from.toUpperCase());
  if (values.to) params.set("to", values.to.toUpperCase());
  if (values.dateFrom) params.set("dateFrom", values.dateFrom);
  return params;
}


/** The group results: the Flights results page in group-fares mode (date optional: every upcoming fare on the route). */
export function groupResultsPath(values: { from?: string; to?: string; dateFrom?: string; route?: string; type?: GroupTripTab; adults?: number; children?: number; infants?: number }) {
  const query = new URLSearchParams();
  if (values.from) query.set("from", values.from.toUpperCase());
  if (values.to) query.set("to", values.to.toUpperCase());
  // A sector picked from the list (e.g. ISB-MCT-RUH): the results show that route's fares only.
  if (values.route && values.from && values.to) query.set("route", values.route.toUpperCase());
  if (values.dateFrom) query.set("depart", values.dateFrom);
  if (values.type) query.set("type", values.type);
  const travelers = travelersFromParams((key) => String(values[key as "adults" | "children" | "infants"] ?? ""));
  query.set("adults", String(travelers.adults));
  if (travelers.children) query.set("children", String(travelers.children));
  if (travelers.infants) query.set("infants", String(travelers.infants));
  return `/group-ticketing/results?${query.toString()}`;
}

const ALL_GROUPS_SLUG = "all";
function unwrapArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    for (const key of ["groups", "data", "available_groups", "result", "results"]) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
  }
  return [];
}

function value(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const next = record[key];
    if (next !== undefined && next !== null && next !== "") return next;
  }
  return undefined;
}

function slugify(input: string) {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function titleize(input: string) {
  return input
    .replace(/[-_]+/g, " ")
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Supplier group baggage sends checked first ("20+7" = 20 kg checked, 7 kg hand carry); shown hand carry first (#36). */
function legacyGroupBaggage(raw: unknown): string | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  // The last number is the hand carry; "23+23+07" is two checked bags (issue 441).
  const parts = String(raw).match(/^\s*(\d+(?:\s*\+\s*\d+)*?)\s*\+\s*(\d+)\s*(kgs?)?\s*$/i);
  return parts ? groupBaggageText(parts[1].replace(/\s/g, ""), parts[2]).short : baggageText(raw).short;
}

function normalizeLeg(input: unknown): GroupTicketLeg {
  const record = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    id: String(value(record, ["id"]) || ""),
    sequence: Number(value(record, ["sr", "sequence", "segment"]) || 0),
    flightNumber: value(record, ["flight_no", "flight_number", "flightNumber"]) as string | undefined,
    flightDate: value(record, ["flight_date", "flightDate", "date", "departure_date"]) as string | undefined,
    origin: value(record, ["origin", "from", "departure"]) as string | undefined,
    destination: value(record, ["destination", "to", "arrival"]) as string | undefined,
    baggage: legacyGroupBaggage(value(record, ["baggage", "bags"])),
    departureTime: value(record, ["dept_time", "departure_time", "departureTime"]) as string | undefined,
    arrivalTime: value(record, ["arv_time", "arrival_time", "arrivalTime"]) as string | undefined,
  };
}

function routeFromLegs(legs: GroupTicketLeg[]) {
  if (!legs.length) return undefined;
  return [legs[0].origin, ...legs.map((leg) => leg.destination)].filter(Boolean).join("-");
}

function isRoundTrip(legs: GroupTicketLeg[], sector?: string) {
  if (legs.length < 2) return false;
  const firstOrigin = String(legs[0].origin || "").toUpperCase();
  const finalDestination = String(legs[legs.length - 1].destination || "").toUpperCase();
  if (firstOrigin && finalDestination && firstOrigin === finalDestination) return true;
  const routeParts = String(sector || "").toUpperCase().split("-").filter(Boolean);
  return routeParts.length > 2 && routeParts[0] === routeParts[routeParts.length - 1];
}

export function normalizeGroupTicket(input: unknown): GroupTicket {
  const record = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const airlineRecord = record.airline && typeof record.airline === "object" ? record.airline as Record<string, unknown> : {};
  const itinerary = (Array.isArray(record.itinerary) ? record.itinerary : Array.isArray(record.details) ? record.details : []).map(normalizeLeg);
  const firstDetail = itinerary[0] || {};
  const lastDetail = itinerary[itinerary.length - 1] || {};
  const supplierCategorySlug = value(record, ["categorySlug"]) as string | undefined;
  const supplierCategoryLabel = value(record, ["categoryLabel"]) as string | undefined;
  const rawCategory = value(record, ["type_name", "type", "category", "group_type", "country", "destination", "sector"]);
  const categoryLabel = supplierCategoryLabel
    || (rawCategory ? titleize(String(rawCategory)) : "Available Group");
  const sector = (value(record, ["sector", "route", "routing"]) || routeFromLegs(itinerary)) as string | undefined;
  const roundTrip = isRoundTrip(itinerary, sector);
  const airline = value(record, ["airline_name", "airlineName", "carrier_name", "carrier"]) || value(airlineRecord, ["airline_name", "name", "short_name"]);
  return {
    id: String(value(record, ["id", "group_id", "groupId", "booking_id"]) || ""),
    provider: value(record, ["provider"]) as string | undefined,
    categorySlug: supplierCategorySlug || slugify(categoryLabel),
    categoryLabel,
    categoryImage: value(record, ["category_image", "image", "banner", "thumbnail"]) as string | undefined,
    airlineName: airline ? normalizeAirlineName(String(airline)) : undefined,
    airlineCode: value(airlineRecord, ["short_name", "iata", "code"]) as string | undefined,
    airlineLogo: (value(record, ["airline_logo", "logo", "airlineLogo"]) || value(airlineRecord, ["logo_url", "logo", "logo_path"])) as string | undefined,
    sector,
    tripType: roundTrip ? "round-trip" : "one-way",
    itinerary,
    departureDate: (value(record, ["dept_date", "departure_date", "departureDate", "effective_dept_date"]) || firstDetail.flightDate) as string | undefined,
    returnDate: roundTrip ? (value(record, ["return_date", "returnDate"]) || lastDetail.flightDate) as string | undefined : undefined,
    flightNumber: (value(record, ["flight_no", "flight_number", "flightNumber"]) || firstDetail.flightNumber) as string | undefined,
    baggage: legacyGroupBaggage(value(record, ["baggage", "bagage", "bags"]) || firstDetail.baggage),
    seatsAvailable: value(record, ["seats", "available_seats", "available_no_of_pax", "seatsAvailable"]) as number | string | undefined,
    fare: value(record, ["fare", "price", "amount", "selling_price"]) as number | string | undefined,
    currency: String(value(record, ["currency"]) || "PKR"),
    status: (value(record, ["status", "availability"]) || (Number(value(record, ["available_no_of_pax"]) || 0) > 0 ? "available" : "sold out")) as string | undefined,
    terms: value(record, ["terms", "terms_conditions", "termsAndConditions"]) as string | undefined,
    cancellationRules: value(record, ["cancellation", "refund_policy", "cancellationRules"]) as string | undefined,
    supplierRemarks: value(record, ["remarks", "supplier_remarks", "supplierRemarks"]) as string | undefined,
  };
}

export interface GroupTicketCategory {
  slug: string;
  label: string;
  count: number;
  image?: string;
}

export function deriveGroupTicketCategories(groups: GroupTicket[]): GroupTicketCategory[] {
  const bySlug = new Map<string, GroupTicketCategory>();
  groups.forEach((group) => {
    const slug = group.categorySlug || slugify(group.categoryLabel || "available-group");
    const label = group.categoryLabel || titleize(slug);
    const existing = bySlug.get(slug);
    if (existing) {
      existing.count += 1;
      if (!existing.image && group.categoryImage) existing.image = group.categoryImage;
      return;
    }
    bySlug.set(slug, { slug, label, count: 1, image: group.categoryImage });
  });
  return Array.from(bySlug.values()).sort((a, b) => a.label.localeCompare(b.label));
}

/** A return group fare whose way back has another allowance (issue 441): its outbound and return baggage, else null. */
export function groupReturnBaggage(group: Pick<GroupTicket, "itinerary">): DirectionBaggage[] | null {
  const legs = group.itinerary || [];
  const first = (direction: "outbound" | "return") => legs.find(leg => leg.direction === direction && leg.baggage);
  const read = (leg?: GroupTicketLeg) => (leg ? baggageText(leg.baggage, leg.baggageDetail) : undefined);
  return returnBaggage(read(first("outbound")), read(first("return")));
}

export function groupTicketWhatsAppMessage(category: string, group: GroupTicket) {
  const display = maskGroupTicketForDisplay(group);
  const itinerary = display.itinerary?.length
    ? ["", "Itinerary:", ...display.itinerary.map((leg) => `- ${formatDate(leg.flightDate) || "Date TBA"}: ${leg.origin || "Origin TBA"} to ${leg.destination || "Destination TBA"}${leg.departureTime || leg.arrivalTime ? ` (${leg.departureTime || "TBA"} - ${leg.arrivalTime || "TBA"})` : ""}`)]
    : [];
  return [
    "Hello Travelian,",
    "",
    "I want to inquire about this group ticket:",
    "",
    `Route: ${display.sector || "Please confirm"}`,
    `Trip Type: ${display.tripType === "round-trip" ? "Return" : "One-Way"}`,
    `Departure Date: ${formatDate(display.departureDate) || "Please confirm"}`,
    ...(display.returnDate ? [`Return Date: ${formatDate(display.returnDate)}`] : []),
    ...(groupReturnBaggage(display)?.map(way => `${way.label} baggage: ${underBaggageLabel(way.baggage.short)}`)
      ?? [`Baggage: ${underBaggageLabel(baggageText(display.baggage, display.baggageDetail).short)}`]),
    `Seats Available: ${display.seatsAvailable || "Please confirm"}`,
    `Fare: ${display.fare ? `${display.currency || "PKR"} ${display.fare}` : "Please confirm"}`,
    ...itinerary,
    "",
    GROUP_FARE_CUSTOMER_LINE,
    "Please share availability and booking details.",
  ].join("\n");
}
