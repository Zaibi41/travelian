import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const gateway = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayGet: gateway.get, gatewayPost: gateway.post }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { GatewayError } from "@/lib/gateway/client";
import { QuotationsList } from "./QuotationsList";
import { AcceptDialog } from "./QuotationDialogs";
import { QuoteDialog } from "@/components/admin/search/QuoteDialog";
import type { Quotation } from "@/lib/quotations";

const money = (amount_minor: number) => ({ amount_minor, currency: "PKR" });
const quotation = (over: Partial<Quotation> = {}): Quotation => ({
  id: "11111111-1111-1111-1111-111111111111", status: "draft", expiring: false, customer_name: "Ayesha Khan", quoted_by: "Travelian",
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
    expect(within(draft).getByRole("button", { name: /Mark quotation .* as sent/ })).toBeInTheDocument();
    expect(within(draft).getByRole("button", { name: /Accept quotation/ })).toBeInTheDocument();
    expect(within(sentExpiring).getByText("Sent")).toBeInTheDocument();
    expect(within(sentExpiring).getByText("Expiring")).toBeInTheDocument();
    expect(within(sentExpiring).getByRole("button", { name: /Share quotation/ })).toBeInTheDocument();
    expect(within(sentExpiring).queryByRole("button", { name: /Revise|Accept|as sent/ })).toBeNull();   // not this role's quotation
    expect(within(accepted).getByText("Accepted")).toBeInTheDocument();
    expect(within(accepted).queryByRole("button", { name: /Revise|Accept quotation|as sent/ })).toBeNull();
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
    expect(await screen.findByText(/choose Create quote on a fare/)).toBeInTheDocument();
  });

  it("shows the gateway's message when the list can't be loaded", async () => {
    gateway.get.mockRejectedValue(new GatewayError("unavailable", "Quotations are not available right now.", 503));
    wrap(<QuotationsList />);
    expect(await screen.findByText("Quotations are not available right now.")).toBeInTheDocument();
  });
});

describe("Create quote", () => {
  const open = () => wrap(<QuoteDialog searchId="search-123" fareIds={["f1", "f2"]} label="PK300 · Value" onClose={vi.fn()} />);

  it("sends the fares with the markup as paisa, then offers WhatsApp and PDF", async () => {
    gateway.post.mockResolvedValue(quotation());
    open();
    fireEvent.change(screen.getByLabelText("Customer name (optional)"), { target: { value: " Ayesha Khan " } });
    fireEvent.change(screen.getByLabelText("Markup (Rs)"), { target: { value: "1,500.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Create quote" }));
    await waitFor(() => expect(gateway.post).toHaveBeenCalledWith("/v1/quotations", { search_id: "search-123", fare_ids: ["f1", "f2"], markup_minor: 150_050, customer_name: "Ayesha Khan" }, expect.anything()));
    expect(await screen.findByText("Quotation created")).toBeInTheDocument();
    expect(screen.getByText("Rs 45,500")).toBeInTheDocument();           // the gateway's total, not computed here
    expect(screen.getByRole("button", { name: "Share on WhatsApp" })).toBeInTheDocument();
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

describe("Accept", () => {
  it("shows the changed price and only accepts it after the person says so", async () => {
    gateway.post
      .mockRejectedValueOnce(new GatewayError("unavailable", "The fare changed.", 409, "price_changed", [], { quoted_fare: money(4_500_000), current_fare: money(4_700_000), current_total: money(4_750_000) }))
      .mockResolvedValueOnce({ quotation: quotation({ status: "accepted" }), revalidation: { search_id: "s", fare_ids: ["f"], expires_at: "2026-12-18T11:00:00Z", quoted_fare: money(4_500_000), current_fare: money(4_700_000), price_changed: true, current_total: money(4_750_000) } });
    wrap(<AcceptDialog quotation={quotation()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("The fare changed since this quotation was made.")).toBeInTheDocument();
    expect(screen.getByText(/Rs 45,000 → Rs 47,000/)).toBeInTheDocument();
    expect(screen.getByText(/New total with your markup: Rs 47,500/)).toBeInTheDocument();
    expect(gateway.post).toHaveBeenLastCalledWith("/v1/quotations/{quotation_id}/accept", { accept_price_change: false }, expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Accept the new price" }));
    expect(await screen.findByText("Quotation accepted")).toBeInTheDocument();
    expect(gateway.post).toHaveBeenLastCalledWith("/v1/quotations/{quotation_id}/accept", { accept_price_change: true }, expect.anything());
  });
});
