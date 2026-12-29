// What is typed in the manual quote form and how it becomes the gateway's ManualQuotationCreate. Rs typed -> integer paisa;
// every selling price, subtotal and total is the gateway's, never worked out here.

import type { PnrConversion } from "@/lib/pnr-converter";
import type { ManualQuotationCreate } from "@/lib/quotations";

export type Product = ManualQuotationCreate["product"];
export type TripType = "oneway" | "roundtrip" | "multicity";
export const ROOMS = [["sharing", "Sharing"], ["quad", "Quad"], ["triple", "Triple"], ["double", "Double"]] as const;
export const FARES = [["adult", "Adult"], ["child", "Child"], ["infant", "Infant"]] as const;
export const INCLUSIONS = [["visa", "Visa"], ["transport", "Transport"], ["ziyarat", "Ziyarat"], ["ticket", "Ticket"]] as const;
export const MAX_FLIGHTS = 8;

type Kind = ManualQuotationCreate["prices"][number]["kind"];
export interface FlightRow {
  key: number; direction: "outbound" | "return"; origin: string; destination: string; airline: string; flight_number: string; date: string;
  departure_time: string; arrival_time: string; stops: string; via: string; baggage: string; meal: string; fare_name: string; status: string;
}
export interface HotelDraft { name: string; check_in: string; check_out: string; distance_m: string; meals: string }
/** A priced hotel stay: `name` is the hotel, `count` the rooms and `price` one room for one night. */
export interface HotelStayDraft {
  name: string; city: string; check_in: string; check_out: string; room_type: string; meal: string; count: string; price: string;
}
export interface ExtraRow extends HotelStayDraft {
  key: number; kind: "visa" | "service" | "hotel"; country: string; visa_type: string; entries: string; processing_time: string;
}
export interface Draft {
  customer_name: string; customer_phone: string; customer_email: string; show_contact: boolean; show_per_person: boolean; show_validity: boolean;
  trip_type: TripType; flights: FlightRow[];
  name: string; departure_city: string; departure_date: string; return_date: string; makkah: HotelDraft; madinah: HotelDraft;
  inclusions: Record<(typeof INCLUSIONS)[number][0], boolean>; transport_note: string;
  prices: Record<Kind, { count: string; cost: string }>;
  extras: ExtraRow[];
  discount: string; tax: string; pnr_code: string;
  /** One name per line, printed under Passengers; "Name, child" or "Name, infant" marks the type. */
  passengers: string; refund_note: string; notes: string; valid_until: string;
  /** null: not typed, so the gateway starts at the one last used. */
  markup: { mode: "amount" | "percent"; value: string } | null;
}

let lastKey = 0;
export const newKey = () => ++lastKey;

export const blankFlight = (direction: FlightRow["direction"] = "outbound"): FlightRow => ({
  key: newKey(), direction, origin: "", destination: "", airline: "", flight_number: "", date: "", departure_time: "", arrival_time: "",
  stops: "0", via: "", baggage: "", meal: "", fare_name: "", status: "",
});
export const blankStay = (): HotelStayDraft => ({
  name: "", city: "", check_in: "", check_out: "", room_type: "", meal: "", count: "1", price: "",
});
export const blankExtra = (kind: ExtraRow["kind"]): ExtraRow => ({
  key: newKey(), kind, country: "", visa_type: "", entries: "", processing_time: "", ...blankStay(),
});

const two = (value: number) => String(value).padStart(2, "0");
/** A datetime-local value in the browser's own time. */
export const localInput = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;

