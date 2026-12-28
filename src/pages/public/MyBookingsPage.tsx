import { PaymentSlipUpload } from "@/components/public/PaymentSlipUpload";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Plane, Download, X, Search, Calendar, MapPin, Upload, Hotel, BedDouble, Clock, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { listBookings, cancelBooking, deleteBooking, updateBooking, type BookingRecord } from "@/lib/booking-store";
import { confirmPayFastReturn, downloadPublicHotelVoucher, getPublicBooking, isPayFastReturn, PublicBookingError, type PublicBooking } from "@/lib/public-booking";
import { downloadETicket } from "@/lib/eticket-pdf-lazy";
import { toast } from "@/hooks/use-toast";
import { SEO } from "@/components/SEO";
import { CopyPnr } from "@/components/CopyPnr";
import { useSiteSwitches } from "@/lib/site-switches";
import { BOOKING_GROUPS, bookingGroup } from "@/lib/my-booking-groups";

// #463: tints light enough that the text on them keeps 4.5:1.
function statusClass(status: BookingRecord["status"]) {
  if (status === "confirmed" || status === "ticket_issued" || status === "payment_received") return "border-success/40 bg-success/5 text-success hover:bg-success/5";
  if (status === "held" || status === "pending_payment" || status === "requested") return "border-transparent bg-warning/10 text-warning-foreground hover:bg-warning/10";
  return "border-destructive/40 bg-card text-destructive hover:bg-card";
}

const STATUS_LABEL: Record<BookingRecord["status"], string> = {
  requested: "Request received", held: "On hold", pending_payment: "Pending payment", payment_received: "Payment received",
  confirmed: "Confirmed", ticket_issued: "Ticket issued", cancelled: "Cancelled", expired: "Expired",
};

/** "21 Dec 2026". A date-only value is that day in every time zone; anything unreadable is shown as stored. */
function formatDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", ...(/^\d{4}-\d{2}-\d{2}$/.test(value) ? { timeZone: "UTC" } : {}) });
}

