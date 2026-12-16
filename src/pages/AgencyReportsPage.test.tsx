import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: api.get }));

import AgencyReportsPage from "./AgencyReportsPage";

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AgencyReportsPage /></QueryClientProvider>);

describe("Agency reports", () => {
  it("shows totals and rows, with no cost or profit", async () => {
    api.get.mockResolvedValue({ date_from: "2026-12-01", date_to: "2026-12-31", currency: "PKR", bookings: 3, sold_minor: 170_000, cancelled: 1,
      rows: [{ day: "2026-12-10", product: "flight", bookings: 2, sold_minor: 150_000 }, { day: "2026-12-10", product: "hotel", bookings: 1, sold_minor: 20_000 }] });
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Reports" })).toBeInTheDocument();
    expect(await screen.findByText("Rs 1,700")).toBeInTheDocument();
    expect(screen.getAllByText("Flights").length).toBeGreaterThan(1);
    expect(document.body).not.toHaveTextContent(/profit|margin|cost/i);
  });

  it("says so when there are no bookings", async () => {
    api.get.mockResolvedValue({ date_from: "2026-12-01", date_to: "2026-12-31", currency: "PKR", bookings: 0, sold_minor: 0, cancelled: 0, rows: [] });
    renderPage();
    expect(await screen.findByText("No bookings between these dates.")).toBeInTheDocument();
  });
});
