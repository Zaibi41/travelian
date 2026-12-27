import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetchTicketSale: vi.fn() }));
vi.mock("@/lib/finance/ops-api", async (original) => ({ ...(await original<object>()), ...api }));
const role = vi.hoisted(() => ({ current: "super_admin" }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current }) }));

import TicketSaleDetailsPage from "./TicketSaleDetailsPage";

const rs = (value: number) => ({ amount_minor: value * 100, currency: "PKR" });
// Issue 472: what the gateway sends a Super Admin, and (below) staff without the visibility permissions.
const STAFF = {
  id: "s21", number: 21, state: "confirmed", ticket_status: "issued", channel: "b2b", agency_name: "A Very Long Agency Name Travel and Tours", customer_name: "Muhammad Azam",
  passengers: [{ name: "Muhammad Azam", ticket_number: "2141111111111", sale: rs(62_000) }], pnr: "EOTU4F", route: "LHE-JED", submitted_at: "2026-12-27T05:00:00Z",
  booked_at: "2026-12-27T05:00:00Z", issued_at: "2026-12-27T05:30:00Z", sale: rs(62_000), received: rs(50_000), due: rs(12_000), can_void: false,
  history: [{ at: "2026-12-27T05:40:00Z", number: 21, label: "Saved and confirmed", by_name: "Owner", by_role: "super_admin" }],
};
const ADMIN = { ...STAFF, purchased_from: "AirSial", supplier_type: "own_airline_id", cost: rs(60_000), profit: rs(2_000), editable: { id: "s21" }, can_void: true };

function open(path = "/admin/finance/ticket-sales/21") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
      <Route path="/admin/finance/ticket-sales/:number" element={<TicketSaleDetailsPage />} />
      <Route path="/admin/finance/ticket-sales" element={<p>Agency's own ticket sales</p>} />
    </Routes></MemoryRouter></QueryClientProvider>,
  );
}

beforeEach(() => { vi.clearAllMocks(); role.current = "super_admin"; });

describe("Ticket Sale Entry details (issue 472)", () => {
  it("shows the entry read only, with its history and separate Edit and Void buttons", async () => {
    api.fetchTicketSale.mockResolvedValue(ADMIN);
    open();
    expect(await screen.findByText("EOTU4F")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Ticket Sale Entry TSE-21" })).toBeInTheDocument();
    for (const text of ["AirSial", "Rs 60,000", "Rs 2,000", "Saved and confirmed"]) expect(screen.getAllByText(new RegExp(text)).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Void" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  });

  it("shows no supplier, cost, profit, Edit or Void the gateway didn't send", async () => {
    api.fetchTicketSale.mockResolvedValue(STAFF);
    open();
    expect(await screen.findByText("EOTU4F")).toBeInTheDocument();
    const page = within(document.body);
    for (const label of ["Purchased from", "Cost", "Profit"]) expect(page.queryByText(label)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Void" })).not.toBeInTheDocument();
  });

  it("never loads it for an agency role", () => {
    role.current = "agency_owner";
    open();
    expect(screen.getByText("Agency's own ticket sales")).toBeInTheDocument();
    expect(api.fetchTicketSale).not.toHaveBeenCalled();
  });
});
