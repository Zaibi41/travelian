// Public website booking through the Travelian gateway (/v1/public). No login: a booking is opened with its
// reference plus the private token the gateway issued when it was made. Prices and what a guest sees are decided
// by the gateway; this module only sends and displays.
import { countries } from "@/data/countries";
import { groupBaggageText } from "@/lib/baggage";
import { getAirlineNameFromCarrier } from "@/lib/airline-normalization";
import type { GroupTicket } from "@/lib/group-ticketing";
import type { RequiredDocument } from "@/lib/passenger-details";
import type { components } from "@/lib/gateway/schema";
import { getSession } from "@/lib/auth-session";
import { renewSession } from "@/lib/session-renewal";

export class PublicBookingError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly fieldErrors: { path: (string | number)[]; message: string }[] = []) {
    super(message);
  }
}

function baseUrl() {
  return (import.meta.env.VITE_TRAVELIAN_GATEWAY_BASE_URL?.trim() || "").replace(/\/+$/, "");
}

/** The signed-in user's token, renewed first when it has expired (as the admin pages do). Sent on the group search and
 *  booking only: the gateway then adds the Rs 10 payment-test fare for a Super Admin (PAYMENT_TEST_LISTING). Guests,
 *  other roles, or a session that can't be renewed get the same results as anyone. Never signs anyone out. */
async function signedInToken(): Promise<string | undefined> {
  const valid = () => {
    const session = getSession();
    return session?.accessToken && (!session.expiresAt || session.expiresAt > Date.now() + 30_000) ? session.accessToken : undefined;
  };
  if (valid()) return valid();
  if (!getSession()?.accessToken) return undefined;
  return (await renewSession().catch(() => false)) ? valid() : undefined;
}

