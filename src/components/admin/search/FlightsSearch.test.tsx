import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FlightSearchView } from "@/lib/admin-search/flights";
import { filterFlights, DEFAULT_FILTERS, parseFlightSearch, writeFlightSearch, isCompleteFlightSearch, baggageOptions, priceBands } from "@/lib/admin-search/flights";

const gateway = vi.hoisted(() => ({ search: vi.fn(), calendar: vi.fn() }));
vi.mock("@/lib/admin-search/flights", async importOriginal => ({ ...(await importOriginal<object>()), searchFlights: gateway.search, adminFlightCalendar: gateway.calendar }));

import { FlightsSearch } from "./FlightsSearch";
// These searches use fixed November 2026 dates; "today" is pinned before them (a date that has passed is dropped).
vi.mock("@/lib/admin-search/date-display", async (original) => ({ ...(await original<object>()), todayIso: () => "2026-11-01" }));

// jsdom has no ResizeObserver; the Radix popover needs one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
// Radix Select scrolls and checks pointer capture; jsdom has neither.
Element.prototype.scrollIntoView ??= function scrollIntoView() {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const fare = (id: string, price: number, refund = "Refundable") => ({ id, name: id.toUpperCase(), meal: "Snacks", refund, time_limit: "1 hours for domestic", selling_price: rs(price), booking_mode: "hold" as const });

// What the gateway sends staff (D23): opaque IDs and selling prices only.
const STAFF: FlightSearchView = {
  search_id: "s1", expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), expires_in_seconds: 600, status: "complete",
  journeys: [{
    direction: "outbound", origin: "KHI", destination: "MUX",
    flights: [
      { id: "f1", airline_code: "MM", airline_name: "Synthetic Aviation With A Very Long Airline Name", flight_number: "MM112", departure_local: "2026-11-27T23:00", arrival_local: "2026-11-28T00:00", duration_minutes: 60, stops: 0, stop_cities: [], segments: [], fares: [fare("eb", 467), fare("ep", 520, "Non-refundable"), fare("ex", 600), fare("ez", 700)] },
      { id: "f2", airline_code: "MM", airline_name: "Synthetic Aviation", flight_number: "MM114", departure_local: "2026-11-27T08:00", arrival_local: "2026-11-27T10:30", duration_minutes: 150, stops: 1, stop_cities: ["LHE"], segments: [], fares: [fare("y", 306)] },
    ],
  }],
};

const renderAt = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}><FlightsSearch /></MemoryRouter>
    </QueryClientProvider>,
  );

