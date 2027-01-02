import { waitFor, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Search > Group Ticketing results: the Source line under each row only when the gateway sent
// group_source (supplier access). Gateway calls mocked with made-up values.
const gateway = vi.hoisted(() => ({ inventory: vi.fn(), search: vi.fn() }));
const quotes = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/quotations", async importOriginal => ({ ...(await importOriginal<object>()), createQuotation: quotes.create }));
vi.mock("@/lib/admin-search/group-ticketing", async importOriginal => ({
  ...(await importOriginal<object>()), fetchGroupInventory: gateway.inventory, searchGroupFares: gateway.search,
}));

import { GroupTicketingSearch } from "./GroupTicketingSearch";
// These searches use fixed November 2026 dates; "today" is pinned before them (a date that has passed is dropped).
vi.mock("@/lib/admin-search/date-display", async (original) => ({ ...(await original<object>()), todayIso: () => "2026-11-01" }));

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const SOURCE = { provider: "dhillu_sahi", provider_name: "Dhillu & Sahi", supplier_pnr: "41SDS4", supplier_group_id: "3056", supplier_ticket_id: "10817" };
const ticket = (overrides: Record<string, unknown> = {}) => ({
  id: "t1", sector: "LHE - DMM", departure_date: "2026-11-20", departure_time: "21:10", airline: "Fly Jinnah With A Very Long Airline Name", remaining: 4,
  baggage: "20", hand_carry: "7", meal: "Yes", selling_price: { amount_minor: 8_000_000, currency: "PKR" }, stock: "supplier", can_hold: true, ...overrides,
});
const view = (overrides: Record<string, unknown> = {}) => ({ data: [{ id: "g1", sector: "LHE - DMM", tickets: [ticket(overrides)] }] });

const renderAt = (query = "from=LHE&to=DMM&date=2026-11-20&adults=1") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/admin/bookings/new?tab=group-ticketing&${query}`]}><GroupTicketingSearch /></MemoryRouter>
    </QueryClientProvider>,
  );

describe("Group Ticketing results: expiry (issues 394, 395)", () => {
  beforeEach(() => {
    gateway.inventory.mockReset().mockResolvedValue({ data: [] });
    gateway.search.mockReset();
  });
  const shown = async () => within(await screen.findByRole("region", { name: "Results", hidden: true })).findByRole("button", { name: /Hold seats/, hidden: true });

  it("shows no time on the results while they are valid", async () => {
    gateway.search.mockResolvedValue({ ...view(), expires_in_seconds: 600 });
    renderAt();
    await shown();
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.queryByText(/valid until|left\)/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("shows the popup once over (expires_at when no seconds are sent); Search again asks the same search", async () => {
    gateway.search.mockResolvedValueOnce({ ...view(), expires_at: new Date(Date.now() - 1000).toISOString() })
      .mockResolvedValue({ ...view(), expires_in_seconds: 600 });
    renderAt();
    await shown();
    fireEvent.click(await screen.findByRole("button", { name: "Search again" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(gateway.search).toHaveBeenCalledTimes(2);
    expect(gateway.search.mock.calls[1][0]).toEqual(gateway.search.mock.calls[0][0]);
  });

  it("shows no popup when the gateway sends no expiry", async () => {
    gateway.search.mockResolvedValue(view());
    renderAt();
    await shown();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("Group Ticketing results: Source line", () => {
  beforeEach(() => {
    gateway.inventory.mockReset().mockResolvedValue({ data: [] });
    gateway.search.mockReset();
  });

  it("supplier access: 'Source: Dhillu & Sahi · PNR 41SDS4 · Group 3056' under the row", async () => {
    gateway.search.mockResolvedValue(view({ group_source: SOURCE }));
    renderAt();
    const results = await screen.findByRole("region", { name: "Results" });
    const line = await within(results).findByText("Source: Dhillu & Sahi · PNR 41SDS4 · Group 3056");
    expect(line).toHaveClass("truncate");
    expect(line.closest("td")).toHaveAttribute("colspan", "8");
  });

  it("no supplier access (group_source not sent): no Source line and no supplier name", async () => {
    gateway.search.mockResolvedValue(view());
    renderAt();
    const results = await screen.findByRole("region", { name: "Results" });
    await within(results).findByRole("button", { name: /Hold seats/ });
    expect(results).not.toHaveTextContent(/Source|Dhillu|41SDS4|3056/);
  });
});


describe("Group Ticketing search with any one field, and return tickets", () => {
  beforeEach(() => {
    gateway.inventory.mockReset().mockResolvedValue({ data: [] });
    gateway.search.mockReset().mockResolvedValue(view());
  });

  it.each([["from=LHE", { from: "LHE" }], ["to=DMM", { to: "DMM" }], ["date=2026-11-20", { date: "2026-11-20" }],
    ["from=LHE&to=DMM&date=2026-11-20", { from: "LHE", to: "DMM", date: "2026-11-20" }]])("searches with %s", async (query, sent) => {
    renderAt(query);
    await screen.findByRole("region", { name: "Results" });
    expect(gateway.search).toHaveBeenCalledWith(expect.objectContaining(sent), expect.anything());
  });

  it("with nothing filled there is no search and the button is off", () => {
    renderAt("adults=1");
    expect(gateway.search).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Results" })).not.toBeInTheDocument();
  });

  it("a return ticket shows both flights: outbound, then return, with times, airports and flight numbers", async () => {
    gateway.search.mockResolvedValue(view({ sector: "ISB - JED", departure_time: "06:40", flight_number: "9P700", legs: [
      { direction: "outbound", flight_number: "9P700", origin: "ISB", destination: "JED", departure_date: "2026-11-20", departure_time: "06:40", arrival_time: "10:05", baggage: "20", hand_carry: "10" },
      { direction: "return", flight_number: "9P701", origin: "JED", destination: "ISB", departure_date: "2026-12-21", departure_time: "11:05", arrival_time: "18:05", baggage: "30", hand_carry: "10" },
    ] }));
    renderAt("to=JED");
    const results = await screen.findByRole("region", { name: "Results" });
    const row = within(results).getAllByRole("row")[1];
    expect(row).toHaveTextContent("20 Nov 2026 06:40–10:05");
    expect(row).toHaveTextContent("ISB - JED · 9P700");
    expect(row).toHaveTextContent("Return 21 Dec 2026 11:05–18:05");
    expect(row).toHaveTextContent("JED - ISB · 9P701");
    expect(row).toHaveTextContent("Return 10+30 kg");
    expect(within(row).getByRole("button", { name: /Hold seats/ })).toBeEnabled();
    // issue 331: Share on WhatsApp beside Hold seats; the message has both flights and no supplier or PNR.
    fireEvent.keyDown(within(row).getByRole("button", { name: /^Actions for/ }), { key: "Enter" });
    const share = await screen.findByRole("menuitem", { name: /Share .* on WhatsApp/ });
    const text = decodeURIComponent(share.getAttribute("href") ?? "");
    expect(share.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(text).toContain("9P700");
    expect(text).toContain("9P701");
    expect(text).toContain("+92 324 4440014");
  });
});

describe("Group Ticketing results: airline logo", () => {
  beforeEach(() => {
    gateway.inventory.mockReset().mockResolvedValue({ data: [] });
    gateway.search.mockReset();
  });

  it("uses Travelian's own logo file before the gateway's logo", async () => {
    gateway.search.mockResolvedValue(view({ airline: "South Air", flight_number: "Z8266", logo_url: "/v1/logos/z8" }));
    renderAt();
    const results = await screen.findByRole("region", { name: "Results" });
    expect(await within(results).findByRole("img", { name: "South Air logo" })).toHaveAttribute("src", "/airline-logos/south-air.png");
  });

  it("an airline with no logo file and no gateway logo shows its IATA code, not an empty box", async () => {
    gateway.search.mockResolvedValue(view({ airline: "Unknown Air", flight_number: "QQ 1200" }));
    renderAt();
    const results = await screen.findByRole("region", { name: "Results" });
    expect(await within(results).findByRole("img", { name: "Unknown Air logo" })).toHaveTextContent(/^QQ$/);
  });
});


const STOP = [{ direction: "outbound", origin: "ISB", destination: "MCT" }, { direction: "outbound", origin: "MCT", destination: "JED" }];

describe("Group Ticketing search form matches the website (issue 330)", () => {
  beforeEach(() => {
    gateway.inventory.mockReset().mockResolvedValue({ data: [{ id: "g1", sector: "LHE - DMM", tickets: [ticket({ id: "a" }), ticket({ id: "b" })] },
      { id: "g2", sector: "ISB - MCT - JED", tickets: [ticket({ id: "c", sector: "ISB - MCT - JED", legs: STOP })] }] });
    gateway.search.mockReset().mockResolvedValue(view());
  });

  it("has the two tabs, Travelers, All available sectors and an optional date; no sector chips or list (travelian#553)", async () => {
    renderAt("adults=1");
    expect(screen.getByRole("radio", { name: "One-way" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Umrah Groups" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Travelers: 1 adult" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("All departure dates")).toHaveValue("");
    expect(screen.queryByText("Available sectors:")).not.toBeInTheDocument();
    expect(screen.queryByText("All sectors")).not.toBeInTheDocument();
    for (const name of ["Adults", "Children", "Infants"]) expect(screen.queryByRole("spinbutton", { name })).not.toBeInTheDocument();
  });

  it("the popup lists Umrah groups first, and a sector picks its tab, fills From and To and searches at once", async () => {
    const back = [{ direction: "outbound", origin: "LHE", destination: "JED" }, { direction: "return", origin: "JED", destination: "LHE" }];
    gateway.inventory.mockResolvedValue({ data: [{ id: "g1", sector: "LHE - DMM", tickets: [ticket({ id: "a" })] },
      { id: "g3", sector: "LHE - JED", tickets: [ticket({ id: "u", sector: "LHE - JED", legs: back })] }] });
    renderAt("adults=1");
    fireEvent.click(screen.getByRole("button", { name: "All available sectors" }));
    const dialog = await screen.findByRole("dialog", { name: "All available sectors" });
    await within(dialog).findByText(/LHE → DMM/);
    expect(within(dialog).getAllByRole("heading", { level: 3 }).map(heading => heading.textContent)).toEqual(["Umrah groups", "Other groups"]);
    fireEvent.click(within(dialog).getByRole("button", { name: /LHE → JED → LHE/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("radio", { name: "Umrah Groups" })).toBeChecked());
    await waitFor(() => expect(gateway.search).toHaveBeenLastCalledWith(expect.objectContaining({ from: "LHE", to: "JED", type: "umrah" }), expect.anything()));
  });

  it("each tab's results hold its own groups only", async () => {
    gateway.search.mockResolvedValue({ data: [{ id: "g1", sector: "x", tickets: [ticket({ id: "one" }),
      ticket({ id: "two", legs: [{ direction: "outbound", origin: "LHE", destination: "DMM" }, { direction: "return", origin: "DMM", destination: "LHE" }] })] }] });
    renderAt("from=LHE&to=DMM&type=umrah");
    const results = await screen.findByRole("region", { name: "Results" });
    await within(results).findAllByText(/Return /);
    expect(within(results).getAllByRole("row")).toHaveLength(2); // the header and the return fare
  });

  it("the Travelers dropdown keeps at least 1 adult, at most one infant per adult and 9 in all, and goes with the search", async () => {
    renderAt("from=LHE&to=DMM&adults=1");
    fireEvent.click(await screen.findByRole("button", { name: "Travelers: 1 adult" }));
    expect(screen.getByText("12+ years")).toBeInTheDocument();
    expect(screen.getByText("2–11 years")).toBeInTheDocument();
    expect(screen.getByText("Under 2 years")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fewer adults" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "More infants" }));
    expect(screen.getByRole("button", { name: "More infants" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "More children" }));
    for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole("button", { name: "More adults" }));
    expect(screen.getByRole("status", { name: "Traveler count" })).toHaveTextContent("9/9");
    expect(screen.getByRole("button", { name: "More children" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Search group fares" }));
    await vi.waitFor(() => expect(gateway.search).toHaveBeenLastCalledWith(expect.objectContaining({ adults: 7, children: 1, infants: 1 }), expect.anything()));
  }, 20_000);

  it("a picked sector with a stop shows only that route's fares", async () => {
    gateway.search.mockResolvedValue({ data: [{ id: "g1", sector: "x", tickets: [
      ticket({ id: "direct", sector: "ISB - JED" }), ticket({ id: "stop", sector: "ISB - MCT - JED", legs: STOP })] }] });
    renderAt("from=ISB&to=JED&route=ISB-MCT-JED");
    const results = await screen.findByRole("region", { name: "Results" });
    expect(within(results).getAllByRole("row")).toHaveLength(2); // the header and one fare
  });
});


describe("Group Ticketing results: Create quote", () => {
  beforeEach(() => {
    gateway.inventory.mockReset().mockResolvedValue({ data: [] });
    gateway.search.mockReset();
    quotes.create.mockReset();
  });

  it("sends the fare's id and the searched travelers, never a price, and then offers WhatsApp and PDF", async () => {
    gateway.search.mockResolvedValue(view({ party_total: { amount_minor: 24_000_000, currency: "PKR" }, child_selling_price: { amount_minor: 6_000_000, currency: "PKR" } }));
    quotes.create.mockResolvedValue({ id: "q1", product: "group", total: { amount_minor: 24_500_000, currency: "PKR" }, valid_until: "2099-01-01T10:00:00Z" });
    renderAt("from=LHE&to=DMM&date=2026-11-20&adults=2&children=1");
    fireEvent.keyDown(await screen.findByRole("button", { name: /Actions for Fly Jinnah/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Create quote for Fly Jinnah/ }));
    fireEvent.change(screen.getByLabelText("Markup (Rs)"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Create quote" }));
    expect(await screen.findByText("Quotation created")).toBeInTheDocument();
    expect(quotes.create).toHaveBeenCalledWith({ group_ticket_id: "t1", adults: 2, children: 1, infants: 0, markup_minor: 50_000 });
    expect(screen.getByRole("button", { name: "Share on WhatsApp" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();
  });

  it("is off when the fare has no price", async () => {
    gateway.search.mockResolvedValue(view({ selling_price: undefined }));
    renderAt();
    fireEvent.keyDown(await screen.findByRole("button", { name: /Actions for Fly Jinnah/ }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: /Create quote for Fly Jinnah/ })).toHaveAttribute("aria-disabled", "true");
  });
});
