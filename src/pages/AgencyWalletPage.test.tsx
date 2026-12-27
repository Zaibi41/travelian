import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: api.get }));

import AgencyWalletPage from "./AgencyWalletPage";

const LEDGER = { currency: "PKR", billed_minor: 100_000, paid_minor: 60_000, balance_minor: 40_000, entries: [
  { at: "2026-12-02T10:00:00Z", kind: "payment", reference: "TRV-1", note: "wallet", debit_minor: 0, credit_minor: 60_000, balance_minor: 40_000 },
  { at: "2026-12-01T10:00:00Z", kind: "booking", reference: "TRV-1", note: "flight", debit_minor: 100_000, credit_minor: 0, balance_minor: 100_000 },
] };
const serve = (wallet: unknown) => api.get.mockImplementation(async (path: string) => (path === "/v1/agency/ledger" ? LEDGER : wallet));
const renderPage = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AgencyWalletPage /></QueryClientProvider></MemoryRouter>);

describe("Agency wallet page", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the balance and the ledger newest first", async () => {
    serve({ currency: "PKR", balance_minor: 300_000, entries: [
      { at: "2026-12-02T10:00:00Z", kind: "booking_payment", amount_minor: -200_000, balance_minor: 300_000, reference: "TRV-1" },
      { at: "2026-12-01T10:00:00Z", kind: "deposit", amount_minor: 500_000, balance_minor: 500_000, reference: "BT-1" },
    ] });
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Wallet" })).toBeInTheDocument();
    expect(screen.getAllByText("Rs 3,000").length).toBeGreaterThan(0);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("Booking payment");
    expect(rows[1]).toHaveTextContent("Deposit");
  });

  it("shows the complete account ledger with what is owed", async () => {
    serve({ currency: "PKR", balance_minor: 0, entries: [] });
    renderPage();
    expect(await screen.findByRole("heading", { name: "Account ledger" })).toBeInTheDocument();
    expect(await screen.findByText("Balance owed")).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "Account ledger, newest first" });
    expect(table).toHaveTextContent("Payment");
    expect(table).toHaveTextContent("Booking");
    expect(table).not.toHaveTextContent(/profit|margin|supplier/i);
  });

  it("searches the statement and says when nothing matches", async () => {
    serve({ currency: "PKR", balance_minor: 0, entries: [] });
    renderPage();
    const search = await screen.findByRole("searchbox", { name: "Search" });
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(screen.getByRole("status")).toHaveTextContent("No lines match this search.");
    fireEvent.change(search, { target: { value: "trv-1" } });
    expect(screen.getByRole("table", { name: "Account ledger, newest first" })).toHaveTextContent("TRV-1");
  });

  it("says so when there is nothing yet", async () => {
    serve({ currency: "PKR", balance_minor: 0, entries: [] });
    renderPage();
    expect(await screen.findByText(/Travelian adds your deposits here/)).toBeInTheDocument();
  });
});
