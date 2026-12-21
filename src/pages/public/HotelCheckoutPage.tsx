import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CountryCodePicker } from "@/components/ui/country-code-picker";
import { mobileInput, mobileProblem, validEmail } from "@/lib/contact-validation";
import { SEO } from "@/components/SEO";
import { cancellationText } from "@/lib/admin-search/hotels";
import { saveGatewayBooking } from "@/lib/booking-store";
import { submitHostedPayment } from "@/lib/payment-api";
import {
  bookPublicHotel, checkPublicHotelPrice, getCardFee, hotelRupees, PublicBookingError, startPayFastCheckout,
  type CardFee, type PublicHotelQuote,
} from "@/lib/public-booking";

const NAME = /^[A-Za-z][A-Za-z .'-]{0,49}$/;
const day = (iso: string) => format(parseISO(iso), "EEE, d MMM yyyy");
const nameProblem = (value: string) => (!value.trim() ? "Required." : NAME.test(value.trim()) ? "" : "Use letters, spaces, . ' - only.");
const failure = (error: unknown, fallback: string) => (error instanceof PublicBookingError ? error.message : fallback);

type Guest = { firstName: string; lastName: string };
interface Done { reference: string; token: string; payOnline: boolean; payError?: string }

/** Website hotel checkout (gateway#97): the hotel's own price check, one name per guest, the contact, then card payment
 *  through PayFast (the stay is booked at the hotel only after the payment is verified) or, with online payment off, a
 *  request Travelian's team confirms. */
export default function HotelCheckoutPage() {
  const [params] = useSearchParams();
  const searchId = params.get("search") || "";
  const rateId = params.get("rate") || "";
  const hotelId = params.get("hotel") || "";
  const [quote, setQuote] = useState<PublicHotelQuote | null>(null);
  const [error, setError] = useState("");
  const [check, setCheck] = useState(0);
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    if (!searchId || !rateId) { setError("Choose a room from a hotel search first."); return; }
    const controller = new AbortController();
    setError("");
    setQuote(null);
    checkPublicHotelPrice(searchId, rateId, controller.signal)
      .then(result => { if (!controller.signal.aborted) setQuote(result); })
      .catch(problem => { if (!controller.signal.aborted) setError(failure(problem, "The room's price couldn't be checked. Please try again.")); });
    return () => controller.abort();
  }, [searchId, rateId, check]);

  const back = hotelId ? `/hotel/${encodeURIComponent(hotelId)}?search=${encodeURIComponent(searchId)}` : "/hotels-search";
  return (
    <div className="travelian-container max-w-3xl py-6 md:py-8">
      <SEO title="Hotel checkout | Travelian" description="Complete your hotel booking with Travelian." noIndex />
      {done ? <Confirmation done={done} onPay={setDone} /> : (
        <>
          <h1 className="text-2xl font-bold text-foreground">Complete your hotel booking</h1>
          {error ? (
            <Card className="mt-4 rounded-xl border-border/70 shadow-card">
              <CardContent className="space-y-4 p-5">
                <p role="alert" className="text-sm text-destructive">{error}</p>
                <div className="flex flex-wrap gap-2">
                  {searchId && rateId && <Button variant="outline" onClick={() => setCheck(value => value + 1)}>Try again</Button>}
                  <Button asChild><Link to={back}>Choose another room</Link></Button>
                </div>
              </CardContent>
            </Card>
          ) : !quote ? (
            <div role="status" aria-label="Checking the price with the hotel" className="mt-4 space-y-3">
              <span className="sr-only">Checking the price with the hotel</span>
              <div className="h-32 animate-pulse rounded-xl bg-muted" />
              <div className="h-48 animate-pulse rounded-xl bg-muted" />
            </div>
          ) : (
            <CheckoutForm quote={quote} back={back} onDone={setDone} onRecheck={() => setCheck(value => value + 1)} />
          )}
        </>
      )}
    </div>
  );
}

