import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openMore } from "@/test/more-menu";

const gateway = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/deposits", () => ({ usePendingDepositCount: () => undefined }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayGet: gateway.get, gatewayPost: gateway.post }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: "super_admin", modules: undefined }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { GatewayError } from "@/lib/gateway/client";
import { QuotationsList } from "./QuotationsList";
import { AcceptDialog } from "./QuotationDialogs";
import { QuoteDialog } from "@/components/admin/search/QuoteDialog";
import { QuotesPendingCard } from "@/components/admin/dashboard/QuotesPendingCard";
import { NeedsActionSection } from "@/components/admin/dashboard/NeedsActionSection";
import type { Quotation } from "@/lib/quotations";

const money = (amount_minor: number) => ({ amount_minor, currency: "PKR" });
const quotation = (over: Partial<Quotation> = {}): Quotation => ({
  id: "11111111-1111-1111-1111-111111111111", product: "flight", source: "search", status: "draft", expiring: false, customer_name: "Ayesha Khan", quoted_by: "Travelian",
  trip: { origin: "KHI", destination: "DXB", departure_date: "2026-12-20", return_date: null, multi_city: false, cabin: "economy" },
  travelers: { adults: 1, children: 0, infants: 0 }, flights: [], fare: money(4_500_000), markup: money(50_000), total: money(4_550_000),
  valid_until: "2026-12-19T10:00:00Z", revision: 1, created_at: "2026-12-18T10:00:00Z", share_token: "t".repeat(24), can_change: true, ...over,
});

const wrap = (ui: React.ReactNode, path = "/admin/bookings/quotations") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => { gateway.get.mockReset(); gateway.post.mockReset(); });

describe("Quotations list", () => {
  it("lists quotations with a text status and only the actions the gateway allows", async () => {
    gateway.get.mockResolvedValue({ total: 3, items: [
      quotation(),
      quotation({ id: "22222222-2222-2222-2222-222222222222", status: "sent", expiring: true, customer_name: undefined, quoted_by: "Al Haider", can_change: false }),
      quotation({ id: "33333333-3333-3333-3333-333333333333", status: "accepted" }),
    ] });
    wrap(<QuotationsList />);
    const rows = await screen.findAllByRole("row");
    const draft = rows[1], sentExpiring = rows[2], accepted = rows[3];
    expect(within(draft).getByText("Draft")).toBeInTheDocument();
    expect(within(draft).getByText("KHI → DXB")).toBeInTheDocument();
    expect(within(draft).getByText("Rs 45,500")).toBeInTheDocument();
    expect(within(draft).getByRole("button", { name: /Accept quotation/ })).toBeInTheDocument();
    expect(within(sentExpiring).getByText("Sent")).toBeInTheDocument();
    expect(within(sentExpiring).getByText("Expiring")).toBeInTheDocument();
    expect(within(sentExpiring).getByRole("button", { name: /Share quotation/ })).toBeInTheDocument();
    expect(within(sentExpiring).queryByRole("button", { name: /Revise|Accept|as sent/ })).toBeNull();   // not this role's quotation
    expect(within(accepted).getByText("Accepted")).toBeInTheDocument();
    expect(within(accepted).queryByRole("button", { name: /Revise|Accept quotation|as sent/ })).toBeNull();
    expect(openMore(/More actions for quotation/, within(draft))).toEqual(["Share on WhatsApp", "Copy image", "Copy message", "Download image", "Download PDF", "Mark as sent", "Revise"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(openMore(/More actions for quotation/, within(accepted))).toEqual(["Copy image", "Copy message", "Download image", "Download PDF"]);
  });

  it("a group quotation is labelled Group and has no Accept (it is booked from Group Ticketing)", async () => {
    gateway.get.mockResolvedValue({ total: 1, items: [quotation({ product: "group", source: "group" })] });
    wrap(<QuotationsList />);
    const row = (await screen.findAllByRole("row"))[1];
    expect(within(row).getByText("20 Dec 2026")).toBeInTheDocument();
    expect(within(row).getByText("Group")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /Accept quotation/ })).toBeNull();
    expect(openMore(/More actions for quotation/, within(row))).toContain("Revise");
  });

  it("asks the gateway for the status and search kept in the URL", async () => {
    gateway.get.mockResolvedValue({ total: 0, items: [] });
    wrap(<QuotationsList />, "/admin/bookings/quotations?status=expiring&q=ayesha");
    await waitFor(() => expect(gateway.get).toHaveBeenCalledWith("/v1/quotations", expect.objectContaining({ status: "expiring", q: "ayesha", limit: 50, offset: 0 }), expect.anything()));
    expect(await screen.findByText("No quotations match these filters.")).toBeInTheDocument();
  });

  it("says how to make the first quotation when there are none", async () => {
    gateway.get.mockResolvedValue({ total: 0, items: [] });
    wrap(<QuotationsList />);
    expect(await screen.findByText(/choose Share quote on a fare/)).toBeInTheDocument();
  });

  it("shows the gateway's message when the list can't be loaded", async () => {
    gateway.get.mockRejectedValue(new GatewayError("unavailable", "Quotations are not available right now.", 503));
    wrap(<QuotationsList />);
    expect(await screen.findByText("Quotations are not available right now.")).toBeInTheDocument();
  });
});

