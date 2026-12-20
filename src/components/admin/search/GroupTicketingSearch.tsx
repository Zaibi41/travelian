import { todayIso } from "@/lib/admin-search/date-display";
import { Fragment, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { GroupFareCalendar, type CalendarDay } from "@/components/GroupFareCalendar";
import { useFareCalendars } from "@/hooks/use-flight-fares";
import { gatewayGet } from "@/lib/gateway/client";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Clock, Compass, FileText, Share2 } from "lucide-react";
import { QuoteDialog } from "@/components/admin/search/QuoteDialog";
import { useCountdown } from "@/components/admin/search/FlightsSearch";
import { expiryPill } from "@/components/admin/ui/expiry-pill";
import { Skeleton } from "@/components/ui/skeleton";
import { DashboardErrorNotice } from "@/components/admin/dashboard/DashboardStates";
import { GroupTravelersPicker } from "@/components/admin/search/GroupTravelersPicker";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { DayFirstDateField } from "@/components/ui/day-first-date-field";
import { FieldLabel, RouteRow, SEARCH_FIELD, SearchSubmitButton } from "@/components/admin/ui/search-form";
import { SectorAirportSelect } from "@/components/admin/ui/SectorAirportSelect";
import { Chip } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/status-badge";
import { AirlineLogo } from "@/components/ui/airline-logo";
import { underBaggageLabel } from "@/lib/baggage";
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
  fetchGroupInventory, groupTravelerCount, inventoryOptions, inventorySectors, isCompleteSearch, parseGroupSearch, resultRows, searchGroupFares, writeGroupSearch,
  type GroupResultRow, type GroupSearch,
} from "@/lib/admin-search/group-ticketing";

const ANY = "any";
/** The sector a search is on: its picked route as flown, else From-To ("" when either is empty). */
const sectorKey = (search: GroupSearch) => search.route ?? (search.from && search.to ? `${search.from}-${search.to}` : "");
/** Shown under a disabled Hold seats when the gateway gave no reason of its own. */
const HOLD_OFF_REASON = "Holding isn't available for this provider";
/** gateway issue 105 (owner, 12 Dec 2026): holds stay adults only; children and infants are confirmed with the supplier. */
const KIDS_HOLD_REASON = "Holds are for adults only. Confirm children and infants with the supplier.";
const errorMessage = (error: unknown) =>
  error instanceof GatewayError ? error.message : "Group fares couldn't be loaded. Try again in a few minutes.";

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