function CheckoutForm({ quote, back, onDone, onRecheck }: { quote: PublicHotelQuote; back: string; onDone: (done: Done) => void; onRecheck: () => void }) {
  const [rooms, setRooms] = useState<Guest[][]>(() =>
    quote.rooms.map(room => Array.from({ length: room.adults + (room.children_ages?.length ?? 0) }, () => ({ firstName: "", lastName: "" }))));
  const [phoneCode, setPhoneCode] = useState("+92");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; priceChanged: boolean } | null>(null);
  const [fee, setFee] = useState<CardFee | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (!quote.pay_online) return;
    const controller = new AbortController();
    getCardFee(quote.total.amount_minor, "hotel", controller.signal).then(setFee).catch(() => setFee(null));
    return () => controller.abort();
  }, [quote]);

  const lead = rooms[0]?.[0] ?? { firstName: "", lastName: "" };
  const phoneDigits = phone.replace(/\D/g, "").replace(/^0+/, "");
  const phoneProblem = mobileProblem(phoneDigits, phoneCode, { min: 6, max: 15, message: "Enter your mobile number, 6 to 15 digits." });
  const emailProblem = validEmail(email.trim()) ? "" : "Enter a valid email address. Your voucher is sent here.";
  const valid = rooms.every(room => room.every(guest => !nameProblem(guest.firstName) && !nameProblem(guest.lastName))) && !phoneProblem && !emailProblem;
  const setGuest = (room: number, index: number, change: Partial<Guest>) =>
    setRooms(current => current.map((guests, r) => (r !== room ? guests : guests.map((guest, i) => (i === index ? { ...guest, ...change } : guest)))));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!valid || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await bookPublicHotel({
        quote_id: quote.quote_id, confirmed_total: quote.total,
        contact: { first_name: lead.firstName.trim(), last_name: lead.lastName.trim(), phone_code: phoneCode.replace(/\D/g, ""), phone: phoneDigits, email: email.trim() },
        rooms: rooms.map(guests => ({ guests: guests.map(guest => ({ first_name: guest.firstName.trim(), last_name: guest.lastName.trim() })) })),
      });
      const booking = result.booking;
      const total = booking.total.amount_minor / 100;
      saveGatewayBooking({
        type: "hotel", status: booking.can_pay ? "pending_payment" : "requested", holdExpiresAt: booking.hold_expires_at,
        hotel: { name: quote.hotel_name, city: quote.city ?? undefined, checkIn: quote.check_in, checkOut: quote.check_out, nights: quote.nights, room: quote.room_type, board: quote.board },
        travelers: rooms.flat().map(guest => ({ title: "", firstName: guest.firstName.trim(), lastName: guest.lastName.trim(), docType: "passport", docNumber: "" })),
        contact: { email: email.trim(), phone: `${phoneCode}${phoneDigits}` },
        addons: [], paymentMethod: booking.can_pay ? "card" : "request", paymentStatus: "unpaid", ticketStatus: "not_issued",
        pricing: { base: total, addons: 0, taxes: 0, total, currency: booking.total.currency },
        gateway: { reference: result.reference, token: result.access_token, live: booking.live },
      }, result.reference);
      if (!booking.can_pay) { onDone({ reference: result.reference, token: result.access_token, payOnline: false }); return; }
      try {
        const checkout = await startPayFastCheckout(result.reference, result.access_token);
        submitHostedPayment({ method: "POST", action: checkout.action, fields: checkout.fields });
      } catch (problem) {
        onDone({ reference: result.reference, token: result.access_token, payOnline: true, payError: failure(problem, "The card payment couldn't be started.") });
      }
    } catch (problem) {
      const code = problem instanceof PublicBookingError ? problem.code : undefined;
      setError({ message: failure(problem, "The booking couldn't be sent. Please try again."), priceChanged: code === "price_changed" || code === "quote_expired" });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const fieldError = (message: string) => (tried && message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null);
  return (
    <form onSubmit={submit} noValidate className="mt-4 space-y-4">
      <Card className="rounded-xl border-border/70 shadow-card">
        <CardContent className="space-y-3 p-5">
          <h2 className="break-words text-lg font-bold text-foreground">{quote.hotel_name}</h2>
          {quote.price_changed && <p role="status" className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">The hotel's price changed since your search. Check the new total below.</p>}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Room</dt><dd className="break-words font-medium">{quote.room_type}</dd>
            <dt className="text-muted-foreground">Meals</dt><dd className="break-words">{quote.board}</dd>
            <dt className="text-muted-foreground">Stay</dt><dd>{day(quote.check_in)} – {day(quote.check_out)} ({quote.nights} night{quote.nights === 1 ? "" : "s"})</dd>
            <dt className="text-muted-foreground">Cancellation</dt><dd className={quote.cancellation === "free_until" ? "text-success" : undefined}>{cancellationText(quote as Parameters<typeof cancellationText>[0])}</dd>
            <dt className="text-muted-foreground">Total</dt><dd className="text-base font-bold">{hotelRupees(quote.total)}</dd>
            {fee && <><dt className="text-muted-foreground">Card fee ({fee.percent}%)</dt><dd>{hotelRupees(fee.fee)}, you pay {hotelRupees(fee.total)}</dd></>}
          </dl>
          {quote.rate_comments && (
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">Hotel remarks</h3>
              <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{quote.rate_comments}</p>
            </div>
          )}
          <Link to={back} className="inline-block text-sm font-medium text-primary hover:underline">Change room</Link>
        </CardContent>
      </Card>

      {rooms.map((guests, room) => (
        <Card key={room} className="rounded-xl border-border/70 shadow-card">
          <CardContent className="p-5">
            <fieldset className="space-y-3">
              <legend className="font-semibold text-foreground">Room {room + 1} guests</legend>
              <p className="text-xs text-muted-foreground">Names as on the guests' ID or passport.</p>
              {guests.map((guest, index) => {
                const adults = quote.rooms[room].adults;
                const label = index >= adults ? `Child ${index - adults + 1} (age ${quote.rooms[room].children_ages?.[index - adults]})` : `Adult ${index + 1}`;
                const id = `hotel-guest-${room}-${index}`;
                return (
                  <div key={id} className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label htmlFor={`${id}-first`}>{label} first name *</Label>
                      <Input id={`${id}-first`} className="mt-1.5 h-11" maxLength={50} autoComplete={room === 0 && index === 0 ? "given-name" : "off"} value={guest.firstName} disabled={busy}
                        aria-invalid={tried && !!nameProblem(guest.firstName)} onChange={event => setGuest(room, index, { firstName: event.target.value })} />
                      {fieldError(nameProblem(guest.firstName))}
                    </div>
                    <div>
                      <Label htmlFor={`${id}-last`}>{label} last name *</Label>
                      <Input id={`${id}-last`} className="mt-1.5 h-11" maxLength={50} autoComplete={room === 0 && index === 0 ? "family-name" : "off"} value={guest.lastName} disabled={busy}
                        aria-invalid={tried && !!nameProblem(guest.lastName)} onChange={event => setGuest(room, index, { lastName: event.target.value })} />
                      {fieldError(nameProblem(guest.lastName))}
                    </div>
                  </div>
                );
              })}
            </fieldset>
          </CardContent>
        </Card>
      ))}

      <Card className="rounded-xl border-border/70 shadow-card">
        <CardContent className="p-5">
          <fieldset className="space-y-3">
            <legend className="font-semibold text-foreground">Contact details</legend>
            <p className="text-xs text-muted-foreground">The booking is made in the name of the first guest. We send the confirmation and voucher here.</p>
            <div>
              <Label htmlFor="hotel-contact-phone">Mobile number *</Label>
              <div className="mt-1.5 flex gap-2">
                <CountryCodePicker value={phoneCode} onChange={setPhoneCode} />
                <Input id="hotel-contact-phone" inputMode="numeric" autoComplete="tel-national" placeholder="3001234567" className="h-11 flex-1" maxLength={16} value={phone} disabled={busy}
                  aria-invalid={tried && !!phoneProblem} onChange={event => setPhone(mobileInput(event.target.value, phoneCode))} />
              </div>
              {fieldError(phoneProblem)}
            </div>
            <div>
              <Label htmlFor="hotel-contact-email">Email *</Label>
              <Input id="hotel-contact-email" type="email" autoComplete="email" className="mt-1.5 h-11" maxLength={254} value={email} disabled={busy}
                aria-invalid={tried && !!emailProblem} onChange={event => setEmail(event.target.value)} />
              {fieldError(emailProblem)}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      {tried && !valid && <p role="alert" className="text-sm text-destructive">Check the highlighted fields.</p>}
      {error && (
        <div role="alert" className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <p>{error.message}</p>
          {error.priceChanged && <Button type="button" variant="outline" size="sm" onClick={onRecheck}>Check the price again</Button>}
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          {quote.pay_online ? "Secure card payment through PayFast. The room is booked once your payment is confirmed." : "Nothing is charged now. Travelian's team confirms the room and payment with you."}
        </p>
        <Button type="submit" className="min-h-11 rounded-xl px-6" disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {busy ? "Sending…" : quote.pay_online ? `Pay ${hotelRupees(fee?.total ?? quote.total)}` : "Send booking request"}
        </Button>
      </div>
    </form>
  );
}

function Confirmation({ done, onPay }: { done: Done; onPay: (done: Done) => void }) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      const checkout = await startPayFastCheckout(done.reference, done.token);
      submitHostedPayment({ method: "POST", action: checkout.action, fields: checkout.fields });
    } catch (problem) {
      onPay({ ...done, payError: failure(problem, "The card payment couldn't be started.") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="rounded-xl border-border/70 shadow-card">
      <CardContent className="space-y-3 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-foreground">{done.payOnline ? "Booking saved, payment not started" : "Booking request received"}</h1>
        <p className="text-sm text-muted-foreground">Reference <span className="font-mono font-semibold text-foreground">{done.reference}</span></p>
        {done.payOnline ? (
          <>
            <p role="alert" className="text-sm text-destructive">{done.payError} Nothing has been charged and the room isn't booked yet. Try again within 30 minutes, or contact Travelian.</p>
            <Button className="min-h-11 rounded-xl" disabled={busy} onClick={retry}>{busy ? "Opening payment…" : "Try payment again"}</Button>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing has been charged. Travelian's team will confirm the room and the payment with you.</p>
        )}
        <div><Button asChild variant="outline" className="min-h-11 rounded-xl"><Link to="/my-bookings">Go to My Bookings</Link></Button></div>
      </CardContent>
    </Card>
  );
}
