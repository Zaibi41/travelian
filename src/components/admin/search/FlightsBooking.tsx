import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileText, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DashboardErrorNotice } from "@/components/admin/dashboard/DashboardStates";
import { GatewayError } from "@/lib/gateway/client";
import { formatMoney } from "@/lib/admin-bookings/format";
import { PASSENGER_LABEL, airlineLabel, parseFlightSearch, repriceFlights, tripLegs, type FlightSearch, type FlightSearchView, type RepriceView } from "@/lib/admin-search/flights";
import { HOLD_PATH, fareCheckFailure, type FareCheckState, type HoldDraft, type HoldMode, type HoldPick } from "@/lib/admin-search/hold";
import { flightShareMessage, whatsappShareUrl } from "@/lib/admin-search/share";
import { useAirports } from "@/hooks/use-airports";
import { FareCheckDialog } from "./FareCheckDialog";
import { QuoteDialog } from "./QuoteDialog";
import { FlightsSearch, type FareSelection, type ItinerarySelection } from "./FlightsSearch";

type Selections = Partial<Record<"outbound" | "return", FareSelection>>;

const errorMessage = (error: unknown) =>
  error instanceof GatewayError ? error.message : "The fare couldn't be revalidated. Try again.";

function useSecondsLeft(expiresAt?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000)) : 0;
}

