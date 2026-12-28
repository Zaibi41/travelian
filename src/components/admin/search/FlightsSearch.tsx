import { useIsAgencyPhone } from "@/hooks/use-agency-user";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SearchExpiredDialog } from "@/components/SearchExpiredDialog";
import { searchDeadline, useDeadlinePassed } from "@/lib/search-expiry";
import { format, parseISO } from "date-fns";
import { ChevronDown, Luggage, Minus, Plus, Trash2, Users, X } from "lucide-react";
import { AirlineLogo } from "@/components/ui/airline-logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Input } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { DashboardErrorNotice } from "@/components/admin/dashboard/DashboardStates";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { AirportCombobox } from "@/components/admin/ui/AirportCombobox";
import { RouteRow, SEARCH_FIELD, SearchSubmitButton } from "@/components/admin/ui/search-form";
import { FlightDateBar } from "@/components/FlightDateBar";
import { flightDateBarDays } from "@/lib/flight-date-bar";
import { DayFirstDateField } from "@/components/ui/day-first-date-field";
import { useAirports } from "@/hooks/use-airports";
import { useFlightFares, type FareRoute } from "@/hooks/use-flight-fares";
import { formatDay, todayIso } from "@/lib/admin-search/date-display";
import { NotAvailableNotice } from "@/components/admin/bookings/NotAvailable";
import { GatewayError } from "@/lib/gateway/client";
import { formatMoney } from "@/lib/admin-bookings/format";
import { baggageText, underBaggageLabel } from "@/lib/baggage";
import { cn } from "@/lib/utils";
import {
  DEFAULT_FILTERS, airlineLabel, airlineNames, baggageOptions, fareBaggage, filterFlights, flightAirlines, formatDuration, isCompleteFlightSearch, isRefundable, parseFlightSearch,
  FLIGHT_CABINS, MAX_LEGS, MIN_LEGS, SORT_OPTIONS, tripLegs, adminFlightCalendar, priceBands, searchFlights, stopsLabel, writeFlightSearch, type FlightCabin,
  type FareView, type FlightMoney, type FlightSearch, type FlightSearchView, type FlightView, type ItineraryFareView, type ItineraryView, type JourneyView,
  type ResultFilters, type SearchLeg,
} from "@/lib/admin-search/flights";
import { flightStays, stayPlace, stopsShortLine, type Stay } from "@/lib/admin-search/stays";
import { RecentFlightSearches } from "@/components/admin/search/RecentFlightSearches";
import { readRecentFlightSearches, rememberFlightSearch } from "@/lib/admin-search/recent-flight-searches";

const errorMessage = (error: unknown) =>
  error instanceof GatewayError ? error.message : "Flights couldn't be loaded. Try again in a few minutes.";

export function time(local?: string | null) {
  return local && local.length >= 16 ? local.slice(11, 16) : "—";
}

export function day(local?: string | null) {
  if (!local) return "";
  const date = parseISO(local);
  return Number.isFinite(date.getTime()) ? format(date, "d MMM yyyy") : "";
}

export function useCountdown(expiresAt?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  if (!expiresAt) return null;
  const seconds = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
  return { seconds, label: `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}` };
}

/** Honest reasons for controls that are shown (mockup) but can't be used yet. */
export const REASONS = {
  returnDate: "Choose Round-trip to add a return date.",
  refund: "Not provided by suppliers yet",
  fareRules: "Not available yet",
  quote: "Quotes aren't available yet",
} as const;

let reasonId = 0;
/** A disabled control that says why: tooltip (title) and an accessible description. */
export function WithReason({ reason, children }: { reason: string; children: (describedBy: string) => React.ReactNode }) {
  const [id] = useState(() => `reason-${++reasonId}`);
  return (
    // relative: keeps the absolutely positioned sr-only text inside a scrolling table.
    <span className="relative inline-flex" title={reason}>
      {children(id)}
      <span id={id} className="sr-only">{reason}</span>
    </span>
  );
}

function clock(iso?: string) {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? format(date, "HH:mm") : null;
}

export interface FareSelection {
  journey: JourneyView;
  flight: FlightView;
  fare: FareView;
}

/** Multi-city: a whole-trip fare of one itinerary (one fare per flight, booked together). */
export interface ItinerarySelection {
  itinerary: ItineraryView;
  fare: ItineraryFareView;
}

interface FlightsSearchProps {
  /** Renders the action cell for a fare row (step: select for reprice). */
  renderFareAction?: (selection: FareSelection, search: FlightSearchView) => React.ReactNode;
  /** Multi-city: the action cell for a whole-trip fare row. */
  renderItineraryAction?: (selection: ItinerarySelection, search: FlightSearchView) => React.ReactNode;
  /** Content below the results (selection and reprice panel). */
  renderBelow?: (search: FlightSearchView, request: FlightSearch) => React.ReactNode;
  /** Visible reasons for disabled fare actions, shown once under each card's fare table. */
  actionNotes?: string[];
  /** issue 394: the results' validity has ended (the expiry popup is up). */
  onExpired?: () => void;
  /** issue 394: "Search again" on the expiry popup; drop anything that belongs to the old results. */
  onSearchAgain?: () => void;
}

