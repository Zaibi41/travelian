import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chooseMore, openMore } from "@/test/more-menu";
import { GatewayError } from "@/lib/gateway/client";

// Finance operations screens. Gateway mocked; made-up suppliers, amounts and people.
const api = vi.hoisted(() => ({
  fetchSuppliers: vi.fn(), fetchSupplierLedger: vi.fn(), fetchSaleOptions: vi.fn(), previewTicketSale: vi.fn(), saveTicketSale: vi.fn(),
  fetchTicketSales: vi.fn(), previewTicketSaleCorrection: vi.fn(), correctTicketSale: vi.fn(), voidTicketSale: vi.fn(), fetchFinanceOverview: vi.fn(), fetchCustomerDues: vi.fn(), fetchSupplierRefunds: vi.fn(), applySupplierRefund: vi.fn(),
  fetchSupplierPayables: vi.fn(), markSupplierPaid: vi.fn(), updateSupplier: vi.fn(), deleteSupplier: vi.fn(), recordFinalPnr: vi.fn(), uploadTicketPdf: vi.fn(), fetchTicketWhatsApp: vi.fn(),
}));
vi.mock("@/lib/finance/ops-api", async (original) => ({ ...(await original<object>()), ...api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import SupplierBalancesPage from "./SupplierBalancesPage";
import TicketSaleEntryPage from "./TicketSaleEntryPage";
import FinanceOverviewPage from "./FinanceOverviewPage";
import CustomerDuesPage from "./CustomerDuesPage";
import SupplierRefundsPage from "./SupplierRefundsPage";

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const supplier = (over: Record<string, unknown>) => ({
  section: "direct", booking_mode: "manual", balance_mode: "manual", total_topped_up: rs(0), total_deducted: rs(0), status: "ok", ...over,
});
const SUPPLIERS = { suppliers: [
  supplier({ id: "southair", name: "South Air", section: "api", booking_mode: "api", balance_mode: "api", current_balance: rs(500_000), status: "ok" }),
  supplier({ id: "sooperfare", name: "Sooperfare", section: "api", booking_mode: "api", current_balance: null, status: "not_set_up" }),
  supplier({ id: "airsial", name: "AirSial", opening_balance: rs(100_000), opening_set_at: "2026-11-20T00:00:00Z", total_deducted: rs(90_000),
    current_balance: rs(10_000), low_threshold: rs(20_000), status: "low", last_updated: "2026-11-24T08:00:00Z" }),
] };

function renderPage(page: React.ReactNode, url = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}>{page}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchSuppliers.mockResolvedValue(SUPPLIERS);
  api.fetchTicketSales.mockResolvedValue({ items: [], can_confirm: true });
  api.fetchSupplierPayables.mockResolvedValue({ items: [], total: rs(0) });
});

describe("Supplier Balances", () => {
  it("shows the two sections with booking and balance badges and the status pill", async () => {
    renderPage(<SupplierBalancesPage />);
    const api_ = await screen.findByRole("region", { name: "API-integrated" });
    const table = within(api_).getAllByRole("table")[0] ?? api_;
    expect(within(table).getAllByText("South Air").length).toBeGreaterThan(0);
    expect(within(api_).getAllByText("Booking: API").length).toBeGreaterThan(0);
    expect(within(api_).getAllByText("Balance: API").length).toBeGreaterThan(0);
    expect(within(api_).getAllByText("Balance: Manual").length).toBeGreaterThan(0); // Sooperfare: no balance endpoint
    const direct = screen.getByRole("region", { name: "Direct airline IDs" });
    expect(within(direct).getAllByText("Low").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Add Supplier/ })).toBeInTheDocument();
  });

  it("the ledger shows Ticket Sale Entry and booking deductions in one history, each linked to its cause", async () => {
    api.fetchSupplierLedger.mockResolvedValue({ supplier: SUPPLIERS.suppliers[2], items: [
      { at: "2026-11-20T00:00:00Z", kind: "opening", amount: rs(100_000), balance_after: rs(100_000), description: "Opening balance", counted: true },
      { at: "2026-11-21T00:00:00Z", kind: "ticket_sale", amount: rs(-60_000), balance_after: rs(40_000), description: "Ticket Sale Entry #7", ticket_sale_number: 7, by_role: "super_admin", counted: true },
      { at: "2026-11-22T00:00:00Z", kind: "booking_charge", amount: rs(-30_000), balance_after: rs(10_000), description: "Supplier payment settlement", booking_reference: "TRV-ABC123", by_role: "staff", counted: true },
    ] });
    renderPage(<SupplierBalancesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "AirSial ledger" }));
    const ledger = await screen.findByRole("list", { name: "AirSial ledger" });
    const rows = within(ledger).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByRole("link", { name: "Booking TRV-ABC123" })).toHaveAttribute("href", "/admin/bookings/TRV-ABC123");
    expect(within(rows[1]).getByRole("link", { name: "Ticket Sale Entry #7" })).toHaveAttribute("href", "/admin/finance/ticket-sales?entry=7");
  });

  it("Edit and Delete a supplier (#252); one connected by API keeps its name and type and has no Delete", async () => {
    api.updateSupplier.mockResolvedValue({ ...SUPPLIERS.suppliers[2], name: "AirSial Lahore" });
    api.deleteSupplier.mockResolvedValue({ deleted: true });
    renderPage(<SupplierBalancesPage />);
    const direct = await screen.findByRole("region", { name: "Direct airline IDs" });
    expect(screen.getByRole("heading", { name: "B2B / Consolidator portals" })).toBeInTheDocument();
    expect(openMore("More actions for South Air", within(screen.getByRole("region", { name: "API-integrated" })))).toEqual(["Edit"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    chooseMore("More actions for AirSial", "Edit", within(direct));
    const name = await screen.findByLabelText("Supplier name");
    expect(name).toHaveValue("AirSial");
    fireEvent.change(name, { target: { value: "AirSial Lahore" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateSupplier).toHaveBeenCalledWith("airsial", {
      name: "AirSial Lahore", section: "direct", settlement_tag: null, low_threshold_minor: 2_000_000, fields: ["name", "section", "settlement_tag", "low_threshold_minor"] }));
    chooseMore("More actions for AirSial", "Delete", within(direct));
    expect(await screen.findByRole("heading", { name: "Delete AirSial?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete supplier" }));
    await waitFor(() => expect(api.deleteSupplier).toHaveBeenCalledWith("airsial"));
  });

  it("an API-connected supplier's Edit changes only the tag and threshold", async () => {
    api.updateSupplier.mockResolvedValue(SUPPLIERS.suppliers[0]);
    renderPage(<SupplierBalancesPage />);
    const region = await screen.findByRole("region", { name: "API-integrated" });
    chooseMore("More actions for South Air", "Edit", within(region));
    expect(await screen.findByLabelText("Supplier name")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateSupplier).toHaveBeenCalledWith("southair", { settlement_tag: null, low_threshold_minor: null, fields: ["settlement_tag", "low_threshold_minor"] }));
  });

  it("no permission", async () => {
    api.fetchSuppliers.mockRejectedValueOnce(new GatewayError("forbidden", "Needs Finance.", 403));
    renderPage(<SupplierBalancesPage />);
    expect(await screen.findByText("Not available for your role")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Supplier/ })).not.toBeInTheDocument();
  });
});

