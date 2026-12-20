import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Loader2 } from "lucide-react";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Button } from "@/components/ui/button";
import { FieldShell, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { GatewayError } from "@/lib/gateway/client";
import { bookHotel, cancellationText, checkHotelPrice, hotelMoney, type HotelQuoteView } from "@/lib/admin-search/hotels";

const DIALOG = "flex max-h-[85vh] w-[calc(100%-2rem)] max-w-lg flex-col gap-0 overflow-hidden p-0";
const NAME = /^[A-Za-z][A-Za-z .'-]{0,49}$/;

type Guest = { first_name: string; last_name: string };
type Contact = { first_name: string; last_name: string; phone_code: string; phone: string; email: string };

const day = (iso: string) => format(parseISO(iso), "EEE d MMM yyyy");
const message = (error: unknown, fallback: string) => (error instanceof GatewayError ? error.message : fallback);

/** Search > Hotels > Book (gateway#97): the hotel's own price check, then one name per guest and the customer's contact.
 *  Booked at once at the hotel on Travelian's balance; the customer pays Travelian (Payments tab on the booking). */
export function HotelBookDialog({ searchId, rateId, hotelName, expired = false, onBookingHold, onClose }: {
  searchId: string; rateId: string; hotelName: string; onClose: () => void;
  /** issue 394: the search's validity has ended; no new booking is sent from it. */
  expired?: boolean;
  /** issue 394: true while a booking is being sent or its outcome is unknown: no expiry popup over it. */
  onBookingHold?: (hold: boolean) => void;
}) {
  const quote = useQuery({
    queryKey: ["admin-hotel-price-check", searchId, rateId],
    queryFn: ({ signal }) => checkHotelPrice(searchId, rateId, { signal }),
    retry: false,
    staleTime: Infinity,
  });
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className={DIALOG}>
        <DialogHeader className="shrink-0 border-b px-6 py-4 pr-14 text-left">
          <DialogTitle>Book hotel</DialogTitle>
          <DialogDescription className="truncate" title={hotelName}>{hotelName}</DialogDescription>
        </DialogHeader>
        {quote.isPending ? (
          <div className="space-y-3 p-6" aria-busy="true" aria-label="Checking the price with the hotel">
            <Skeleton className="h-5 w-2/3" /><Skeleton className="h-16 w-full" /><Skeleton className="h-10 w-full" />
          </div>
        ) : quote.isError ? (
          <>
            <div className="p-6"><Notice tone="critical">{message(quote.error, "The hotel's price couldn't be checked. Search again.")}</Notice></div>
            <DialogFooter className="shrink-0 border-t px-6 py-4"><Button size="control" variant="outline" onClick={onClose}>Close</Button></DialogFooter>
          </>
        ) : (
          <BookForm quote={quote.data} expired={expired} onBookingHold={onBookingHold} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function BookForm({ quote, expired, onBookingHold, onClose }: {
  quote: HotelQuoteView; expired: boolean; onBookingHold?: (hold: boolean) => void; onClose: () => void;
}) {
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<Guest[][]>(() =>
    quote.rooms.map(room => Array.from({ length: room.adults + (room.children_ages?.length ?? 0) }, () => ({ first_name: "", last_name: "" }))));
  const [contact, setContact] = useState<Contact>({ first_name: "", last_name: "", phone_code: "92", phone: "", email: "" });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const active = useRef(true);
  useEffect(() => () => { active.current = false; }, []);

  const guestProblem = (value: string) => (!value.trim() ? "Required." : NAME.test(value.trim()) ? "" : "Letters, spaces, . ' - only.");
  const contactProblem: Record<keyof Contact, string> = {
    first_name: guestProblem(contact.first_name), last_name: guestProblem(contact.last_name),
    phone_code: /^\d{1,4}$/.test(contact.phone_code) ? "" : "1 to 4 digits.",
    phone: /^\d{6,15}$/.test(contact.phone) ? "" : "6 to 15 digits, no spaces.",
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim()) ? "" : "Enter a valid email.",
  };
  const valid = rooms.every(room => room.every(g => !guestProblem(g.first_name) && !guestProblem(g.last_name)))
    && Object.values(contactProblem).every(problem => !problem);
  const setGuest = (room: number, index: number, change: Partial<Guest>) =>
    setRooms(current => current.map((guests, r) => (r !== room ? guests : guests.map((g, i) => (i === index ? { ...g, ...change } : g)))));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!valid || sending.current || expired) return;
    sending.current = true;
    setBusy(true);
    setError("");
    onBookingHold?.(true);
    try {
      const result = await bookHotel({
        quote_id: quote.quote_id, confirmed_total: quote.total,
        contact: { ...contact, email: contact.email.trim(), first_name: contact.first_name.trim(), last_name: contact.last_name.trim() },
        rooms: rooms.map(guests => ({ guests: guests.map(g => ({ first_name: g.first_name.trim(), last_name: g.last_name.trim() })) })),
      });
      if (!active.current) return;
      if (result.status === "failed") { setError(result.message); onBookingHold?.(false); return; }
      navigate(`/admin/bookings/${encodeURIComponent(result.reference)}`);
    } catch (failure) {
      if (active.current) setError(message(failure, "The booking couldn't be sent. Check the booking list before trying again."));
    } finally {
      sending.current = false;
      if (active.current) setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
        {quote.price_changed && <Notice tone="action">The hotel's price changed since the search. Check the new total before booking.</Notice>}
        {!quote.booking_enabled && <Notice tone="action">Hotel booking is switched off on this server. Nothing can be booked.</Notice>}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-body">
          <dt className="text-muted-foreground">Room</dt><dd className="min-w-0 truncate font-medium" title={quote.room_type}>{quote.room_type}</dd>
          <dt className="text-muted-foreground">Board</dt><dd className="min-w-0 truncate">{quote.board}</dd>
          <dt className="text-muted-foreground">Stay</dt><dd>{day(quote.check_in)} – {day(quote.check_out)} ({quote.nights} night{quote.nights === 1 ? "" : "s"})</dd>
          <dt className="text-muted-foreground">Cancellation</dt>
          <dd className={quote.cancellation === "free_until" ? "text-status-fine-text" : undefined}>{cancellationText(quote as Parameters<typeof cancellationText>[0])}</dd>
          <dt className="text-muted-foreground">Total</dt><dd className="font-semibold tabular-nums">{hotelMoney(quote.total)}</dd>
          {quote.supplier_cost && <><dt className="text-muted-foreground">Supplier cost</dt><dd className="tabular-nums">{hotelMoney(quote.supplier_cost)}</dd></>}
        </dl>
        {quote.rate_comments && (
          <div className="space-y-1">
            <h3 className="text-body font-semibold">Hotel remarks</h3>
            <p className="whitespace-pre-line break-words text-body text-muted-foreground">{quote.rate_comments}</p>
          </div>
        )}
        {rooms.map((guests, room) => (
          <fieldset key={room} className="space-y-2">
            <legend className="text-body font-semibold">Room {room + 1} guests</legend>
            {guests.map((guest, index) => {
              const adults = quote.rooms[room].adults;
              const child = index >= adults;
              const label = child ? `Child ${index - adults + 1} (age ${quote.rooms[room].children_ages?.[index - adults]})` : `Adult ${index + 1}`;
              const id = `hotel-guest-${room}-${index}`;
              return (
                <div key={id} className="grid gap-2 sm:grid-cols-2">
                  <FieldShell id={`${id}-first`} label={`${label} first name`} error={tried ? guestProblem(guest.first_name) || undefined : undefined}>
                    <Input id={`${id}-first`} autoComplete="off" maxLength={50} value={guest.first_name} disabled={busy}
                      onChange={event => setGuest(room, index, { first_name: event.target.value })} />
                  </FieldShell>
                  <FieldShell id={`${id}-last`} label={`${label} last name`} error={tried ? guestProblem(guest.last_name) || undefined : undefined}>
                    <Input id={`${id}-last`} autoComplete="off" maxLength={50} value={guest.last_name} disabled={busy}
                      onChange={event => setGuest(room, index, { last_name: event.target.value })} />
                  </FieldShell>
                </div>
              );
            })}
          </fieldset>
        ))}
        <fieldset className="space-y-2">
          <legend className="text-body font-semibold">Customer contact</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["first_name", "last_name"] as const).map(key => (
              <FieldShell key={key} id={`hotel-contact-${key}`} label={key === "first_name" ? "First name" : "Last name"}
                error={tried ? contactProblem[key] || undefined : undefined}>
                <Input id={`hotel-contact-${key}`} maxLength={50} value={contact[key]} disabled={busy}
                  autoComplete={key === "first_name" ? "given-name" : "family-name"} onChange={event => setContact({ ...contact, [key]: event.target.value })} />
              </FieldShell>
            ))}
          </div>
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
            <FieldShell id="hotel-contact-code" label="Code" error={tried ? contactProblem.phone_code || undefined : undefined}>
              <Input id="hotel-contact-code" inputMode="numeric" maxLength={4} value={contact.phone_code} disabled={busy}
                onChange={event => setContact({ ...contact, phone_code: event.target.value.replace(/\D/g, "") })} />
            </FieldShell>
            <FieldShell id="hotel-contact-phone" label="Mobile number" error={tried ? contactProblem.phone || undefined : undefined}>
              <Input id="hotel-contact-phone" inputMode="tel" autoComplete="tel-national" maxLength={15} value={contact.phone} disabled={busy}
                onChange={event => setContact({ ...contact, phone: event.target.value.replace(/\D/g, "") })} />
            </FieldShell>
          </div>
          <FieldShell id="hotel-contact-email" label="Email" error={tried ? contactProblem.email || undefined : undefined}>
            <Input id="hotel-contact-email" type="email" autoComplete="email" maxLength={254} value={contact.email} disabled={busy}
              onChange={event => setContact({ ...contact, email: event.target.value })} />
          </FieldShell>
        </fieldset>
        {error && <Notice tone="critical">{error}</Notice>}
      </div>
      <DialogFooter className="shrink-0 gap-2 border-t px-6 py-4">
        <Button size="control" type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button size="control" type="submit" disabled={busy || expired || !quote.booking_enabled}>
          {busy && <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />}
          {busy ? "Booking…" : `Book for ${hotelMoney(quote.total)}`}
        </Button>
      </DialogFooter>
    </form>
  );
}