/** "PKR 25,303"; decimals only when there are some. */
function formatPrice(currency: string, amount: number) {
  const decimals = Number.isInteger(amount) ? 0 : 2;
  return `${currency} ${amount.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

/** What to do with a held booking and how long is left (the gateway's hold time; the wording is Find my booking's). */
function HoldNote({ until, seats }: { until: string; seats: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const ends = new Date(until);
  const minutes = Math.ceil((ends.getTime() - now) / 60_000);
  if (Number.isNaN(minutes)) return null;
  return (
    <div className="mt-3 flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning-foreground">
      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {minutes <= 0 ? <p className="font-semibold">The hold has ended. Please search again to book.</p> : (
        <div>
          <p className="font-semibold">{Math.floor(minutes / 60)}h {String(minutes % 60).padStart(2, "0")}m left to pay (hold ends {formatDay(until)}, {ends.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })})</p>
          {seats && <p>Your seats are held. Pay before the hold time ends, or the booking expires and you'll need to search again.</p>}
        </div>
      )}
    </div>
  );
}

// Gateway booking state → this page's statuses.
function fromGateway(view: PublicBooking, booking: BookingRecord): Partial<BookingRecord> {
  // A paid flight that isn't ticketed yet is "payment received", never "confirmed" (D48): "processing" means the gateway
  // is issuing it, "confirmed" that Travelian's team issues it.
  const paidFlight = booking.type === "flight" && view.payment_status === "paid"
    && (view.status === "processing" || view.status === "confirmed" || view.status === "paid_not_ticketed");
  const status: BookingRecord["status"] = view.status === "requested" ? "requested"
    : view.status === "issued" ? "ticket_issued"
    : paidFlight ? "payment_received"
    : view.status === "confirmed" ? "confirmed"
    : view.status === "expired" ? "expired"
    : view.status === "released" ? "cancelled"
    : view.payment_status === "paid" ? "payment_received" : "held";
  return {
    status,
    paymentStatus: view.payment_status === "paid" ? "paid" : "unpaid",
    ticketStatus: view.status === "issued" ? "issued" : "not_issued",
    // "Issuance pending" only while the hold is valid; once it is lost the team contacts the customer.
    issuance: booking.paymentTest ? undefined : paidFlight ? (view.status === "processing" ? "in_progress" : view.status === "paid_not_ticketed" ? "contact" : "pending")
      // A paid hotel booking (gateway#97) is being confirmed at the hotel, or (couldn't be booked) the team contacts the guest.
      : booking.type === "hotel" && view.payment_status === "paid" && view.status !== "issued"
        ? (view.status === "paid_not_ticketed" ? "contact" : "in_progress") : undefined,
    // The airline's own PNR, only once the gateway has the issued ticket (never made up on this page).
    pnr: view.status === "issued" && view.final_pnr ? view.final_pnr : booking.pnr,
    holdExpiresAt: view.hold_expires_at,
  };
}

const HOTEL_NOTE = {
  in_progress: "Payment received. The hotel is confirming your booking: your voucher will be ready here shortly.",
  pending: "Payment received. Travelian's team is confirming your booking with the hotel.",
  contact: "Payment received. Our team will contact you shortly about your booking.",
} as const;

/** Hotels say "Confirmed" where flights say "Ticket issued". */
const labelFor = (booking: BookingRecord) => STATUS_LABEL[booking.type === "hotel" && booking.status === "ticket_issued" ? "confirmed" : booking.status];

const ISSUANCE_NOTE = {
  in_progress: "Payment received. Issuance in progress: we'll notify you when your ticket is ready.",
  pending: "Payment received. Issuance pending: Travelian's team will issue your ticket and notify you.",
  contact: "Payment received. Our team will contact you shortly about your booking.",
} as const;

/** After PayFast: let the gateway verify what PayFast sent back, then refresh every gateway booking's status. */
async function syncGatewayBookings() {
  const params = new URLSearchParams(window.location.search);
  if (isPayFastReturn(params)) {
    try {
      const { result } = await confirmPayFastReturn(Object.fromEntries(params.entries()));
      if (result === "paid" || result === "already_paid") toast({ title: "Payment received", description: "Thank you. Travelian will issue your tickets next." });
      else if (result === "failed" || result === "already_failed") toast({ title: "Payment not completed", description: "No payment was taken. You can try again before the hold time ends.", variant: "destructive" });
      else toast({ title: "Payment being checked", description: "We couldn't confirm the payment yet. Travelian will check it and update your booking." });
    } catch {
      toast({ title: "Payment being checked", description: "We couldn't confirm the payment yet. Travelian will check it and update your booking." });
    }
    window.history.replaceState(null, "", window.location.pathname);
  }
  let issuing = false;
  for (const booking of listBookings().filter((item) => item.gateway)) {
    try {
      const view = await getPublicBooking(booking.gateway!.reference, booking.gateway!.token);
      const changes = fromGateway(view, booking);
      updateBooking(booking.id, changes);
      issuing ||= changes.issuance === "in_progress";
    } catch {
      // keep the last known status
    }
  }
  return issuing;
}

export default function MyBookingsPage() {
  const [slipFor, setSlipFor] = useState<string | null>(null);
  const { umrah } = useSiteSwitches(); // D39: Umrah wording only when Umrah is switched on
  const [bookings, setBookings] = useState<BookingRecord[]>([]);

  const refresh = () => setBookings(listBookings());

  useEffect(() => {
    refresh();
    // While the gateway is issuing a paid flight, check again a few times so the ticket shows without a reload.
    let checks = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => void syncGatewayBookings().then((issuing) => {
      refresh();
      if (issuing && checks++ < 6) timer = setTimeout(sync, 10000);
    });
    sync();
    const handler = () => refresh();
    window.addEventListener("travelian:bookings:updated", handler);
    return () => { window.removeEventListener("travelian:bookings:updated", handler); if (timer) clearTimeout(timer); };
  }, []);

  // #463: the chosen filter is kept in the address; without one, the first group that has a booking.
  const [params, setParams] = useSearchParams();
  const grouped = bookings.map(booking => ({ booking, group: bookingGroup(booking) }));
  const count = (id: string) => grouped.filter(item => item.group === id).length;
  const show = BOOKING_GROUPS.find(group => group.id === params.get("show"))
    ?? BOOKING_GROUPS.find(group => count(group.id) > 0) ?? BOOKING_GROUPS[0];
  const shown = grouped.filter(item => item.group === show.id).map(item => item.booking);

  const handleCancel = (id: string) => {
    cancelBooking(id);
    toast({ title: "Booking cancelled", description: "Refund (if applicable) will be processed within 5-7 business days." });
  };

  const handleDelete = (id: string) => {
    deleteBooking(id);
    toast({ title: "Booking removed" });
  };

  return (
    <div className="bg-muted/20 min-h-screen">
      <SEO title="My Bookings - Travelian" description={`View, manage and download your Travelian flight${umrah ? ", hotel and Umrah" : " and hotel"} bookings.`} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-28 md:py-8">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">My Bookings</h1>
            <p className="text-sm text-muted-foreground mt-1">Manage your trips, download e-tickets, and track upcoming travel.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {/* Booked on another device or browser: find it with the reference and email or phone (no login). */}
            <Button asChild variant="outline" className="h-11 rounded-xl gap-2"><Link to="/find-booking">Find a booking</Link></Button>
            <Button asChild variant="outline" className="h-11 rounded-xl gap-2"><Link to="/"><Search className="h-4 w-4" aria-hidden="true" /> New Search</Link></Button>
          </div>
        </div>

        {bookings.length === 0 ? (
          <Card className="shadow-card border-0">
            <CardContent className="py-16 text-center">
              <div className="h-16 w-16 rounded-full bg-muted mx-auto flex items-center justify-center mb-4">
                <Plane className="h-7 w-7 text-muted-foreground" />
              </div>
              <h2 className="text-lg font-semibold mb-1">No bookings yet</h2>
              <p className="text-sm text-muted-foreground mb-5">Your confirmed bookings will appear here.</p>
              <Button asChild className="h-11 gradient-primary text-primary-foreground rounded-xl"><Link to="/">Search Flights</Link></Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            <div role="group" aria-label="Filter bookings" className="grid grid-cols-3 gap-1 rounded-xl border bg-card p-1 sm:w-fit sm:min-w-96">
              {BOOKING_GROUPS.map(group => (
                <Button key={group.id} type="button" variant={group.id === show.id ? "default" : "ghost"} aria-pressed={group.id === show.id}
                  className="h-11 rounded-lg px-2" onClick={() => setParams({ show: group.id }, { replace: true })}>
                  {group.label} <span className="tabular-nums">({count(group.id)})</span>
                </Button>
              ))}
            </div>
            {shown.length === 0 && (
              <p role="status" className="rounded-xl bg-card px-4 py-8 text-center text-sm text-muted-foreground shadow-card">No {show.label.toLowerCase()} bookings.</p>
            )}
            {shown.map(b => (
              <Card key={b.id} className="shadow-card border-0 overflow-hidden">
                <CardContent className="p-5">
                  <div className="flex items-start gap-3">
                    <div className="h-12 w-12 shrink-0 rounded-xl gradient-primary flex items-center justify-center">
                      {b.type === "hotel" ? <Hotel className="h-5 w-5 text-primary-foreground" aria-hidden="true" /> : <Plane className="h-5 w-5 text-primary-foreground" aria-hidden="true" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                        <h3 className="min-w-0 break-words font-semibold text-foreground">
                          {b.paymentTest ? "PayFast test payment (Rs 10)" : b.flight ? `${b.flight.from} → ${b.flight.to}` : b.hotel ? b.hotel.name : b.type.toUpperCase()}
                        </h3>
                        {/* B19: a booking saved only in this browser was never booked with an airline: it is a request,
                            whatever an older version of this page stored for it. */}
                        <Badge className={b.gateway ? statusClass(b.status) : statusClass("requested")}>
                          {b.gateway ? labelFor(b) : "Request (not ticketed)"}
                        </Badge>
                      </div>
                      <p className="break-words text-xs text-muted-foreground mt-0.5 font-mono">
                        {b.gateway && b.pnr ? <>PNR: {b.pnr} <CopyPnr pnr={b.pnr} className="h-5 w-5" /> · </> : null}{b.id}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="whitespace-nowrap text-base font-bold text-primary sm:text-lg">{formatPrice(b.pricing.currency, b.pricing.total)}</p>
                      <p className="text-xs text-muted-foreground">{formatDay(b.createdAt)}</p>
                    </div>
                  </div>
                  {b.gateway && b.status === "payment_received" && b.issuance && (
                    <p role="status" className="text-xs text-muted-foreground mt-2">{(b.type === "hotel" ? HOTEL_NOTE : ISSUANCE_NOTE)[b.issuance]}</p>
                  )}
                  {b.gateway?.live && (b.status === "held" || b.status === "pending_payment") && b.holdExpiresAt && (
                    <HoldNote until={b.holdExpiresAt} seats={b.type === "flight"} />
                  )}

                  {b.flight && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4 pt-4 border-t text-sm">
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">Flight</p>
                        <p className="font-medium truncate" title={b.flight.airline}>{b.flight.airline}</p>
                        <p className="font-medium truncate" title={b.flight.flightNumber}>{b.flight.flightNumber}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" /> Date</p>
                        <p className="font-medium">{formatDay(b.flight.date)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><MapPin className="h-3 w-3" /> Route</p>
                        <p className="font-medium">{b.flight.fromCode} → {b.flight.toCode}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">Passenger</p>
                        <p className="font-medium truncate" title={`${b.travelers[0]?.firstName ?? ""} ${b.travelers[0]?.lastName ?? ""}`.trim()}>{b.travelers[0]?.firstName} {b.travelers[0]?.lastName}{b.seat ? ` · ${b.seat}` : ""}</p>
                      </div>
                    </div>
                  )}

                  {b.hotel && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4 pt-4 border-t text-sm">
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" aria-hidden="true" /> Check-in</p>
                        <p className="font-medium">{formatDay(b.hotel.checkIn)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Calendar className="h-3 w-3" aria-hidden="true" /> Check-out</p>
                        <p className="font-medium">{formatDay(b.hotel.checkOut)} ({b.hotel.nights} night{b.hotel.nights === 1 ? "" : "s"})</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><BedDouble className="h-3 w-3" aria-hidden="true" /> Room</p>
                        <p className="font-medium truncate" title={`${b.hotel.room} · ${b.hotel.board}`}>{b.hotel.room} · {b.hotel.board}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><MapPin className="h-3 w-3" aria-hidden="true" /> Guest</p>
                        <p className="font-medium truncate">{b.travelers[0]?.firstName} {b.travelers[0]?.lastName}</p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 mt-4">
                    {b.gateway && b.type === "hotel" ? (b.status === "ticket_issued" ? (
                      <Button size="sm" variant="outline" className="h-11 rounded-lg gap-1.5" onClick={() => {
                        downloadPublicHotelVoucher(b.gateway!.reference, b.gateway!.token).catch(error => toast({
                          title: "Voucher not downloaded", variant: "destructive",
                          description: error instanceof PublicBookingError ? error.message : "Please try again in a few minutes.",
                        }));
                      }}>
                        <Download className="h-3.5 w-3.5" /> Hotel voucher
                      </Button>
                    ) : null) : b.gateway && b.status === "ticket_issued" ? (
                      <Button size="sm" variant="outline" className="h-11 rounded-lg gap-1.5" onClick={() => downloadETicket({ ...b, ticketStatus: "issued" })}>
                        <Download className="h-3.5 w-3.5" /> E-Ticket
                      </Button>
                    ) : !b.gateway ? (
                      <Button size="sm" variant="outline" className="h-11 rounded-lg gap-1.5" onClick={() => downloadETicket({ ...b, pnr: "", ticketStatus: "not_issued", paymentStatus: "unpaid" })}>
                        <Download className="h-3.5 w-3.5" /> Summary
                      </Button>
                    ) : null}
                    {!b.gateway && (b.status === "confirmed" || b.status === "held" || b.status === "pending_payment") && (
                      <Button size="sm" variant="outline" className="h-11 rounded-lg gap-1.5 text-destructive hover:text-destructive" onClick={() => handleCancel(b.id)}>
                        <X className="h-3.5 w-3.5" /> Cancel
                      </Button>
                    )}
                    {b.gateway?.live && (b.status === "held" || b.status === "pending_payment") && (b.paymentMethod === "bank" || b.paymentMethod === "wallet") && (
                      <Button size="sm" variant="outline" className="h-11 rounded-lg gap-1.5" aria-expanded={slipFor === b.id}
                        onClick={() => setSlipFor(slipFor === b.id ? null : b.id)}>
                        <Upload className="h-3.5 w-3.5" /> Upload payment slip
                      </Button>
                    )}
                    {b.status === "cancelled" && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="outline" className="h-11 rounded-lg gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/5 hover:text-destructive">
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="max-h-[85vh] w-[calc(100%-2rem)] overflow-y-auto rounded-xl">
                          <AlertDialogHeader>
                            <AlertDialogTitle>Remove this booking?</AlertDialogTitle>
                            <AlertDialogDescription className="break-words">
                              {b.flight ? `${b.flight.from} → ${b.flight.to}` : b.hotel ? b.hotel.name : "This booking"} ({b.id}) will be removed from My Bookings on this device. This cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter className="gap-2">
                            <AlertDialogCancel className="h-11">Keep booking</AlertDialogCancel>
                            <AlertDialogAction className="h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => handleDelete(b.id)}>Remove</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                  {slipFor === b.id && b.gateway && (
                    <div className="mt-3">
                      <PaymentSlipUpload reference={b.gateway.reference} access={{ token: b.gateway.token }}
                        details={{ method: b.paymentMethod === "wallet" ? "jazzcash" : "bank_transfer", amountMinor: Math.round(b.pricing.total * 100), via: "my_bookings" }} />
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
