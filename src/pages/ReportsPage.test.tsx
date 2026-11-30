import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError } from "@/lib/gateway/client";
import { REPORT } from "../../e2e/support/report-fixture";

// Reports (#70). Gateway mocked; made-up data.
const api = vi.hoisted(() => ({ fetchFinanceReport: vi.fn(), exportReportXlsx: vi.fn(), exportReportCsv: vi.fn(), saveBlob: vi.fn() }));
vi.mock("@/lib/finance/api", async (original) => ({ ...(await original<object>()), ...api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

import ReportsPage from "./ReportsPage";

function renderPage(url = "/admin/reports") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}><ReportsPage /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => { vi.clearAllMocks(); api.fetchFinanceReport.mockResolvedValue(REPORT); });

describe("ReportsPage", () => {
  it("shows tiles from the gateway, with profit not known counted apart", async () => {
    renderPage();
    expect((await screen.findAllByText("Rs 421,300")).length).toBeGreaterThan(0);
    expect(screen.getByText("1 booking: profit not known")).toBeInTheDocument();
    expect(api.fetchFinanceReport.mock.calls[0][0]).toEqual({ granularity: "day", product: undefined });
    expect(screen.getAllByText("Not known").length).toBeGreaterThan(0);
  });

  it("filters from the URL and exports", async () => {
    api.exportReportXlsx.mockResolvedValue(new Blob(["x"]));
    renderPage("/admin/reports?date=month&by=week&product=group");
    await waitFor(() => expect(api.fetchFinanceReport.mock.calls[0][0]).toMatchObject({ granularity: "week", product: "group" }));
    expect(api.fetchFinanceReport.mock.calls[0][0].date_from).toMatch(/-01$/);
    fireEvent.click(await screen.findByRole("button", { name: "Export Excel" }));
    await waitFor(() => expect(api.saveBlob).toHaveBeenCalled());
  });

  it("channel and agency go to the gateway; the agencies come from it; exports keep the filters", async () => {
    api.fetchFinanceReport.mockResolvedValue({ ...REPORT, agencies: [{ id: "a1", name: "Al Haider" }] });
    api.exportReportXlsx.mockResolvedValue(new Blob(["x"]));
    renderPage("/admin/reports?channel=b2b&agency=a1&cost=missing");
    await waitFor(() => expect(api.fetchFinanceReport.mock.calls[0][0]).toMatchObject({ channel: "b2b", agency_id: "a1", missing_cost: true }));
    fireEvent.click(await screen.findByRole("button", { name: "Export Excel" }));
    await waitFor(() => expect(api.exportReportXlsx).toHaveBeenCalledWith({ granularity: "day", product: undefined, channel: "b2b", agency_id: "a1" }));
  });

  it("Fix missing costs lists those bookings; the cards open their lists", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("link", { name: "Fix missing costs" }));
    await waitFor(() => expect(api.fetchFinanceReport.mock.calls.at(-1)?.[0]).toMatchObject({ missing_cost: true }));
    expect(await screen.findByText(/Only bookings whose supplier cost is missing/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "TRV-OLD001" })).toHaveAttribute("href", "/admin/bookings/TRV-OLD001/supplier-payment");
    fireEvent.click(screen.getByRole("link", { name: "Receivables" }));
    expect(await screen.findByRole("table", { name: "Receivables" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Refunds due" })).toHaveAttribute("href", "/admin/finance/payments?tab=refunds");
  });

  it.each([[1, "1 card payment has no PayFast fee recorded yet; its profit leaves the fee out until it is recorded."],
    [2, "2 card payments have no PayFast fee recorded yet; their profit leaves the fee out until it is recorded."]])("%i card payments without a fee", async (count, text) => {
    api.fetchFinanceReport.mockResolvedValue({ ...REPORT, totals: { ...REPORT.totals, payment_fees_missing: count } });
    renderPage();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("without cost access there is no profit tile or profit by booking", async () => {
    api.fetchFinanceReport.mockResolvedValue({ ...REPORT, totals: { ...REPORT.totals, profit: null, supplier_charge: null }, by_booking: null, supplier_spend: null });
    renderPage();
    expect((await screen.findAllByText("Rs 421,300")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Profit by booking")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Receivables" })).toBeInTheDocument();
  });

  it("no Finance permission", async () => {
    api.fetchFinanceReport.mockRejectedValue(new GatewayError("forbidden", "Finance access denied.", 403));
    renderPage();
    expect(await screen.findByText("Not available for your role")).toBeInTheDocument();
  });
});