describe("Ticket Sale Entry", () => {
  const OPTIONS = { suppliers: [
    { id: "airsial", name: "AirSial", source_type: "own_airline_id" }, { id: "nct", name: "NCT", source_type: "b2b_partner" },
    { id: "skypass", name: "SkyPass", source_type: "group_supplier" }, { id: "al_haider", name: "Al Haider", source_type: "group_supplier" },
  ], accounts: [{ id: "a1", name: "UBL Business", detail: "business" }], partners: [{ id: "p1", name: "Karachi Travels" }] };

  it("staff without Finance submit it for Finance to confirm, and the gateway's effects are shown", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: false });
    api.previewTicketSale.mockResolvedValue({ profit: rs(2_000), due: rs(62_000), problems: [], confirmed_on_save: false,
      effects: ["Be sent to Finance to confirm. Nothing below happens until Finance confirms it.", "Deduct the cost from AirSial's balance when Finance confirms it (if the balance covers it)."] });
    api.fetchTicketSales.mockResolvedValue({ items: [], can_confirm: false });
    renderPage(<TicketSaleEntryPage />);
    expect(await screen.findByRole("button", { name: "Submit for Finance to confirm" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cost (Rs)"), { target: { value: "60000" } });
    fireEvent.change(screen.getByLabelText("Sale price (Rs)"), { target: { value: "62000" } });
    expect(await screen.findByText(/when Finance confirms it/)).toBeInTheDocument();
    expect(await screen.findByText("Rs 2,000")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit for Finance to confirm" }));
    expect(await screen.findByText("Find or add the customer.")).toBeInTheDocument();
    expect(api.saveTicketSale).not.toHaveBeenCalled();
  });

  it("issue 472: a new form starts with both times as now, keeps optional fields folded away and shows no red before Save", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockRejectedValue(new Error("Some details need correcting."));
    api.fetchTicketSales.mockResolvedValue({ items: [], can_confirm: true });
    renderPage(<TicketSaleEntryPage />);
    const form = await screen.findByRole("form", { name: "Ticket Sale Entry" });
    const booked = within(form).getByLabelText<HTMLInputElement>("Booked on (PKT)");
    expect(booked.value).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
    expect(within(form).getByLabelText<HTMLInputElement>("Issued on (PKT)").value).toBe(booked.value);
    const more = within(form).getByRole("button", { name: "More details (optional)" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(within(form).getByLabelText("Notes (optional)")).not.toBeVisible();
    fireEvent.click(more);
    expect(within(form).getByLabelText("Notes (optional)")).toBeVisible();
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(screen.queryByText("Some details need correcting.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    expect(await screen.findByText("Some details need correcting.")).toBeInTheDocument();
  });

  it("B2B Partner shows the partner picker; Finance saves directly; a refused preview blocks saving", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(1_000), due: rs(0), effects: [], confirmed_on_save: true,
      problems: ["AirSial's balance would go below zero (Rs -10,000). Top up AirSial first."] });
    renderPage(<TicketSaleEntryPage />);
    expect(await screen.findByRole("button", { name: "Save entry" })).toBeInTheDocument();
    expect(screen.queryByLabelText("B2B partner")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Channel" })).getByRole("radio", { name: "B2B Partner" }));
    expect(screen.getByLabelText("B2B partner")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cost (Rs)"), { target: { value: "50000" } });
    expect(await screen.findByText(/would go below zero/)).toBeInTheDocument();
  });

  const SALE = {
    id: "s1", number: 1, channel: "direct", passenger_name: "Muhammad Azam", customer_person_id: "c1", travel_date: null, route: null, pnr: null,
    supplier_id: "airsial", supplier_name: "AirSial", supplier_type: "own_airline_id", supplier_payment: "balance", cost: rs(75_000), sale: rs(75_000), received: rs(75_000), due: rs(0), profit: rs(0),
    payment_account_id: "a1", payment_account: "UBL Business", ticket_status: "issued", state: "confirmed", submitted_at: "2026-11-25T13:57:00Z",
    submitted_by_role: "super_admin", booked_at: "2026-11-25T05:00:00Z", issued_at: "2026-11-25T07:30:00Z",
  };

  it("Travelian — Direct (no platform) (#252): no supplier list, nothing to pay; saved as no supplier", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(0), due: rs(0), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    const source = await screen.findByRole("radiogroup", { name: "Purchased from" });
    const direct = within(source).getByRole("radio", { name: "Travelian — Direct (no platform)" });
    expect(direct).toHaveAttribute("aria-checked", "false"); // not the default: staff choose
    fireEvent.click(direct);
    expect(screen.queryByLabelText("How you paid the supplier")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /Own Airline ID|B2B Partner|Group Supplier/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cost (Rs)"), { target: { value: "100" } });
    await waitFor(() => expect(api.previewTicketSale).toHaveBeenLastCalledWith(expect.objectContaining({ supplier_id: null, supplier_payment: null }), expect.anything()));
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    expect(await screen.findByText("Find or add the customer.")).toBeInTheDocument(); // not "Choose who…": the choice is made
  });

  it("an entry with no supplier shows Travelian — Direct, and the list filters by Purchased from in the URL", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [{ ...SALE, supplier_id: null, supplier_name: null, supplier_type: null, supplier_payment: null }], can_confirm: true });
    renderPage(<TicketSaleEntryPage />, "/?platform=none");
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Travelian — Direct (no platform)")).toBeInTheDocument();
    expect(api.fetchTicketSales).toHaveBeenCalledWith(undefined, "none", { from: undefined, to: undefined }, expect.anything());
  });

  it("#317: Booked on is required, Issued on when Issued, the ticketing deadline when On hold; sent in Pakistan time", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(0), due: rs(0), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    const form = await screen.findByRole("form", { name: "Ticket Sale Entry" });
    expect(within(form).getByLabelText("Booked on (PKT)")).toBeInTheDocument();
    expect(within(form).getByLabelText("Issued on (PKT)")).toBeInTheDocument();
    expect(within(form).queryByLabelText("Ticketing deadline (PKT)")).not.toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText("Booked on (PKT)"), { target: { value: "2026-12-12T10:15" } });
    fireEvent.change(within(form).getByLabelText("Issued on (PKT)"), { target: { value: "2026-12-12T11:00" } });
    fireEvent.change(within(form).getByLabelText("Supplier booking reference (optional)"), { target: { value: "SPA-ZCP" } });
    await waitFor(() => expect(api.previewTicketSale).toHaveBeenLastCalledWith(expect.objectContaining({
      booked_at: "2026-12-12T10:15:00", issued_at: "2026-12-12T11:00:00", ticketing_deadline: null, supplier_booking_ref: "SPA-ZCP" }), expect.anything()));
  });

  it("issue 321: Booked on and Issued on show for every channel and every Purchased from option", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(0), due: rs(0), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    const form = await screen.findByRole("form", { name: "Ticket Sale Entry" });
    const channels = within(form).getByRole("radiogroup", { name: "Channel" });
    const sources = within(form).getByRole("radiogroup", { name: "Purchased from" });
    for (const channel of ["Direct Customer", "B2B Partner", "Other / Sub-agent"]) {
      fireEvent.click(within(channels).getByRole("radio", { name: channel }));
      for (const source of within(sources).getAllByRole("radio")) {
        fireEvent.click(source);
        expect(within(form).getByLabelText("Booked on (PKT)")).toBeInTheDocument();
        // A Group Supplier ticket starts as Awaiting final PNR: Issued on is asked with the final PNR.
        if (source.textContent === "Group Supplier") expect(within(form).queryByLabelText("Issued on (PKT)")).not.toBeInTheDocument();
        else expect(within(form).getByLabelText("Issued on (PKT)")).toBeInTheDocument();
      }
    }
  });

  it("#317: the list shows Booked and Issued in Pakistan time, a passed deadline in red words, and filters by issue date in the URL", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ can_confirm: true, items: [
      { ...SALE, supplier_booking_ref: "SPA-ZCP" },
      { ...SALE, id: "s2", number: 2, ticket_status: "on_hold", issued_at: null, ticketing_deadline: "2026-12-01T10:00:00Z" },
    ] });
    renderPage(<TicketSaleEntryPage />, "/?issued_from=2026-11-01&issued_to=2026-11-30");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByText("25 Nov 2026, 10:00").length).toBeGreaterThan(0); // 05:00 UTC = 10:00 PKT
    expect(within(table).getByText("25 Nov 2026, 12:30")).toBeInTheDocument();
    expect(within(table).getByText("Deadline passed")).toBeInTheDocument();
    expect(within(table).getByText("Supplier ref SPA-ZCP")).toBeInTheDocument();
    expect(api.fetchTicketSales).toHaveBeenCalledWith(undefined, undefined, { from: "2026-11-01", to: "2026-11-30" }, expect.anything());
    expect(screen.getByLabelText("Issued from")).toHaveValue("2026-11-01");
  });

  it("hides Edit and Void unless the gateway says this user can edit", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [SALE], can_confirm: true, can_edit: false });
    renderPage(<TicketSaleEntryPage />);
    expect(await screen.findByText("Muhammad Azam")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit entry #1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Void entry #1" })).not.toBeInTheDocument();
  });

  it("Super Admin edits an entry in the same form, with a reason, and sees what the gateway will do", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [SALE, { ...SALE, id: "s0", number: 0, state: "reversed", corrected_by_number: 1, correction_reason: "Cost was wrong" }],
      can_confirm: true, can_edit: true });
    api.previewTicketSaleCorrection.mockResolvedValue({ profit: rs(0), due: rs(0), problems: [], confirmed_on_save: true,
      effects: ["Update entry #1 in place: route, PNR.", "No balance, account or profit changes."] });
    api.correctTicketSale.mockResolvedValue({ ...SALE, route: "LHE-JED", pnr: "9Y08DC" });
    renderPage(<TicketSaleEntryPage />);
    expect(await screen.findByText("Reversed")).toBeInTheDocument();
    expect(screen.getByText("Replaced by #1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit entry #0" })).not.toBeInTheDocument(); // a reversed entry can't be edited
    fireEvent.click(screen.getByRole("button", { name: "Edit entry #1" }));
    const form = await screen.findByRole("form", { name: "Edit Ticket Sale Entry #1" });
    expect(within(form).getByLabelText("Cost (Rs)")).toHaveValue("75000");
    expect(within(form).getByText("Muhammad Azam")).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText("Route (optional)"), { target: { value: "LHE-JED" } });
    fireEvent.change(within(form).getByLabelText("PNR (optional)"), { target: { value: "9y08dc" } });
    await waitFor(() => expect(api.previewTicketSaleCorrection).toHaveBeenCalledWith("s1", expect.objectContaining({ route: "LHE-JED", pnr: "9Y08DC" }), expect.anything()));
    expect(await within(form).findByText("Update entry #1 in place: route, PNR.")).toBeInTheDocument();
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findAllByText("Say why the entry is being changed.")).not.toHaveLength(0);
    expect(api.correctTicketSale).not.toHaveBeenCalled();
    fireEvent.change(within(form).getByLabelText("Reason for the change"), { target: { value: "PNR missing" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.correctTicketSale).toHaveBeenCalledWith("s1", expect.objectContaining({ pnr: "9Y08DC", customer_person_id: "c1", reason: "PNR missing" })));
    expect(await screen.findByRole("form", { name: "Ticket Sale Entry" })).toBeInTheDocument();
  });

  it("Purchased from: the source type first, then the name; how the supplier was paid; several passengers sent for the gateway to total", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ cost: rs(110_000), sale: rs(116_000), profit: rs(6_000), due: rs(16_000), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    const source = await screen.findByRole("radiogroup", { name: "Purchased from" });
    expect(screen.queryByLabelText("How you paid the supplier")).not.toBeInTheDocument();
    fireEvent.click(within(source).getByRole("radio", { name: "B2B Partner" }));
    expect(screen.getByLabelText("How you paid the supplier")).toBeInTheDocument();
    fireEvent.click(within(source).getByRole("radio", { name: "Own Airline ID" }));
    expect(screen.queryByLabelText("How you paid the supplier")).not.toBeInTheDocument();
    expect(screen.getByText(/Paid from the airline ID's balance/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cost (Rs)"), { target: { value: "60000" } });
    fireEvent.change(screen.getByLabelText("Sale price (Rs)"), { target: { value: "62000" } });
    fireEvent.click(screen.getByRole("button", { name: "Add passenger" }));
    const second = screen.getByRole("group", { name: "Passenger 2" });
    fireEvent.change(within(second).getByLabelText("Passenger 2"), { target: { value: "Ayesha Azam" } });
    fireEvent.change(within(second).getByLabelText("Cost (Rs)"), { target: { value: "50000" } });
    fireEvent.change(within(second).getByLabelText("Sale price (Rs)"), { target: { value: "54000" } });
    await waitFor(() => expect(api.previewTicketSale).toHaveBeenLastCalledWith(expect.objectContaining({
      supplier_id: null, passengers: [
        { name: "", ticket_number: null, cost_minor: 6_000_000, sale_minor: 6_200_000 },
        { name: "Ayesha Azam", ticket_number: null, cost_minor: 5_000_000, sale_minor: 5_400_000 },
      ] }), expect.anything()));
    expect(await screen.findByText("Total sale price")).toBeInTheDocument();
    expect(screen.getByText("Rs 116,000")).toBeInTheDocument(); // the gateway's total, not the page's
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    expect(await screen.findByText("Find or add the customer.")).toBeInTheDocument();
    expect(api.saveTicketSale).not.toHaveBeenCalled();
  });

  const PNR = { ...SALE, pnr: "9YCGCD", route: "LHE-MCT", cost: rs(155_000), sale: rs(160_000), amounts: "total" as const, passengers: [
    { position: 1, name: "Muhammad Azam", ticket_number: null, cost: rs(51_668), sale: rs(53_334) },
    { position: 2, name: "Ayesha Azam", ticket_number: null, cost: rs(51_666), sale: rs(53_333) },
    { position: 3, name: "Ali Azam", ticket_number: null, cost: rs(51_666), sale: rs(53_333) }] };

  it("issue 314: Total for PNR takes one total cost and sale price and the gateway splits them", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ cost: rs(155_000), sale: rs(160_000), profit: rs(5_000), due: rs(15_000), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    const form = await screen.findByRole("form", { name: "Ticket Sale Entry" });
    expect(within(form).queryByRole("radiogroup", { name: "Amounts" })).not.toBeInTheDocument(); // one passenger: priced on its row
    fireEvent.click(within(form).getByRole("button", { name: "Add passenger" }));
    fireEvent.click(within(form).getByRole("button", { name: "Add passenger" }));
    const amounts = within(form).getByRole("radiogroup", { name: "Amounts" });
    expect(within(amounts).getByRole("radio", { name: "Per passenger" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(amounts).getByRole("radio", { name: "Total for PNR" }));
    expect(within(form).queryByLabelText("Cost (Rs)")).not.toBeInTheDocument();
    expect(within(form).getByText(/Split equally across the 3 passengers/)).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText("Total cost for the PNR (Rs)"), { target: { value: "155000" } });
    fireEvent.change(within(form).getByLabelText("Total sale price for the PNR (Rs)"), { target: { value: "160000" } });
    fireEvent.change(within(form).getByLabelText("Amount received (Rs, optional)"), { target: { value: "145000" } });
    await waitFor(() => expect(api.previewTicketSale).toHaveBeenLastCalledWith(expect.objectContaining({
      amounts: "total", cost_minor: 15_500_000, sale_minor: 16_000_000, received_minor: 14_500_000,
      passengers: [0, 1, 2].map(() => expect.objectContaining({ cost_minor: 0, sale_minor: 0 })) }), expect.anything()));
    expect(await within(form).findByText("Rs 15,000")).toBeInTheDocument(); // still due, from the gateway
    expect(within(form).getByText("Rs 5,000")).toBeInTheDocument();
  });

  it("issue 314: an entry saved as Total for PNR is edited as the totals; a missing amount names the passengers", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [PNR], can_confirm: true, can_edit: true });
    api.previewTicketSaleCorrection.mockResolvedValue({ profit: rs(5_000), due: rs(0), problems: [], confirmed_on_save: true, effects: [] });
    renderPage(<TicketSaleEntryPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit entry #1" }));
    const form = await screen.findByRole("form", { name: "Edit Ticket Sale Entry #1" });
    expect(within(form).getByRole("radio", { name: "Total for PNR" })).toHaveAttribute("aria-checked", "true");
    expect(within(form).getByLabelText("Total cost for the PNR (Rs)")).toHaveValue("155000");
    // Per passenger: the split amounts on each row; empty ones are named.
    fireEvent.click(within(form).getByRole("radio", { name: "Per passenger" }));
    fireEvent.change(within(within(form).getByRole("group", { name: "Passenger 2" })).getByLabelText("Cost (Rs)"), { target: { value: "" } });
    fireEvent.change(within(within(form).getByRole("group", { name: "Passenger 3" })).getByLabelText("Sale price (Rs)"), { target: { value: "" } });
    fireEvent.change(within(form).getByLabelText("Reason for the change"), { target: { value: "Fares differ" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("Enter the cost and sale price for Ayesha Azam and Ali Azam.")).toBeInTheDocument();
    expect(api.correctTicketSale).not.toHaveBeenCalled();
  });

  it("a group supplier asks for the group reference and flight and defaults to Awaiting final PNR", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(0), due: rs(0), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    fireEvent.click(within(await screen.findByRole("radiogroup", { name: "Purchased from" })).getByRole("radio", { name: "Group Supplier" }));
    expect(screen.getByLabelText("Group booking reference or temporary PNR")).toBeInTheDocument();
    expect(screen.getByLabelText("Airline")).toBeInTheDocument();
    expect(screen.getByLabelText("Flight number")).toBeInTheDocument();
    expect(screen.getByLabelText("Departure date and time")).toBeInTheDocument();
    expect(screen.queryByLabelText("Travel date (optional)")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Customer paid into (optional)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Departure date and time"), { target: { value: "2026-12-20T14:30" } });
    fireEvent.change(screen.getByLabelText("Flight number"), { target: { value: "sv739" } });
    fireEvent.change(screen.getByLabelText("Cost (Rs)"), { target: { value: "1" } });
    await waitFor(() => expect(api.previewTicketSale).toHaveBeenLastCalledWith(expect.objectContaining({
      ticket_status: "awaiting_final_pnr", supplier_payment: null, flight_number: "SV739", departure_at: "2026-12-20T14:30:00", travel_date: null,
    }), expect.anything()));
  });

  it("records the final PNR and ticket numbers, then offers WhatsApp", async () => {
    const GROUP = { ...SALE, id: "g1", number: 5, supplier_id: "skypass", supplier_name: "SkyPass", supplier_type: "group_supplier", ticket_status: "awaiting_final_pnr", issued_at: null,
      route: "LHE-JED", pnr: "GRP123", flight_number: "SV739", departure_at: "2026-12-20T09:30:00Z",
      passengers: [{ position: 1, name: "Muhammad Azam", cost: rs(60_000), sale: rs(65_000) }, { position: 2, name: "Ayesha Azam", cost: rs(60_000), sale: rs(65_000) }] };
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [GROUP], can_confirm: true, can_edit: false });
    api.recordFinalPnr.mockResolvedValue({ ...GROUP, final_pnr: "X7K9PQ", ticket_status: "issued" });
    renderPage(<TicketSaleEntryPage />);
    expect(await screen.findByText("2 passengers")).toBeInTheDocument();
    expect(screen.getByText("Awaiting final PNR")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /on WhatsApp/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Record final PNR for entry #5" }));
    const dialog = await screen.findByRole("dialog", { name: "Final PNR for entry #5" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save final PNR" }));
    expect(await within(dialog).findByText("Enter the final PNR (5 to 20 letters and numbers).")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Final PNR"), { target: { value: "x7k9pq" } });
    fireEvent.change(within(dialog).getByLabelText("Ticket number: Ayesha Azam"), { target: { value: "2142222222222" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save final PNR" }));
    expect(await within(dialog).findByText("Enter when the ticket was issued.")).toBeInTheDocument(); // #317: it becomes Issued
    expect(api.recordFinalPnr).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText("Ticket issued on (PKT)"), { target: { value: "2026-12-10T14:30" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save final PNR" }));
    await waitFor(() => expect(api.recordFinalPnr).toHaveBeenCalledWith("g1", {
      final_pnr: "X7K9PQ", ticket_pdf_key: null, issued_at: "2026-12-10T14:30:00", tickets: [{ position: 1, ticket_number: null }, { position: 2, ticket_number: "2142222222222" }] }));
    expect(api.uploadTicketPdf).not.toHaveBeenCalled();
  });

  it("an entry with its final PNR has the WhatsApp button", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [{ ...SALE, supplier_type: "group_supplier", final_pnr: "X7K9PQ" }], can_confirm: true });
    renderPage(<TicketSaleEntryPage />);
    await screen.findByRole("button", { name: "More actions for entry #1" });
    expect(openMore("More actions for entry #1")).toEqual(expect.arrayContaining(["Update final PNR", "Send on WhatsApp"]));
  });

  it("Super Admin voids an entry only with a reason", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [SALE], can_confirm: true, can_edit: true });
    api.voidTicketSale.mockResolvedValue({ ...SALE, state: "deleted" });
    renderPage(<TicketSaleEntryPage />);
    await screen.findByRole("button", { name: "More actions for entry #1" });
    chooseMore("More actions for entry #1", "Void");
    const dialog = await screen.findByRole("dialog", { name: "Void Ticket Sale Entry #1?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Void entry" }));
    expect(await within(dialog).findByText("Say why it's voided.")).toBeInTheDocument();
    expect(api.voidTicketSale).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "Entered twice" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Void entry" }));
    await waitFor(() => expect(api.voidTicketSale).toHaveBeenCalledWith("s1", "Entered twice"));
  });
});