async function call<T>(path: string, init: { method?: string; body?: unknown; token?: string; signal?: AbortSignal; signedIn?: boolean } = {}): Promise<T> {
  const base = baseUrl();
  if (!base) throw new PublicBookingError("Booking isn't available right now.", 503, "not_configured");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.token) headers["X-Booking-Token"] = init.token;
  const bearer = init.signedIn ? await signedInToken() : undefined;
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  let response: Response;
  try {
    response = await fetch(`${base}/v1/public${path}`, {
      method: init.method || (init.body !== undefined ? "POST" : "GET"),
      headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined, signal: init.signal,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    throw new PublicBookingError("We couldn't reach Travelian. Check your connection and try again.", 0, "network");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const fieldErrors = Array.isArray(detail)
      ? detail.filter((item) => item && Array.isArray(item.loc) && typeof item.msg === "string")
        .map((item) => ({ path: item.loc.filter((part: unknown, index: number) => !(index === 0 && part === "body")), message: String(item.msg).replace(/^Value error, /, "") }))
      : [];
    const message = typeof detail === "string" ? detail : typeof body?.message === "string" ? body.message
      : fieldErrors[0]?.message || "Something went wrong. Please try again.";
    throw new PublicBookingError(message, response.status, body?.code, fieldErrors);
  }
  return body as T;
}

// ---------- search ----------

interface Money { amount_minor: number; currency: string }
interface PublicLeg {
  direction?: string; flight_number?: string; origin?: string; destination?: string;
  departure_date?: string; departure_time?: string; arrival_date?: string; arrival_time?: string; baggage?: string;
  hand_carry?: string; baggage_label?: string; baggage_detail?: string;
}
interface PublicTicket {
  id: string; sector?: string; airline?: string; flight_number?: string; departure_date?: string; departure_time?: string;
  baggage?: string; hand_carry?: string; baggage_label?: string; baggage_detail?: string; meal?: string; ticket_type?: string; legs?: PublicLeg[]; selling_price?: Money;
  fare_terms?: { notice?: string; refund?: string };
  /** Sent (true) when booking this fare needs every traveler's passport issue date. */
  needs_passport_issue_date?: boolean;
  /** gateway#105: the searched travelers' total; only when every searched type is priced. */
  party_total?: Money;
  only_adult_fares?: boolean;
  /** The Travelian test group (Rs 20 a seat): show the Test flight badge. */
  test?: boolean;
}
interface PublicGroup { id: string; sector?: string; airline?: string; logo_url?: string; tickets: PublicTicket[] }

/** Marks group fares that are booked through the gateway (GroupTicket.provider). */
export const GATEWAY_GROUP_PROVIDER = "travelian-group";

/** A gateway path (/v1/...) as an absolute URL on the configured gateway. */
export function publicGatewayUrl(path: string) {
  return /^https?:/i.test(path) ? path : `${baseUrl()}${path}`;
}

function logoUrl(path?: string) {
  if (!path) return undefined;
  return /^https?:/i.test(path) ? path : `${baseUrl()}${path}`;
}

function toGroupTicket(group: PublicGroup, ticket: PublicTicket): GroupTicket {
  const legs = ticket.legs || [];
  const returning = legs.some((leg) => leg.direction === "return");
  const airline = (ticket.airline || group.airline)?.trim();
  // #36: hand carry first ("7+20 kg"), from the gateway's label when it sent one.
  const baggage = groupBaggageText(ticket.baggage, ticket.hand_carry, ticket.baggage_label, ticket.baggage_detail);
  return {
    id: ticket.id,
    provider: GATEWAY_GROUP_PROVIDER,
    // Some suppliers send only the carrier code ("SV"): shown as the airline's name, the code kept for the logo (#152).
    airlineName: getAirlineNameFromCarrier(airline) || airline,
    airlineCode: /^[A-Z0-9]{2}$/i.test(airline || "") ? airline!.toUpperCase() : undefined,
    airlineLogo: logoUrl(group.logo_url),
    sector: ticket.sector || group.sector,
    tripType: returning ? "round-trip" : "one-way",
    itinerary: legs.map((leg, index) => {
      const legBaggage = groupBaggageText(leg.baggage, leg.hand_carry, leg.baggage_label, leg.baggage_detail);
      return {
      sequence: index + 1, flightNumber: leg.flight_number, flightDate: leg.departure_date, arrivalDate: leg.arrival_date,
      direction: leg.direction === "return" ? "return" as const : "outbound" as const, origin: leg.origin,
      destination: leg.destination, baggage: legBaggage.short, baggageDetail: legBaggage.detail, departureTime: leg.departure_time, arrivalTime: leg.arrival_time,
      };
    }),
    departureDate: ticket.departure_date,
    returnDate: legs.find((leg) => leg.direction === "return")?.departure_date,
    flightNumber: ticket.flight_number,
    baggage: baggage.short,
    baggageDetail: baggage.detail,
    fare: ticket.selling_price ? ticket.selling_price.amount_minor / 100 : undefined,
    currency: ticket.selling_price?.currency || "PKR",
    status: "available",
    terms: ticket.fare_terms?.notice,
    cancellationRules: ticket.fare_terms?.refund,
    ...(ticket.needs_passport_issue_date ? { needsPassportIssueDate: true } : {}),
    ...(ticket.party_total ? { partyTotal: ticket.party_total.amount_minor / 100 } : {}),
    ...(ticket.only_adult_fares ? { onlyAdultFares: true } : {}),
    ...(ticket.test ? { testFlight: true } : {}),
  };
}

type PublicGroupQuery = { origin?: string; destination?: string; departureDate?: string; adults?: number; children?: number; infants?: number };

/** The group fares with the gateway's validity for this search (issue #395): no timer length is set on the website. */
export async function searchPublicGroupsWithExpiry(query: PublicGroupQuery, signal?: AbortSignal): Promise<{ tickets: GroupTicket[]; expiresInSeconds?: number }> {
  const body = await call<{ data: PublicGroup[]; expires_in_seconds?: number }>("/group-ticketing/search", {
    body: { origin: query.origin || null, destination: query.destination || null, departure_date: query.departureDate || null, adults: query.adults || 1,
      // gateway#105: children and infants are priced where the supplier prices them.
      ...(query.children ? { children: query.children } : {}), ...(query.infants ? { infants: query.infants } : {}) },
    signal, signedIn: true,
  });
  return {
    tickets: (body.data || []).flatMap((group) => group.tickets.filter((ticket) => ticket.selling_price).map((ticket) => toGroupTicket(group, ticket))),
    expiresInSeconds: body.expires_in_seconds,
  };
}

export async function searchPublicGroups(query: PublicGroupQuery, signal?: AbortSignal): Promise<GroupTicket[]> {
  return (await searchPublicGroupsWithExpiry(query, signal)).tickets;
}

// ---------- book ----------

export interface PublicBooking {
  reference: string;
  status: "requested" | "held" | "confirmed" | "issued" | "expired" | "released" | "processing" | "unknown" | "not_recorded" | "paid_not_ticketed";
  payment_status: "unpaid" | "part_paid" | "paid";
  live: boolean;
  can_pay: boolean;
  total: Money;
  paid: Money;
  hold_expires_at?: string;
  final_pnr?: string;
  tickets?: string[];
  /** Card / 1Link fee on the amount due and the total PayFast charges (worked out by the gateway, #74). */
  card_fee?: CardFee | null;
  /** The receiving account the customer chose (#76). */
  chosen_account_id?: string | null;
}

export interface GuestPassenger {
  /** Adult (default), child or infant (gateway#105). */
  type?: "ADT" | "CHD" | "INF";
  title: string; firstName: string; lastName: string; gender?: string; dob?: string;
  docNumber?: string; nationality?: string; issuanceCountry?: string; expiryDate?: string; issueDate?: string;
}

/** A country name or code from the public form → ISO 3166 alpha-3 ("Pakistan" / "PK" / "PAK" → "PAK"). */
export function countryCode(value?: string): string | undefined {
  const text = (value || "").trim();
  if (!text) return undefined;
  const upper = text.toUpperCase();
  const lower = text.toLowerCase();
  const match = countries.find((country) => country.code === upper || country.name.toLowerCase() === lower
    || country.aliases?.some((alias) => alias.toLowerCase() === lower)); // the picker says "UAE", "Turkey", "Vietnam", "South Korea"
  return match?.code;
}

const TITLES: Record<string, string> = { mr: "MR", mrs: "MRS", ms: "MISS", miss: "MISS", master: "MASTER" };

export function toGatewayPassenger(passenger: GuestPassenger) {
  const title = TITLES[passenger.title.toLowerCase()] || passenger.title.toUpperCase();
  const gender = passenger.gender?.toLowerCase().startsWith("f") ? "F" : passenger.gender?.toLowerCase().startsWith("m") ? "M" : undefined;
  return {
    type: passenger.type ?? "ADT", title, first_name: passenger.firstName.trim(), last_name: passenger.lastName.trim(), gender,
    date_of_birth: passenger.dob, id_type: "PSPT", document_number: (passenger.docNumber || "").replace(/\s+/g, "").toUpperCase(),
    document_country: countryCode(passenger.issuanceCountry || passenger.nationality), document_expiry: passenger.expiryDate,
    nationality: countryCode(passenger.nationality),
    ...(passenger.issueDate ? { document_issue_date: passenger.issueDate } : {}),
  };
}

export async function bookGroupFare(input: { ticketId: string; passengers: GuestPassenger[]; contact: { firstName: string; lastName: string; phone: string; email?: string }; fareTermsAcknowledged: boolean; paymentMethod?: "card" | "bank_transfer" | "jazzcash" }) {
  return call<{ reference: string; access_token: string; booking: PublicBooking }>("/group-ticketing/bookings", {
    body: {
      ticket_id: input.ticketId, fare_terms_acknowledged: input.fareTermsAcknowledged,
      // gateway#105: children or infants make it a request (staff confirm their seats); the gateway decides.
      adults: input.passengers.filter((p) => (p.type ?? "ADT") === "ADT").length,
      children: input.passengers.filter((p) => p.type === "CHD").length,
      infants: input.passengers.filter((p) => p.type === "INF").length,
      payment_method: input.paymentMethod ?? "card",
      contact: { first_name: input.contact.firstName, last_name: input.contact.lastName, phone: input.contact.phone, email: input.contact.email || null },
      passengers: input.passengers.map(toGatewayPassenger),
    },
    signedIn: true,
  });
}

export function getPublicBooking(reference: string, token: string, signal?: AbortSignal) {
  return call<PublicBooking>(`/bookings/${encodeURIComponent(reference)}`, { token, signal });
}

export function startPayFastCheckout(reference: string, token: string) {
  return call<{ action: string; fields: Record<string, string>; sandbox: boolean }>(`/bookings/${encodeURIComponent(reference)}/payments/payfast`, { method: "POST", token });
}

/** Forwards what PayFast sent the customer back with; the gateway verifies it. */
export function confirmPayFastReturn(params: Record<string, string>) {
  return call<{ reference?: string; result: string }>("/payments/payfast/return", { body: params });
}

/** The Bank Alfalah (Alfa Payment Gateway) checkout form for the amount due; the browser posts it to Bank Alfalah's page. */
export function startAlfalahCheckout(reference: string, token: string) {
  return call<{ action: string; fields: Record<string, string>; sandbox: boolean }>(`/bookings/${encodeURIComponent(reference)}/payments/alfalah`, { method: "POST", token });
}

/** Forwards what Bank Alfalah sent the customer back with (its order id); the gateway asks Bank Alfalah for the status. */
export function confirmAlfalahReturn(params: Record<string, string>) {
  return call<{ reference?: string; result: string }>("/payments/alfalah/return", { body: params });
}

export function isPayFastReturn(params: URLSearchParams) {
  return params.has("validation_hash") || params.has("VALIDATION_HASH") || params.has("err_code") || params.has("basket_id");
}

// ---------- self-service lookup (reference + email or phone, read-only) ----------

export interface BookingLookup {
  reference: string;
  product: string;
  status: "requested" | "held" | "paid" | "issued" | "expired" | "cancelled";
  payment_status: "unpaid" | "part_paid" | "paid";
  total: Money;
  paid: Money;
  hold_expires_at?: string;
  legs?: { flight_number?: string; origin?: string; destination?: string; departure_date?: string; departure_time?: string; arrival_time?: string }[];
  travelers?: string[];
  airline_pnr?: string;
  tickets?: string[];
  next_steps: string;
}

export function lookupBooking(reference: string, contact: string, signal?: AbortSignal) {
  return call<BookingLookup>("/bookings/lookup", { body: { reference: reference.trim(), contact: contact.trim() }, signal });
}

/** The group fare calendar for one sector (D33): real lowest prices per day, or no availability. */
export function publicGroupCalendar(origin: string, destination: string, adults = 1, signal?: AbortSignal) {
  return call<{ origin: string; destination: string; days: { date: string; available: boolean; lowest_price?: Money | null; fares?: number }[] }>(
    "/group-ticketing/calendar", { body: { origin, destination, adults }, signal });
}

// ---------- payment methods offered at checkout (from the gateway) ----------

/** Travelian's receiving account, in full (D40): customers need the number or IBAN to pay. */
export interface BankAccountDisplay {
  /** Sent back as the chosen account (#76). */
  id?: string | null;
  bank_name?: string | null; account_title?: string | null; account_number?: string | null; iban?: string | null; qr_url?: string | null;
  /** Gateway path that sends the QR image as a file download (works in every browser; the S3 image itself can't be downloaded cross-site). */
  qr_download_url?: string | null;
  /** #76: the bank's logo staff uploaded for this account; none: the card shows the bank's initials. */
  logo_url?: string | null;
}
/** `flights`: website flight fares are held and paid here; false: a flight booking is a request (Travelian arranges payment). */
export interface PaymentMethods {
  card: boolean; bank_transfer: boolean; jazzcash: boolean; flights?: boolean;
  /** Card on Bank Alfalah's page (Alfa Payment Gateway), when the gateway can take it. */
  alfalah?: boolean;
  bank_accounts?: BankAccountDisplay[]; jazzcash_accounts?: BankAccountDisplay[]; logo_url?: string | null;
}

export function getPaymentMethods(signal?: AbortSignal) {
  return call<PaymentMethods>("/payment-methods", { signal });
}

let siteLogo: Promise<string | null> | null = null;
/** The admin-uploaded site logo (S3, via the gateway), or null for the built-in one. Fetched once per page load. */
export function loadSiteLogo(): Promise<string | null> {
  siteLogo ??= getPaymentMethods().then((methods) => methods.logo_url ?? null).catch(() => null);
  return siteLogo;
}

/** Flight fare calendar: the lowest real fare per date from recent searches; unchecked dates have no price. */
export function publicFlightCalendar(origin: string, destination: string, adults: number, cabin: string, signal?: AbortSignal, start?: string) {
  return call<{ origin: string; destination: string; pending: boolean;
    days: { date: string; checked: boolean; available: boolean; lowest_price?: Money | null; checked_at?: string }[] }>(
    "/flights/calendar", { body: { origin, destination, adults, cabin, ...(start ? { start } : {}) }, signal });
}

/** Site switches from the gateway (D39): read at page load, so they change with a server setting and no rebuild. */
export function getSiteConfig(signal?: AbortSignal) {
  return call<{ umrah_enabled: boolean; branding?: SiteBranding | null }>("/site-config", { signal });
}

/** Website > Branding: what Super Admin set; a missing value means the built-in one. */
export interface SiteBranding {
  logo_url?: string | null; logo_dark_url?: string | null; favicon_url?: string | null;
  contact?: { phone: string; whatsapp: string; email: string } | null;
}

/** A public page's edited text (Website > Pages), or null content for the built-in text. */
export function getSitePage(slug: "about" | "terms" | "privacy" | "refund", signal?: AbortSignal) {
  return call<{ content: Record<string, string> | null }>(`/pages/${slug}`, { signal });
}

// ---------- website flight booking (B19, D43, D45, D48, D49) ----------

export interface FlightRequestTraveler extends GuestPassenger { passengerType?: "adult" | "child" | "infant"; docType?: "passport" | "cnic" }

const TYPES = { adult: "ADT", child: "CHD", infant: "INF" } as const;

/** A checkout traveler in the gateway's flight shape (passport or CNIC; countries as ISO alpha-3). */
export function toGatewayFlightPassenger(traveler: FlightRequestTraveler) {
  const base = toGatewayPassenger(traveler);
  const cnic = traveler.docType === "cnic";
  return {
    type: TYPES[traveler.passengerType ?? "adult"], title: base.title, first_name: base.first_name, last_name: base.last_name,
    date_of_birth: base.date_of_birth, id_type: cnic ? "NATI" : "PSPT", document_number: base.document_number.replace(/-/g, ""),
    document_country: cnic ? undefined : base.document_country, document_expiry: cnic ? undefined : base.document_expiry,
    nationality: base.nationality, // saved to (or matched with) Customers & Travelers by the gateway (B23)
  };
}

/** What checkout may offer for the chosen fares, decided by the gateway (D45). `held: false`: the booking is a request.
 *  Card is never offered for a fare whose tickets can't be issued from Travelian; the gateway refuses it too. */
export interface FlightPaymentOptions { held: boolean; card: boolean; alfalah?: boolean; bank_transfer: boolean; jazzcash: boolean }

export function getFlightPaymentOptions(searchId: string, fareIds: string[], signal?: AbortSignal) {
  return call<FlightPaymentOptions>("/flights/payment-options", { body: { search_id: searchId, fare_ids: fareIds }, signal });
}

/** Which travelers must give a CNIC (or a passport) for the chosen fares, so the form asks for it before submit. */
export function getFlightDocuments(searchId: string, fareIds: string[], signal?: AbortSignal) {
  return call<{ documents: RequiredDocument[] }>("/flights/documents", { body: { search_id: searchId, fare_ids: fareIds }, signal });
}

/** Sends the chosen gateway fare. The gateway reprices it and saves the customer and travelers. When website flight
 *  booking is on (PaymentMethods.flights) it holds the fare at the airline (booking.live); the page then pays by card on
 *  PayFast, or shows the bank account. Otherwise it is a request for Travelian's team. Nothing is ever ticketed here:
 *  only the gateway issues, after PayFast's verified payment or a staff action. */
export function requestPublicFlight(input: {
  searchId: string; fareIds: string[]; travelers: FlightRequestTraveler[];
  contact: { firstName: string; lastName: string; phoneCode: string; phone: string; email: string };
  paymentMethod?: "card" | "bank_transfer" | "jazzcash" | "book_only";
}) {
  return call<{ reference: string; access_token: string; booking: PublicBooking }>("/flights/requests", {
    body: {
      search_id: input.searchId, fare_ids: input.fareIds, passengers: input.travelers.map(toGatewayFlightPassenger),
      payment_method: input.paymentMethod ?? "card",
      contact: { first_name: input.contact.firstName, last_name: input.contact.lastName, email: input.contact.email,
        phone_code: input.contact.phoneCode.replace(/\D/g, ""), phone: input.contact.phone.replace(/\D/g, "").replace(/^0+/, "") },
    },
  });
}

/** The booking a customer email's signed link opens (read-only, no login). 404 when the link is unknown or expired. */
export function bookingByLink(token: string, signal?: AbortSignal) {
  return call<BookingLookup>(`/booking-links/${encodeURIComponent(token)}`, { signal });
}

// ---------- card fee, chosen account, payment slips (#74, #76, gateway#56) ----------

export interface CardFee { percent: string; fee: Money; total: Money }

/** The card / 1Link fee for an amount, worked out by the gateway (display only; PayFast's charge is worked out again
 *  from the booking when payment starts). null when no fee applies or it can't be loaded. */
export async function getCardFee(amountMinor: number, product: "flight" | "group" | "hotel" | "umrah", signal?: AbortSignal): Promise<CardFee | null> {
  if (!(amountMinor > 0)) return null;
  const fee = await call<CardFee | null>("/card-fee", { body: { amount_minor: Math.round(amountMinor), product }, signal });
  return fee && fee.fee.amount_minor > 0 ? fee : null;
}

/** How the customer proves access: the checkout token, or (My Bookings) the email / phone the booking was made with. */
export interface BookingAccess { token?: string; contact?: string }

const bookingPath = (reference: string, rest: string) => `/bookings/${encodeURIComponent(reference)}${rest}`;

export function chooseReceivingAccount(reference: string, accountId: string, access: BookingAccess) {
  return call<null>(bookingPath(reference, "/chosen-account"), { body: { account_id: accountId, contact: access.contact }, token: access.token });
}

/** The booking's contact details as the gateway saved them (types from the gateway OpenAPI schema). */
export type BookingContact = components["schemas"]["PublicContactView"];

/** #56: change the mobile number and email before paying, with the booking's private access token (the gateway does not
 *  accept the reference + email/phone for this). The airline hold and the price stay (no re-hold); the gateway refuses
 *  unless the booking is still unpaid and open, and tells the old email. Names, dates of birth and passports are not changed here. */
export function changeBookingContact(reference: string, contact: { phoneCode: string; phone: string; email?: string }, token: string) {
  return call<BookingContact>(bookingPath(reference, "/contact"), {
    method: "PUT", token, body: { phone_code: contact.phoneCode, phone: contact.phone, email: contact.email?.trim() || null },
  });
}

export const SLIP_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const SLIP_MAX_BYTES = 5 * 1024 * 1024;

/** A file the gateway will accept, or the reason it won't (checked again by S3 and the gateway). */
export function slipFileProblem(file: File): string | null {
  if (!(SLIP_TYPES as readonly string[]).includes(file.type)) return "Choose a JPG, PNG, WebP or PDF file.";
  if (file.size <= 0) return "This file is empty.";
  if (file.size > SLIP_MAX_BYTES) return "The file must be 5 MB or smaller.";
  return null;
}

export interface SlipDetails { method: "bank_transfer" | "jazzcash"; accountId?: string | null; amountMinor: number; payerReference?: string; via: "checkout" | "my_bookings" }

/** Upload the slip straight to private storage (signed by the gateway), then save it as "awaiting check". */
export async function uploadPaymentSlip(reference: string, file: File, details: SlipDetails, access: BookingAccess,
                                        onProgress?: (percent: number) => void): Promise<{ status: "awaiting_check"; message: string }> {
  const problem = slipFileProblem(file);
  if (problem) throw new PublicBookingError(problem, 422, "invalid_file");
  const signed = await call<{ url: string; fields: Record<string, string>; asset_key: string }>(
    bookingPath(reference, "/payment-slips/upload"), { body: { content_type: file.type, contact: access.contact }, token: access.token });
  await new Promise<void>((resolve, reject) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(signed.fields)) form.append(key, value);
    form.append("file", file);
    const request = new XMLHttpRequest();
    request.open("POST", signed.url);
    request.upload.onprogress = (event) => { if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100)); };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve()
      : reject(new PublicBookingError("The slip couldn't be uploaded. Check the file and try again.", request.status, "upload_failed")));
    request.onerror = () => reject(new PublicBookingError("The slip couldn't be uploaded. Check your connection and try again.", 0, "network"));
    request.send(form);
  });
  onProgress?.(100);
  return call(bookingPath(reference, "/payment-slips"), {
    token: access.token,
    body: { method: details.method, account_id: details.accountId ?? null, amount_minor: details.amountMinor, payer_reference: details.payerReference || null,
            asset_key: signed.asset_key, via: details.via, contact: access.contact },
  });
}