describe("Create quote", () => {
  const open = () => wrap(<QuoteDialog searchId="search-123" fareIds={["f1", "f2"]} label="PK300 · Value" onClose={vi.fn()} />);

  it("sends the fares with the markup as paisa, then offers WhatsApp, the image and the PDF", async () => {
    gateway.post.mockResolvedValue(quotation());
    open();
    fireEvent.change(screen.getByLabelText("Customer name (optional)"), { target: { value: " Ayesha Khan " } });
    fireEvent.change(screen.getByLabelText("Markup (Rs)"), { target: { value: "1,500.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Create quote" }));
    await waitFor(() => expect(gateway.post).toHaveBeenCalledWith("/v1/quotations", { search_id: "search-123", fare_ids: ["f1", "f2"], markup_minor: 150_050, customer_name: "Ayesha Khan" }, expect.anything()));
    expect(await screen.findByText("Quotation created")).toBeInTheDocument();
    expect(screen.getByText("Rs 45,500")).toBeInTheDocument();           // the gateway's total, not computed here
    expect(screen.getByRole("button", { name: "Share on WhatsApp" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy image" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy message" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download image" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();
  });

  it("refuses a markup that isn't an amount, without calling the gateway", () => {
    open();
    fireEvent.change(screen.getByLabelText("Markup (Rs)"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Create quote" }));
    expect(screen.getByText("Enter the markup as an amount in Rs, 0 or more.")).toBeInTheDocument();
    expect(gateway.post).not.toHaveBeenCalled();
  });

  it("keeps the dialog open and shows why when the gateway refuses", async () => {
    gateway.post.mockRejectedValue(new GatewayError("unavailable", "The search expired. Search again.", 404));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Create quote" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The search expired. Search again.");
    expect(screen.getByRole("button", { name: "Create quote" })).toBeEnabled();
  });

  it("shows the gateway's reason for a 403, not the generic role sentence", async () => {
    gateway.post.mockRejectedValue(new GatewayError("forbidden", "Your role can't view this data.", 403, undefined, [], { detail: "Role may not use quotations." }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Create quote" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Role may not use quotations.");
  });
});

const REVALIDATION = { search_id: "s1", fare_ids: ["f1"], expires_at: "2026-12-18T11:00:00Z", quoted_fare: money(4_500_000), current_fare: money(4_500_000), current_total: money(4_550_000), price_changed: false };
const REPRICE = { quote_id: "q1", booking_mode: "hold", new_total: money(4_550_000), selling_total: money(4_550_000), price_changed: false, passengers: [{ count: 1 }], expires_at: "2026-12-18T11:00:00Z", booking_enabled: true };
const LEG = { direction: "outbound", origin: "KHI", destination: "DXB", airline_code: "PK", airline_name: "PIA", flight_number: "PK213", fare_name: "Value", stop_cities: [], departure_local: "2026-12-20T09:00:00", arrival_local: "2026-12-20T11:30:00" };

function HoldProbe() {
  const here = useLocation();
  const draft = here.state as { quotationId?: string; searchId?: string; picks?: { fare: { id: string } }[] } | null;
  return <p>Hold page {draft?.quotationId} {draft?.searchId} {draft?.picks?.map(pick => pick.fare.id).join(",")}</p>;
}
const withHold = (ui: React.ReactNode) => wrap(<Routes><Route path="/admin/bookings/quotations" element={ui} /><Route path="/admin/search/flights/hold" element={<HoldProbe />} /></Routes>);

describe("Accept", () => {
  it("revalidates, then opens the booking page for the fare; nothing is Accepted yet", async () => {
    gateway.post
      .mockResolvedValueOnce({ quotation: quotation(), revalidation: REVALIDATION })   // accept = revalidate only
      .mockResolvedValueOnce(REPRICE);                                                   // reprice for the hold
    withHold(<AcceptDialog quotation={quotation({ flights: [LEG] as Quotation["flights"] })} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Hold page 11111111-1111-1111-1111-111111111111 s1 f1")).toBeInTheDocument();
    expect(gateway.post).toHaveBeenNthCalledWith(1, "/v1/quotations/{quotation_id}/accept", { accept_price_change: false }, expect.anything());
    expect(gateway.post).toHaveBeenNthCalledWith(2, "/v1/live-ticketing/flights/reprice", { search_id: "s1", fare_ids: ["f1"] }, expect.anything());
    expect(gateway.post).not.toHaveBeenCalledWith("/v1/quotations/{quotation_id}/booking", expect.anything(), expect.anything());
    expect(screen.queryByText("Quotation accepted")).toBeNull();
  });

  it("shows the changed price and only goes on after the person accepts the new price", async () => {
    gateway.post
      .mockRejectedValueOnce(new GatewayError("unavailable", "The fare changed.", 409, "price_changed", [], { quoted_fare: money(4_500_000), current_fare: money(4_700_000), current_total: money(4_750_000) }))
      .mockResolvedValueOnce({ quotation: quotation(), revalidation: { ...REVALIDATION, price_changed: true } })
      .mockResolvedValueOnce({ ...REPRICE, price_changed: true });
    withHold(<AcceptDialog quotation={quotation({ flights: [LEG] as Quotation["flights"] })} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("The fare changed since this quotation was made.")).toBeInTheDocument();
    expect(screen.getByText(/Rs 45,000 → Rs 47,000/)).toBeInTheDocument();
    expect(screen.getByText(/New total with your markup: Rs 47,500/)).toBeInTheDocument();
    expect(gateway.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Accept the new price" }));
    expect(await screen.findByText(/Hold page/)).toBeInTheDocument();
    expect(gateway.post).toHaveBeenNthCalledWith(2, "/v1/quotations/{quotation_id}/accept", { accept_price_change: true }, expect.anything());
  });

  it("shows the gateway's reason when the quotation can't be accepted", async () => {
    gateway.post.mockRejectedValue(new GatewayError("unavailable", "This quotation has expired.", 409, "expired"));
    withHold(<AcceptDialog quotation={quotation({ flights: [LEG] as Quotation["flights"] })} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This quotation has expired.");
    expect(screen.queryByText(/Hold page/)).toBeNull();
  });
});

describe("Booking link and Quotes pending card", () => {
  it("links an accepted quotation to its booking", async () => {
    gateway.get.mockResolvedValue({ total: 1, items: [quotation({ status: "accepted", booking_id: "TRV-AB12CD" })] });
    wrap(<QuotationsList />);
    const link = await screen.findByRole("link", { name: "Booking TRV-AB12CD" });
    expect(link.getAttribute("href")).toContain("TRV-AB12CD");
  });

  it("shows the count with the action stripe and opens the Draft quotations", async () => {
    gateway.get.mockResolvedValue({ pending: 3 });
    wrap(<QuotesPendingCard />);
    const card = await screen.findByRole("link", { name: /Quotes pending: 3/ });
    expect(card.getAttribute("href")).toBe("/admin/bookings/quotations?status=draft");
  });

  it("shows a real zero as fine, and hides the card when the count can't be read", async () => {
    gateway.get.mockResolvedValueOnce({ pending: 0 });
    const first = wrap(<QuotesPendingCard />);
    expect(await screen.findByRole("link", { name: /Quotes pending: 0/ })).toBeInTheDocument();
    first.unmount();
    gateway.get.mockRejectedValueOnce(new GatewayError("unavailable", "Down.", 503));
    wrap(<QuotesPendingCard />);
    await waitFor(() => expect(gateway.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Quotes pending")).toBeNull();
  });

  it("is on the Dashboard with the other needs-action cards", async () => {
    gateway.get.mockResolvedValue({ pending: 2 });
    const needsAction = { pending_issuance: 1, payment_pending: 0, expiring_holds: 0, expiring_window_hours: 2, unknown_issuance: 0 };
    wrap(<NeedsActionSection data={needsAction as never} loading={false} query={{ period: "all" } as never} />);
    expect(await screen.findByRole("link", { name: /Quotes pending: 2/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pending issuance: 1/ })).toBeInTheDocument();
  });
});