/** Issue 395: how long these fares stay valid, as the Flights status line says it. No line without an expiry. */
function StatusLine({ expiresAt }: { expiresAt: string }) {
  const countdown = useCountdown(expiresAt);
  const date = parseISO(expiresAt);
  if (!countdown || !Number.isFinite(date.getTime())) return null;
  const expired = countdown.seconds === 0;
  return (
    <p aria-label="Search status" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-body text-muted-foreground">
      <span role="timer" aria-live="off" className={expiryPill(expired)}>
        <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        {expired ? "Fares expired, search again" : <>Fares valid until {format(date, "HH:mm")} <span className="tabular-nums">({countdown.label} left)</span></>}
      </span>
    </p>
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
  const sectors = inventorySectors(inventory.data?.data ?? []);
  const airports = (side: "from" | "to") => [...new Set(options.sectors.map(sector => sector[side]))].sort();
  // The first 4 sectors (most departures) as buttons, all of them in the All sectors list, as on the website.
  const suggested = sectors.slice(0, 4);
  const commit = (next: GroupSearch) => setParams(writeGroupSearch(params, next), { replace: true });
  const rows = results.data ? resultRows(results.data.data, search.route) : [];
  const withKids = Boolean(search.children || search.infants);
  const canSearch = isCompleteSearch(draft);

  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <section aria-label="Search group fares" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
        {/* Row 1 (as the website): Available sectors (the first 4 as buttons), the All sectors list and the Travelers
            dropdown (issue 330). The field row below: From, swap, To, Departure Date, search. */}
        <div className="flex flex-wrap items-end gap-3">
          {inventory.error ? (
            <div className="min-w-0 flex-[1_1_20rem]"><DashboardErrorNotice message={errorMessage(inventory.error)} /></div>
          ) : (
            <>
              <div className="min-w-0 flex-[1_1_20rem]">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {inventory.isPending && <Skeleton className="h-8 w-56 rounded-md" />}
                  {suggested.length > 0 && (
                    <>
                      <span className="flex items-center gap-1.5 whitespace-nowrap text-label font-medium text-muted-foreground">
                        <Compass className="h-4 w-4" aria-hidden="true" /> Available sectors:
                      </span>
                      {suggested.map(sector => {
                        const selected = sectorKey(draft) === sector.sector;
                        return (
                          <Chip
                            key={sector.sector}
                            data-route-chip
                            pressed={selected}
                            onClick={() => setDraft({ ...draft, from: sector.from, to: sector.to, route: sector.sector })}
                          >
                            {sector.label}
                          </Chip>
                        );
                      })}
                    </>
                  )}
                  {inventory.data && sectors.length === 0 && (
                    <p className="text-body text-muted-foreground">No group sectors are available right now.</p>
                  )}
                </div>
              </div>
              <div className="w-full min-w-0 sm:w-56">
                <LabeledSelect
                  id="group-sector"
                  label="Select available sector"
                  value={sectors.some(sector => sector.sector === sectorKey(draft)) ? sectorKey(draft) : ANY}
                  options={[
                    { value: ANY, label: "All sectors" },
                    ...sectors.map(sector => ({ value: sector.sector, label: sector.label })),
                  ]}
                  onChange={value => {
                    const picked = sectors.find(sector => sector.sector === value);
                    setDraft({ ...draft, from: picked?.from, to: picked?.to, route: picked?.sector });
                  }}
                />
              </div>
            </>
          )}
          <div className="w-full min-w-0 sm:w-auto">
            <GroupTravelersPicker value={draft} onChange={party => setDraft({ ...draft, ...party })} />
          </div>
        </div>

        <form
          id="group-search-form"
          className="admin-search-form flex min-w-0 flex-col gap-3"
          onSubmit={event => {
            event.preventDefault();
            if (!canSearch) return;
            // The same search again (an expired one, say) keeps the same address, so it has to be asked for again.
            const asked = (value: GroupSearch) => JSON.stringify([value.from, value.to, value.date, value.adults, value.children, value.infants]);
            if (asked(draft) === asked(search)) void results.refetch();
            commit(draft);
          }}
        >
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
      </section>
      {sectorChosen && calendar.status === "ready" && (
        <GroupFareCalendar
          days={calendar.days}
          selected={search.date}
          caption={`Fare calendar · ${search.from} → ${search.to}`}
          onPick={date => commit({ ...search, date })}
        />
      )}

      {isCompleteSearch(search) && !results.error && results.data?.expires_at && rows.length > 0 && (
        <StatusLine expiresAt={results.data.expires_at} />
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
            {/* From 1024px the table fits the card; only phones and tablets scroll it sideways. */}
            <div className="relative max-lg:overflow-x-auto">
              <table className="w-full border-collapse text-table max-lg:min-w-[54rem]">
                <thead>
                  <tr className="bg-muted text-left">
                    {["Departure", "Airline", "Seats left", "Baggage", "Meal", "Refund", "Price per passenger"].map(column => (
                      <th key={column} scope="col" className="h-table-header px-2.5 font-semibold text-foreground">{column}</th>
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
                        <td className="px-2.5 py-2 align-top">
                          <span className="block whitespace-nowrap tabular-nums text-foreground">
                            {departure(row.departureDate)}{times(row.departureTime, row.arrivalTime)}
                          </span>
                          <span className="block text-label text-muted-foreground">{[row.sector ?? "—", back ? row.flightNumber : null].filter(Boolean).join(" · ")}</span>
                          {back && (
                            <span data-return-leg className="mt-1.5 block border-t border-border pt-1.5">
                              <span className="block whitespace-nowrap tabular-nums text-foreground">
                                Return {departure(back.departureDate)}{times(back.departureTime, back.arrivalTime)}
                              </span>
                              <span className="block text-label text-muted-foreground">{[back.route ?? "—", back.flightNumber].filter(Boolean).join(" · ")}</span>
                            </span>
                          )}
                        </td>
                        <td className="max-w-[16rem] px-2.5 py-2 align-top">
                          <span className="flex min-w-0 items-center gap-2">
                            <GroupAirlineLogo row={row} />
                            <span className="min-w-0">
                              <span className="block truncate font-semibold text-foreground" title={row.airline ?? undefined}>{row.airline ?? "—"}</span>
                              {row.flightNumber && <span className="block truncate text-label text-muted-foreground">{row.flightNumber}{back?.flightNumber ? ` / ${back.flightNumber}` : ""}</span>}
                              {row.testing && <StatusBadge severity="action">Testing</StatusBadge>}
                            </span>
                          </span>
                        </td>
                        <td className="px-2.5 py-2 align-top tabular-nums text-foreground">{row.seatsLeft ?? "—"}</td>
                        <td className="max-w-[12rem] px-2.5 py-2 align-top">
                          <span className={cn("block truncate", row.baggage.known ? "text-foreground" : "text-muted-foreground")} title={row.baggage.detail}>{underBaggageLabel(row.baggage.short)}</span>
                          {back && <span className="block truncate text-label text-muted-foreground" title={back.baggage.detail}>Return {back.baggage.known ? back.baggage.short : "baggage: check with airline"}</span>}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 align-top text-foreground">
                          {row.meal === "Yes" ? "Meal" : "No Meal"}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 align-top text-foreground">{GROUP_FARE_REFUND}</td>
                        <td className="whitespace-nowrap px-2.5 py-2 align-top tabular-nums">
                          {row.price ? <span className="font-semibold text-foreground">{withKids ? "Adult " : ""}{formatMoney(row.price)}</span> : <span className="text-muted-foreground">Price not available</span>}
                          {/* gateway issue 105: each searched type at its own price; never an adult price for a child or infant. */}
                          {withKids && row.price && (
                            <>
                              {search.children ? <span className="block text-label text-foreground">Child {row.childPrice ? formatMoney(row.childPrice) : "no price"}</span> : null}
                              {search.infants ? <span className="block text-label text-foreground">Infant {row.infantPrice ? formatMoney(row.infantPrice) : "no price"}</span> : null}
                              {row.partyTotal
                                ? <span className="block text-label font-semibold text-foreground">Total {formatMoney(row.partyTotal)}</span>
                                : <span className="block max-w-[11rem] whitespace-normal text-label text-status-action-text">Only adult fares are available for this flight</span>}
                            </>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right align-top">
                          <div className="flex flex-wrap justify-end gap-1.5 2xl:flex-nowrap">
                            <Button type="button" variant="primary" size="control-sm" disabled={!row.canHold || withKids}
                              title={withKids ? KIDS_HOLD_REASON : row.canHold ? undefined : row.holdUnavailableReason ?? HOLD_OFF_REASON}
                              aria-label={`Hold seats, ${row.airline ?? "group fare"} ${departure(row.departureDate)}`}
                              aria-describedby={row.canHold && !withKids ? undefined : `hold-off-${row.id}`}
                              onClick={() => navigate(groupHoldFormPath(row.id, search))}>
                              Hold seats
                          </Button>
                            <Button asChild size="control-sm" variant="outline">
                              <a href={whatsappShareUrl(groupShareMessage(row, contact.phone))} target="_blank" rel="noopener noreferrer"
                                aria-label={`Share ${row.airline ?? "group fare"} ${departure(row.departureDate)} on WhatsApp`} title="Send the fare details and price on WhatsApp">
                                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />Share
                              </a>
                            </Button>
                          </div>
                          <Button type="button" variant="outline" size="control-sm" className="mt-1.5" disabled={withKids ? !row.partyTotal : !row.price}
                            title={(withKids ? row.partyTotal : row.price) ? "Save this fare as a quotation to share with the customer" : "Price not available"}
                            aria-label={`Create quote for ${row.airline ?? "group fare"} ${departure(row.departureDate)}`}
                            onClick={() => setQuote({ ticketId: row.id, label: `${row.airline ?? "Group fare"} · ${departure(row.departureDate)}` })}>
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />Create quote
                          </Button>
                          {(!row.canHold || withKids) && <span id={`hold-off-${row.id}`} className="mt-1 block max-w-[10rem] text-left text-table text-muted-foreground sm:ml-auto">{withKids ? KIDS_HOLD_REASON : row.holdUnavailableReason ?? HOLD_OFF_REASON}</span>}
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
        </section>
      )}
      {quote && (
        <QuoteDialog groupTicketId={quote.ticketId} label={quote.label} onClose={() => setQuote(null)}
          party={{ adults: search.adults, children: search.children ?? 0, infants: search.infants ?? 0 }} />
      )}
    </div>
  );
}