// ---------- hotels (gateway#97) ----------
// Prices are in Rs (the gateway converts and marks them up); rooms that can't be sold in Rs are left out by the gateway.

export type PublicHotel = components["schemas"]["HotelView"];
export type PublicHotelRate = components["schemas"]["HotelRateView"];
export type PublicHotelStay = components["schemas"]["PublicHotelStay"];
export interface PublicHotelSearch { search_id: string; expires_at: string; status: string; destination: string; hotels: PublicHotel[]; notice?: string }
export interface PublicHotelDetail extends PublicHotel { check_in: string; check_out: string; rooms: { adults: number; children_ages: number[] }[]; expires_at: string }
export type PublicHotelQuote = Omit<components["schemas"]["HotelQuoteView"], "supplier_cost" | "booking_enabled"> & { pay_online: boolean };
export type PublicHotelBookRequest = components["schemas"]["HotelBookRequest"];

/** Adults spread as evenly as possible over the rooms; children stay with the first room (as in the admin search). */
export function hotelRooms(adults: number, rooms: number, childAges: number[]) {
  const count = Math.max(1, Math.min(rooms, adults));
  return Array.from({ length: count }, (_, index) => ({
    adults: Math.floor(adults / count) + (index < adults % count ? 1 : 0),
    children_ages: index === 0 ? childAges : [],
  }));
}

