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
const people = vi.hoisted(() => ({ searchTravelers: vi.fn(), searchCustomers: vi.fn() }));
vi.mock("@/lib/saved-people/api", async (original) => ({ ...(await original<object>()), ...people }));
const role = vi.hoisted(() => ({ current: "super_admin" }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import SupplierBalancesPage from "./SupplierBalancesPage";
import TicketSaleEntryPage from "./TicketSaleEntryPage";
import FinanceOverviewPage from "./FinanceOverviewPage";
import CustomerDuesPage from "./CustomerDuesPage";
import SupplierRefundsPage from "./SupplierRefundsPage";
import { calendarButton } from "@/test/pick-date";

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
  role.current = "super_admin";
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

  const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }));
  const step = (name: "Customer" | "Trip" | "Passengers" | "Purchase & sale") =>
    openTab(`${["Customer", "Trip", "Passengers", "Purchase & sale"].indexOf(name) + 1} · ${name}`);
  const purchasedFrom = (name: string) => {
    step("Purchase & sale");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Purchased from" }), { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
  };
  const newForm = () => screen.findByRole("form", { name: "Ticket Sale Entry" });
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const lastPreview = (body: object) => waitFor(() => expect(api.previewTicketSale).toHaveBeenLastCalledWith(expect.objectContaining(body), expect.anything()));
  const PREVIEW = { profit: rs(0), due: rs(0), effects: [], problems: [], confirmed_on_save: true };
  const today = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);

  it("staff without Finance submit it for Finance to confirm, and the gateway's effects are shown", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: false });
    api.previewTicketSale.mockResolvedValue({ profit: rs(2_000), due: rs(62_000), problems: [], confirmed_on_save: false,
      effects: ["Be sent to Finance to confirm. Nothing below happens until Finance confirms it.", "Deduct the cost from AirSial's balance when Finance confirms it (if the balance covers it)."] });
    api.fetchTicketSales.mockResolvedValue({ items: [], can_confirm: false });
    role.current = "staff";
    renderPage(<TicketSaleEntryPage />);
    await newForm();
    expect(screen.queryByRole("checkbox", { name: /Old sale/ })).not.toBeInTheDocument();
    step("Purchase & sale");
    expect(screen.getByRole("button", { name: "Submit for Finance to confirm" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cost (Rs)"), { target: { value: "60000" } });
    fireEvent.change(screen.getByLabelText("Sale price (Rs)"), { target: { value: "62000" } });
    expect(await screen.findByText(/when Finance confirms it/)).toBeInTheDocument();
    expect(await screen.findByText("Rs 2,000")).toBeInTheDocument();
    expect(api.previewTicketSale.mock.lastCall![0]).not.toHaveProperty("old_sale");
    fireEvent.click(screen.getByRole("button", { name: "Submit for Finance to confirm" }));
    expect(await screen.findByText("Find or add the customer.")).toBeInTheDocument();
    expect(api.saveTicketSale).not.toHaveBeenCalled();
  });

  it("issue 472/583: a new sale is dated today, has no Booked on, Issued on or Status, keeps extras folded and shows no red before Save", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockRejectedValue(new Error("Some details need correcting."));
    renderPage(<TicketSaleEntryPage />);
    const form = await newForm();
    for (const label of ["Booked on (PKT)", "Issued on (PKT)", "Ticketing deadline (PKT)", "Status"]) expect(within(form).queryByLabelText(label)).not.toBeInTheDocument();
    step("Purchase & sale");
    const more = within(form).getByRole("button", { name: "More details" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(within(form).getByLabelText("Notes (optional)")).not.toBeVisible();
    fireEvent.click(more);
    expect(within(form).getByLabelText("Notes (optional)")).toBeVisible();
    await lastPreview({ sale_date: today(), booked_at: null, issued_at: null, ticketing_deadline: null, ticket_status: "issued", old_sale: false });
    expect(screen.queryByText("Some details need correcting.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    // Save opens the tab that needs something first: the customer.
    expect(await screen.findByText("Find or add the customer.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "1 · Customer" })).toHaveAttribute("aria-selected", "true");
    step("Purchase & sale");
    expect(screen.getByText("Some details need correcting.")).toBeInTheDocument();
  });

  it("B2B Partner shows the partner picker; Finance saves directly; a refused preview blocks saving", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(1_000), due: rs(0), effects: [], confirmed_on_save: true,
      problems: ["AirSial's balance would go below zero (Rs -10,000). Top up AirSial first."] });
    renderPage(<TicketSaleEntryPage />);
    await newForm();
    expect(screen.queryByLabelText("B2B partner")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Channel" })).getByRole("radio", { name: "B2B Partner" }));
    expect(screen.getByLabelText("B2B partner")).toBeInTheDocument();
    step("Purchase & sale");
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
    await newForm();
    step("Purchase & sale");
    expect(screen.getByRole("combobox", { name: "Purchased from" })).toHaveTextContent("Choose supplier"); // not the default: staff choose
    purchasedFrom("Travelian — Direct (no platform)");
    expect(screen.queryByLabelText("How you paid the supplier")).not.toBeInTheDocument();
    type("Cost (Rs)", "100");
    await lastPreview({ supplier_id: null, supplier_payment: null });
    fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
    expect(await screen.findByText("Find or add the customer.")).toBeInTheDocument(); // not "Choose who…": the choice is made
  });

  it("an entry with no supplier shows Travelian — Direct, and the list filters by Purchased from in the URL", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [{ ...SALE, supplier_id: null, supplier_name: null, supplier_type: null, supplier_payment: null }], can_confirm: true });
    renderPage(<TicketSaleEntryPage />, "/?platform=none"); // a filtered link opens All sales
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Travelian — Direct (no platform)")).toBeInTheDocument();
    expect(api.fetchTicketSales).toHaveBeenCalledWith(undefined, "none", { from: undefined, to: undefined }, expect.anything());
  });

  it("issue 583: moving between tabs keeps what was typed; a return date before the travel date is refused", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue(PREVIEW);
    renderPage(<TicketSaleEntryPage />);
    await newForm();
    step("Trip");
    fireEvent.click(screen.getByRole("radio", { name: "Return" }));
    type("Route", "LHE-DXB-LHE");
    type("PNR", "abc123");
    step("Passengers");
    type("Passenger", "Ali Khan");
    type("Document number", "AB1234567");
    openTab("All sales");
    openTab("New sale");
    step("Trip");
    expect(screen.getByLabelText("Route")).toHaveValue("LHE-DXB-LHE");
    step("Passengers");
    expect(screen.getByLabelText("Passenger")).toHaveValue("Ali Khan");
    await lastPreview({ trip_type: "return", route: "LHE-DXB-LHE", pnr: "ABC123", passengers: [expect.objectContaining(
      { name: "Ali Khan", document_type: "PSPT", document_number: "AB1234567", document_expiry: null, person_id: null })] });
    // Enter on an earlier tab goes on to the next one instead of saving.
    fireEvent.submit(screen.getByRole("form", { name: "Ticket Sale Entry" }));
    expect(screen.getByRole("tab", { name: "4 · Purchase & sale" })).toHaveAttribute("aria-selected", "true");
    expect(api.saveTicketSale).not.toHaveBeenCalled();
  });

  it("issue 583: picking a saved person fills the documents, the first passenger starts as the customer, and Old sale is sent", async () => {
    const person = { id: "p-1", first_name: "Sana", last_name: "Raza", documents: [
      { id: "d1", id_type: "NATI", document_country: "PAK", document_number: "3520212345671" },
      { id: "d2", id_type: "PSPT", document_country: "PAK", document_number: "AB1234567", document_expiry: "2030-01-31" }] };
    people.searchCustomers.mockResolvedValue({ results: [person] });
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue(PREVIEW);
    api.saveTicketSale.mockResolvedValue({ ...SALE, number: 9 });
    role.current = "admin";
    renderPage(<TicketSaleEntryPage />);
    await newForm();
    type("Find customer", "Sana");
    fireEvent.click(await screen.findByRole("option", { name: /Sana Raza/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Old sale/ }));
    purchasedFrom("AirSial");
    type("Cost (Rs)", "100");
    type("Sale price (Rs)", "120");
    await lastPreview({ old_sale: true, customer_person_id: "p-1", supplier_id: "airsial", passengers: [expect.objectContaining(
      { name: "Sana Raza", cost_minor: 10_000, sale_minor: 12_000, person_id: "p-1", document_type: "PSPT", document_number: "AB1234567", document_expiry: "2030-01-31" })] });
    // Save waits for the gateway's preview of what was typed, so press it until that is in.
    await waitFor(() => {
      if (!api.saveTicketSale.mock.calls.length) fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
      expect(api.saveTicketSale).toHaveBeenCalledWith(expect.objectContaining({ old_sale: true, sale_date: today() }));
    }, { timeout: 5_000 });
    // Saved: a blank form again, on the first tab.
    await waitFor(() => expect(screen.getByRole("tab", { name: "1 · Customer" })).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByRole("checkbox", { name: /Old sale/ })).not.toBeChecked();
  });

  it("issue 583: an edit keeps the stored Booked on and Issued on; a moved Sale date takes them from the gateway", async () => {
    const OLD = { ...SALE, sale_date: "2026-11-25", old_sale: false, passengers: [{ position: 1, name: "Muhammad Azam", cost: rs(75_000), sale: rs(75_000),
      document_type: "PSPT", document_number: "AB1234567", document_expiry: null, person_id: null }] };
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [OLD], can_confirm: true, can_edit: true });
    api.previewTicketSaleCorrection.mockResolvedValue(PREVIEW);
    renderPage(<TicketSaleEntryPage />, "/?view=all");
    fireEvent.click(await screen.findByRole("button", { name: "Edit entry #1" }));
    await screen.findByRole("form", { name: "Edit Ticket Sale Entry #1" });
    await waitFor(() => expect(api.previewTicketSaleCorrection).toHaveBeenLastCalledWith("s1", expect.objectContaining({
      sale_date: null, booked_at: SALE.booked_at, issued_at: SALE.issued_at, ticket_status: "issued",
      passengers: [expect.objectContaining({ document_number: "AB1234567" })] }), expect.anything()));
    fireEvent.click(calendarButton(screen.getByLabelText("Sale date")));
    fireEvent.click(await screen.findByRole("gridcell", { name: "20" }));
    await waitFor(() => expect(api.previewTicketSaleCorrection).toHaveBeenLastCalledWith("s1", expect.objectContaining({
      sale_date: "2026-11-20", booked_at: null, issued_at: null }), expect.anything()));
  });

  it("issue 583: an entry on hold stays on hold when edited, until it is marked issued", async () => {
    const HOLD = { ...SALE, sale_date: "2026-11-25", ticket_status: "on_hold", issued_at: null, ticketing_deadline: "2026-12-01T10:00:00Z" };
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [HOLD], can_confirm: true, can_edit: true });
    api.previewTicketSaleCorrection.mockResolvedValue(PREVIEW);
    renderPage(<TicketSaleEntryPage />, "/?view=all");
    fireEvent.click(await screen.findByRole("button", { name: "Edit entry #1" }));
    await screen.findByRole("form", { name: "Edit Ticket Sale Entry #1" });
    const last = (body: object) => waitFor(() => expect(api.previewTicketSaleCorrection).toHaveBeenLastCalledWith("s1", expect.objectContaining(body), expect.anything()));
    await last({ ticket_status: "on_hold", ticketing_deadline: HOLD.ticketing_deadline, booked_at: HOLD.booked_at, sale_date: null });
    step("Purchase & sale");
    fireEvent.click(screen.getByRole("checkbox", { name: /Ticket issued/ }));
    await last({ ticket_status: "issued", ticketing_deadline: null, issued_at: null, sale_date: "2026-11-25" });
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
    expect(screen.getByLabelText("Issued from")).toHaveValue("01-11-2026");
  });

  it("hides Edit and Void unless the gateway says this user can edit", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [SALE], can_confirm: true, can_edit: false });
    renderPage(<TicketSaleEntryPage />, "/?view=all");
    expect(await within(await screen.findByRole("table")).findByText("Muhammad Azam")).toBeInTheDocument();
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
    renderPage(<TicketSaleEntryPage />, "/?view=all");
    expect(await screen.findByText("Reversed")).toBeInTheDocument();
    expect(screen.getByText("Replaced by #1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit entry #0" })).not.toBeInTheDocument(); // a reversed entry can't be edited
    fireEvent.click(screen.getByRole("button", { name: "Edit entry #1" }));
    const form = await screen.findByRole("form", { name: "Edit Ticket Sale Entry #1" });
    expect(within(form).getByLabelText("Cost (Rs)")).toHaveValue("75000");
    expect(within(form).getAllByText("Muhammad Azam").length).toBeGreaterThan(0);
    step("Trip");
    fireEvent.change(within(form).getByLabelText("Route"), { target: { value: "LHE-JED" } });
    fireEvent.change(within(form).getByLabelText("PNR"), { target: { value: "9y08dc" } });
    step("Purchase & sale");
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

  it("Purchased from: one list of suppliers; how the supplier was paid; several passengers sent for the gateway to total", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ cost: rs(110_000), sale: rs(116_000), profit: rs(6_000), due: rs(16_000), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    await newForm();
    step("Purchase & sale");
    expect(screen.queryByLabelText("How you paid the supplier")).not.toBeInTheDocument();
    purchasedFrom("NCT");
    expect(screen.getByLabelText("How you paid the supplier")).toBeInTheDocument();
    purchasedFrom("AirSial");
    expect(screen.queryByLabelText("How you paid the supplier")).not.toBeInTheDocument();
    expect(screen.getByText(/Paid from the airline ID's balance/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cost (Rs)"), { target: { value: "60000" } });
    fireEvent.change(screen.getByLabelText("Sale price (Rs)"), { target: { value: "62000" } });
    step("Passengers");
    fireEvent.click(screen.getByRole("button", { name: "Add passenger" }));
    fireEvent.change(within(screen.getByRole("group", { name: "Passenger 2" })).getByLabelText("Passenger"), { target: { value: "Ayesha Azam" } });
    step("Purchase & sale");
    const second = screen.getByRole("group", { name: "Amounts for passenger 2" });
    fireEvent.change(within(second).getByLabelText("Cost (Rs)"), { target: { value: "50000" } });
    fireEvent.change(within(second).getByLabelText("Sale price (Rs)"), { target: { value: "54000" } });
    await waitFor(() => expect(api.previewTicketSale).toHaveBeenLastCalledWith(expect.objectContaining({
      supplier_id: "airsial", passengers: [
        expect.objectContaining({ name: "", ticket_number: null, cost_minor: 6_000_000, sale_minor: 6_200_000 }),
        expect.objectContaining({ name: "Ayesha Azam", ticket_number: null, cost_minor: 5_000_000, sale_minor: 5_400_000 }),
      ] }), expect.anything()));
    expect(await screen.findByText("Total sale")).toBeInTheDocument();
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
    const form = await newForm();
    step("Purchase & sale");
    expect(within(form).queryByRole("radiogroup", { name: "Amounts" })).not.toBeInTheDocument(); // one passenger: priced on its row
    step("Passengers");
    fireEvent.click(within(form).getByRole("button", { name: "Add passenger" }));
    fireEvent.click(within(form).getByRole("button", { name: "Add passenger" }));
    step("Purchase & sale");
    const amounts = within(form).getByRole("radiogroup", { name: "Amounts" });
    expect(within(amounts).getByRole("radio", { name: "Per passenger" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(amounts).getByRole("radio", { name: "Total for PNR" }));
    expect(within(form).queryByLabelText("Cost (Rs)")).not.toBeInTheDocument();
    expect(within(form).getByText(/Split equally across the 3 passengers/)).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText("Total cost for the PNR (Rs)"), { target: { value: "155000" } });
    fireEvent.change(within(form).getByLabelText("Total sale price for the PNR (Rs)"), { target: { value: "160000" } });
    fireEvent.change(within(form).getByLabelText("Amount received (Rs)"), { target: { value: "145000" } });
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
    renderPage(<TicketSaleEntryPage />, "/?view=all");
    fireEvent.click(await screen.findByRole("button", { name: "Edit entry #1" }));
    const form = await screen.findByRole("form", { name: "Edit Ticket Sale Entry #1" });
    step("Purchase & sale");
    expect(within(form).getByRole("radio", { name: "Total for PNR" })).toHaveAttribute("aria-checked", "true");
    expect(within(form).getByLabelText("Total cost for the PNR (Rs)")).toHaveValue("155000");
    // Per passenger: the split amounts on each row; empty ones are named.
    fireEvent.click(within(form).getByRole("radio", { name: "Per passenger" }));
    fireEvent.change(within(within(form).getByRole("group", { name: "Amounts for passenger 2" })).getByLabelText("Cost (Rs)"), { target: { value: "" } });
    fireEvent.change(within(within(form).getByRole("group", { name: "Amounts for passenger 3" })).getByLabelText("Sale price (Rs)"), { target: { value: "" } });
    fireEvent.change(within(form).getByLabelText("Reason for the change"), { target: { value: "Fares differ" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("Enter the cost and sale price for Ayesha Azam and Ali Azam.")).toBeInTheDocument();
    expect(api.correctTicketSale).not.toHaveBeenCalled();
  });

  it("a group supplier asks for the group reference and flight and defaults to Awaiting final PNR", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(0), due: rs(0), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    await newForm();
    purchasedFrom("SkyPass");
    step("Trip");
    expect(screen.getByLabelText("Group booking reference or temporary PNR")).toBeInTheDocument();
    expect(screen.getByLabelText("Airline")).toBeInTheDocument();
    expect(screen.queryByLabelText("Travel date")).not.toBeInTheDocument();
    type("Departure date and time", "20-12-2026");
    type("Departure time", "14:30");
    type("Flight number", "sv739");
    step("Purchase & sale");
    expect(screen.getByLabelText("Customer paid into")).toBeInTheDocument();
    type("Cost (Rs)", "1");
    await lastPreview({ ticket_status: "awaiting_final_pnr", supplier_payment: "balance", flight_number: "SV739", departure_at: "2026-12-20T14:30:00", travel_date: null });
  });

  it("Save goes back to the step holding a wrong typed date, and sends nothing (#596)", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.previewTicketSale.mockResolvedValue({ profit: rs(0), due: rs(0), effects: [], problems: [], confirmed_on_save: true });
    renderPage(<TicketSaleEntryPage />);
    await newForm();
    purchasedFrom("SkyPass");
    step("Trip");
    type("Departure date and time", "31-02-2027");
    step("Purchase & sale");
    fireEvent.submit(screen.getByRole("form", { name: "Ticket Sale Entry" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /Trip/ })).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByText("This date does not exist. Check the day and month.")).toBeInTheDocument();
    expect(api.saveTicketSale).not.toHaveBeenCalled();
  });

  it("records the final PNR and ticket numbers, then offers WhatsApp", async () => {
    const GROUP = { ...SALE, id: "g1", number: 5, supplier_id: "skypass", supplier_name: "SkyPass", supplier_type: "group_supplier", ticket_status: "awaiting_final_pnr", issued_at: null,
      route: "LHE-JED", pnr: "GRP123", flight_number: "SV739", departure_at: "2026-12-20T09:30:00Z",
      passengers: [{ position: 1, name: "Muhammad Azam", cost: rs(60_000), sale: rs(65_000) }, { position: 2, name: "Ayesha Azam", cost: rs(60_000), sale: rs(65_000) }] };
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [GROUP], can_confirm: true, can_edit: false });
    api.recordFinalPnr.mockResolvedValue({ ...GROUP, final_pnr: "X7K9PQ", ticket_status: "issued" });
    renderPage(<TicketSaleEntryPage />, "/?view=all");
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
    fireEvent.change(within(dialog).getByLabelText("Ticket issued on (PKT)"), { target: { value: "10-12-2026" } });
    fireEvent.change(within(dialog).getByLabelText("Ticket issued time"), { target: { value: "14:30" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save final PNR" }));
    await waitFor(() => expect(api.recordFinalPnr).toHaveBeenCalledWith("g1", {
      final_pnr: "X7K9PQ", ticket_pdf_key: null, issued_at: "2026-12-10T14:30:00", tickets: [{ position: 1, ticket_number: null }, { position: 2, ticket_number: "2142222222222" }] }));
    expect(api.uploadTicketPdf).not.toHaveBeenCalled();
  });

  it("an entry with its final PNR has the WhatsApp button", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [{ ...SALE, supplier_type: "group_supplier", final_pnr: "X7K9PQ" }], can_confirm: true });
    renderPage(<TicketSaleEntryPage />, "/?view=all");
    await screen.findByRole("button", { name: "More actions for entry #1" });
    expect(openMore("More actions for entry #1")).toEqual(expect.arrayContaining(["Update final PNR", "Send on WhatsApp"]));
  });

  it("Super Admin voids an entry only with a reason", async () => {
    api.fetchSaleOptions.mockResolvedValue({ ...OPTIONS, is_finance: true });
    api.fetchTicketSales.mockResolvedValue({ items: [SALE], can_confirm: true, can_edit: true });
    api.voidTicketSale.mockResolvedValue({ ...SALE, state: "deleted" });
    renderPage(<TicketSaleEntryPage />, "/?view=all");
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
