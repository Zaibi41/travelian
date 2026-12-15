import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: api.get }));

import AgencyWalletPage from "./AgencyWalletPage";

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AgencyWalletPage /></QueryClientProvider>);

describe("Agency wallet page", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the balance and the ledger newest first", async () => {
    api.get.mockResolvedValue({ currency: "PKR", balance_minor: 300_000, entries: [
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

  it("says so when there is nothing yet", async () => {
    api.get.mockResolvedValue({ currency: "PKR", balance_minor: 0, entries: [] });
    renderPage();
    expect(await screen.findByText(/Travelian adds your deposits here/)).toBeInTheDocument();
  });
});