export const minorToRs = (minor: number) => (minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2));
/** Rs typed -> integer paisa; blank is null, and so is anything that isn't an amount of 0 or more. */
export function rsToMinor(text: string): number | null {
  const clean = text.trim().replace(/,/g, "");
  return /^\d{1,9}(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
}
const whole = (text: string, min: number, max: number) => {
  const value = Number(text.trim());
  return /^\d+$/.test(text.trim()) && value >= min && value <= max ? value : null;
};

export function blankDraft(product: Product, now = new Date()): Draft {
  const hotel = { name: "", check_in: "", check_out: "", distance_m: "", meals: "" };
  const price = (count = "0") => ({ count, cost: "" });
  return {
    customer_name: "", customer_phone: "", customer_email: "", show_contact: false, show_per_person: false, show_validity: false,
    trip_type: "oneway", flights: product === "flight" ? [blankFlight()] : [],
    name: "", departure_city: "", departure_date: "", return_date: "", makkah: { ...hotel }, madinah: { ...hotel },
    inclusions: { visa: false, transport: false, ziyarat: false, ticket: false }, transport_note: "",
    prices: { adult: price("1"), child: price(), infant: price(), sharing: price(), quad: price(), triple: price(), double: price() },
    extras: [], discount: "", tax: "", pnr_code: "", passengers: "", refund_note: "", notes: "", valid_until: localInput(new Date(now.getTime() + 24 * 3_600_000)), markup: null,
  };
}

/** The saved quote as it was typed, to edit it. */
export function draftFrom(typed: ManualQuotationCreate): Draft {
  const draft = blankDraft(typed.product);
  const text = (value: string | null | undefined) => value ?? "";
  for (const line of typed.prices) draft.prices[line.kind] = { count: String(line.count), cost: minorToRs(line.cost_minor) };
  if (typed.umrah) {
    const { umrah } = typed;
    const hotel = (from: typeof umrah.makkah): HotelDraft => ({
      name: from.name, check_in: text(from.check_in), check_out: text(from.check_out), distance_m: from.distance_m?.toString() ?? "", meals: text(from.meals),
    });
    Object.assign(draft, {
      name: umrah.name, departure_city: text(umrah.departure_city), departure_date: text(umrah.departure_date), return_date: text(umrah.return_date),
      makkah: hotel(umrah.makkah), madinah: hotel(umrah.madinah), inclusions: { ...draft.inclusions, ...umrah.inclusions },
      transport_note: text(umrah.transport_note),
    });
  }
  return {
    ...draft,
    customer_name: text(typed.customer_name), customer_phone: text(typed.customer_phone), customer_email: text(typed.customer_email),
    show_contact: typed.show_contact ?? false, show_per_person: typed.show_per_person ?? false, show_validity: typed.show_validity ?? false, trip_type: typed.trip_type ?? "oneway",
    flights: (typed.flights ?? []).map(flight => ({
      ...blankFlight(flight.direction), ...flight, stops: String(flight.stops ?? 0), via: (flight.via ?? []).join(", "),
      baggage: text(flight.baggage), meal: text(flight.meal), fare_name: text(flight.fare_name), status: text(flight.status),
    })),
    extras: (typed.extra_lines ?? []).map(line => line.kind === "visa"
      ? { ...blankExtra("visa"), country: line.country, visa_type: line.visa_type, entries: line.entries, processing_time: line.processing_time,
          count: String(line.passengers), price: minorToRs(line.fee_minor) }
      : line.kind === "hotel"
        ? { ...blankExtra("hotel"), name: line.hotel, city: text(line.city), check_in: line.check_in, check_out: line.check_out,
            room_type: text(line.room_type), meal: text(line.meal), count: String(line.rooms), price: minorToRs(line.rate_minor) }
        : { ...blankExtra("service"), name: line.name, count: String(line.quantity), price: minorToRs(line.rate_minor) }),
    discount: typed.discount_minor ? minorToRs(typed.discount_minor) : "", tax: typed.tax_minor ? minorToRs(typed.tax_minor) : "",
    pnr_code: text(typed.pnr), passengers: (typed.passengers ?? []).map(person => (person.type === "adult" ? person.name : `${person.name}, ${person.type}`)).join("\n"), refund_note: text(typed.refund_note), notes: text(typed.notes),
    valid_until: typed.valid_until ? localInput(new Date(typed.valid_until)) : draft.valid_until,
    markup: typed.markup_percent != null ? { mode: "percent", value: String(typed.markup_percent) }
      : { mode: "amount", value: minorToRs(typed.markup_minor ?? 0) },
  };
}

/** A typed hotel stay as the gateway takes it; what is missing or wrong is added to `errors` under `<prefix>-<field>`. */
export function hotelStay(row: HotelStayDraft, prefix: string, errors: Record<string, string>) {
  const rooms = whole(row.count, 1, 99);
  const rate = rsToMinor(row.price);
  if (!row.name.trim()) errors[`${prefix}-name`] = "Enter the hotel name.";
  if (!row.check_in) errors[`${prefix}-check_in`] = "Choose the check-in date.";
  const nights = (Date.parse(row.check_out) - Date.parse(row.check_in)) / 86_400_000;
  if (!row.check_out) errors[`${prefix}-check_out`] = "Choose the check-out date.";
  else if (row.check_in && !(nights >= 1 && nights <= 90)) errors[`${prefix}-check_out`] = "Check-out is 1 to 90 nights after check-in.";
  if (rooms === null) errors[`${prefix}-count`] = "Enter a whole number, 1 to 99.";
  if (rate === null) errors[`${prefix}-price`] = "Enter the rate in Rs.";
  return {
    kind: "hotel" as const, hotel: row.name.trim(), city: row.city.trim() || undefined, check_in: row.check_in, check_out: row.check_out,
    room_type: row.room_type.trim() || undefined, meal: row.meal.trim() || undefined, rooms: rooms ?? 1, rate_minor: rate ?? 0,
  };
}

/** The flight rows and passenger counts of a converted PNR; what was typed beside them is kept. */
export function fillFromPnr(draft: Draft, result: PnrConversion): Draft {
  const trip_type: TripType = result.trip_type === "round_trip" ? "roundtrip" : result.trip_type === "multi_city" ? "multicity" : "oneway";
  const flights = result.flights.slice(0, MAX_FLIGHTS).map(flight => ({
    ...blankFlight(trip_type === "roundtrip" && flight.journey > 1 ? "return" : "outbound"),
    origin: flight.origin.code, destination: flight.destination.code, airline: flight.airline_name ?? flight.airline_code,
    flight_number: `${flight.airline_code}${flight.flight_number}`, date: flight.departure_local.slice(0, 10),
    departure_time: flight.departure_local.slice(11, 16), arrival_time: flight.arrival_local?.slice(11, 16) ?? "",
  }));
  const count = (type: "adult" | "child" | "infant") => String(result.passengers.filter(person => person.type === type).length);
  const prices = { ...draft.prices };
  if (result.passengers.length) {
    for (const [kind] of FARES) prices[kind] = { ...prices[kind], count: count(kind) };
  }
  const passengers = result.passengers.map(person => (person.type === "adult" ? person.name : `${person.name}, ${person.type}`)).join("\n");
  return { ...draft, trip_type, flights: flights.length ? flights : draft.flights, prices, passengers: draft.passengers || passengers };
}

/** The request for the gateway, or what is still missing or wrong (field id -> what to do). */
export function toRequest(product: Product, draft: Draft): { body: ManualQuotationCreate } | { errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const need = (id: string, value: string, message: string) => { if (!value.trim()) errors[id] = message; return value.trim(); };
  const optional = (value: string) => value.trim() || undefined;

  const flights = draft.flights.map((row, index) => {
    const id = (field: string) => `flight-${index}-${field}`;
    const code = (field: "origin" | "destination") => {
      const value = row[field].trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(value)) errors[id(field)] = "Enter the 3-letter airport code.";
      return value;
    };
    const flight_number = row.flight_number.trim();
    if (!/^[A-Za-z0-9 -]{1,10}$/.test(flight_number)) errors[id("flight_number")] = "Enter the flight number (letters and digits, up to 10).";
    const via = row.via.split(",").map(city => city.trim()).filter(Boolean);
    const stops = whole(row.stops, 0, 3);
    if (stops === null) errors[id("stops")] = "Stops: 0 to 3.";
    if (via.length > 3) errors[id("via")] = "At most 3 cities.";
    return {
      direction: product === "flight" && draft.trip_type !== "roundtrip" ? "outbound" as const : row.direction,
      origin: code("origin"), destination: code("destination"), airline: need(id("airline"), row.airline, "Enter the airline."), flight_number,
      date: need(id("date"), row.date, "Choose the date."), departure_time: need(id("departure_time"), row.departure_time, "Enter the departure time."),
      arrival_time: need(id("arrival_time"), row.arrival_time, "Enter the arrival time."), stops: stops ?? 0, via,
      baggage: optional(row.baggage), meal: optional(row.meal), fare_name: optional(row.fare_name), status: optional(row.status),
    };
  });

  const prices: ManualQuotationCreate["prices"] = [];
  const price = (kind: Kind, label: string, needed: boolean) => {
    const typed = draft.prices[kind];
    if (!needed && !typed.cost.trim()) {
      if ((whole(typed.count, 0, 99) ?? 0) > 0) errors[`price-${kind}`] = `Enter the ${label.toLowerCase()} cost.`;
      return;
    }
    const cost_minor = rsToMinor(typed.cost);
    const count = whole(typed.count, 0, 99);
    if (cost_minor === null) errors[`price-${kind}`] = `Enter the ${label.toLowerCase()} cost in Rs.`;
    else if (count === null) errors[`count-${kind}`] = "Enter a number from 0 to 99.";
    else prices.push({ kind, count, cost_minor });
  };
  const counted = (kind: Kind) => whole(draft.prices[kind].count, 0, 99) ?? 0;

  let umrah: ManualQuotationCreate["umrah"];
  let adults = 0;
  if (product === "flight") {
    if (!flights.length) errors.flights = "Add at least one flight.";
    const directions = new Set(flights.map(flight => flight.direction));
    if (draft.trip_type === "roundtrip" && flights.length && directions.size < 2) errors.flights = "A return trip needs outbound and return flights.";
    if (draft.trip_type === "multicity" && flights.length < 2) errors.flights = "A multi-city trip needs at least two flights.";
    adults = counted("adult");
    if (adults < 1 || adults > 9) errors["count-adult"] = "Adults: 1 to 9.";
    if (counted("child") > 8) errors["count-child"] = "Children: 0 to 8.";
    price("adult", "Adult", true);
    price("child", "Child", counted("child") > 0);
    price("infant", "Infant", counted("infant") > 0);
  } else {
    for (const [kind, label] of ROOMS) price(kind, label, false);
    price("child", "Child", false);
    price("infant", "Infant", false);
    adults = ROOMS.reduce((sum, [kind]) => sum + counted(kind), 0);
    if (!adults) errors.rooms = "Enter the cost and the number of adults for at least one room type.";
    const hotel = (key: "makkah" | "madinah", city: string) => {
      const typed = draft[key];
      const distance_m = typed.distance_m.trim() ? whole(typed.distance_m, 0, 100_000) : undefined;
      if (distance_m === null) errors[`${key}-distance_m`] = "Enter the distance in metres.";
      const nights = (Date.parse(typed.check_out) - Date.parse(typed.check_in)) / 86_400_000;
      if (typed.check_in && typed.check_out && !(nights >= 1 && nights <= 90)) errors[`${key}-check_out`] = "Check-out must be 1 to 90 nights after check-in.";
      if (typed.check_in && !typed.check_out) errors[`${key}-check_out`] = "Choose the check-out date too, or clear check-in.";
      if (typed.check_out && !typed.check_in) errors[`${key}-check_in`] = "Choose the check-in date too, or clear check-out.";
      return {
        name: need(`${key}-name`, typed.name, `Enter the ${city} hotel.`), check_in: optional(typed.check_in),
        check_out: optional(typed.check_out), distance_m: distance_m ?? undefined, meals: optional(typed.meals),
      };
    };
    umrah = {
      name: need("name", draft.name, "Enter the package name and length."),
      departure_city: optional(draft.departure_city), departure_date: optional(draft.departure_date), return_date: optional(draft.return_date),
      makkah: hotel("makkah", "Makkah"), madinah: hotel("madinah", "Madinah"), inclusions: { ...draft.inclusions },
      transport_note: optional(draft.transport_note),
    };
    if (draft.departure_date && draft.return_date && draft.return_date < draft.departure_date) errors.return_date = "The return date is before the departure date.";
    if (!Object.values(draft.inclusions).some(Boolean)) errors.inclusions = "Tick at least one inclusion.";
  }
  if (counted("infant") > adults && adults > 0) errors["count-infant"] = "At most one infant per adult.";

  const extra_lines = draft.extras.map((row, index) => {
    if (row.kind === "hotel") return hotelStay(row, `extra-${index}`, errors);
    const id = (field: string) => `extra-${index}-${field}`;
    const count = whole(row.count, 1, row.kind === "visa" ? 99 : 999);
    const amount = rsToMinor(row.price);
    if (count === null) errors[id("count")] = "Enter a whole number, 1 or more.";
    if (amount === null) errors[id("price")] = "Enter the price in Rs.";
    return row.kind === "visa"
      ? { kind: "visa" as const, country: need(id("country"), row.country, "Enter the country."), visa_type: need(id("visa_type"), row.visa_type, "Enter the visa type."),
          entries: need(id("entries"), row.entries, "Enter the entries."), processing_time: need(id("processing_time"), row.processing_time, "Enter the processing time."),
          passengers: count ?? 1, fee_minor: amount ?? 0 }
      : { kind: "service" as const, name: need(id("name"), row.name, "Enter the service."), quantity: count ?? 1, rate_minor: amount ?? 0 };
  });

  const discount = draft.discount.trim() ? rsToMinor(draft.discount) : 0;
  if (discount === null) errors.discount = "Enter the discount in Rs.";
  const tax = draft.tax.trim() ? rsToMinor(draft.tax) : 0;
  if (tax === null) errors.tax = "Enter the tax in Rs.";
  const pnr = draft.pnr_code.trim().toUpperCase();
  if (product === "flight" && pnr && !/^[A-Z0-9]{5,10}$/.test(pnr)) errors.pnr_code = "A PNR is 5 to 10 letters and digits.";
  const passengers = draft.passengers.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const typed = /^(.*?),\s*(adult|child|infant)$/i.exec(line);
    return { name: (typed ? typed[1] : line).trim(), type: (typed ? typed[2].toLowerCase() : "adult") as "adult" | "child" | "infant" };
  });
  if (product === "flight" && (passengers.length > 20 || passengers.some(person => !person.name || person.name.length > 80))) {
    errors.passengers = "Up to 20 names, one per line.";
  }
  const email = draft.customer_email.trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.customer_email = "Enter a valid email address.";
  const until = new Date(draft.valid_until);
  if (!draft.valid_until || Number.isNaN(until.getTime())) errors.valid_until = "Choose a date and time.";

  let markup: Partial<Pick<ManualQuotationCreate, "markup_minor" | "markup_percent">> = {};
  if (draft.markup) {
    const value = draft.markup.value.trim();
    if (draft.markup.mode === "amount") {
      const minor = value ? rsToMinor(value) : 0;
      if (minor === null || minor > 100_000_000) errors.markup = "Enter the markup in Rs, up to 1,000,000.";
      else markup = { markup_minor: minor };
    } else {
      const percent = Number(value || 0);
      if (!(percent >= 0 && percent <= 100)) errors.markup = "Enter a percentage from 0 to 100.";
      else markup = { markup_percent: percent };
    }
  }
  if (Object.keys(errors).length) return { errors };
  return {
    body: {
      product, ...(product === "flight" ? { trip_type: draft.trip_type, refund_note: optional(draft.refund_note), pnr: pnr || undefined, passengers } : { umrah }),
      customer_name: optional(draft.customer_name), customer_phone: optional(draft.customer_phone), customer_email: email || undefined,
      show_contact: draft.show_contact, show_per_person: draft.show_per_person, show_validity: draft.show_validity, flights, prices, extra_lines, discount_minor: discount ?? 0, tax_minor: tax ?? 0, notes: optional(draft.notes),
      valid_until: until.toISOString(), ...markup,
    },
  };
}