describe("Finance overview", () => {
  it("shows the tiles, the suppliers needing action and the quick action", async () => {
    api.fetchFinanceOverview.mockResolvedValue({
      total_supplier_balance: rs(510_000), suppliers_attention_count: 1, suppliers_negative_count: 0, total_bank_balance: rs(52_000), include_personal: false,
      total_customer_dues: rs(61_006), customer_dues_count: 2, total_profit: rs(2_114), profit_not_known: 0, pending_refunds_count: 1,
      pending_refunds_total: rs(15_000), pending_sales_count: 1, suppliers: [{ id: "airsial", name: "AirSial" }],
      attention: [{ supplier_id: "airsial", supplier_name: "AirSial", status: "low", current_balance: rs(10_000), low_threshold: rs(20_000) }],
      activity: [{ at: "2026-11-24T08:00:00Z", kind: "top_up", title: "AirSial top-up", amount: rs(50_000), by_role: "super_admin" }],
    });
    renderPage(<FinanceOverviewPage />);
    expect(await screen.findByText("Total Supplier Balance")).toBeInTheDocument();
    for (const tile of ["Total Bank Balance", "Total Customer Dues", "Total Profit", "Pending Supplier Refunds"]) expect(screen.getByText(tile)).toBeInTheDocument();
    expect(screen.getByText("1 supplier below threshold")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Top up AirSial" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /New Ticket Sale Entry/ })).toHaveAttribute("href", "/admin/finance/ticket-sales");
    expect(screen.getByText("AirSial top-up")).toBeInTheDocument();
    expect(screen.getByText(/waiting for Finance/)).toBeInTheDocument();
  });

  it("hides supplier and profit tiles the gateway doesn't send (no cost and margin)", async () => {
    api.fetchFinanceOverview.mockResolvedValue({
      total_bank_balance: rs(0), include_personal: false, total_customer_dues: rs(0), customer_dues_count: 0, pending_refunds_count: 0,
      pending_refunds_total: rs(0), pending_sales_count: 0, suppliers: [], attention: [], activity: [], suppliers_attention_count: 0, suppliers_negative_count: 0, profit_not_known: 0,
    });
    renderPage(<FinanceOverviewPage />);
    expect(await screen.findByText("Total Bank Balance")).toBeInTheDocument();
    expect(screen.queryByText("Total Supplier Balance")).not.toBeInTheDocument();
    expect(screen.queryByText("Total Profit")).not.toBeInTheDocument();
  });
});

describe("Customer Dues and Supplier Refunds", () => {
  it("lists dues longest first, with the account a part payment went into", async () => {
    api.fetchCustomerDues.mockResolvedValue({ total_due: rs(61_006), items: [
      { kind: "ticket_sale", reference: "TSE-3", customer: "Muhammad Azam", total: rs(62_000), received: rs(2_000), due: rs(60_000), days_outstanding: 2, payment_account: "UBL Business" },
      { kind: "booking", reference: "TRV-277WKE", customer: "Ali Khan", total: rs(76_006), received: rs(75_000), due: rs(1_006), days_outstanding: 9, payment_account: "UBL Business" },
    ] });
    renderPage(<CustomerDuesPage />);
    const rows = await screen.findAllByRole("row");
    expect(within(rows[1]).getByText("TRV-277WKE")).toBeInTheDocument();
    expect(within(rows[2]).getByRole("link", { name: "Ticket Sale Entry #3" })).toHaveAttribute("href", "/admin/finance/ticket-sales?entry=3");
  });

  it("applies a refund as credit against a booking", async () => {
    api.fetchSupplierRefunds.mockResolvedValue({ pending_count: 1, pending_total: rs(15_000), items: [
      { id: "r1", number: 4, supplier_id: "sooperfare", supplier_name: "Sooperfare", amount: rs(15_000), applied: rs(0), remaining: rs(15_000), reason: "Cancelled PNR",
        status: "requested", opened_on: "2026-11-20", days_outstanding: 5, next_statuses: ["chased", "received", "written_off"], can_apply_credit: true },
    ] });
    api.applySupplierRefund.mockResolvedValue({ remaining: rs(0) });
    renderPage(<SupplierRefundsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Apply as credit" }));
    fireEvent.change(screen.getByLabelText("Booking reference"), { target: { value: "trv-277wke" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Apply as credit" }).at(-1)!);
    await waitFor(() => expect(api.applySupplierRefund).toHaveBeenCalledWith("r1", { booking_reference: "TRV-277WKE", billable_minor: null }));
  });
});

describe("Unpaid to supplier (#298)", () => {
  it("lists what is owed and marks one paid by bank transfer", async () => {
    api.fetchSupplierPayables.mockResolvedValue({ total: rs(120_000), items: [
      { sale_id: "s9", number: 9, supplier_id: "skypass", supplier_name: "SkyPass", passenger_name: "Muhammad Azam", route: "LHE-JED", pnr: "GRP123", amount: rs(120_000), since: "2026-12-10T08:00:00Z" },
    ] });
    api.fetchSaleOptions.mockResolvedValue({ suppliers: [], accounts: [{ id: "a1", name: "UBL Business", detail: "business" }], partners: [], is_finance: true });
    api.markSupplierPaid.mockResolvedValue({});
    renderPage(<SupplierBalancesPage />);
    const panel = await screen.findByRole("region", { name: "Unpaid to supplier" });
    expect(await within(panel).findByText("Rs 120,000 owed")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "#9" })).toHaveAttribute("href", "/admin/finance/ticket-sales?entry=9");
    fireEvent.click(within(panel).getByRole("button", { name: "Mark entry #9 paid to SkyPass" }));
    const dialog = await screen.findByRole("dialog", { name: "Mark entry #9 paid" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark paid" }));
    expect(await within(dialog).findByText("Choose the bank account the supplier was paid from.")).toBeInTheDocument();
    expect(api.markSupplierPaid).not.toHaveBeenCalled();
  });

  it("a real zero shows Nothing owed", async () => {
    renderPage(<SupplierBalancesPage />);
    const panel = await screen.findByRole("region", { name: "Unpaid to supplier" });
    expect(await within(panel).findByText("Nothing owed")).toBeInTheDocument();
  });
});