/** Flights search plus fare selection and reprice (the total a user must confirm before a hold). */
export function FlightsBooking({ renderHold }: { renderHold?: (quote: RepriceView, request: FlightSearch, selections: Selections) => React.ReactNode }) {
  const [selected, setSelected] = useState<{ searchId: string; picks: Selections }>({ searchId: "", picks: {} });
  const reprice = useMutation({
    mutationFn: ({ searchId, fareIds }: { searchId: string; fareIds: string[] }) => repriceFlights(searchId, fareIds),
  });

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const request = parseFlightSearch(params);
  const airports = useAirports();
  const [check, setCheck] = useState<{ state: FareCheckState; mode: HoldMode; search: FlightSearchView; picks: Selections; trip?: HoldPick[] } | null>(null);
  const checking = useRef<AbortController | null>(null);
  useEffect(() => () => checking.current?.abort(), []);
  // Create quote: the selected fare(s) of this search; the gateway prices them and decides who may quote.
  const [quote, setQuote] = useState<{ searchId: string; fareIds: string[]; label: string } | null>(null);

  const picksFor = (search: FlightSearchView) => (selected.searchId === search.search_id ? selected.picks : {});
  const directionsOf = (search: FlightSearchView) => search.journeys.map(journey => journey.direction);

  const openHold = (mode: HoldMode, search: FlightSearchView, picks: Selections, quote: RepriceView, acceptPriceChange: boolean, trip?: HoldPick[]) => {
    const draft: HoldDraft = {
      mode, searchId: search.search_id, request: parseFlightSearch(params), quote, acceptPriceChange,
      picks: trip ?? directionsOf(search).map(direction => picks[direction]!), confirmedAt: new Date().toISOString(),
    };
    navigate(`${HOLD_PATH}?mode=${mode}`, { state: draft });
  };

  /** Fare check (mockup flights-fare-check): reprice; unchanged opens the booking page, anything else shows a dialog. */
  // trip: a multi-city itinerary's flights, one pick per flight (its fare ids in order) instead of outbound/return.
  const startCheck = async (mode: HoldMode, search: FlightSearchView, picks: Selections, trip?: HoldPick[]) => {
    checking.current?.abort();
    const controller = new AbortController();
    checking.current = controller;
    setCheck({ state: { kind: "checking" }, mode, search, picks, trip });
    try {
      const fareIds = trip ? trip.map(pick => pick.fare.id) : directionsOf(search).map(direction => picks[direction]!.fare.id);
      const quote = await repriceFlights(search.search_id, fareIds, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (quote.price_changed) setCheck({ state: { kind: "changed", quote }, mode, search, picks, trip });
      else {
        setCheck(null);
        openHold(mode, search, picks, quote, false, trip);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setCheck({ state: fareCheckFailure(error), mode, search, picks, trip });
    }
  };

  /** Multi-city: Book on a whole-trip fare checks every flight's fare at once (one pick per flight). */
  const bookItinerary = (mode: HoldMode, search: FlightSearchView, { itinerary, fare }: ItinerarySelection) => {
    const request = parseFlightSearch(params);
    const legs = tripLegs(request);
    const trip: HoldPick[] = itinerary.flights.map((flight, index) => ({
      journey: { direction: request.trip === "roundtrip" && index > 0 ? "return" : "outbound", origin: legs[index]?.from ?? "", destination: legs[index]?.to ?? "", flights: [] },
      flight,
      fare: {
        id: fare.fare_ids[index], name: fare.legs[index]?.name ?? fare.name, baggage: fare.legs[index]?.baggage, baggage_detail: fare.legs[index]?.baggage_detail,
        refund: fare.legs[index]?.refund, refundable: fare.legs[index]?.refundable, supplier: fare.supplier, booking_mode: fare.booking_mode,
      },
    }));
    setSelected({ searchId: "", picks: {} });
    void startCheck(mode, search, {}, trip);
  };

  /** Book (or Request to book) on a fare row: select it; once every direction has a fare, check the fare. */
  const bookOrHold = (mode: HoldMode, search: FlightSearchView, pick: FareSelection) => {
    reprice.reset();
    const picks = { ...picksFor(search), [pick.journey.direction]: pick };
    setSelected({ searchId: search.search_id, picks });
    if (directionsOf(search).every(direction => picks[direction])) void startCheck(mode, search, picks);
  };
  const pickLabel = (pick: FareSelection) => `${airlineLabel(pick.flight)} ${pick.flight.flight_number ?? ""} · ${pick.fare.name}`.trim();
  /** Create quote on a fare row: select it; once every direction has a fare, the quote dialog opens. */
  const quoteFare = (search: FlightSearchView, pick: FareSelection) => {
    reprice.reset();
    const picks = { ...picksFor(search), [pick.journey.direction]: pick };
    setSelected({ searchId: search.search_id, picks });
    const directions = directionsOf(search);
    if (directions.every(direction => picks[direction])) {
      setQuote({ searchId: search.search_id, fareIds: directions.map(direction => picks[direction]!.fare.id), label: directions.map(direction => pickLabel(picks[direction]!)).join("  +  ") });
    }
  };
  /** Multi-city: a whole-trip fare quotes every flight at once. */
  const quoteItinerary = (search: FlightSearchView, { itinerary, fare }: ItinerarySelection) =>
    setQuote({ searchId: search.search_id, fareIds: fare.fare_ids, label: `${itinerary.flights.map(flight => flight.flight_number ?? "").join(" ")} · ${fare.name}`.trim() });
  const closeCheck = () => {
    checking.current?.abort();
    setCheck(null);
  };
  return (
    <>
    <FareCheckDialog
      state={check?.state ?? null}
      onCancel={closeCheck}
      onBack={closeCheck}
      onContinue={() => {
        if (check?.state.kind !== "changed") return;
        const { mode, search, picks, state, trip } = check;
        setCheck(null);
        openHold(mode, search, picks, state.quote, true, trip);
      }}
      onTryAgain={() => check && void startCheck(check.mode, check.search, check.picks, check.trip)}
      onSearchAgain={() => {
        closeCheck();
        setSelected({ searchId: "", picks: {} });
        void queryClient.invalidateQueries({ queryKey: ["admin-search", "flights"] });
      }}
      onEditSearch={() => {
        closeCheck();
        const from = document.getElementById("flight-from");
        from?.scrollIntoView({ block: "center" });
        from?.focus();
      }}
    />
    {quote && <QuoteDialog searchId={quote.searchId} fareIds={quote.fareIds} label={quote.label} onClose={() => setQuote(null)} />}
    <FlightsSearch
      // issue 394: a fare check still running when the search expires must not open the booking page behind the popup.
      onExpired={() => { if (check?.state.kind === "checking") closeCheck(); }}
      onSearchAgain={() => {
        closeCheck();
        setQuote(null);
        setSelected({ searchId: "", picks: {} });
        reprice.reset();
      }}
      renderFareAction={(pick, search) => {
        const label = `${pick.flight.flight_number ?? ""} ${pick.fare.name}`.trim();
        const priced = Boolean(pick.fare.selling_price);
        const share = whatsappShareUrl(flightShareMessage(pick, request, airports));
        return (
          // One Actions cell, right-aligned. Issue 112: Book (no Hold button; the hold flow stays for the Book path and
          // existing links) and Share on WhatsApp. Restricted airlines (D32) stay "Request to book": the gateway
          // refuses a supplier hold for them, so a Book button there could not book.
          <div className="flex flex-wrap justify-end gap-1.5">
            {pick.fare.booking_mode === "request" ? (
              <Button type="button" size="control-sm" variant="primary" disabled={!priced} title="This airline is booked by Travelian's team: send a request"
                aria-label={`Request to book ${label}`} onClick={() => bookOrHold("request", search, pick)}>
                Request to book
              </Button>
            ) : (
              <Button type="button" size="control-sm" variant="primary" disabled={!priced} title={priced ? undefined : "Price not available"}
                aria-label={`Book ${label}`} onClick={() => bookOrHold("book", search, pick)}>
                Book
              </Button>
            )}
            <Button asChild size="control-sm" variant="outline">
              <a href={share} target="_blank" rel="noopener noreferrer" aria-label={`Share ${label} on WhatsApp`} title="Send the flight details and price on WhatsApp">
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />Share
              </a>
            </Button>
            <Button type="button" size="control-sm" variant="outline" disabled={!priced} title={priced ? "Save this fare as a quotation to share with the customer" : "Price not available"}
              aria-label={`Create quote for ${label}`} onClick={() => quoteFare(search, pick)}>
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />Create quote
            </Button>
          </div>
        );
      }}
      renderItineraryAction={({ itinerary, fare }, search) => {
        const label = `${itinerary.flights.map(flight => flight.flight_number ?? "").join(" ")} ${fare.name}`.trim();
        const priced = Boolean(fare.selling_price);
        return (
          <div className="flex flex-wrap justify-end gap-1.5">
            {fare.booking_mode === "request" ? (
              <Button type="button" size="control-sm" variant="primary" disabled={!priced} title="This airline is booked by Travelian's team: send a request"
                aria-label={`Request to book ${label}`} onClick={() => bookItinerary("request", search, { itinerary, fare })}>
                Request to book
              </Button>
            ) : (
              <Button type="button" size="control-sm" variant="primary" disabled={!priced} title={priced ? undefined : "Price not available"}
                aria-label={`Book ${label}`} onClick={() => bookItinerary("book", search, { itinerary, fare })}>
                Book
              </Button>
            )}
            <Button type="button" size="control-sm" variant="outline" disabled={!priced} title={priced ? "Save this fare as a quotation to share with the customer" : "Price not available"}
              aria-label={`Create quote for ${label}`} onClick={() => quoteItinerary(search, { itinerary, fare })}>
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />Create quote
            </Button>
          </div>
        );
      }}
      renderBelow={(search, request) => {
        const picks = picksFor(search);
        const directions = search.journeys.map(journey => journey.direction);
        const ready = directions.length > 0 && directions.every(direction => picks[direction]);
        if (!Object.keys(picks).length) return null;
        return (
          <SelectionPanel
            picks={picks}
            directions={directions}
            ready={ready}
            pending={reprice.isPending}
            error={reprice.error}
            quote={reprice.data}
            onReprice={() => reprice.mutate({ searchId: search.search_id, fareIds: directions.map(direction => picks[direction]!.fare.id) })}
            hold={reprice.data && renderHold ? renderHold(reprice.data, request, picks) : null}
          />
        );
      }}
    />
    </>
  );
}

function SelectionPanel({ picks, directions, ready, pending, error, quote, onReprice, hold }: {
  picks: Selections; directions: ("outbound" | "return")[]; ready: boolean; pending: boolean; error: unknown;
  quote?: RepriceView; onReprice: () => void; hold: React.ReactNode;
}) {
  const secondsLeft = useSecondsLeft(quote?.expires_at);
  const expired = Boolean(quote) && secondsLeft === 0;
  return (
    <section aria-label="Selected fare" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
      <h2 className="text-section font-semibold text-foreground">Selected fare</h2>
      <ul className="flex flex-col gap-1 text-body text-foreground">
        {directions.map(direction => {
          const pick = picks[direction];
          return (
            <li key={direction} className="min-w-0 truncate">
              <span className="font-semibold">{direction === "outbound" ? "Outbound" : "Return"}:</span>{" "}
              {pick ? `${airlineLabel(pick.flight)} ${pick.flight.flight_number ?? ""} · ${pick.fare.name}` : <span className="text-muted-foreground">choose a fare</span>}
            </li>
          );
        })}
      </ul>
      {!quote && pending && <p className="text-body text-muted-foreground" aria-live="polite">Revalidating…</p>}
      {Boolean(error) && <DashboardErrorNotice message={errorMessage(error)} />}
      {quote && (
        <div className="flex flex-col gap-2.5">
          {quote.price_changed && (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-status-action/40 bg-status-action-soft px-3 py-2 text-body text-status-action-text">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> The price changed since the search. Check the new total.
            </p>
          )}
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-body">
            {quote.passengers.map(passenger => (
              <div key={passenger.type} className="contents">
                <dt className="text-muted-foreground">{passenger.count} {PASSENGER_LABEL[passenger.type][passenger.count === 1 ? 0 : 1]} × {formatMoney(passenger.selling_each)}</dt>
                <dd className="text-right tabular-nums text-foreground">{formatMoney({ ...passenger.selling_each, amount_minor: passenger.selling_each.amount_minor * passenger.count })}</dd>
              </div>
            ))}
            <dt className="border-t border-border pt-1 font-semibold text-foreground">Total to confirm</dt>
            <dd className="border-t border-border pt-1 text-right text-section font-semibold tabular-nums text-foreground">{formatMoney(quote.selling_total)}</dd>
          </dl>
          <p className="text-label text-muted-foreground">
            {expired ? "This revalidated fare has expired. Revalidate again." : `Revalidated fare valid for ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}.`}
          </p>
          {expired ? (
            <div><Button size="control" type="button" variant="outline" onClick={onReprice}>Revalidate again</Button></div>
          ) : hold}
        </div>
      )}
    </section>
  );
}