describe("admin Flights search", () => {
  beforeEach(() => {
    gateway.search.mockReset().mockResolvedValue(STAFF);
    gateway.calendar.mockReset().mockResolvedValue({ pending: false, days: [] });
  });

  it("searches from the URL and shows flight cards with fare rows, cheapest first", async () => {
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    const results = await screen.findByRole("region", { name: "Results" });
    expect(gateway.search).toHaveBeenCalledWith(expect.objectContaining({ from: "KHI", to: "MUX", date: "2026-11-27", adults: 1, trip: "oneway" }), expect.anything());
    const cards = within(results).getAllByRole("article");
    expect(cards[0]).toHaveTextContent("MM114");  // Rs 306 is cheapest
    await waitFor(() => expect(cards[0]).toHaveTextContent("1 stop · LHE"));  // the stop city from the airport list (#89)
    expect(within(cards[1]).getByText("Rs 467")).toBeInTheDocument();
    expect(within(cards[1]).getAllByRole("row")).toHaveLength(3);  // header + 2 fares, then "Show 2 more fares"
    fireEvent.click(within(cards[1]).getByRole("button", { name: "Show 2 more fares" }));
    expect(within(cards[1]).getAllByRole("row")).toHaveLength(5);
    // One status line replaces the provider and expiry cards and the yellow banner.
    expect(screen.getByLabelText("Search status")).toHaveTextContent(/^Prices are revalidated before booking$/);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.queryByText(/Search prices are indicative|Search expiry|Available providers/)).not.toBeInTheDocument();
  });

  it("shows no provider count or names to staff; admins get 'Providers responding' in the status line from the gateway", async () => {
    const { unmount } = renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    await screen.findByRole("region", { name: "Results" });
    expect(screen.queryByText(/Providers responding|southair|supplier/i)).not.toBeInTheDocument();
    unmount();
    gateway.search.mockResolvedValue({ ...STAFF, providers: [{ name: "southair", status: "responded" }] });
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    expect(await screen.findByLabelText("Search status")).toHaveTextContent(/^Providers responding 1 of 1 · Prices are revalidated before booking$/);
  });

  it("shows 'not available yet', never 'Some results may be missing', when nothing came back", async () => {
    // Even if an older gateway still sends the notice with no results.
    gateway.search.mockResolvedValue({ ...STAFF, status: "unavailable", notice: "Some results may be missing.", journeys: [] });
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    expect(await screen.findByText("Flight search isn't available yet")).toBeInTheDocument();
    expect(screen.queryByText(/Some results may be missing/)).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Results" })).not.toBeInTheDocument();
  });

  it("shows the general notice with the results when some providers failed (D24)", async () => {
    gateway.search.mockResolvedValue({ ...STAFF, notice: "Some results may be missing." });
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    const results = await screen.findByRole("region", { name: "Results" });
    expect(results).toHaveTextContent("Some results may be missing.");
    expect(results).toHaveTextContent("MM112");
    expect(screen.queryByText("Flight search isn't available yet")).not.toBeInTheDocument();
  });

  it("empty date fields say 'Select date', not an example date (#590)", () => {
    renderAt("/admin/bookings/new?tab=flights");
    expect(screen.getByRole("textbox", { name: /departure/i })).toHaveAttribute("placeholder", "Select date");
  });

  it("waits for a complete search; travelers keep their minimums", () => {
    renderAt("/admin/bookings/new?tab=flights");
    expect(screen.getByRole("button", { name: "Search flights" })).toBeDisabled();
    expect(gateway.search).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Travelers: 1 adult" }));
    expect(screen.getByRole("button", { name: "Fewer adults" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Fewer infants" })).toBeDisabled();
  });
});

// Sanitized gateway response for a real Southair UAT search, LHE-KHI 19 Nov 2026, as staff
// with a 5% markup: opaque IDs only, no supplier fields.
const LIVE_UAT: FlightSearchView = {
  search_id: "s-live", expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), expires_in_seconds: 600, status: "complete",
  journeys: [{
    direction: "outbound", origin: "LHE", destination: "KHI",
    flights: [{
      id: "f-live", airline_code: "Z8", airline_name: "South Air", flight_number: "Z8266",
      departure_local: "2026-11-19T00:25", arrival_local: "2026-11-19T02:35", duration_minutes: 130, stops: 0, stop_cities: [], segments: [],
      fares: [
        { id: "x1", name: "EB", baggage: "No checked baggage", selling_price: rs(13_997), booking_mode: "hold" },
        { id: "x2", name: "EV", baggage: "20KG", selling_price: rs(15_671), booking_mode: "hold" },
        { id: "x3", name: "EP", baggage: "30KG", selling_price: rs(17_344), booking_mode: "hold" },
      ],
    }],
  }],
};

describe("admin Flights search, live Southair shape", () => {
  it("shows times, duration, stops and per-fare baggage; missing meal 'No Meal' (#198), missing refund a dash", async () => {
    gateway.search.mockReset().mockResolvedValue(LIVE_UAT);
    renderAt("/admin/bookings/new?tab=flights&from=LHE&to=KHI&date=2026-11-19");
    const results = await screen.findByRole("region", { name: "Results" });
    expect(results).toHaveTextContent("00:25");
    expect(results).toHaveTextContent("02:35");
    expect(results).toHaveTextContent("02h 10m");
    expect(results).toHaveTextContent("Non-stop");
    fireEvent.click(within(results).getByRole("button", { name: "Show 1 more fares" }));
    const rows = within(results).getAllByRole("row").slice(1);
    // #36: the short form with the full words for screen readers (Southair sends no hand carry: none is assumed).
    expect(rows.map(row => within(row).getAllByRole("cell")[2].textContent)).toEqual([
      "No checked bagNo checked bag; hand carry: check with airline", "20 kg checked20 kg checked; hand carry: check with airline",
      "30 kg checked30 kg checked; hand carry: check with airline"]);
    for (const row of rows) {
      const cells = within(row).getAllByRole("cell").map(cell => cell.textContent);
      expect([cells[1], cells[3]]).toEqual(["No Meal", "—Not available"]);  // missing meal is "No Meal" (#198); refund a dash (screen readers hear "Not available"); no Hold left (#78)
      expect(row).not.toHaveTextContent(/info not available|Not available yet|Hold time not available/);
    }
    expect(results).not.toHaveTextContent("Baggage info not available");
    // #75: Travelian's own South Air logo, same tile as the website (not the bare code)
    expect(within(results).getAllByRole("img", { name: "South Air logo" })[0]).toHaveAttribute("src", "/airline-logos/south-air.png");
    expect(document.body.innerHTML).not.toMatch(/southair/i);
    expect(document.body.innerHTML).not.toMatch(/Nill Baggage|HIGHLIGHT|\bACC\b|\bHASH\b|\bNLD\b|feature_code|Validity/);
  });

  it("says the price is not available when the gateway sends no selling price (no markup)", async () => {
    const noMarkup = structuredClone(LIVE_UAT);
    noMarkup.journeys[0].flights[0].fares.forEach(fare => { delete fare.selling_price; });
    gateway.search.mockReset().mockResolvedValue(noMarkup);
    renderAt("/admin/bookings/new?tab=flights&from=LHE&to=KHI&date=2026-11-19");
    const results = await screen.findByRole("region", { name: "Results" });
    fireEvent.click(within(results).getByRole("button", { name: "Show 1 more fares" }));
    expect(within(results).getAllByRole("row").slice(1).map(row => within(row).getAllByRole("cell")[4].textContent)).toEqual(["—Not available", "—Not available", "—Not available"]);
    expect(screen.getAllByRole("group", { name: "Price range" })[0]).toBeDisabled();
  });
});

describe("flight search helpers", () => {
  it("keeps the search in the URL and validates it", () => {
    const search = parseFlightSearch(new URLSearchParams("trip=roundtrip&from=khi&to=MUX&date=2026-11-27&return=2026-11-30&adults=2&infants=1"));
    expect(search).toEqual({ trip: "roundtrip", from: "KHI", to: "MUX", date: "2026-11-27", returnDate: "2026-11-30", adults: 2, children: 0, infants: 1, cabin: "economy" });
    expect(parseFlightSearch(new URLSearchParams("cabin=business")).cabin).toBe("business");
    expect(parseFlightSearch(new URLSearchParams("cabin=luxury")).cabin).toBe("economy");
    expect(writeFlightSearch(new URLSearchParams(), { ...search, cabin: "first" }).get("cabin")).toBe("first");
    expect(writeFlightSearch(new URLSearchParams("tab=flights"), search).toString()).toBe("tab=flights&trip=roundtrip&from=KHI&to=MUX&date=2026-11-27&return=2026-11-30&adults=2&infants=1");
    expect(isCompleteFlightSearch(search)).toBe(true);
    expect(isCompleteFlightSearch({ ...search, returnDate: "2026-11-01" })).toBe(false);
    expect(isCompleteFlightSearch({ ...search, infants: 3 })).toBe(false);
  });
  it("filters by stops, time and refund, dropping flights with no fares left", () => {
    const flights = STAFF.journeys[0].flights;
    expect(filterFlights(flights, { ...DEFAULT_FILTERS, stops: "nonstop" }).map(f => f.id)).toEqual(["f1"]);
    expect(filterFlights(flights, { ...DEFAULT_FILTERS, time: "morning" }).map(f => f.id)).toEqual(["f2"]);
    const refundable = filterFlights(flights, { ...DEFAULT_FILTERS, refund: "non_refundable" });
    expect(refundable.map(f => [f.id, f.fares.map(x => x.id)])).toEqual([["f1", ["ep"]]]);
  });
});

describe("mockup elements (Search > Flights)", () => {
  beforeEach(() => gateway.search.mockReset().mockResolvedValue(STAFF));
  const url = "/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27";

  it("two lines: trip type, Travelers and Cabin above; From, To, dates and Search flights in the field row; Return only for Round-trip", async () => {
    renderAt(url);
    const row = document.querySelector(".admin-search-row")!;
    expect([...row.children].map(child => child.getAttribute("data-size"))).toEqual(["route", "date", "submit"]);
    const line1 = screen.getByRole("radiogroup", { name: "Trip type" }).parentElement!;
    expect(line1).not.toBe(row);
    expect(within(line1).getByRole("button", { name: "Travelers: 1 adult" })).toBeInTheDocument();
    expect(within(line1).getByRole("combobox", { name: "Cabin Class" })).toHaveTextContent("Economy");
    expect(screen.queryByRole("combobox", { name: "Trip" })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Multi-city" })).toBeEnabled();
    expect(screen.queryByLabelText("Return date")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Round-trip" }));
    expect(screen.getByLabelText("Return date")).toBeEnabled();
    expect([...row.children].map(child => child.getAttribute("data-size"))).toEqual(["route", "date", "date", "submit"]);
    fireEvent.click(screen.getByRole("button", { name: "Travelers: 1 adult" }));
    fireEvent.click(screen.getByRole("button", { name: "More children" }));
    expect(screen.getByRole("button", { name: "Travelers: 1 adult, 1 child" })).toBeInTheDocument();
  });

  it("no Provider field, provider counts or provider names for staff; Quotes pending never shown", async () => {
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    expect(screen.queryByRole("combobox", { name: "Provider" })).not.toBeInTheDocument();
    expect(results).not.toHaveTextContent(/Providers responding|southair|Provider/);
    expect(screen.getByLabelText("Search status")).not.toHaveTextContent(/Providers/);
    expect(screen.queryByRole("group", { name: "Provider" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Quotes pending/)).not.toBeInTheDocument();
  });

  it("admin: Provider field, providers responding and provider per fare row come from the gateway", async () => {
    const withSupplier = structuredClone(STAFF);
    withSupplier.providers = [{ name: "southair", status: "responded" }];
    withSupplier.journeys[0].flights.forEach(f => f.fares.forEach(fare => { fare.supplier = "southair"; }));
    gateway.search.mockResolvedValue(withSupplier);
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    expect(screen.getByRole("combobox", { name: "Provider" })).toHaveTextContent("All providers");
    expect(screen.getByLabelText("Search status")).toHaveTextContent("Providers responding 1 of 1");
    expect(screen.getAllByRole("group", { name: "Provider" }).length).toBeGreaterThan(0);
    expect(within(results).getAllByRole("columnheader", { name: "Provider" }).length).toBeGreaterThan(0);
    expect(within(results).getAllByText("southair").length).toBeGreaterThan(0);
  });

  it("#78: no Hold left column or time limit text, with or without provider names", async () => {
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    expect(within(results).queryByRole("columnheader", { name: /Hold left|Provider/ })).not.toBeInTheDocument();
    expect(within(results).getAllByRole("columnheader").map(header => header.textContent)).toEqual(
      expect.arrayContaining(["Fare", "Meal", "Baggage", "Refund", "Price"]));
    expect(results).not.toHaveTextContent(/Hold left|1 hours for domestic/);
  });

  it("Sort by with the public site's options plus arrival", async () => {
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    const sort = within(results).getByRole("combobox", { name: "Sort by" });
    expect(sort).toHaveTextContent("Price, low to high");
    fireEvent.keyDown(sort, { key: "ArrowDown" });
    expect((await screen.findAllByRole("option")).map(option => option.textContent)).toEqual([
      "Price, low to high", "Price, high to low", "Shortest duration", "Longest duration", "Departure, early to late", "Arrival, early to late"]);
    fireEvent.click(screen.getByRole("option", { name: "Price, high to low" }));
    expect(within(results).getAllByRole("article").map(card => card.getAttribute("aria-label"))).toEqual([
      "Synthetic Aviation With A Very Long Airline Name MM112", "Synthetic Aviation MM114"]);
  });

  it("filters in a rail: all seven, chips for active ones, removing a chip and Clear all", async () => {
    const withSupplier = structuredClone(STAFF);
    withSupplier.providers = [{ name: "southair", status: "responded" }];
    gateway.search.mockResolvedValue(withSupplier);
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    const rail = screen.getByRole("complementary", { name: "Filters" });
    const desktop = rail.querySelector(".xl\\:block") as HTMLElement;
    expect(within(desktop).getAllByRole("group").map(group => group.getAttribute("aria-label")))
      .toEqual(["Airline", "Stops", "Departure time", "Baggage", "Refundable", "Price range", "Provider"]);
    expect(screen.queryByRole("group", { name: "Active filters" })).not.toBeInTheDocument();
    fireEvent.click(within(within(desktop).getByRole("group", { name: "Stops" })).getByRole("radio", { name: "Non-stop" }));
    fireEvent.click(within(within(desktop).getByRole("group", { name: "Departure time" })).getByRole("radio", { name: "Night (21–05)" }));
    const chips = screen.getByRole("group", { name: "Active filters" });
    expect(within(chips).getAllByRole("button").map(button => button.textContent)).toEqual(["Stops: Non-stop", "Departure time: Night (21–05)", "Clear all"]);
    expect(within(results).getAllByRole("article")).toHaveLength(1);
    fireEvent.click(within(chips).getByRole("button", { name: "Remove filter Stops: Non-stop" }));
    expect(within(screen.getByRole("group", { name: "Active filters" })).getAllByRole("button")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.queryByRole("group", { name: "Active filters" })).not.toBeInTheDocument();
    expect(within(results).getAllByRole("article")).toHaveLength(2);
  });

  it("filters: Baggage and Price range from the results; Refundable enabled only with refund data", async () => {
    const noRefund = structuredClone(STAFF);
    noRefund.journeys[0].flights.forEach(f => f.fares.forEach(fare => { delete fare.refund; }));
    gateway.search.mockResolvedValue(noRefund);
    const { unmount } = renderAt(url);
    await screen.findByRole("region", { name: "Results" });
    expect(screen.getAllByRole("group", { name: "Baggage" })[0]).toBeEnabled();
    expect(screen.getAllByRole("group", { name: "Price range" })[0]).toBeEnabled();
    const refund = screen.getAllByRole("group", { name: "Refundable" })[0];
    expect(refund).toBeDisabled();  // visible, off, with a tooltip instead of helper text
    expect(refund).toHaveAttribute("title", "Not provided by suppliers yet");
    expect(refund).toHaveAccessibleDescription("Not provided by suppliers yet");
    unmount();
    gateway.search.mockResolvedValue(STAFF);
    renderAt(url);
    await screen.findByRole("region", { name: "Results" });
    expect(screen.getAllByRole("group", { name: "Refundable" })[0]).toBeEnabled();
  });

  it("card: neutral logo placeholder (no image), Flight details dialog with real fields, refund badge only with data", async () => {
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    expect(results.querySelectorAll("img")).toHaveLength(0);
    const card = within(results).getAllByRole("article")[1];
    expect(within(card).getByText("Refundable")).toBeInTheDocument();
    expect(within(card).getByText("Non-refundable")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Flight details" }));
    const dialog = await screen.findByRole("dialog", { name: "Flight details" });
    expect(dialog).toHaveTextContent("MM112");
    expect(dialog).toHaveTextContent("KHI");
    expect(dialog).toHaveTextContent("01h 00m");
    expect(dialog).toHaveTextContent("Non-stop");
    // #88: the airline's logo next to its name (no logo file for this airline: its code badge, never an empty box).
    expect(within(dialog).getByRole("img", { name: /logo$/ })).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("never shows a 'Staff fare' tag (the gateway sends no fare type)", async () => {
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    expect(results).not.toHaveTextContent("Staff fare");
  });
});

describe("filter helpers (real data only)", () => {
  const flights = LIVE_UAT.journeys[0].flights;
  it("baggage options are the results' baggage in the short form, lightest first; 'check with airline' only when some fare lacks it (#36)", () => {
    // Older gateway text (before #36) is read the same way as the new short form.
    expect(baggageOptions(flights).map(o => o.label)).toEqual(["No checked bag", "20 kg checked", "30 kg checked"]);
    const missing = structuredClone(flights);
    delete missing[0].fares[0].baggage;
    expect(baggageOptions(missing).map(o => o.value)).toContain("Baggage: check with airline");
    expect(filterFlights(flights, { ...DEFAULT_FILTERS, baggage: "20 kg checked" })[0].fares.map(f => f.name)).toEqual(["EV"]);
    expect(filterFlights(missing, { ...DEFAULT_FILTERS, baggage: "Baggage: check with airline" })[0].fares.map(f => f.name)).toEqual(["EB"]);
    const sent = structuredClone(flights);
    Object.assign(sent[0].fares[1], { baggage: "7+20 kg", baggage_detail: "7 kg hand carry + 20 kg checked" });
    Object.assign(sent[0].fares[0], { baggage: "7 kg", baggage_detail: "7 kg hand carry only, no checked bag" });
    expect(baggageOptions(sent).map(o => o.label)).toEqual(["7 kg (hand carry only)", "7+20 kg", "30 kg checked"]);
  });

  it("price bands span the real selling prices and filter fares", () => {
    const bands = priceBands(flights);  // Rs 13,997 / 15,671 / 17,344
    expect(bands.map(b => b.label)).toEqual(["Rs 13,000 – Rs 15,000", "Rs 15,000 – Rs 17,000", "Rs 17,000 – Rs 18,000"]);
    expect(filterFlights(flights, { ...DEFAULT_FILTERS, price: bands[0].value })[0].fares.map(f => f.name)).toEqual(["EB"]);
    const noPrices = structuredClone(flights);
    noPrices[0].fares.forEach(fare => { delete fare.selling_price; });
    expect(priceBands(noPrices)).toEqual([]);
  });

  it("provider filter keeps only fares from that provider", () => {
    const tagged = structuredClone(flights);
    tagged[0].fares[0].supplier = "southair";
    expect(filterFlights(tagged, { ...DEFAULT_FILTERS, provider: "southair" })[0].fares.map(f => f.name)).toEqual(["EB"]);
  });
});

describe("Search > Flights small fixes (item 3)", () => {
  beforeEach(() => gateway.search.mockReset());
  const empty = (extra: Partial<FlightSearchView> = {}) => ({ ...STAFF, journeys: [{ ...STAFF.journeys[0], flights: [] }], ...extra });

  it("a) zero flights without filters names the route and date", async () => {
    gateway.search.mockResolvedValue(empty());
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-24");
    expect(await screen.findByText("No flights found for KHI to MUX on 24 Nov 2026. Try another date.")).toBeInTheDocument();
    expect(screen.queryByText("No flights match these filters.")).not.toBeInTheDocument();
  });

  it("a) the date message also covers a reply with no journeys", async () => {
    gateway.search.mockResolvedValue({ ...STAFF, journeys: [] });
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-24");
    expect(await screen.findByText("No flights found for KHI to MUX on 24 Nov 2026. Try another date.")).toBeInTheDocument();
  });

  it("a) a provider failure keeps the partial-failure notice instead of the empty message", async () => {
    gateway.search.mockResolvedValue(empty({ notice: "Some results may be missing." }));
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-24");
    expect(await screen.findByText("Some results may be missing.")).toBeInTheDocument();
    expect(screen.queryByText(/No flights found/)).not.toBeInTheDocument();
  });

  it("a) a failed provider without a notice still shows the general notice, not the empty message", async () => {
    gateway.search.mockResolvedValue(empty({ providers: [{ name: "southair", status: "failed" }] }));
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-24");
    expect(await screen.findByText("Some results may be missing.")).toBeInTheDocument();
    expect(screen.queryByText(/No flights found/)).not.toBeInTheDocument();
  });

  it("b) dates show day first with the year; times in 24-hour form; the fields show the same", async () => {
    gateway.search.mockResolvedValue(STAFF);
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27&trip=roundtrip&return=2026-12-03");
    const results = await screen.findByRole("region", { name: "Results" });
    expect(within(results).getAllByText(/27 Nov 2026 · KHI/).length).toBeGreaterThan(0);
    expect(within(results).getAllByText("23:00").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Departure date")).toHaveValue("27 Nov 2026");
    expect(screen.getByLabelText("Return date")).toHaveValue("3 Dec 2026");
    expect(gateway.search).toHaveBeenCalledWith(expect.objectContaining({ date: "2026-11-27", returnDate: "2026-12-03" }), expect.anything());
  });

  it("b) a typed day-first date is kept as ISO for the request", async () => {
    gateway.search.mockResolvedValue(STAFF);
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX");
    const field = screen.getByLabelText("Departure date");
    fireEvent.change(field, { target: { value: "5/1/2027" } });
    fireEvent.blur(field);
    expect(field).toHaveValue("5 Jan 2027");
    fireEvent.click(screen.getByRole("button", { name: "Search flights" }));
    expect(await screen.findByRole("region", { name: "Results" })).toBeInTheDocument();
    expect(gateway.search).toHaveBeenCalledWith(expect.objectContaining({ date: "2027-01-05" }), expect.anything());
  });

  it("issue 394: no timer and no validity time on the results; one popup once the time is over", async () => {
    gateway.search.mockResolvedValue({ ...STAFF, expires_in_seconds: 600 });
    const { unmount } = renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    await screen.findByRole("region", { name: "Results" });
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.queryByText(/valid until|left\)|Fares expired/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    unmount();
    gateway.search.mockReset().mockResolvedValueOnce({ ...STAFF, expires_in_seconds: 0 }).mockResolvedValue({ ...STAFF, expires_in_seconds: 600 });
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-28");
    const popup = await screen.findByRole("alertdialog", { name: "Your search has expired" });
    expect(popup).toHaveTextContent("Prices may have changed");
    expect(within(popup).getByRole("button", { name: "Search again" })).toHaveFocus();
    fireEvent.keyDown(popup, { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(gateway.search).toHaveBeenCalledTimes(1);  // nothing searches again by itself
    fireEvent.click(within(popup).getByRole("button", { name: "Search again" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(gateway.search).toHaveBeenCalledTimes(2);
    expect(gateway.search.mock.calls[1][0]).toEqual(gateway.search.mock.calls[0][0]);
  });
});

describe("admin Flights search, multi-city", () => {
  const flight = (id: string, number: string, at: string) => ({
    id, airline_code: "PA", airline_name: "Airblue", flight_number: number, departure_local: `${at}T08:00`, arrival_local: `${at}T10:00`,
    duration_minutes: 120, stops: 0, stop_cities: [], segments: [], fares: [],
  });
  const tripFare = (id: string, name: string, price: number) => ({
    id, fare_ids: [`${id}-1`, `${id}-2`], name, booking_mode: "hold" as const, selling_price: rs(price), refundable: false,
    legs: [{ name, baggage: "20 kg" }, { name, baggage: "30 kg" }],
  });
  const MULTI: FlightSearchView = {
    search_id: "m1", expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), expires_in_seconds: 600, status: "complete", journeys: [],
    itineraries: [{ id: "i1", flights: [flight("a", "PA410", "2026-11-20"), flight("b", "PA211", "2026-11-27")],
      fares: [tripFare("v", "Value", 104702),
        { ...tripFare("vf", "Value + Flexi", 112000), fare_ids: ["v-1", "f-2"], legs: [{ name: "Value", baggage: "20 kg" }, { name: "Flexi", baggage: "30 kg" }] },
        tripFare("f", "Flexi", 120000)] }],
  };
  const url = "/admin/bookings/new?tab=flights&trip=multicity&legs=LHE-DXB-2026-11-20,DXB-KHI-2026-11-27";

  it("keeps the flights in the URL and needs each one complete, in date order", () => {
    const search = parseFlightSearch(new URLSearchParams(url.split("?")[1]));
    expect(search).toMatchObject({ trip: "multicity", from: "LHE", to: "DXB", date: "2026-11-20",
      legs: [{ from: "LHE", to: "DXB", date: "2026-11-20" }, { from: "DXB", to: "KHI", date: "2026-11-27" }] });
    expect(isCompleteFlightSearch(search)).toBe(true);
    expect(writeFlightSearch(new URLSearchParams(), search).toString()).toBe("trip=multicity&legs=LHE-DXB-2026-11-20%2CDXB-KHI-2026-11-27");
    expect(isCompleteFlightSearch({ ...search, legs: [search.legs![1], search.legs![0]] })).toBe(false);
    expect(isCompleteFlightSearch({ ...search, legs: [search.legs![0], { from: "DXB" }] })).toBe(false);
  });

  it("searches every flight and shows each itinerary with its whole-trip fares", async () => {
    gateway.search.mockResolvedValue(MULTI);
    renderAt(url);
    const results = await screen.findByRole("region", { name: "Results" });
    expect(gateway.search).toHaveBeenCalledWith(expect.objectContaining({ trip: "multicity", legs: expect.any(Array) }), expect.anything());
    const card = within(results).getByRole("article");
    expect(card).toHaveTextContent("Flight 1");
    expect(card).toHaveTextContent("PA410");
    expect(card).toHaveTextContent("Flight 2");
    expect(card).toHaveTextContent("PA211");
    // A fare per flight: tabs per flight, the cheapest combination chosen, its total from the gateway.
    expect(within(card).getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Flight 1: LHE → DXB", "Flight 2: DXB → KHI"]);
    expect(within(card).getAllByText("Rs 104,702").length).toBeGreaterThan(0);
    fireEvent.click(within(card).getByRole("tab", { name: /DXB → KHI/ }));
    const flexi = within(card).getByRole("radio", { name: /Flexi/ });
    expect(flexi).toHaveTextContent("Trip total with this fare: Rs 112,000");
    fireEvent.click(flexi);
    expect(flexi).toHaveAttribute("aria-checked", "true");
    expect(within(card).getByText("Total").parentElement).toHaveTextContent("Rs 112,000");
    expect(screen.getByRole("group", { name: "Flight 1" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Flight 2" })).toBeInTheDocument();
  });

  it("round trip: SooperFare pairs as Outbound / Return cards, other suppliers' lists below them", async () => {
    gateway.search.mockResolvedValue({ ...MULTI, journeys: STAFF.journeys.concat({ direction: "return", origin: "MUX", destination: "KHI", flights: [] }) });
    renderAt("/admin/bookings/new?tab=flights&trip=roundtrip&from=KHI&to=MUX&date=2026-11-20&return=2026-11-27");
    const regions = await screen.findAllByRole("region", { name: "Results" });
    expect(regions).toHaveLength(2);
    const pair = within(regions[0]).getByRole("article");
    expect(pair).toHaveTextContent("Outbound");
    expect(pair).toHaveTextContent("Return");
    expect(within(pair).getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Outbound: KHI → MUX", "Return: MUX → KHI"]);
    expect(within(pair).getAllByText("Rs 104,702").length).toBeGreaterThan(0);
    expect(within(regions[1]).getAllByRole("article").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("paragraph", { name: "Search status" })).toHaveLength(1);
  });

  it("adds flights up to four and removes them down to two", () => {
    renderAt(url);
    const add = screen.getByRole("button", { name: "Add flight" });
    expect(screen.queryByRole("button", { name: "Remove flight 1" })).not.toBeInTheDocument();
    fireEvent.click(add);
    fireEvent.click(add);
    expect(screen.getByRole("group", { name: "Flight 4" })).toBeInTheDocument();
    expect(add).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove flight 4" }));
    expect(screen.queryByRole("group", { name: "Flight 4" })).not.toBeInTheDocument();
  });
});


describe("date price bar above the results (issue 329)", () => {
  beforeEach(() => {
    gateway.search.mockReset().mockResolvedValue(STAFF);
    gateway.calendar.mockReset().mockResolvedValue({
      pending: false,
      days: [{ date: "2026-11-25", checked: true, available: true, lowest_price: rs(350) }, { date: "2026-11-26", checked: true, available: false },
        { date: "2026-11-27", checked: true, available: true, lowest_price: rs(999) }, { date: "2026-11-28", checked: true, available: true, lowest_price: rs(410) }],
    });
  });

  it("shows 7 dates around the searched one with the gateway's lowest fares, 'Check fares' without a price, and the results' cheapest for the selected date", async () => {
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    const bar = await screen.findByRole("region", { name: "Fares by date" });
    const buttons = within(bar).getAllByRole("button");
    expect(buttons.map(button => button.textContent?.slice(0, 11))).toEqual(["Tue, 24 Nov", "Wed, 25 Nov", "Thu, 26 Nov", "Fri, 27 Nov", "Sat, 28 Nov", "Sun, 29 Nov", "Mon, 30 Nov"]);
    expect(buttons[3]).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(buttons[1]).toHaveTextContent("Rs 350"));
    expect(buttons[2]).toHaveTextContent("Check fares");
    expect(buttons[3]).toHaveTextContent("Rs 306");  // the cheapest fare below, not the calendar's older Rs 999
    expect(gateway.calendar).toHaveBeenCalledWith("KHI", "MUX", 1, "economy", expect.anything(), "2026-11-24", undefined);
  });

  it("shows a loading state while fares are fetched", async () => {
    gateway.calendar.mockReturnValue(new Promise(() => {}));
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    const bar = await screen.findByRole("region", { name: "Fares by date" });
    expect(bar.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(within(bar).getAllByText("Loading fare").length).toBeGreaterThan(0);
  });

  it("does not offer past dates", async () => {
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-02");
    const bar = await screen.findByRole("region", { name: "Fares by date" });
    expect(within(bar).getAllByRole("button")[0]).toHaveTextContent("1 Nov");  // today (pinned 2026-11-01) is first
    expect(within(bar).getAllByRole("button").some(button => (button as HTMLButtonElement).disabled)).toBe(false);
  });

  it("clicking a date searches that date and updates the Departure date field", async () => {
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    const bar = await screen.findByRole("region", { name: "Fares by date" });
    fireEvent.click(within(bar).getByRole("button", { name: /Sat, 28 Nov/ }));
    await waitFor(() => expect(gateway.search).toHaveBeenLastCalledWith(expect.objectContaining({ from: "KHI", to: "MUX", date: "2026-11-28", adults: 1 }), expect.anything()));
    expect(screen.getByLabelText("Departure date")).toHaveValue("28 Nov 2026");
  });

  it("is not shown for multi-city", async () => {
    renderAt("/admin/bookings/new?tab=flights&trip=multicity&legs=KHI-LHE-2026-11-27,LHE-DXB-2026-11-29");
    await screen.findByRole("button", { name: "Search flights" });
    expect(screen.queryByRole("region", { name: "Fares by date" })).not.toBeInTheDocument();
  });
  describe("Your recent searches (issue 374): only on the empty search screen", () => {
    const base = { adults: 1, children: 0, infants: 0, cabin: "economy" };
    const seed = () => window.localStorage.setItem("travelian.recentFlightSearches.admin.v1.anonymous", JSON.stringify([
      { ...base, trip: "oneway", from: "IST", to: "RUH", date: "2026-11-27" },
      { ...base, trip: "roundtrip", from: "LHE", to: "DXB", date: "2026-11-20", returnDate: "2026-11-27" },
      { ...base, trip: "multicity", from: "LHE", to: "DXB", date: "2026-11-20", legs: [{ from: "LHE", to: "DXB", date: "2026-11-20" }, { from: "DXB", to: "KHI", date: "2026-11-27" }] },
    ]));
    const section = () => screen.queryByRole("region", { name: "Your recent searches" });
    beforeEach(() => { window.localStorage.clear(); seed(); });

    it("is shown on the empty search screen", () => {
      renderAt("/admin/bookings/new");
      expect(section()).toBeInTheDocument();
      expect(gateway.search).not.toHaveBeenCalled();
    });

    it("is shown while the link has only part of a search", () => {
      renderAt("/admin/bookings/new?tab=flights&from=IST");
      expect(section()).toBeInTheDocument();
    });

    for (const [name, url] of [
      ["one-way", "/admin/bookings/new?from=IST&to=RUH&date=2026-11-27"],
      ["round-trip", "/admin/bookings/new?trip=roundtrip&from=LHE&to=DXB&date=2026-11-20&return=2026-11-27"],
      ["multi-city", "/admin/bookings/new?trip=multicity&legs=KHI-LHE-2026-11-27,LHE-DXB-2026-11-29"],
    ] as const) {
      it(`is hidden while ${name} results load, and once they are loaded`, async () => {
        let release: (value: FlightSearchView) => void = () => {};
        gateway.search.mockReturnValue(new Promise<FlightSearchView>(resolve => { release = resolve; }));
        renderAt(url);
        expect(await screen.findByLabelText("Loading flights")).toBeInTheDocument();
        expect(section()).not.toBeInTheDocument();
        release(STAFF);
        await screen.findByRole("region", { name: "Results" });
        expect(section()).not.toBeInTheDocument();
      });
    }

    it("is hidden when the results are empty", async () => {
      gateway.search.mockResolvedValue({ ...STAFF, journeys: [] });
      renderAt("/admin/bookings/new?from=IST&to=RUH&date=2026-11-27");
      await waitFor(() => expect(gateway.search).toHaveBeenCalled());
      await waitFor(() => expect(screen.queryByLabelText("Loading flights")).not.toBeInTheDocument());
      expect(section()).not.toBeInTheDocument();
    });

    it("is hidden when the search fails", async () => {
      gateway.search.mockRejectedValue(new Error("Gateway down"));
      renderAt("/admin/bookings/new?from=IST&to=RUH&date=2026-11-27");
      await screen.findByText(/Flights couldn.t be loaded/);
      expect(section()).not.toBeInTheDocument();
    });

    it("clicking a card runs that search and hides the section", async () => {
      renderAt("/admin/bookings/new");
      fireEvent.click(within(section()!).getByRole("button", { name: /IST → RUH|IST/ }));
      await waitFor(() => expect(gateway.search).toHaveBeenCalledWith(expect.objectContaining({ from: "IST", to: "RUH", date: "2026-11-27" }), expect.anything()));
      await screen.findByRole("region", { name: "Results" });
      expect(section()).not.toBeInTheDocument();
    });
  });
});

describe("Travelian Test flights (issue 380)", () => {
  const test = { ...STAFF.journeys[0].flights[0], id: "t1", flight_number: "PF901", airline_name: "AirSial",
    fares: [{ ...fare("t", 9999), name: "TEST Success", test: true }] };
  const WITH_TEST: FlightSearchView = { ...STAFF, journeys: [{ ...STAFF.journeys[0], flights: [...STAFF.journeys[0].flights, test] }] };

  it("puts test fares first under any sort, and the filter keeps only them", () => {
    const flights = WITH_TEST.journeys[0].flights;
    for (const sort of ["price", "departure", "price_desc"] as const) {
      expect(filterFlights(flights, { ...DEFAULT_FILTERS, sort })[0].id).toBe("t1");
    }
    expect(filterFlights(flights, { ...DEFAULT_FILTERS, test: "only" }).map(f => f.id)).toEqual(["t1"]);
  });

  it("labels the fare Test flight and offers the Test flights filter only when there are test fares", async () => {
    gateway.search.mockReset().mockResolvedValue(WITH_TEST);
    gateway.calendar.mockReset().mockResolvedValue({ pending: false, days: [] });
    const { unmount } = renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    const results = await screen.findByRole("region", { name: "Results" });
    const cards = within(results).getAllByRole("article");
    expect(cards[0]).toHaveTextContent("PF901");
    expect(within(cards[0]).getByText("Test flight")).toBeInTheDocument();
    expect(within(cards[1]).queryByText("Test flight")).not.toBeInTheDocument();
    expect(screen.getAllByText("Test flights").length).toBeGreaterThan(0);
    unmount();
    gateway.search.mockResolvedValue(STAFF);
    renderAt("/admin/bookings/new?tab=flights&from=KHI&to=MUX&date=2026-11-27");
    await screen.findByRole("region", { name: "Results" });
    expect(screen.queryByText("Test flights")).not.toBeInTheDocument();
    expect(screen.queryByText("Test flight")).not.toBeInTheDocument();
  });
});
