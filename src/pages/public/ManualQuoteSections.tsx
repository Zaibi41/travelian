// What a quotation typed by hand adds to the public page: the Umrah package, other priced lines, the price per person and the
// notes. Every amount is the gateway's; only its customer-facing fields are read.

import { Check } from "lucide-react";
import { formatMoney } from "@/lib/admin-bookings/format";
import type { PublicQuotation } from "@/lib/public-quotation";

const CARD = "rounded-xl border border-border bg-card p-4 shadow-card sm:p-5";
const WORDS = "min-w-0 break-words";
const longDay = (value: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(value));
const pakistanTime = (value: string) => `${new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Karachi",
}).format(new Date(value))} PKT`;

/** Package name, departure city, dates, both hotels and what is included. */
export function PackageSections({ quotation }: { quotation: PublicQuotation }) {
  const trip = quotation.package;
  if (!trip) return null;
  const hotels = [["Makkah", trip.makkah, "the Haram"], ["Madinah", trip.madinah, "Masjid an-Nabawi"]] as const;
  const included = (["visa", "transport", "ziyarat", "ticket"] as const).filter(name => trip.inclusions[name]);
  return (
    <>
      {hotels.map(([city, hotel, place]) => (
        <section key={city} aria-label={`${city} hotel`} className={CARD}>
          <h2 className={`${WORDS} font-display text-lg font-bold text-foreground`}>{city}: {hotel.name}</h2>
          {hotel.check_in && hotel.check_out && <p className={`${WORDS} mt-1 text-sm text-muted-foreground`}>Check-in {longDay(hotel.check_in)} · Check-out {longDay(hotel.check_out)}</p>}
          {(hotel.nights != null || hotel.distance_m != null) && <p className={`${WORDS} text-sm text-muted-foreground`}>
            {[hotel.nights != null ? `${hotel.nights} ${hotel.nights === 1 ? "night" : "nights"}` : "",
              hotel.distance_m != null ? `${hotel.distance_m.toLocaleString("en-GB")} m to ${place}` : ""].filter(Boolean).join(" · ")}
          </p>}
          {hotel.meals && <p className={`${WORDS} text-sm text-muted-foreground`}>Meals: {hotel.meals}</p>}
        </section>
      ))}
      <section aria-label="Inclusions" className={CARD}>
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          {included.map(name => <li key={name} className="flex items-center gap-1.5 text-sm font-semibold capitalize text-foreground"><Check aria-hidden="true" className="h-4 w-4 text-success" />{name}</li>)}
        </ul>
        {trip.transport_note && <p className={`${WORDS} mt-2 text-sm text-muted-foreground`}>{trip.transport_note}</p>}
        {quotation.flights.length === 0 && !trip.inclusions.ticket && <p className="mt-2 text-sm text-muted-foreground">Ticket not included</p>}
      </section>
    </>
  );
}

export function packageHeading(quotation: PublicQuotation) {
  const trip = quotation.package;
  if (!trip) return "";
  const { departure_date: leaves, return_date: back, departure_city: city } = trip;
  const dates = leaves && back ? `${longDay(leaves)} to ${longDay(back)}` : leaves ? `Departs ${longDay(leaves)}` : back ? `Returns ${longDay(back)}` : "";
  return [city ? `Departure from ${city}` : "", dates].filter(Boolean).join(" · ");
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
      <dt className={`${WORDS} text-sm text-muted-foreground`}>{label}</dt>
      <dd className={`tabular-nums text-foreground ${strong ? "text-base font-bold" : "text-sm"}`}>{value}</dd>
    </div>
  );
}

/** Visa and service lines, price per person, subtotal and discount, amount received and balance (when the sender shows them). */
export function PriceSections({ quotation }: { quotation: PublicQuotation }) {
  if (!quotation.price_lines) return null;
  const discount = quotation.discount?.amount_minor ? quotation.discount : null;
  return (
    <>
      {(quotation.extra_lines ?? []).map((line, index) => (
        <section key={index} aria-label={line.kind === "visa" ? "Visa" : line.name} className={CARD}>
          <h2 className={`${WORDS} text-base font-bold text-foreground`}>{line.kind === "visa" ? `Visa: ${line.country}, ${line.visa_type}, ${line.entries}` : line.name}</h2>
          {line.kind === "visa" && <p className={`${WORDS} text-sm text-muted-foreground`}>Processing time: {line.processing_time}</p>}
          <p className="text-sm tabular-nums text-muted-foreground">
            {line.kind === "visa" ? `${line.passengers} ${line.passengers === 1 ? "passenger" : "passengers"}` : `Quantity ${line.quantity}`} · {formatMoney(line.amount)}
          </p>
        </section>
      ))}
      {(quotation.show_per_person !== false || discount || quotation.received) && <section aria-label={quotation.show_per_person !== false ? "Price per person" : "Payment"} className={CARD}>
        <h2 className="font-display text-lg font-bold text-foreground">{quotation.show_per_person !== false ? "Price per person" : "Payment"}</h2>
        <dl className="mt-2 flex flex-col gap-1">
          {quotation.show_per_person !== false && quotation.price_lines.map(line => <Row key={line.kind} label={line.count ? `${line.label} × ${line.count}` : line.label} value={formatMoney(line.price)} />)}
          {discount && quotation.subtotal && <><Row label="Subtotal" value={formatMoney(quotation.subtotal)} /><Row label="Discount" value={`-${formatMoney(discount)}`} /></>}
          {quotation.received && quotation.balance && <><Row label="Amount received" value={formatMoney(quotation.received)} /><Row label="Balance due" value={formatMoney(quotation.balance)} strong /></>}
        </dl>
      </section>}
    </>
  );
}

/** The customer's own contact (when printed), the refund note, notes and until when the price holds. */
export function ManualNotes({ quotation }: { quotation: PublicQuotation }) {
  if (!quotation.price_lines) return null;
  const contact = [quotation.customer_phone, quotation.customer_email].filter(Boolean).join(" · ");
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">
      {contact && <p className={WORDS}>{contact}</p>}
      {quotation.refund_note && <p className={WORDS}>{quotation.refund_note}</p>}
      {quotation.notes && <p className={`${WORDS} whitespace-pre-line`}>{quotation.notes}</p>}
      {quotation.show_validity !== false && <p>Valid until {pakistanTime(quotation.valid_until)}</p>}
    </div>
  );
}
