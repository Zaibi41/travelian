import { useIsAgencyPhone } from "@/hooks/use-agency-user";
import { useAirports } from "@/hooks/use-airports";
import { TABLE } from "@/components/ui/classes";
import { formatDay } from "@/lib/admin-search/date-display";
import type { BookingDetail } from "@/lib/admin-bookings/types";
import { baggageText, underBaggageLabel } from "@/lib/baggage";
import { cn } from "@/lib/utils";
import { AirlineLogo } from "@/components/ui/airline-logo";

// Booking detail > Itinerary (mockup booking-detail-itinerary): the flights as the gateway saved
// them when the booking was held. Columns as in the mockup; "Fare" instead of "Cabin" because the
// gateway records the fare name, not the cabin.
type Segment = NonNullable<BookingDetail["itinerary"]>[number];

const COLUMNS = ["Segment", "From", "To", "Departs", "Arrives", "Airline / flight", "Fare", "Baggage"];

/** "2026-11-19T00:25" -> "19 Nov 2026, 00:25" (local time at that airport, as the supplier gives it). */
function localTime(value?: string | null) {
  if (!value || value.length < 16) return "—";
  return `${formatDay(value.slice(0, 10))}, ${value.slice(11, 16)}`;
}

function stopsText(segment: Segment) {
  if (segment.stops === 0) return "Non-stop";
  if (!segment.stops) return null;
  const via = segment.stop_cities.length ? ` via ${segment.stop_cities.join(", ")}` : "";
  return `${segment.stops} ${segment.stops === 1 ? "stop" : "stops"}${via}`;
}

function duration(minutes?: number | null) {
  if (!minutes) return null;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function ItineraryTab({ segments }: { segments: Segment[] }) {
  const airports = useAirports();
  const isPhone = useIsAgencyPhone();
  const place = (code: string) => {
    const airport = airports?.byCode.get(code);
    return airport ? `${code} - ${airport.city}` : code;
  };
  // Phones (issue 470): one stacked block per flight; the table would cut its columns off.
  if (isPhone) {
    return (
      <section aria-label="Itinerary" className="flex flex-col gap-2.5">
        {segments.map((segment, index) => {
          const airline = [segment.airline_name ?? segment.airline_code, segment.flight_number].filter(Boolean).join(" · ") || "—";
          const rows: [string, string][] = [["From", place(segment.origin)], ["To", place(segment.destination)], ["Departs", localTime(segment.departure_local)],
            ["Arrives", localTime(segment.arrival_local)], ["Fare", segment.fare_name ?? "—"], ["Baggage", underBaggageLabel(baggageText(segment.baggage, segment.baggage_detail).short)]];
          return (
            <div key={index} className="min-w-0 rounded-xl border border-border bg-card px-card py-3 text-table shadow-card">
              <p className="font-semibold text-foreground">{segment.direction === "return" ? "Return" : "Outbound"}</p>
              <p className="text-label text-muted-foreground">{[stopsText(segment), duration(segment.duration_minutes)].filter(Boolean).join(" · ")}</p>
              <p className="mt-1.5 flex min-w-0 items-center gap-2">
                <AirlineLogo airline={segment.airline_name ?? segment.airline_code ?? ""} flightNumber={segment.flight_number ?? undefined} code={segment.airline_code} className="h-9 w-9 shrink-0 rounded-xl" />
                <span className="min-w-0 break-words text-foreground">{airline}</span>
              </p>
              <dl className="mt-1.5 grid grid-cols-[minmax(5rem,30%)_minmax(0,1fr)] gap-y-1">
                {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words text-foreground">{value}</dd></div>)}
              </dl>
            </div>
          );
        })}
      </section>
    );
  }
  return (
    <section aria-label="Itinerary" className={cn(TABLE.wrap, "px-card py-3.5")}>
      <table className={cn(TABLE.table, "min-w-[56rem]")}>
        <thead>
          <tr className={TABLE.headRow}>{COLUMNS.map(column => <th key={column} scope="col" className={TABLE.th}>{column}</th>)}</tr>
        </thead>
        <tbody>
          {segments.map((segment, index) => {
            const airline = [segment.airline_name ?? segment.airline_code, segment.flight_number].filter(Boolean).join(" · ") || "—";
            return (
              <tr key={index} className={TABLE.row}>
                <td className={cn(TABLE.td, "align-top")}>
                  <span className="block font-semibold text-foreground">{segment.direction === "return" ? "Return" : "Outbound"}</span>
                  <span className="block text-label text-muted-foreground">{[stopsText(segment), duration(segment.duration_minutes)].filter(Boolean).join(" · ")}</span>
                </td>
                <td className={cn(TABLE.td, "align-top whitespace-nowrap")}>{place(segment.origin)}</td>
                <td className={cn(TABLE.td, "align-top whitespace-nowrap")}>{place(segment.destination)}</td>
                <td className={cn(TABLE.td, "align-top whitespace-nowrap tabular-nums")}>{localTime(segment.departure_local)}</td>
                <td className={cn(TABLE.td, "align-top whitespace-nowrap tabular-nums")}>{localTime(segment.arrival_local)}</td>
                <td className={cn(TABLE.td, "align-top max-w-[16rem]")}>
                  <span className="flex min-w-0 items-center gap-2">
                    <AirlineLogo airline={segment.airline_name ?? segment.airline_code ?? ""} flightNumber={segment.flight_number ?? undefined}
                      code={segment.airline_code} className="h-9 w-9 rounded-xl" />
                    <span className="min-w-0 truncate" title={airline}>{airline}</span>
                  </span>
                </td>
                <td className={cn(TABLE.td, "align-top")}>{segment.fare_name ?? "—"}</td>
                <td className={cn(TABLE.td, "align-top max-w-[12rem]")}>
                  <span className="block truncate" title={baggageText(segment.baggage, segment.baggage_detail).detail}>{underBaggageLabel(baggageText(segment.baggage, segment.baggage_detail).short)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
