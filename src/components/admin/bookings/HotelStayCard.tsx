import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { checkHotelBooking, downloadHotelVoucher } from "@/lib/admin-bookings/api";
import { cancellationText } from "@/lib/admin-search/hotels";
import { GatewayError } from "@/lib/gateway/client";
import type { BookingDetail } from "@/lib/admin-bookings/types";

type Stay = NonNullable<BookingDetail["hotel_stay"]>;

const STATE: Record<Stay["state"], { label: string; severity: "critical" | "action" | "fine"; note: string }> = {
  confirmed: { label: "Confirmed at the hotel", severity: "fine", note: "The voucher is ready." },
  processing: { label: "Hotel confirming", severity: "action", note: "The hotel is confirming the booking. This can take a few minutes; it updates by itself." },
  failed: { label: "Not booked", severity: "critical", note: "The hotel couldn't confirm this booking. Nothing is booked. If the customer paid, refund or rebook." },
  requested: { label: "Request", severity: "action", note: "A website request: nothing is booked or charged. Confirm the room and payment with the customer, then book it in Search > Hotels." },
  pending_payment: { label: "Awaiting payment", severity: "action", note: "Booked at the hotel once the customer's card payment is verified." },
};

const day = (iso: string) => format(parseISO(iso), "EEE d MMM yyyy");

/** A hotel booking's stay (gateway#97): hotel, dates, room, board, cancellation, guests, its state at the hotel, the voucher. */
export function HotelStayCard({ booking }: { booking: BookingDetail }) {
  const stay = booking.hotel_stay!;
  const state = STATE[stay.state];
  const queryClient = useQueryClient();
  const voucher = useMutation({ mutationFn: () => downloadHotelVoucher(booking.booking_id) });
  const check = useMutation({
    mutationFn: () => checkHotelBooking(booking.booking_id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["admin-bookings"] }),
  });
  const failure = (error: unknown, fallback: string) => (error instanceof GatewayError ? error.message : fallback);
  const rows: [string, React.ReactNode][] = [
    ["Hotel", <span key="h" className="block min-w-0 break-words font-semibold">{stay.hotel_name}{stay.star_rating ? ` · ${stay.star_rating}★` : ""}</span>],
    ["Address", [stay.address, stay.city].filter(Boolean).join(", ") || "—"],
    ["Check-in", day(stay.check_in)],
    ["Check-out", `${day(stay.check_out)} (${stay.nights} night${stay.nights === 1 ? "" : "s"})`],
    ["Room", stay.room_type],
    ["Board", stay.board],
    ["Cancellation", cancellationText(stay)],
    ...(stay.supplier_amount ? [["Supplier price", `${stay.supplier_amount}${stay.exchange_rate ? ` at Rs ${Number(stay.exchange_rate)} per USD` : ""}`] as [string, React.ReactNode]] : []),
  ];
  return (
    <section aria-labelledby="hotel-stay-title" className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card px-card py-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="hotel-stay-title" className="font-display text-section font-semibold text-brand-navy">Hotel stay</h2>
        <StatusBadge severity={state.severity}>{state.label}</StatusBadge>
      </div>
      <p className="text-body text-muted-foreground">{state.note}</p>
      <dl className="grid grid-cols-1 sm:grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)]">
        {rows.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="border-b border-border bg-muted px-2.5 py-2 text-body font-semibold text-foreground">{name}</dt>
            <dd className="min-w-0 break-words border-b border-border px-2.5 py-2 text-body text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-2">
        <h3 className="text-body font-semibold text-foreground">Guests</h3>
        <ul className="grid gap-2 sm:grid-cols-2">
          {stay.rooms.map((room, index) => (
            <li key={index} className="min-w-0 rounded-lg border border-border px-3 py-2 text-body">
              <p className="font-semibold">Room {index + 1}</p>
              {room.guests.map((guest, position) => (
                <p key={position} className="truncate" title={`${guest.first_name} ${guest.last_name}`}>
                  {guest.first_name} {guest.last_name}
                  {position >= room.adults && <span className="text-muted-foreground"> (child, {room.children_ages?.[position - room.adults]})</span>}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {stay.voucher_available && (
          <Button type="button" variant="outline" size="control-sm" className="gap-1.5" disabled={voucher.isPending} onClick={() => voucher.mutate()}>
            <Download className="h-4 w-4" aria-hidden="true" />{voucher.isPending ? "Preparing…" : "Download voucher (PDF)"}
          </Button>
        )}
        {stay.can_check_status && (
          <Button type="button" variant="outline" size="control-sm" className="gap-1.5" disabled={check.isPending} onClick={() => check.mutate()}>
            <RefreshCw className="h-4 w-4 motion-safe:data-[busy=true]:animate-spin" data-busy={check.isPending} aria-hidden="true" />
            {check.isPending ? "Checking…" : "Check status"}
          </Button>
        )}
      </div>
      {voucher.error && <p role="alert" className="text-helper text-status-critical-text">{failure(voucher.error, "The voucher couldn't be downloaded. Try again.")}</p>}
      {check.error && <p role="alert" className="text-helper text-status-critical-text">{failure(check.error, "The hotel couldn't be checked. Try again.")}</p>}
    </section>
  );
}
