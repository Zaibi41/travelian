import { todayIso } from "@/lib/admin-search/date-display";
import { Fragment, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { GroupFareCalendar, type CalendarDay } from "@/components/GroupFareCalendar";
import { useFareCalendars } from "@/hooks/use-flight-fares";
import { gatewayGet } from "@/lib/gateway/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SearchExpiredDialog } from "@/components/SearchExpiredDialog";
import { searchDeadline, useDeadlinePassed } from "@/lib/search-expiry";
import { format, parseISO } from "date-fns";
import { Compass, FileText, Info, MoreHorizontal, Share2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TripTypeControl } from "@/components/TripTypeControl";
import { SectorPickerDialog } from "@/components/group-ticketing/SectorPickerDialog";
import { GROUP_TRIP_TABS, type AvailableSector, type GroupTripTab } from "@/lib/group-ticketing";
import { QuoteDialog } from "@/components/admin/search/QuoteDialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { Skeleton } from "@/components/ui/skeleton";
import { DashboardErrorNotice } from "@/components/admin/dashboard/DashboardStates";
import { GroupTravelersPicker } from "@/components/admin/search/GroupTravelersPicker";
import { DayFirstDateField } from "@/components/ui/day-first-date-field";
import { FieldLabel, RouteRow, SearchSubmitButton } from "@/components/admin/ui/search-form";
import { SectorAirportSelect } from "@/components/admin/ui/SectorAirportSelect";
import { StatusBadge } from "@/components/ui/status-badge";
import { AirlineLogo } from "@/components/ui/airline-logo";
import { returnBaggage, underBaggageLabel } from "@/lib/baggage";
import { cn } from "@/lib/utils";
import { GatewayError, gatewayAssetUrl } from "@/lib/gateway/client";
import { GROUP_FARE_NOTICE, GROUP_FARE_REFUND } from "@/lib/group-fare-terms";
import { Notice } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { groupShareMessage, whatsappShareUrl } from "@/lib/admin-search/share";
import { useSiteContact } from "@/lib/site-switches";
import { formatMoney } from "@/lib/admin-bookings/format";
import { groupHoldFormPath } from "@/lib/admin-search/group-holds";
import {
  fetchGroupInventory, groupTravelerCount, inventoryOptions, inventorySectorsByTab, isCompleteSearch, parseGroupSearch, resultRows, searchGroupFares, writeGroupSearch,
  type GroupResultRow, type GroupSearch,
} from "@/lib/admin-search/group-ticketing";

/** The sector a search is on: its picked route as flown, else From-To ("" when either is empty). */
const sectorKey = (search: GroupSearch) => search.route ?? (search.from && search.to ? `${search.from}-${search.to}` : "");
/** Shown under a disabled Hold seats when the gateway gave no reason of its own. */
const HOLD_OFF_REASON = "Holding isn't available for this provider";
/** gateway issue 105 (owner, 12 Dec 2026): holds stay adults only; children and infants are confirmed with the supplier. */
const KIDS_HOLD_REASON = "Holds are for adults only. Confirm child and infant seats with the supplier.";
const errorMessage = (error: unknown) =>
  error instanceof GatewayError ? error.message : "Group fares couldn't be loaded. Try again in a few minutes.";

/** The (i) beside a short price note: the full sentence, on hover with a mouse and on tap or Enter. */
function PriceInfo({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const hover = (next: boolean) => (event: React.PointerEvent) => { if (event.pointerType === "mouse") setOpen(next); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger type="button" aria-label={text} onPointerEnter={hover(true)} onPointerLeave={hover(false)}
        // Open only, so a click after hovering doesn't shut it again; outside click and Escape close it.
        onClick={event => { event.preventDefault(); setOpen(true); }}
        className="-my-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-status-action-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Info className="h-4 w-4" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent className="w-56 p-3 text-table text-foreground" onOpenAutoFocus={event => event.preventDefault()}>{text}</PopoverContent>
    </Popover>
  );
}

/** gateway issue 105: each searched type at its own price; never an adult price for a child or infant. With no price for
 *  any of them the row says only "Adult fare only". */
function PartyPrices({ row, search }: { row: GroupResultRow; search: GroupSearch }) {
  const types = [
    search.children ? { label: "Child", price: row.childPrice } : null,
    search.infants ? { label: "Infant", price: row.infantPrice } : null,
  ].filter(type => type !== null);
  const missing = types.filter(type => !type.price).map(type => type.label.toLowerCase());
  const info = missing.length ? <PriceInfo text={`No ${missing.join(" or ")} price for this flight. Confirm with the supplier.`} /> : null;
  if (missing.length === types.length) {
    return <span className="flex items-center whitespace-nowrap text-label text-status-action-text">Adult fare only{info}</span>;
  }
  return (
    <>
      {types.map(type => (
        <span key={type.label} className="flex items-center whitespace-nowrap text-label text-foreground">
          {type.label} {type.price ? formatMoney(type.price) : "no price"}{type.price ? null : info}
        </span>
      ))}
      {row.partyTotal ? <span className="block text-label font-semibold text-foreground">Total {formatMoney(row.partyTotal)}</span> : null}
    </>
  );
}

/** Travelian's own logo file first, then the gateway-served logo (never the supplier's host), then the airline code. */
function GroupAirlineLogo({ row }: { row: GroupResultRow }) {
  return (
    <AirlineLogo
      airline={row.airline ?? ""}
      flightNumber={row.flightNumber ?? undefined}
      imageUrl={gatewayAssetUrl(row.logoUrl)}
      className="h-9 w-9 rounded-xl sm:h-10 sm:w-10"
    />
  );
}

/** " 06:40–10:05", " 06:40", or "" when the provider sent no time. */
function times(departs?: string | null, arrives?: string | null) {
  if (!departs) return "";
  return arrives ? ` ${departs}–${arrives}` : ` ${departs}`;
}

function departure(value?: string | null) {
  if (!value) return "—";
  const date = parseISO(value);
  return Number.isFinite(date.getTime()) ? format(date, "d MMM yyyy") : value;
}

/** A fare's other actions behind one ⋯ button, so Hold seats stays the main one. */
function FareActions({ row, size, phone, quoteOff, onQuote }: {
  row: GroupResultRow; size: "control" | "control-sm"; phone: Parameters<typeof groupShareMessage>[1]; quoteOff: boolean; onQuote: () => void;
}) {
  const fare = `${row.airline ?? "group fare"} ${departure(row.departureDate)}`;
  return (
    // Not modal: the quote dialog opened from the menu then takes focus and clicks normally.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size={size} className="w-11 shrink-0 px-0" aria-label={`Actions for ${fare}`} title="More actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem asChild className="min-h-11 gap-2">
          <a href={whatsappShareUrl(groupShareMessage(row, phone))} target="_blank" rel="noopener noreferrer"
            aria-label={`Share ${fare} on WhatsApp`} title="Send the fare details and price on WhatsApp">
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />Share
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem className="min-h-11 gap-2" disabled={quoteOff} onSelect={onQuote}
          title={quoteOff ? "Price not available" : "Save this fare as a quotation to share with the customer"}
          aria-label={`Create quote for ${row.airline ?? "group fare"} ${departure(row.departureDate)}`}>
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />Create quote
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Search > Group Ticketing (spec 6; mockup PDF docs/2026-11-14 page 9), on the gateway's real
// group inventory (Skypass and Dhillu & Sahi). Hidden until the gateway provides them
// (docs/backend-todo.md): the Available providers, Search expiry and Quotes pending cards;
// Hold rule; Book and Quote. Children and Infants are priced per type (gateway issue 105); holds stay adults only. The price is the
// listing's per-adult price with Travelian's markup. Hold seats opens the traveler details page
// with the fare and this search in the URL; it is off, with the reason, where the provider can't hold. The results scroll area is
// `relative` so the sr-only "Action" header stays inside it (an absolutely positioned element would
// otherwise widen the page at 390px).
export function GroupTicketingSearch() {
  const navigate = useNavigate();
  const isPhone = useIsMobile();
  const contact = useSiteContact(); // Travelian's WhatsApp number for the Share message (issue 331)
  const [params, setParams] = useSearchParams();
  const search = parseGroupSearch(params);
  // Create quote: the gateway prices the fare for this role and the travelers searched.
  const [quote, setQuote] = useState<{ ticketId: string; label: string } | null>(null);
  const [draft, setDraft] = useState<GroupSearch>(search);
  const paramsKey = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-sync the form when the URL changes
  useEffect(() => setDraft(parseGroupSearch(params)), [paramsKey]);

  const inventory = useQuery({
    queryKey: ["admin-search", "group-inventory"],
    queryFn: ({ signal }) => fetchGroupInventory({ signal }),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const results = useQuery({
    queryKey: ["admin-search", "group-search", search.from, search.to, search.date, search.adults, search.children, search.infants],
    queryFn: ({ signal }) => (isCompleteSearch(search) ? searchGroupFares(search, { signal }) : Promise.reject(new Error("incomplete"))),
    enabled: isCompleteSearch(search),
    staleTime: 60_000,
    retry: 1,
    // issue 394: coming back to an old tab shows the expiry popup, not silently replaced results.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // B7: the fare calendar for the chosen sector (real supplier prices only, D33), and the same calendar for the sector
  // being chosen, inside the Departure Date popup (as on the website's group search). #55: no cache; each loads in the
  // background once From and To are set (debounced, a change aborts the old request) and is kept only while this
  // form shows that sector. When both are the same sector, one request serves both.
  const sectorChosen = Boolean(search.from && search.to);
  const draftSector = Boolean(draft.from && draft.to);
  const calendarKey = (from: string | undefined, to: string | undefined, party: GroupSearch) => (from && to ? `${from}-${to}-${groupTravelerCount(party)}` : null);
  const searchKey = calendarKey(search.from, search.to, search);
  const draftKey = calendarKey(draft.from, draft.to, draft);
  const fareCalendar = useFareCalendars([searchKey, draftKey], (key, signal) => {
    const [origin, destination, travelers] = key.split("-");
    // Seats needed: every traveler (the gateway leaves out dates with fewer seats left).
    return gatewayGet("/v1/group-ticketing/calendar", { origin, destination, adults: Number(travelers) }, { signal }) as Promise<{ days: CalendarDay[] }>;
  });
  const calendar = fareCalendar(searchKey);
  const draftCalendar = fareCalendar(draftKey);

  const options = inventoryOptions(inventory.data?.data ?? []);
  // The sectors as the website lists them: every route as flown (ISB → MCT → RUH is its own sector), no fare counts.
  const sectors = inventorySectorsByTab(inventory.data?.data ?? []);
  const airports = (side: "from" | "to") => [...new Set(options.sectors.map(sector => sector[side]))].sort();
  const commit = (next: GroupSearch) => setParams(writeGroupSearch(params, next), { replace: true });
  // An old link without a tab shows both kinds; a fare with a return flight is an Umrah group (issue 553).
  const rows = (results.data ? resultRows(results.data.data, search.route) : [])
    .filter(row => !search.type || (row.returnLeg ? "umrah" : "oneway") === search.type);
  const tab: GroupTripTab = draft.type ?? "oneway";
  const pickSector = (sector: AvailableSector, type: GroupTripTab) => {
    const next = { ...draft, type, from: sector.from, to: sector.to, route: sector.sector };
    setDraft(next);
    commit(next);
  };
  const withKids = Boolean(search.children || search.infants);
  const canSearch = isCompleteSearch(draft);
  // issue 394: the validity runs unseen; when it ends, one popup asks for a new search.
  const passed = useDeadlinePassed(rows.length > 0 ? searchDeadline(results.dataUpdatedAt, results.data) : null);
  const expired = passed && isCompleteSearch(search) && !results.isFetching && !results.error;
  const queryClient = useQueryClient();
  const searchAgain = () => {
    setQuote(null);
    void queryClient.resetQueries({ queryKey: ["admin-search", "group-search"] });
  };

  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <SearchExpiredDialog open={expired} onSearchAgain={searchAgain} onHome={() => navigate("/admin/bookings/new")} />
      <section aria-label="Search group fares" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
        <form
          id="group-search-form"
          className="admin-search-form flex min-w-0 flex-col gap-3"
          onSubmit={event => {
            event.preventDefault();
            if (!canSearch) return;
            // The same search again (an expired one, say) keeps the same address, so it has to be asked for again.
            const asked = (value: GroupSearch) => JSON.stringify([value.from, value.to, value.date, value.adults, value.children, value.infants]);
            if (asked(draft) === asked(search)) void results.refetch();
            commit({ ...draft, type: tab });
          }}
        >
          {/* Line 1, as Search > Flights: the tabs, Travelers and every available sector. */}
          <div className="flex flex-wrap items-center gap-2">
            <TripTypeControl<GroupTripTab> radio options={GROUP_TRIP_TABS} buttonClassName="h-11 text-body sm:h-8" value={tab}
              onChange={type => setDraft({ ...draft, type })} />
            <GroupTravelersPicker value={draft} onChange={party => setDraft({ ...draft, ...party })} />
            <SectorPickerDialog sectors={sectors} status={inventory.error ? "error" : inventory.isPending ? "loading" : "ready"}
              selected={sectorKey(draft)} onPick={pickSector}>
              <Button type="button" variant="outline" size="control-sm" className="gap-1.5 max-sm:flex-1">
                <Compass className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />All available sectors
              </Button>
            </SectorPickerDialog>
          </div>
          {/* The same field row as Search > Flights (theme.css, .admin-search-row): From and To (limited to the
              available sectors) with the round swap, Departure Date and the search button. */}
          <div className="admin-search-row">
            <div data-size="route" className="min-w-0">
              <RouteRow
                from={<SectorAirportSelect id="group-from" label="From" placeholder="Origin" icon="departure" codes={airports("from")} value={draft.from}
                  onChange={from => setDraft({ ...draft, from, route: undefined })} />}
                to={<SectorAirportSelect id="group-to" label="To" placeholder="Destination" icon="arrival" codes={airports("to")} value={draft.to}
                  onChange={to => setDraft({ ...draft, to, route: undefined })} />}
                onSwap={() => setDraft({ ...draft, from: draft.to, to: draft.from, route: undefined })}
              />
            </div>
            <div data-size="date" className="flex min-w-0 flex-col gap-1">
              <div className="flex items-baseline gap-1"><FieldLabel htmlFor="group-date">Departure Date</FieldLabel><span className="text-label font-normal text-muted-foreground">· optional</span></div>
              <DayFirstDateField id="group-date" variant="search" calendarTitle="Select departure date" placeholder="All departure dates" min={todayIso()} value={draft.date} onChange={date => setDraft({ ...draft, date })}
                fares={draftSector ? draftCalendar : undefined} />
            </div>
            <div data-size="submit"><SearchSubmitButton label="Search group fares" disabled={!canSearch} /></div>
          </div>
        </form>
        {inventory.error && <DashboardErrorNotice message={errorMessage(inventory.error)} />}
      </section>
      {sectorChosen && calendar.status === "ready" && (
        <GroupFareCalendar
          days={calendar.days}
          selected={search.date}
          caption={`Fare calendar · ${search.from} → ${search.to}`}
          onPick={date => commit({ ...search, date })}
        />
      )}

      {isCompleteSearch(search) && (
        <section aria-label="Results" className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
          <div>
            <h2 className="text-section font-semibold text-foreground">Results</h2>
            <p className="text-body text-muted-foreground">Prices are per adult, from the provider's listing.</p>
          </div>
          {results.error ? (
            <DashboardErrorNotice message={errorMessage(results.error)} />
          ) : results.isPending ? (
            <div className="flex flex-col gap-1.5" aria-busy="true" aria-label="Loading results">
              {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-table-row rounded-sm" />)}
            </div>
          ) : rows.length === 0 ? (
            <p className="py-2 text-body text-muted-foreground">No group fares match this search.</p>
          ) : (
            <>
            <Notice tone="action">{GROUP_FARE_NOTICE}</Notice>
            {/* Said once for the whole list, not under every Hold seats. */}
            {withKids && <p id="group-kids-note" className="text-body text-foreground">{KIDS_HOLD_REASON}</p>}
            {isPhone ? (
              /* Phones: one stacked card per group, so nothing needs sideways scrolling. */
              <ul className="flex min-w-0 flex-col gap-2.5">
                {rows.map(row => {
                  const back = row.returnLeg;
                  const holdOff = !row.canHold || withKids;
                  return (
                    <li key={row.id} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-background p-3 text-table">
                      <span className="flex min-w-0 items-center gap-2">
                        <GroupAirlineLogo row={row} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-foreground" title={row.airline ?? undefined}>{row.airline ?? "—"}</span>
                          {row.flightNumber && <span className="block truncate text-label text-muted-foreground">{row.flightNumber}{back?.flightNumber ? ` / ${back.flightNumber}` : ""}</span>}
                          {row.testing && <StatusBadge severity="action">Testing</StatusBadge>}
                          {row.test && <StatusBadge severity="action">Test flight</StatusBadge>}
                        </span>
                      </span>
                      <span className="block min-w-0">
                        <span className="block tabular-nums text-foreground">{departure(row.departureDate)}{times(row.departureTime, row.arrivalTime)}</span>
                        <span className="block truncate text-label text-muted-foreground">{[row.sector ?? "—", back ? row.flightNumber : null].filter(Boolean).join(" · ")}</span>
                        {back && (
                          <span data-return-leg className="mt-1.5 block border-t border-border pt-1.5">
                            <span className="block tabular-nums text-foreground">Return {departure(back.departureDate)}{times(back.departureTime, back.arrivalTime)}</span>
                            <span className="block truncate text-label text-muted-foreground">{[back.route ?? "—", back.flightNumber].filter(Boolean).join(" · ")}</span>
                          </span>
                        )}
                      </span>
                      <span className="flex flex-wrap gap-x-4 gap-y-0.5 text-foreground">
                        <span><span className="text-muted-foreground">Seats left </span><span className="tabular-nums">{row.seatsLeft ?? "—"}</span></span>
                        <span>{row.meal === "Yes" ? "Meal" : "No Meal"}</span>
                        <span>{GROUP_FARE_REFUND}</span>
                      </span>
                      <span className="block min-w-0">
                        {(returnBaggage(row.baggage, back?.baggage) ?? [{ label: "", baggage: row.baggage }]).map(way => (
                          <span key={way.label} className={cn("block truncate", way.baggage.known ? "text-foreground" : "text-muted-foreground")} title={way.baggage.detail}>
                            {way.label && `${way.label} `}{underBaggageLabel(way.baggage.short)}
                          </span>
                        ))}
                      </span>
                      <span className="block tabular-nums">
                        {row.price ? <span className="font-semibold text-foreground">{withKids ? "Adult " : ""}{formatMoney(row.price)}</span> : <span className="text-muted-foreground">Price not available</span>}
                        <span className="text-label text-muted-foreground">{row.price ? " per passenger" : ""}</span>
                        {withKids && row.price && <PartyPrices row={row} search={search} />}
                      </span>
                      <div className="grid grid-cols-[1fr_auto] gap-1.5">
                        <Button type="button" variant="primary" size="control" disabled={holdOff}
                          title={withKids ? KIDS_HOLD_REASON : row.canHold ? undefined : row.holdUnavailableReason ?? HOLD_OFF_REASON}
                          aria-label={`Hold seats, ${row.airline ?? "group fare"} ${departure(row.departureDate)}`}
                          aria-describedby={withKids ? "group-kids-note" : holdOff ? `hold-off-${row.id}` : undefined}
                          onClick={() => navigate(groupHoldFormPath(row.id, search))}>
                          Hold seats
                        </Button>
                        <FareActions row={row} size="control" phone={contact.phone} quoteOff={withKids ? !row.partyTotal : !row.price}
                          onQuote={() => setQuote({ ticketId: row.id, label: `${row.airline ?? "Group fare"} · ${departure(row.departureDate)}` })} />
                      </div>
                      {!withKids && !row.canHold && <span id={`hold-off-${row.id}`} className="block text-table text-muted-foreground">{row.holdUnavailableReason ?? HOLD_OFF_REASON}</span>}
                      {/* Supplier access only: the gateway leaves group_source out for everyone else. */}
                      {row.source && <span className="block truncate text-label text-muted-foreground" title={row.source}>Source: {row.source}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
            <>
            {/* The table wraps to fit the card; where it still can't, only the table scrolls sideways, never the page. */}
            <div className="relative overflow-x-auto">
              <table className="w-full border-collapse text-table max-lg:min-w-[54rem]">
                <thead>
                  <tr className="bg-muted text-left">
                    {["Departure", "Airline", "Seats left", "Baggage", "Meal", "Refund", "Price per passenger"].map(column => (
                      <th key={column} scope="col" className="h-table-header px-2 font-semibold text-foreground">{column}</th>
                    ))}
                    <th scope="col" className="h-table-header px-2.5"><span className="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => {
                    const back = row.returnLeg;
                    return (
                      <Fragment key={row.id}>
                      <tr className={cn("border-border", row.source ? "" : "border-b last:border-b-0")}>
                        <td className="px-2 py-2 align-top">
                          <span className="block tabular-nums text-foreground">
                            <span className="whitespace-nowrap">{departure(row.departureDate)}</span><span className="whitespace-nowrap max-2xl:block">{times(row.departureTime, row.arrivalTime)}</span>
                          </span>
                          <span className="block text-label text-muted-foreground">{[row.sector ?? "—", back ? row.flightNumber : null].filter(Boolean).join(" · ")}</span>
                          {back && (
                            <span data-return-leg className="mt-1.5 block border-t border-border pt-1.5">
                              <span className="block tabular-nums text-foreground">
                                <span className="whitespace-nowrap">Return {departure(back.departureDate)}</span><span className="whitespace-nowrap max-2xl:block">{times(back.departureTime, back.arrivalTime)}</span>
                              </span>
                              <span className="block text-label text-muted-foreground">{[back.route ?? "—", back.flightNumber].filter(Boolean).join(" · ")}</span>
                            </span>
                          )}
                        </td>
                        <td className="max-w-[16rem] px-2 py-2 align-top">
                          <span className="flex min-w-0 items-center gap-2">
                            <GroupAirlineLogo row={row} />
                            <span className="min-w-0">
                              <span className="block max-w-[8rem] break-words font-semibold text-foreground" title={row.airline ?? undefined}>{row.airline ?? "—"}</span>
                              {row.flightNumber && <span className="block truncate text-label text-muted-foreground">{row.flightNumber}{back?.flightNumber ? ` / ${back.flightNumber}` : ""}</span>}
                              {row.testing && <StatusBadge severity="action">Testing</StatusBadge>}
                              {row.test && <StatusBadge severity="action">Test flight</StatusBadge>}
                            </span>
                          </span>
                        </td>
                        <td className="px-2 py-2 align-top tabular-nums text-foreground">{row.seatsLeft ?? "—"}</td>
                        <td className="max-w-[12rem] px-2 py-2 align-top">
                          {(returnBaggage(row.baggage, back?.baggage) ?? [{ label: "", baggage: row.baggage }]).map(way => (
                            <span key={way.label} className={cn("block break-words", way.baggage.known ? "text-foreground" : "text-muted-foreground")} title={way.baggage.detail}>
                              {way.label && `${way.label} `}{underBaggageLabel(way.baggage.short)}
                            </span>
                          ))}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 align-top text-foreground">
                          {row.meal === "Yes" ? "Meal" : "No Meal"}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 align-top text-foreground">{GROUP_FARE_REFUND}</td>
                        <td className="px-2 py-2 align-top tabular-nums">
                          {row.price ? <span className="whitespace-nowrap font-semibold text-foreground">{withKids ? "Adult " : ""}{formatMoney(row.price)}</span> : <span className="text-muted-foreground">Price not available</span>}
                          {withKids && row.price && <PartyPrices row={row} search={search} />}
                        </td>
                        <td className="px-2 py-2 text-right align-top">
                          <div className="ml-auto flex w-max items-center gap-1.5">
                            <Button type="button" variant="primary" size="control-sm" disabled={!row.canHold || withKids}
                              title={withKids ? KIDS_HOLD_REASON : row.canHold ? undefined : row.holdUnavailableReason ?? HOLD_OFF_REASON}
                              aria-label={`Hold seats, ${row.airline ?? "group fare"} ${departure(row.departureDate)}`}
                              aria-describedby={withKids ? "group-kids-note" : row.canHold ? undefined : `hold-off-${row.id}`}
                              onClick={() => navigate(groupHoldFormPath(row.id, search))}>
                              Hold seats
                            </Button>
                            <FareActions row={row} size="control-sm" phone={contact.phone} quoteOff={withKids ? !row.partyTotal : !row.price}
                              onQuote={() => setQuote({ ticketId: row.id, label: `${row.airline ?? "Group fare"} · ${departure(row.departureDate)}` })} />
                          </div>
                          {!withKids && !row.canHold && <span id={`hold-off-${row.id}`} className="mt-1 block max-w-[8.5rem] text-left text-table text-muted-foreground sm:ml-auto">{row.holdUnavailableReason ?? HOLD_OFF_REASON}</span>}
                        </td>
                      </tr>
                      {/* Supplier access only: the gateway leaves group_source out for everyone else. */}
                      {row.source && (
                        <tr className="border-b border-border last:border-b-0">
                          <td colSpan={8} className="max-w-0 px-2.5 pb-2 pt-0 text-label text-muted-foreground">
                            <span className="block truncate" title={row.source}>Source: {row.source}</span>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
            )}
            </>
          )}
        </section>
      )}
      {quote && (
        <QuoteDialog groupTicketId={quote.ticketId} label={quote.label} onClose={() => setQuote(null)}
          party={{ adults: search.adults, children: search.children ?? 0, infants: search.infants ?? 0 }} />
      )}
    </div>
  );
}