// Search > Flights (spec 6, D26, mockup search-flights) on the gateway's live search (Southair).
// Shown but disabled, with the reason (REASONS): Refundable
// filter without refund data, Fare rules, Book, Hold, Quote. Hidden until there is data
// (docs/backend-todo.md, Search): Quotes pending card, "Staff fare" tag, gateway-served logos (airlines without our logo file show their code).
export function FlightsSearch({ renderFareAction, renderItineraryAction, renderBelow, actionNotes, onExpired, onSearchAgain }: FlightsSearchProps) {
  const agencyPhone = useIsAgencyPhone();
  const [params, setParams] = useSearchParams();
  const search = parseFlightSearch(params);
  const [draft, setDraft] = useState<FlightSearch>(search);
  const paramsKey = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-sync the form when the URL changes
  useEffect(() => setDraft(parseFlightSearch(params)), [paramsKey]);
  const [filters, setFilters] = useState<ResultFilters>(DEFAULT_FILTERS);
  // Phones (issue 148): choosing From opens To, choosing To opens the departure date.
  const [toSignal, setToSignal] = useState(0);
  const [dateSignal, setDateSignal] = useState(0);

  const complete = isCompleteFlightSearch(search);
  const results = useQuery({
    queryKey: ["admin-search", "flights", search],
    queryFn: ({ signal }) => (isCompleteFlightSearch(search) ? searchFlights(search, { signal }) : Promise.reject(new Error("incomplete"))),
    enabled: complete,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // issue 394: the validity runs unseen; when it ends, one popup asks for a new search. No search repeats by itself.
  const found = results.data?.status === "complete"
    && (results.data.journeys.some(journey => journey.flights.length > 0) || Boolean(results.data.itineraries?.length));
  const passed = useDeadlinePassed(found ? searchDeadline(results.dataUpdatedAt, results.data) : null);
  const expired = passed && complete && !results.isFetching && !results.error;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => { if (expired) onExpired?.(); }, [expired]); // eslint-disable-line react-hooks/exhaustive-deps
  const searchAgain = () => {
    onSearchAgain?.();
    void queryClient.resetQueries({ queryKey: ["admin-search", "flights", search], exact: true });
  };
  // Provider names come only to roles the gateway allows (D23); nothing is shown otherwise.
  const providerNames = (results.data?.providers ?? []).map(provider => provider.name);
  const canSearch = isCompleteFlightSearch(draft);
  const sameAirport = Boolean(draft.from && draft.from === draft.to);
  const [recent, setRecent] = useState(readRecentFlightSearches);
  const commit = (next: FlightSearch) => {
    rememberFlightSearch(next);
    setRecent(readRecentFlightSearches());
    setFilters(DEFAULT_FILTERS);
    setParams(writeFlightSearch(params, next), { replace: true });
  };

  // A date on the price bar: same search with that departure date (a return before it moves to it); the Provider
  // choice is kept, the other result filters start again. The URL, the Departure date field and the results follow.
  const pickBarDate = (date: string) => {
    setFilters({ ...DEFAULT_FILTERS, provider: filters.provider });
    setParams(writeFlightSearch(params, {
      ...search, date, returnDate: search.trip === "roundtrip" && search.returnDate && search.returnDate < date ? date : search.returnDate,
    }), { replace: true });
  };

  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <SearchExpiredDialog open={expired} onSearchAgain={searchAgain} onHome={() => navigate("/admin/bookings/new")} />
      <section aria-label="Search flights" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
        <form
          className="admin-search-form flex min-w-0 flex-col gap-3"
          onSubmit={event => {
            event.preventDefault();
            if (canSearch) commit(draft);
          }}
        >
          {/* Line 1: trip type, Travelers and Cabin, left-aligned. */}
          <div className="flex flex-wrap items-center gap-2">
            <TripTypeControl value={draft.trip} onChange={trip => setDraft({
              ...draft, trip, returnDate: trip === "oneway" ? undefined : draft.returnDate,
              // Multi-city starts from the route already entered: flight 1 is it, flight 2 leaves from its destination.
              legs: trip === "multicity" ? draft.legs ?? [{ from: draft.from, to: draft.to, date: draft.date }, { from: draft.to }] : undefined,
            })} />
            <TravelersPicker value={draft} onChange={next => setDraft({ ...draft, ...next })} />
            <CabinPicker value={draft.cabin} onChange={cabin => setDraft({ ...draft, cabin })} />
          </div>
          {/* Line 2, like the public site: From, swap, To, dates, provider (admin only) and Search flights. Fields
              keep compact widths and From / To take the rest; narrower forms wrap (theme.css, .admin-search-row). */}
          {draft.trip === "multicity" ? (
            <MultiCityLegs legs={draft.legs ?? []} draft={draft}
              onChange={legs => setDraft({ ...draft, legs, from: legs[0]?.from, to: legs[0]?.to, date: legs[0]?.date })}
              end={(
                <>
                  {providerNames.length > 0 && (
                    <div data-size="provider">
                      <LabeledSelect id="flight-provider" label="Provider" value={filters.provider} triggerClassName={SEARCH_FIELD}
                        options={[{ value: "any", label: "All providers" }, ...providerNames.map(name => ({ value: name, label: name }))]}
                        onChange={provider => setFilters({ ...filters, provider })} />
                    </div>
                  )}
                  <div data-size="submit"><SearchSubmitButton label="Search flights" disabled={!canSearch} /></div>
                </>
              )} />
          ) : (
          <div className="admin-search-row">
            <div data-size="route" className="min-w-0">
              <RouteRow
                from={<AirportCombobox id="flight-from" label="From" placeholder="Origin" icon="departure" value={draft.from} onChange={from => setDraft({ ...draft, from })}
                  onAdvance={() => setToSignal(n => n + 1)} />}
                to={<AirportCombobox id="flight-to" label="To" placeholder="Destination" icon="arrival" value={draft.to} exclude={agencyPhone ? draft.from : undefined} onChange={to => setDraft({ ...draft, to })}
                  openSignal={toSignal} onAdvance={() => setDateSignal(n => n + 1)} />}
                onSwap={() => setDraft({ ...draft, from: draft.to, to: draft.from })}
              />
            </div>
            <div data-size="date"><DateInput id="flight-date" label="Departure date" value={draft.date} min={todayIso()} onChange={date => setDraft({ ...draft, date })} openSignal={dateSignal}
              fareRoute={draft.from && draft.to ? { from: draft.from, to: draft.to, adults: draft.adults, cabin: draft.cabin } : undefined} /></div>
            {draft.trip === "roundtrip" && (
              <div data-size="date"><DateInput id="flight-return" label="Return date" value={draft.returnDate} min={draft.date} onChange={returnDate => setDraft({ ...draft, returnDate })} /></div>
            )}
            {providerNames.length > 0 && (
              <div data-size="provider">
                <LabeledSelect id="flight-provider" label="Provider" value={filters.provider} triggerClassName={SEARCH_FIELD}
                  options={[{ value: "any", label: "All providers" }, ...providerNames.map(name => ({ value: name, label: name }))]}
                  onChange={provider => setFilters({ ...filters, provider })} />
              </div>
            )}
            <div data-size="submit"><SearchSubmitButton label="Search flights" disabled={!canSearch} /></div>
          </div>
          )}
        </form>
        {sameAirport && <p role="alert" className="text-body text-status-critical-text">Origin and destination are the same airport. Choose a different destination.</p>}
      </section>

      {/* Issue 374: a shortcut for the empty search screen only; hidden once a search is active (loading, results, empty or error). */}
      {!complete && <RecentFlightSearches searches={recent} onPick={commit} />}

      {complete && search.trip !== "multicity" && (
        <FlightPriceBar search={search} provider={filters.provider} results={results.data} onPick={pickBarDate} />
      )}

      {complete && (
        results.error ? (
          <DashboardErrorNotice message={errorMessage(results.error)} />
        ) : results.isPending ? (
          <div className="flex flex-col gap-2 rounded-xl border border-border bg-card px-card py-3.5 shadow-card" aria-busy="true" aria-label="Loading flights">
            {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-24 rounded-md" />)}
          </div>
        ) : results.data ? (
          <>
            {/* Multi-city: itineraries only. Round trip: SooperFare's pairs (priced together) as itineraries, other
                suppliers' outbound and return lists below them when they sent flights. */}
            {search.trip === "multicity" || results.data.itineraries?.length ? (
              <ItineraryResults data={results.data} search={search} renderItineraryAction={renderItineraryAction} actionNotes={actionNotes} />
            ) : null}
            {search.trip !== "multicity" && (!results.data.itineraries?.length || results.data.journeys.some(journey => journey.flights.length > 0)) && (
              <Results data={results.data} search={search} filters={filters} onFilters={setFilters} renderFareAction={renderFareAction} actionNotes={actionNotes}
                statusLine={!results.data.itineraries?.length} />
            )}
            {renderBelow?.(results.data, search)}
          </>
        ) : null
      )}
    </div>
  );
}

/** The cheapest fare of the outbound flights in the results (only the chosen provider's when one is picked): the
 *  gateway's own selling prices, so the selected date shows what the results below show. */
function cheapestOutbound(data: FlightSearchView | undefined, provider: string): FlightMoney | null {
  let best: FlightMoney | null = null;
  for (const journey of data?.journeys ?? []) {
    if (journey.direction !== "outbound") continue;
    for (const flight of journey.flights) {
      for (const fare of flight.fares) {
        if (fare.test || !fare.selling_price || (provider !== "any" && fare.supplier !== provider)) continue;
        if (!best || fare.selling_price.amount_minor < best.amount_minor) best = fare.selling_price;
      }
    }
  }
  return best;
}

/** Date price bar above the results (issue 329): 3 dates before and 3 after the searched one with the lowest fare each,
 *  from the same gateway calendar as the website's bar, priced for this signed-in channel and the chosen provider. A
 *  date with no known price says "Check fares"; past dates cannot be picked. One-way only has prices (the calendar is
 *  one-way); a round trip shows the dates, each "Check fares". */
function FlightPriceBar({ search, provider, results, onPick }: {
  search: FlightSearch; provider: string; results?: FlightSearchView; onPick: (date: string) => void;
}) {
  const selected = parseISO(search.date!);
  const today = parseISO(todayIso());
  const days = useMemo(() => flightDateBarDays(selected, today), [search.date, todayIso()]); // eslint-disable-line react-hooks/exhaustive-deps
  const priced = search.trip === "oneway";
  const fares = useFlightFares(priced, {
    from: search.from!, to: search.to!, adults: search.adults, cabin: search.cabin, start: format(days[0].date, "yyyy-MM-dd"),
    provider: provider === "any" ? undefined : provider,
  }, adminFlightCalendar);
  const byDate = useMemo(() => new Map(fares.days.filter(day => day.available && day.lowest_price).map(day => [day.date, day.lowest_price!])), [fares.days]);
  const fromResults = priced ? cheapestOutbound(results, provider) : null;
  const moneyOf = (date: Date) => (search.date === format(date, "yyyy-MM-dd") && fromResults ? fromResults : byDate.get(format(date, "yyyy-MM-dd")) ?? null);
  const label = (date: Date) => {
    const money = moneyOf(date);
    return money ? formatMoney({ amount_minor: money.amount_minor, currency: money.currency }) : "Check fares";
  };
  // Loading: the fares are being fetched (or the gateway is still checking dates) and this date has no price yet.
  const loading = priced && (fares.status === "loading" || fares.checking);
  return (
    <section aria-label="Fares by date" className="rounded-xl border border-border bg-card px-card shadow-card">
      <FlightDateBar days={days} selected={selected} label={label} today={today} loading={loading} hasLabel={date => moneyOf(date) !== null}
        onPick={date => onPick(format(date, "yyyy-MM-dd"))} />
    </section>
  );
}

/** fareRoute (Departure date, as on the website): the website's fare calendar opens in the popup. Its prices load in
 *  the background as soon as From and To are both set (#55), so they are there when the calendar opens. */
function DateInput({ id, label, value, min, onChange, fareRoute, openSignal }: { id: string; label: string; value?: string; min?: string; onChange: (value?: string) => void; fareRoute?: FareRoute; openSignal?: number }) {
  const fares = useFlightFares(true, fareRoute, adminFlightCalendar);
  return (
    <div className="relative flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-label font-medium text-muted-foreground">{label}</label>
      <DayFirstDateField id={id} value={value} min={min} variant="search" calendarTitle={`Select ${label.toLowerCase()}`} onChange={onChange} openSignal={openSignal}
        fares={fares.ready ? { days: fares.days, checking: fares.checking, anyDate: true, status: fares.status } : undefined} />
    </div>
  );
}

const TRIP_LABELS = { oneway: "One-way", roundtrip: "Round-trip", multicity: "Multi-city" } as const;

/** Trip type above the fields (as before): One-way | Round-trip | Multi-city, a segmented control. */
function TripTypeControl({ value, onChange }: { value: FlightSearch["trip"]; onChange: (trip: FlightSearch["trip"]) => void }) {
  return (
    <div role="radiogroup" aria-label="Trip type" className="inline-flex rounded-sm border border-border bg-muted p-0.5">
      {(["oneway", "roundtrip", "multicity"] as const).map(trip => (
        <button key={trip} type="button" role="radio" aria-checked={value === trip} onClick={() => onChange(trip)}
          className={cn("h-8 rounded-sm px-3 text-body font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === trip ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          {TRIP_LABELS[trip]}
        </button>
      ))}
    </div>
  );
}

/** Multi-city (line 2 and below): one row per flight (From, swap, To, Departure date, remove), then Add flight,
 *  Provider and Search flights. 2 to 4 flights; each date on or after the flight before. */
function MultiCityLegs({ legs, draft, onChange, end }: {
  legs: SearchLeg[]; draft: FlightSearch; onChange: (legs: SearchLeg[]) => void; end: React.ReactNode;
}) {
  const agencyPhone = useIsAgencyPhone();
  const set = (index: number, next: Partial<SearchLeg>) => onChange(legs.map((leg, at) => (at === index ? { ...leg, ...next } : leg)));
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {legs.map((leg, index) => {
        const n = index + 1;
        const before = index > 0 ? legs[index - 1].date : undefined;
        return (
          <div key={index} role="group" aria-label={`Flight ${n}`} className="flex min-w-0 flex-col gap-1">
            <p className="text-label font-semibold text-foreground">Flight {n}</p>
            <div className="admin-search-row">
              <div data-size="route" className="min-w-0">
                <RouteRow
                  from={<AirportCombobox id={`flight-${n}-from`} label="From" placeholder="Origin" icon="departure" value={leg.from} onChange={from => set(index, { from })} />}
                  to={<AirportCombobox id={`flight-${n}-to`} label="To" placeholder="Destination" icon="arrival" value={leg.to} exclude={agencyPhone ? leg.from : undefined}
                    onChange={to => onChange(legs.map((item, at) => (at === index ? { ...item, to } : at === index + 1 && !item.from ? { ...item, from: to } : item)))} />}
                  onSwap={() => set(index, { from: leg.to, to: leg.from })}
                />
              </div>
              <div data-size="date">
                <DateInput id={`flight-${n}-date`} label="Departure date" value={leg.date} min={before ?? todayIso()} onChange={date => set(index, { date })}
                  fareRoute={index === 0 && leg.from && leg.to ? { from: leg.from, to: leg.to, adults: draft.adults, cabin: draft.cabin } : undefined} />
              </div>
              {legs.length > MIN_LEGS && (
                <div className="flex items-end">
                  <Button type="button" variant="ghost" size="control-icon" className="h-control w-control" aria-label={`Remove flight ${n}`} title={`Remove flight ${n}`}
                    onClick={() => onChange(legs.filter((_, at) => at !== index))}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
            {leg.from && leg.from === leg.to && (
              <p role="alert" className="text-body text-status-critical-text">Origin and destination are the same airport. Choose a different destination.</p>
            )}
            {leg.date && before && leg.date < before && (
              <p role="alert" className="text-body text-status-critical-text">This flight is before flight {index}. Choose a date on or after it.</p>
            )}
          </div>
        );
      })}
      <div className="admin-search-row">
        <div className="flex items-end">
          <Button size="control" type="button" variant="outline" disabled={legs.length >= MAX_LEGS} title={legs.length >= MAX_LEGS ? `Up to ${MAX_LEGS} flights` : undefined}
            onClick={() => onChange([...legs, { from: legs[legs.length - 1]?.to }])}>
            <Plus className="h-4 w-4" aria-hidden="true" />Add flight
          </Button>
        </div>
        {end}
      </div>
    </div>
  );
}

/** Cabin Class: Economy, Premium Economy, Business or First, sent with the search (selected one in Travelian blue). */
function CabinPicker({ value, onChange }: { value: FlightCabin; onChange: (cabin: FlightCabin) => void }) {
  return (
    <Select value={value} onValueChange={next => onChange(next as FlightCabin)}>
      <SelectTrigger aria-label="Cabin Class" className="h-8 w-auto min-w-[7.5rem] gap-2 rounded-sm border-border bg-card px-3 text-body shadow-none">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {FLIGHT_CABINS.map(cabin => (
          <SelectItem key={cabin.value} value={cabin.value} className="text-body data-[state=checked]:text-primary">{cabin.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const TRAVELER_ROWS = [
  { key: "adults", label: "Adults", hint: "12+ years", min: 1, max: 9 },
  { key: "children", label: "Children", hint: "2–11 years", min: 0, max: 8 },
  { key: "infants", label: "Infants", hint: "Under 2, one per adult", min: 0, max: 8 },
] as const;

/** "1 adult", "2 adults, 1 child, 1 infant". */
function travelersLabel({ adults, children, infants }: Pick<FlightSearch, "adults" | "children" | "infants">) {
  const parts = [`${adults} ${adults === 1 ? "adult" : "adults"}`];
  if (children) parts.push(`${children} ${children === 1 ? "child" : "children"}`);
  if (infants) parts.push(`${infants} ${infants === 1 ? "infant" : "infants"}`);
  return parts.join(", ");
}

/** Travelers dropdown: adults, children and infants, each with its minimum; infants at most one per adult. */
function TravelersPicker({ value, onChange }: { value: FlightSearch; onChange: (next: Partial<FlightSearch>) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="control-sm" aria-label={`Travelers: ${travelersLabel(value)}`} className="gap-1.5">
          <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{travelersLabel(value)}
          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-3">
        <div className="flex flex-col gap-2.5">
          {TRAVELER_ROWS.map(row => {
            const current = value[row.key];
            const max = row.key === "infants" ? Math.min(row.max, value.adults) : row.max;
            return (
              <div key={row.key} className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-body font-medium text-foreground">{row.label}</p>
                  <p className="text-label text-muted-foreground">{row.hint}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" size="control-icon" variant="outline" className="h-9 w-9" aria-label={`Fewer ${row.label.toLowerCase()}`}
                    disabled={current <= row.min} onClick={() => onChange({ [row.key]: current - 1, ...(row.key === "adults" && value.infants > current - 1 ? { infants: current - 1 } : {}) })}>
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <span className="w-5 text-center text-body tabular-nums" aria-live="polite">{current}</span>
                  <Button type="button" size="control-icon" variant="outline" className="h-9 w-9" aria-label={`More ${row.label.toLowerCase()}`}
                    disabled={current >= max} onClick={() => onChange({ [row.key]: current + 1 })}>
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
          <Button type="button" size="control-sm" className="mt-1" onClick={() => setOpen(false)}>Done</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** "No flights found for LHE to KHI on 24 Nov 2026. Try another date." */
export function noFlightsMessage(from: string, to: string, date?: string) {
  return `No flights found for ${from} to ${to}${date ? ` on ${formatDay(date)}` : ""}. Try another date.`;
}

/** Any result filter other than the sort order is applied. */
export const filtersApplied = (filters: ResultFilters) =>
  (Object.keys(DEFAULT_FILTERS) as (keyof ResultFilters)[]).some(key => key !== "sort" && filters[key] !== DEFAULT_FILTERS[key]);

const STOPS_OPTIONS = [{ value: "any", label: "Any" }, { value: "nonstop", label: "Non-stop" }, { value: "one", label: "1 stop" }, { value: "two_plus", label: "2+ stops" }];
const TIME_OPTIONS = [{ value: "any", label: "Any" }, { value: "morning", label: "Morning (05–12)" }, { value: "afternoon", label: "Afternoon (12–17)" },
  { value: "evening", label: "Evening (17–21)" }, { value: "night", label: "Night (21–05)" }];
const REFUND_OPTIONS = [{ value: "any", label: "Any" }, { value: "refundable", label: "Refundable" }, { value: "non_refundable", label: "Non-refundable" }];

type FilterKey = Exclude<keyof ResultFilters, "sort">;
interface FilterGroup { key: FilterKey; title: string; options: { value: string; label: string }[]; disabledReason?: string }

/** One filter in the rail (as on the public results page): a small card with a title and its choices. */
/** Agency phones (issue 470): filters, fares and actions in the results are at least 44px tall. */
const PHONE_TARGETS = "max-md:[&_button]:min-h-11 max-md:[&_summary]:h-11 max-md:[&_fieldset_label]:min-h-11";

function FilterCard({ group, value, onChange }: { group: FilterGroup; value: string; onChange: (value: string) => void }) {
  const name = `flight-filter-${group.key}`;
  return (
    <fieldset aria-label={group.title} title={group.disabledReason} disabled={Boolean(group.disabledReason)}
      aria-describedby={group.disabledReason ? `${name}-reason` : undefined}
      className={cn("min-w-0 rounded-xl border border-border bg-card px-3 py-2.5 shadow-card", group.disabledReason && "opacity-60")}>
      <legend className="float-left mb-1.5 w-full text-label font-semibold text-foreground">{group.title}</legend>
      {group.disabledReason && <span id={`${name}-reason`} className="sr-only">{group.disabledReason}</span>}
      <div className="clear-left flex flex-col gap-1">
        {group.options.map(option => (
          <label key={option.value} className={cn("flex min-w-0 items-center gap-2 text-label", group.disabledReason ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer text-foreground")} title={option.label}>
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)}
              className="h-3.5 w-3.5 shrink-0 accent-[hsl(var(--primary))]" />
            <span className="min-w-0 truncate">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Results({ data, search, filters, onFilters, renderFareAction, actionNotes, statusLine = true }: {
  data: FlightSearchView; search: FlightSearch; filters: ResultFilters; onFilters: (next: ResultFilters) => void;
  renderFareAction?: FlightsSearchProps["renderFareAction"]; actionNotes?: string[];
  /** Off when the itinerary results above already show it. */
  statusLine?: boolean;
}) {
  const agencyPhone = useIsAgencyPhone();
  const allFlights = data.journeys.flatMap(journey => journey.flights);
  const airlines = useMemo(() => [...new Set(allFlights.map(airlineLabel))].sort(), [allFlights]);
  const hasRefundInfo = allFlights.some(flight => flight.fares.some(fare => isRefundable(fare) !== null));
  const baggage = useMemo(() => baggageOptions(allFlights), [allFlights]);
  const bands = useMemo(() => priceBands(allFlights), [allFlights]);
  const providers = (data.providers ?? []).map(provider => provider.name);
  const hasTest = allFlights.some(flight => flight.fares.some(fare => fare.test));
  // D24: a provider failed or timed out. Its notice replaces the "no flights" message.
  const providerFailed = Boolean(data.notice) || Boolean(data.providers?.some(provider => provider.status === "failed"));
  const partialNotice = "Some results may be missing.";

  // Nothing came back: say so honestly. "Some results may be missing" (D24) is only for
  // partial results, shown with them below when the gateway sends that notice.
  if (data.status === "unavailable") {
    return (
      <NotAvailableNotice title="Flight search isn't available yet">
        The flight provider isn't returning results through the gateway yet.
      </NotAvailableNotice>
    );
  }
  // All seven filters (and Test flights when there are test fares). Refundable stays visible but off while no supplier sends refund data;
  // Provider only for roles the gateway sends provider names to.
  const groups: FilterGroup[] = [
    { key: "airline", title: "Airline", options: [{ value: "any", label: "All" }, ...airlines.map(name => ({ value: name, label: name }))] },
    { key: "stops", title: "Stops", options: STOPS_OPTIONS },
    { key: "time", title: "Departure time", options: TIME_OPTIONS },
    { key: "baggage", title: "Baggage", options: [{ value: "any", label: "Any" }, ...baggage] },
    { key: "refund", title: "Refundable", options: REFUND_OPTIONS, disabledReason: hasRefundInfo ? undefined : REASONS.refund },
    { key: "price", title: "Price range", options: [{ value: "any", label: "Any" }, ...bands.map(band => ({ value: band.value, label: band.label }))],
      disabledReason: bands.length === 0 ? "Not enough prices to filter" : undefined },
    ...(providers.length ? [{ key: "provider" as const, title: "Provider", options: [{ value: "any", label: "All providers" }, ...providers.map(name => ({ value: name, label: name }))] }] : []),
    ...(hasTest ? [{ key: "test" as const, title: "Test flights", options: [{ value: "any", label: "All" }, { value: "only", label: "Test flights only" }] }] : []),
  ];
  const active = groups.flatMap(group => {
    const value = filters[group.key];
    if (value === DEFAULT_FILTERS[group.key]) return [];
    const option = group.options.find(item => item.value === value);
    return option ? [{ key: group.key, label: `${group.title}: ${option.label}` }] : [];
  });
  const clearAll = () => onFilters({ ...DEFAULT_FILTERS, sort: filters.sort });
  const filterRail = (
    <div className="flex min-w-0 flex-col gap-2.5">
      {groups.map(group => (
        <FilterCard key={group.key} group={group} value={group.key === "refund" && !hasRefundInfo ? "any" : filters[group.key]}
          onChange={value => onFilters({ ...filters, [group.key]: value })} />
      ))}
    </div>
  );

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", agencyPhone && PHONE_TARGETS)}>
      {statusLine && <StatusLine data={data} />}
      <div className={cn("grid min-w-0 grid-cols-1 items-start gap-section-gap", allFlights.length > 0 && "xl:grid-cols-[13rem_minmax(0,1fr)]")}>
        {allFlights.length > 0 && (
          <aside aria-label="Filters" className="min-w-0">
            {/* Below 1280px: the same filter cards behind one Filters toggle, so the fare tables keep their width. */}
            <details className="group rounded-xl border border-border bg-card shadow-card xl:hidden">
              <summary className="flex h-control cursor-pointer list-none items-center justify-between px-3 text-body font-semibold text-foreground">
                Filters{active.length ? ` (${active.length})` : ""}
                <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="grid grid-cols-1 gap-2.5 px-3 pb-3 sm:grid-cols-2">{groups.map(group => (
                <FilterCard key={group.key} group={group} value={group.key === "refund" && !hasRefundInfo ? "any" : filters[group.key]}
                  onChange={value => onFilters({ ...filters, [group.key]: value })} />
              ))}</div>
            </details>
            <div className="hidden xl:block">{filterRail}</div>
          </aside>
        )}
        <section aria-label="Results" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-section font-semibold text-foreground">Results</h2>
              {data.notice && <p className="text-body text-status-action-text">{data.notice}</p>}
            </div>
            {allFlights.length > 0 && (
              <div className="flex items-center gap-2 text-body text-muted-foreground">
                <label htmlFor="flight-sort">Sort by</label>
                <Select value={filters.sort} onValueChange={sort => onFilters({ ...filters, sort: sort as ResultFilters["sort"] })}>
                  <SelectTrigger id="flight-sort" className="h-control w-auto min-w-[12rem] rounded-md border-border bg-card px-3 text-body text-foreground shadow-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SORT_OPTIONS.map(option => <SelectItem key={option.value} value={option.value} className="text-body">{option.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {active.length > 0 && (
            <div role="group" aria-label="Active filters" className="flex flex-wrap items-center gap-2">
              {active.map(chip => (
                <button key={chip.key} type="button" aria-label={`Remove filter ${chip.label}`} onClick={() => onFilters({ ...filters, [chip.key]: DEFAULT_FILTERS[chip.key] })}
                  className="inline-flex max-w-full items-center gap-1 rounded-pill border border-border bg-card px-2.5 py-1 text-label font-medium text-foreground hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="truncate">{chip.label}</span><X className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              ))}
              <Button type="button" variant="ghost" size="control-sm" onClick={clearAll}>Clear all</Button>
            </div>
          )}
          {data.journeys.length === 0 && (
            providerFailed ? (data.notice ? null : <p className="py-2 text-body text-status-action-text">{partialNotice}</p>)
              : <p className="py-2 text-body text-muted-foreground">{noFlightsMessage(search.from ?? "", search.to ?? "", search.date)}</p>
          )}
          {data.journeys.map(journey => {
            const flights = filterFlights(journey.flights, filters);
            const journeyDate = journey.direction === "outbound" ? search.date : search.returnDate;
            // Nothing came back for this journey: the date message, unless a provider failed (then the
            // partial-failure notice stays). Filters only explain an empty list when there were flights.
            const empty = journey.flights.length === 0
              ? (providerFailed ? (data.notice ? null : <p className="py-1 text-body text-status-action-text">{partialNotice}</p>)
                : <p className="py-1 text-body text-muted-foreground">{noFlightsMessage(journey.origin, journey.destination, journeyDate)}</p>)
              : <p className="py-1 text-body text-muted-foreground">No flights match these filters.</p>;
            return (
              <div key={journey.direction} className="flex flex-col gap-2.5">
                {data.journeys.length > 1 && (
                  <h3 className="text-body font-semibold text-foreground">
                    {journey.direction === "outbound" ? "Outbound" : "Return"} · {journey.origin} → {journey.destination}
                  </h3>
                )}
                {flights.length === 0 ? empty : flights.map(flight => (
                  <FlightCard key={flight.id} journey={journey} flight={flight} data={data} renderFareAction={renderFareAction} actionNotes={actionNotes}
                    travelers={search.adults + search.children + search.infants} />
                ))}
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}

/** One compact line above the results: "Providers responding 1 of 1 · Prices are revalidated before booking".
 *  Provider counts only when the gateway sends providers. No validity time or countdown (issue 394). */
function StatusLine({ data }: { data: FlightSearchView }) {
  const responding = data.providers ? `${data.providers.filter(p => p.status === "responded").length} of ${data.providers.length}` : null;
  const parts: React.ReactNode[] = [
    responding && <span key="providers">Providers responding {responding}</span>,
    <span key="revalidate">Prices are revalidated before booking</span>,
  ].filter(Boolean);
  return (
    <p aria-label="Search status" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-body text-muted-foreground">
      {parts.map((part, index) => <span key={index} className="contents">{index > 0 && <span aria-hidden="true">{" · "}</span>}{part}</span>)}
    </p>
  );
}

const VISIBLE_FARES = 2;

/** Travelian's own logo file, else the airline code badge (the gateway sends no logo for live flights, and
 *  supplier-hosted logos are never used). Same tile size as the website's flight cards. */
function FlightAirlineLogo({ flight }: { flight: FlightView }) {
  const [first, second] = flightAirlines(flight);
  if (second) {  // two airlines: both logos in the same tile, as on the website's cards
    const small = "absolute h-8 w-8 rounded-lg sm:h-[2.125rem] sm:w-[2.125rem]";
    return (
      <span className="relative block h-11 w-11 sm:h-12 sm:w-12" data-testid="card-airline-logos" title={airlineNames(flight).join(" + ")}>
        <AirlineLogo airline={first.name} code={first.code} className={cn(small, "left-0 top-0")} />
        <AirlineLogo airline={second.name} code={second.code} className={cn(small, "bottom-0 right-0")} />
      </span>
    );
  }
  return (
    <AirlineLogo airline={airlineLabel(flight)} flightNumber={flight.flight_number ?? undefined} code={flight.airline_code}
      className="h-11 w-11 rounded-xl sm:h-12 sm:w-12" />
  );
}

/** "Doha, Qatar (DOH)" and, when the gateway sent each flight's times, "02h 45m · lands 06:00, leaves 08:45". */
function stayLines(stay: Stay) {
  const place = stayPlace(stay);
  const where = place === stay.code ? place : `${place} (${stay.code})`;
  const length = formatDuration(stay.minutes);
  const when = stay.arrival && stay.departure ? stayTimes(stay.arrival, stay.departure) : null;
  return [where, length ? [length, when].filter(Boolean).join(" · ") : "Stay time not available"];
}
/** "lands 06:00, leaves 08:45"; with the dates when the stay runs overnight ("lands 22:00 on 5 Dec, leaves 01:30 on 6 Dec"). */
function stayTimes(arrival: string, departure: string) {
  if (arrival.slice(0, 10) === departure.slice(0, 10)) return `lands ${time(arrival)}, leaves ${time(departure)}`;
  const short = (local: string) => (day(local) ? ` on ${day(local).replace(/ \d{4}$/, "")}` : "");
  return `lands ${time(arrival)}${short(arrival)}, leaves ${time(departure)}${short(departure)}`;
}

function FlightDetails({ journey, flight, stays }: { journey: JourneyView; flight: FlightView; stays: Stay[] }) {
  const rows: [string, string | null][] = [
    ["Airline", airlineNames(flight).join(" + ")],
    ["Flight", flight.flight_number ?? null],
    ["From", journey.origin],
    ["To", journey.destination],
    ["Departs", flight.departure_local ? `${day(flight.departure_local)} ${time(flight.departure_local)}` : null],
    ["Arrives", flight.arrival_local ? `${day(flight.arrival_local)} ${time(flight.arrival_local)}` : null],
    ["Duration", formatDuration(flight.duration_minutes)],
    ["Stops", stopsLabel(flight)],
  ];
  // #85: each stay's place with its country, how long, and when the passenger lands and leaves.
  const stayRows = stays.map((stay, index) => [stays.length > 1 ? `Stay ${index + 1}` : "Stay", stayLines(stay)] as const);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="control-sm" className="shrink-0">Flight details</Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] w-[calc(100%-2rem)] max-w-lg flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle className="text-section">Flight details</DialogTitle>
        </DialogHeader>
        <dl className="grid min-h-0 grid-cols-[minmax(6rem,8rem)_minmax(0,1fr)] overflow-y-auto text-body">
          {rows.map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="border-b border-border py-2 font-semibold text-foreground">{name}</dt>
              {name === "Airline" ? (
                // #88: the airline's logo next to its name (Travelian's logo file, else the IATA code badge).
                <dd className="flex min-w-0 items-center gap-2 border-b border-border py-1.5 text-foreground">
                  <AirlineLogo airline={airlineLabel(flight)} flightNumber={flight.flight_number ?? undefined} code={flight.airline_code} className="h-8 w-8 rounded-lg" />
                  <span className="min-w-0 break-words" title={value ?? undefined}>{value}</span>
                </dd>
              ) : (
                <dd className={cn("min-w-0 truncate border-b border-border py-2", value ? "text-foreground" : "text-muted-foreground")} title={value ?? undefined}>{value ?? "Not available"}</dd>
              )}
            </div>
          ))}
          {stayRows.map(([name, [where, how]]) => (
            <div key={name} className="contents">
              <dt className="border-b border-border py-2 font-semibold text-foreground">{name}</dt>
              <dd className="min-w-0 border-b border-border py-2 text-foreground">
                <span className="block break-words">{where}</span>
                <span className="block text-label text-muted-foreground">{how}</span>
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

/** A missing value is a dash (its meaning for screen readers), never a "not available" sentence. */
/** Short form with a bag icon; full words on hover and for screen readers (#36). */
function BaggageCell({ fare }: { fare: FareView }) {
  const baggage = fareBaggage(fare);
  return (
    <span className={cn("flex min-w-0 items-center gap-1", !baggage.known && "text-muted-foreground")} title={baggage.detail}>
      <Luggage aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate" aria-hidden="true">{underBaggageLabel(baggage.short)}</span>
      <span className="sr-only">{baggage.detail}</span>
    </span>
  );
}

function Missing({ value, fallback }: { value?: string | null; fallback?: string }) {
  if (!value && fallback) return <span className="text-muted-foreground">{fallback}</span>;
  if (!value) return <span className="text-muted-foreground"><span aria-hidden="true">—</span><span className="sr-only">Not available</span></span>;
  return <span className="line-clamp-2 break-words" title={value}>{value}</span>;
}

/** #89: the total duration above the line, the stops and stays under it, and a line that runs the full width from the
 *  departure time to the arrival time, with a dot at each end and one per stop. */
function RouteLine({ total, below, stops }: { total: string | null; below: string | null; stops: number }) {
  return (
    <div className="flex min-w-0 flex-col items-stretch gap-1 text-center" data-route-line>
      <span className="truncate text-label font-medium text-foreground">{total ?? <><span aria-hidden="true">—</span><span className="sr-only">Duration not available</span></>}</span>
      <span className="relative flex h-2 items-center" aria-hidden="true">
        <span className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-muted-foreground/50" />
        <span className="relative z-10 flex w-full items-center justify-between">
          {Array.from({ length: stops + 2 }, (_, index) => (
            <span key={index} className={cn("h-2 w-2 rounded-full", index === 0 || index === stops + 1 ? "bg-muted-foreground" : "border border-muted-foreground bg-card")} />
          ))}
        </span>
      </span>
      <span className="truncate text-label text-muted-foreground" title={below ?? undefined}>{below ?? "—"}</span>
    </div>
  );
}

/** Issue 113: several travelers: the gateway's total for all of them. No "per adult" wording on the admin (issue 80);
 *  without a gateway total (a passenger type the supplier didn't price), the selling price as before. */
function FarePrice({ fare, travelers }: { fare: Pick<FareView, "selling_price" | "total_price" | "passenger_prices">; travelers: number }) {
  if (travelers > 1 && fare.total_price) {
    const count = fare.passenger_prices?.reduce((sum, row) => sum + row.count, 0) || travelers;
    return (
      <span className="inline-flex flex-col items-end">
        <span className="font-semibold text-foreground">{formatMoney(fare.total_price)}</span>
        <span className="text-label text-muted-foreground">total for {count} travelers</span>
      </span>
    );
  }
  return <span className="font-semibold text-foreground">{fare.selling_price ? formatMoney(fare.selling_price) : ""}</span>;
}

function FlightCard({ journey, flight, data, renderFareAction, actionNotes, travelers = 1 }: {
  journey: JourneyView; flight: FlightView; data: FlightSearchView; renderFareAction?: FlightsSearchProps["renderFareAction"]; actionNotes?: string[];
  /** Travelers searched: with more than one, the price is the gateway's total for all of them (issue 113). */
  travelers?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const fares = expanded ? flight.fares : flight.fares.slice(0, VISIBLE_FARES);
  const airports = useAirports();
  const stays = flightStays(flight, airports);
  const total = formatDuration(flight.duration_minutes);
  const below = stopsShortLine(flight, stays);
  const showsProvider = flight.fares.some(fare => fare.supplier);
  const isPhone = useIsAgencyPhone();
  return (
    <article aria-label={`${airlineLabel(flight)} ${flight.flight_number ?? ""}`} className="min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 lg:grid-cols-[auto_minmax(8rem,12rem)_minmax(0,1fr)_auto]">
        <span className="col-start-1 row-start-1"><FlightAirlineLogo flight={flight} /></span>
        <div className="col-start-2 row-start-1 min-w-0">
          {airlineNames(flight).map((name, index) => (
            <p key={name} className="truncate font-semibold text-foreground" title={name}>{index > 0 && "+ "}{name}</p>
          ))}
          <p className="truncate text-label text-muted-foreground">{flight.flight_number ?? "—"}</p>
        </div>
        <div className="col-span-3 col-start-1 row-start-2 grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 lg:col-span-1 lg:col-start-3 lg:row-start-1">
          <div className="min-w-0">
            <p className="text-section font-semibold tabular-nums text-foreground">{time(flight.departure_local)}</p>
            <p className="truncate text-label text-muted-foreground">{day(flight.departure_local)} · {journey.origin}</p>
          </div>
          <RouteLine total={total} below={below} stops={Math.max(stays.length, flight.stops ?? 0)} />
          <div className="min-w-0 text-right">
            <p className="text-section font-semibold tabular-nums text-foreground">{time(flight.arrival_local)}</p>
            <p className="truncate text-label text-muted-foreground">{day(flight.arrival_local)} · {journey.destination}</p>
          </div>
        </div>
        <div className="col-start-3 row-start-1 lg:col-start-4">
          <FlightDetails journey={journey} flight={flight} stays={stays} />
        </div>
      </div>
      {/* Phones (issue 470): each fare is a stacked card, so its price and buttons are on screen without sideways scrolling. */}
      {isPhone ? (
        <ul aria-label="Fares" className="flex flex-col">
          {fares.map(fare => {
            const refundable = isRefundable(fare);
            return (
              <li key={fare.id} className="flex min-w-0 flex-col gap-2 border-t border-border px-3 py-3 text-table">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <p className="min-w-0 break-words font-semibold text-foreground">{fare.name}</p>
                  <p className="shrink-0 text-right tabular-nums">{fare.selling_price ? <FarePrice fare={fare} travelers={travelers} /> : <Missing value={null} />}</p>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-label">
                  <span className="flex min-w-0 max-w-full"><BaggageCell fare={fare} /></span>
                  <Missing value={fare.meal} fallback="No Meal" />
                  {refundable !== null && <StatusBadge severity={refundable ? "fine" : "critical"}>{refundable ? "Refundable" : "Non-refundable"}</StatusBadge>}
                  {fare.test && <StatusBadge severity="action">Test flight</StatusBadge>}
                  {fare.testing && <StatusBadge severity="action">Testing</StatusBadge>}
                </div>
                {fare.supplier && <p className="truncate text-label text-muted-foreground" title={fare.supplier}>Provider: {fare.supplier}</p>}
                {renderFareAction && <div className="[&>div>button]:flex-1">{renderFareAction({ journey, flight, fare }, data)}</div>}
              </li>
            );
          })}
        </ul>
      ) : (
      <div className="relative max-lg:overflow-x-auto">
        <table className="w-full border-collapse text-table max-lg:min-w-[52rem]">
          <thead>
            <tr className="bg-muted text-left">
              {/* #78: no "Hold left" column (the gateway still sends fare.time_limit); Provider only for viewers sent provider names. */}
              {["Fare", "Meal", "Baggage", "Refund", ...(showsProvider ? ["Provider"] : [])].map(column => (
                <th key={column} scope="col" className="h-table-header px-2.5 font-semibold text-foreground">{column}</th>
              ))}
              <th scope="col" className="h-table-header px-2.5 text-right font-semibold text-foreground">Price</th>
              {renderFareAction && <th scope="col" className="h-table-header px-2.5 text-right font-semibold text-foreground">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {fares.map(fare => {
              const refundable = isRefundable(fare);
              return (
                <tr key={fare.id} className="border-t border-border align-middle">
                  <td className="px-2.5 py-2 font-semibold text-foreground">
                    {fare.name}
                    {fare.test && <StatusBadge severity="action" className="mt-1 flex w-fit">Test flight</StatusBadge>}
                    {fare.testing && <StatusBadge severity="action" className="mt-1 flex w-fit">Testing</StatusBadge>}
                  </td>
                  <td className="max-w-[9rem] px-2.5 py-2"><Missing value={fare.meal} fallback="No Meal" /></td>
                  <td className="max-w-[9rem] px-2.5 py-2"><BaggageCell fare={fare} /></td>
                  <td className="max-w-[9rem] px-2.5 py-2">
                    {refundable === null ? <Missing value={null} />
                      : <StatusBadge severity={refundable ? "fine" : "critical"}>{refundable ? "Refundable" : "Non-refundable"}</StatusBadge>}
                  </td>
                  {showsProvider && (
                    <td className="max-w-[10rem] px-2.5 py-2">
                      {fare.supplier ? <span className="block truncate text-label text-muted-foreground" title={fare.supplier}>{fare.supplier}</span> : <Missing value={null} />}
                    </td>
                  )}
                  <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">
                    {fare.selling_price ? <FarePrice fare={fare} travelers={travelers} /> : <Missing value={null} />}
                  </td>
                  {renderFareAction && <td className="px-2.5 py-2 text-right">{renderFareAction({ journey, flight, fare }, data)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
      {renderFareAction && actionNotes?.length ? (
        <p className="border-t border-border px-3 py-2 text-label text-muted-foreground">{actionNotes.join(" · ")}</p>
      ) : null}
      {flight.fares.length > VISIBLE_FARES && (
        <button type="button" onClick={() => setExpanded(!expanded)} className="w-full border-t border-border py-2 text-body font-medium text-teal hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {expanded ? "Show fewer fares" : `Show ${flight.fares.length - VISIBLE_FARES} more fares`}
        </button>
      )}
    </article>
  );
}

/** Multi-city results: one card per itinerary (the flights sold together, one per searched flight) with its
 *  whole-trip fares, cheapest itinerary first (the gateway's order). */
function ItineraryResults({ data, search, renderItineraryAction, actionNotes }: {
  data: FlightSearchView; search: FlightSearch; renderItineraryAction?: FlightsSearchProps["renderItineraryAction"]; actionNotes?: string[];
}) {
  const agencyPhone = useIsAgencyPhone();
  const itineraries = data.itineraries ?? [];
  const providerFailed = Boolean(data.notice) || Boolean(data.providers?.some(provider => provider.status === "failed"));
  const [shown, setShown] = useState(VISIBLE_ITINERARIES);
  const travelers = search.adults + search.children + search.infants;
  const legs = tripLegs(search);
  const route = legs.map(leg => `${leg.from} → ${leg.to}`).join(" · ");
  return (
    <div className={cn("flex min-w-0 flex-col gap-3", agencyPhone && PHONE_TARGETS)}>
      <StatusLine data={data} />
      <section aria-label="Results" className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-section font-semibold text-foreground">Results</h2>
          <p className="min-w-0 truncate text-body text-muted-foreground" title={route}>{route}</p>
          {data.notice && <p className="text-body text-status-action-text">{data.notice}</p>}
        </div>
        {itineraries.length === 0 && search.trip === "multicity" && (
          providerFailed ? (data.notice ? null : <p className="py-2 text-body text-status-action-text">Some results may be missing.</p>)
            : <p className="py-2 text-body text-muted-foreground">No multi-city fares were found for these flights and dates. Try other dates or airports.</p>
        )}
        {itineraries.slice(0, shown).map(itinerary => (
          <ItineraryCard key={itinerary.id} itinerary={itinerary} data={data} legs={legs} labels={search.trip === "roundtrip" ? ["Outbound", "Return"] : undefined} travelers={travelers}
            renderItineraryAction={renderItineraryAction} actionNotes={actionNotes} />
        ))}
        {itineraries.length > shown && (
          <Button size="control" type="button" variant="outline" onClick={() => setShown(shown + VISIBLE_ITINERARIES)}>
            Show more ({itineraries.length - shown} left)
          </Button>
        )}
      </section>
    </div>
  );
}

const VISIBLE_ITINERARIES = 20;

function ItineraryCard({ itinerary, data, legs, labels, travelers, renderItineraryAction, actionNotes }: {
  itinerary: ItineraryView; data: FlightSearchView; legs: SearchLeg[]; travelers: number;
  /** Row labels (round trip: Outbound, Return); "Flight N" otherwise. */
  labels?: string[];
  renderItineraryAction?: FlightsSearchProps["renderItineraryAction"]; actionNotes?: string[];
}) {
  const airports = useAirports();
  const name = itinerary.flights.map(flight => `${airlineLabel(flight)} ${flight.flight_number ?? ""}`.trim()).join(", ");
  return (
    <article aria-label={name} className="min-w-0 overflow-hidden rounded-xl border border-border bg-card shadow-card">
      {itinerary.flights.map((flight, index) => {
        const journey: JourneyView = {
          direction: labels && index > 0 ? "return" : "outbound", origin: legs[index]?.from ?? "", destination: legs[index]?.to ?? "", flights: [],
        };
        const label = labels?.[index] ?? `Flight ${index + 1}`;
        const stays = flightStays(flight, airports);
        return (
          <div key={`${flight.id}-${index}`} className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 lg:grid-cols-[4.5rem_auto_minmax(8rem,12rem)_minmax(0,1fr)_auto]", index > 0 && "border-t border-border")}>
            <p className="col-span-3 col-start-1 row-start-1 text-label font-semibold text-muted-foreground lg:col-span-1">{label}</p>
            <span className="col-start-1 row-start-2 lg:col-start-2 lg:row-start-1"><FlightAirlineLogo flight={flight} /></span>
            <div className="col-start-2 row-start-2 min-w-0 lg:col-start-3 lg:row-start-1">
              {airlineNames(flight).map((airline, at) => (
                <p key={airline} className="truncate font-semibold text-foreground" title={airline}>{at > 0 && "+ "}{airline}</p>
              ))}
              <p className="truncate text-label text-muted-foreground">{flight.flight_number ?? "—"}</p>
            </div>
            <div className="col-span-3 col-start-1 row-start-3 grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 lg:col-span-1 lg:col-start-4 lg:row-start-1">
              <div className="min-w-0">
                <p className="text-section font-semibold tabular-nums text-foreground">{time(flight.departure_local)}</p>
                <p className="truncate text-label text-muted-foreground">{day(flight.departure_local)} · {journey.origin}</p>
              </div>
              <RouteLine total={formatDuration(flight.duration_minutes)} below={stopsShortLine(flight, stays)} stops={Math.max(stays.length, flight.stops ?? 0)} />
              <div className="min-w-0 text-right">
                <p className="text-section font-semibold tabular-nums text-foreground">{time(flight.arrival_local)}</p>
                <p className="truncate text-label text-muted-foreground">{day(flight.arrival_local)} · {journey.destination}</p>
              </div>
            </div>
            <div className="col-start-3 row-start-2 lg:col-start-5 lg:row-start-1"><FlightDetails journey={journey} flight={flight} stays={stays} /></div>
          </div>
        );
      })}
      <FarePicker itinerary={itinerary} data={data} legs={legs} labels={labels} travelers={travelers}
        renderItineraryAction={renderItineraryAction} actionNotes={actionNotes} />
    </article>
  );
}

/** A fare per flight, as SooperFare's own site offers it: one tab per flight (LHE → KHI, KHI → LHE), that flight's fares
 *  as cards, and the gateway's total for the fares chosen. The gateway sends every allowed combination with its price
 *  (each flight's fare keeps its ID in all of them); the page only finds the combination chosen, it never adds prices. */
function FarePicker({ itinerary, data, legs, labels, travelers, renderItineraryAction, actionNotes }: {
  itinerary: ItineraryView; data: FlightSearchView; legs: SearchLeg[]; labels?: string[]; travelers: number;
  renderItineraryAction?: FlightsSearchProps["renderItineraryAction"]; actionNotes?: string[];
}) {
  const priced = itinerary.fares.filter(fare => fare.selling_price);
  const [chosen, setChosen] = useState<string[]>(() => priced[0]?.fare_ids ?? itinerary.fares[0]?.fare_ids ?? []);
  const [tab, setTab] = useState(0);
  const find = (ids: string[]) => itinerary.fares.find(fare => fare.fare_ids.every((id, index) => id === ids[index]));
  const selected = find(chosen);
  // Each flight's fares, once each (in the gateway's order, so the cheapest first).
  const perLeg = itinerary.flights.map((_, index) => {
    const seen = new Map<string, ItineraryFareView["legs"][number]>();
    for (const fare of itinerary.fares) if (!seen.has(fare.fare_ids[index])) seen.set(fare.fare_ids[index], fare.legs[index]);
    return [...seen.entries()];
  });
  /** Choosing a fare on one flight: keep the others when that combination is sold, else the cheapest that has it. */
  const choose = (index: number, id: string) => {
    const keep = find(chosen.map((value, at) => (at === index ? id : value)));
    const next = keep ?? itinerary.fares.find(fare => fare.fare_ids[index] === id && fare.selling_price) ?? itinerary.fares.find(fare => fare.fare_ids[index] === id);
    if (next) setChosen(next.fare_ids);
  };
  const legLabel = (index: number) => labels?.[index] ?? `Flight ${index + 1}`;
  const route = (index: number) => `${legs[index]?.from ?? ""} → ${legs[index]?.to ?? ""}`;
  const tabId = `${itinerary.id}-fare-tab`;
  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-border bg-muted/40 px-3 py-3">
      <div role="tablist" aria-label="Choose a fare for each flight" className="flex flex-wrap gap-2">
        {itinerary.flights.map((_, index) => (
          <button key={index} type="button" role="tab" id={`${tabId}-${index}`} aria-selected={tab === index} aria-controls={`${tabId}-panel`}
            onClick={() => setTab(index)}
            className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              tab === index ? "border-primary bg-card text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
            <span className="sr-only">{legLabel(index)}: </span>{route(index)}
          </button>
        ))}
      </div>
      <div role="radiogroup" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${tab}`} className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {perLeg[tab]?.map(([id, leg]) => {
          const on = chosen[tab] === id;
          const bags = baggageText(leg.baggage, leg.baggage_detail);
          const withThis = find(chosen.map((value, at) => (at === tab ? id : value)));
          return (
            <button key={id} type="button" role="radio" aria-checked={on} onClick={() => choose(tab, id)}
              className={cn("flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50")}>
              <span className="flex min-w-0 items-center justify-between gap-2">
                <span className="truncate font-semibold text-foreground" title={leg.name}>{leg.name}</span>
                {on && <span className="shrink-0 text-label font-medium text-status-fine-text">Selected</span>}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 text-label text-foreground" title={bags.detail}>
                <Luggage className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{underBaggageLabel(bags.short)}</span>
              </span>
              {leg.refundable === null || leg.refundable === undefined ? <span className="text-label text-muted-foreground">Refund: check fare rules</span>
                : <span><StatusBadge severity={leg.refundable ? "fine" : "critical"}>{leg.refundable ? "Refundable" : "Non-refundable"}</StatusBadge></span>}
              <span className="text-label text-muted-foreground">
                {withThis?.selling_price
                  ? <>Trip total with this fare: <span className="font-semibold tabular-nums text-foreground">{formatMoney(travelers > 1 && withThis.total_price ? withThis.total_price : withThis.selling_price)}</span></>
                  : "Sold with other fares on the other flights"}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-3">
        <dl className="flex min-w-0 flex-col gap-0.5 text-label">
          {itinerary.flights.map((_, index) => (
            <div key={index} className="flex min-w-0 gap-1.5">
              <dt className="shrink-0 text-muted-foreground">{route(index)}:</dt>
              <dd className="truncate font-medium text-foreground">{selected?.legs[index]?.name ?? "—"}</dd>
            </div>
          ))}
          {selected?.supplier && (
            <div className="flex min-w-0 gap-1.5"><dt className="text-muted-foreground">Provider:</dt><dd className="truncate text-foreground">{selected.supplier}</dd></div>
          )}
          {selected?.test && <div><dt className="sr-only">Fare type</dt><dd><StatusBadge severity="action">Test flight</StatusBadge></dd></div>}
          {selected?.testing && <div><dt className="sr-only">Status</dt><dd><StatusBadge severity="action">Testing</StatusBadge></dd></div>}
        </dl>
        <div className="flex items-center gap-3">
          <div className="text-right tabular-nums">
            <p className="text-label text-muted-foreground">Total</p>
            {selected?.selling_price ? <FarePrice fare={selected} travelers={travelers} /> : <Missing value={null} />}
          </div>
          {renderItineraryAction && selected && renderItineraryAction({ itinerary, fare: selected }, data)}
        </div>
      </div>
      {renderItineraryAction && actionNotes?.length ? <p className="text-label text-muted-foreground">{actionNotes.join(" · ")}</p> : null}
    </div>
  );
}