export function searchPublicHotels(input: { destination: string; checkIn: string; checkOut: string; rooms: { adults: number; children_ages: number[] }[] }, signal?: AbortSignal) {
  return call<PublicHotelSearch>("/hotels/search", {
    body: { destination: input.destination, check_in: input.checkIn, check_out: input.checkOut, rooms: input.rooms }, signal,
  });
}

export function getPublicHotel(searchId: string, hotelId: string, signal?: AbortSignal) {
  return call<PublicHotelDetail>("/hotels/hotel", { body: { search_id: searchId, hotel_id: hotelId }, signal });
}

export function checkPublicHotelPrice(searchId: string, rateId: string, signal?: AbortSignal) {
  return call<PublicHotelQuote>("/hotels/price-check", { body: { search_id: searchId, rate_id: rateId }, signal });
}

export function bookPublicHotel(request: PublicHotelBookRequest) {
  return call<{ reference: string; access_token: string; booking: PublicBooking & { hotel?: PublicHotelStay | null } }>("/hotels/bookings", { body: request });
}

/** The confirmed booking's hotel voucher (PDF), saved as "<reference>-hotel-voucher.pdf". */
/** The booking's itinerary PDF from the gateway: the same design as the admin's itinerary (e-ticket once issued). */
export async function downloadPublicItinerary(reference: string, token: string) {
  const base = baseUrl();
  if (!base) throw new PublicBookingError("The itinerary isn't available right now.", 503, "not_configured");
  const response = await fetch(`${base}/v1/public/bookings/${encodeURIComponent(reference)}/itinerary.pdf`, { headers: { "X-Booking-Token": token } })
    .catch(() => { throw new PublicBookingError("We couldn't reach Travelian. Check your connection and try again.", 0, "network"); });
  if (!response.ok) throw new PublicBookingError("The itinerary couldn't be downloaded. Try again in a few minutes.", response.status);
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: `${reference.replace(/[^A-Za-z0-9._-]/g, "_")}-itinerary.pdf` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadPublicHotelVoucher(reference: string, token: string) {
  const base = baseUrl();
  if (!base) throw new PublicBookingError("The voucher isn't available right now.", 503, "not_configured");
  const response = await fetch(`${base}/v1/public/bookings/${encodeURIComponent(reference)}/hotel-voucher`, { headers: { "X-Booking-Token": token } })
    .catch(() => { throw new PublicBookingError("We couldn't reach Travelian. Check your connection and try again.", 0, "network"); });
  if (!response.ok) throw new PublicBookingError("The voucher isn't ready yet. Try again in a few minutes.", response.status);
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: `${reference.replace(/[^A-Za-z0-9._-]/g, "_")}-hotel-voucher.pdf` });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const hotelRupees = (money: { amount_minor: number; currency: string }) =>
  `${money.currency === "PKR" ? "Rs" : money.currency} ${Math.round(money.amount_minor / 100).toLocaleString("en-PK")}`;
