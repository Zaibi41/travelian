import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingList, BookingListItem } from "@/lib/admin-bookings/types";
import { GatewayError } from "@/lib/gateway/client";

const role = { current: "super_admin" };
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current }) }));

const list = { current: {} as Record<string, unknown>, product: undefined as string | undefined, q: undefined as string | undefined };
vi.mock("@/lib/admin-bookings/use-bookings", () => ({
  useBookings: (product: string | undefined, filters: { q?: string }) => {
    list.product = product;
    list.q = filters.q;
    return list.current;
  },
  useBookingsScope: () => "admin",
}));


import AdminBookingsPage from "./AdminBookingsPage";
import { LegacyRequestsRoute } from "./AdminBookingsRoutes";

const ok = <T,>(data: T) => ({ data, error: null, isPending: false });
const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });

function row(id: string, overrides: Partial<BookingListItem> = {}): BookingListItem {
  return {
    booking_id: id, pnr: `PNR${id}`, product: "flight", customer_or_agency: "Karachi Travels",
    statuses: { booking: "held", payment: "unpaid", issuance: "not_issued" }, amount: rs(12_500),
    created_at: "2026-11-05T07:00:00Z", expires_at: "2026-11-05T09:00:00Z", sample: false, ...overrides,
  };
}

// Plain staff: the gateway leaves supplier names out entirely (D23).
const STAFF_LIST: BookingList = {
  source: "gateway_bookings", contains_sample_data: true, sample_label: "Imported",
  cards: { all_bookings: 18, confirmed: 3, on_hold: 2, cancelled: 4, unpaid: 0, expiring_soon: 1, expiring_window_hours: 2 },
  filter_options: { agencies: [{ value: "ag-1", label: "Karachi Travels" }] },
  total: 2, limit: 50, offset: 0,
  items: [row("1"), row("2", { sample: true, customer_or_agency: "A Very Long Agency Name That Should Truncate Instead Of Breaking The Table Layout" })],
};
const ADMIN_LIST: BookingList = {
  ...STAFF_LIST,
  filter_options: { ...STAFF_LIST.filter_options, providers: [{ value: "airsial", label: "AirSial" }] },
  items: STAFF_LIST.items.map(item => ({ ...item, provider: "AirSial" })),
};

const renderPage = (tab = "", url = "/admin/bookings") =>
  render(<MemoryRouter initialEntries={[url]}><AdminBookingsPage tab={tab} /></MemoryRouter>);

describe("Bookings register", () => {
  beforeEach(() => {
    role.current = "super_admin";
    list.current = ok(ADMIN_LIST);
  });

  it("shows the sub-menus with data as page links (Umrah, Hotels, Inquiries hidden), All Bookings active", () => {
    renderPage();
    const tabs = screen.getByRole("navigation", { name: "Bookings" });
    expect(within(tabs).getAllByRole("link").map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["All Bookings", "/admin/bookings"], ["Flights", "/admin/bookings/flights"], ["Group Tickets", "/admin/bookings/group-ticketing"],
    ]);
    expect(within(tabs).getByRole("link", { name: "All Bookings" })).toHaveAttribute("aria-current", "page");
  });

  it("shows the cards with data and hides those without (Unknown Issuance, Unassigned)", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "All: 18" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /On Hold: 2, Needs action/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Unpaid: 0, Fine/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Expiring within 2 hours: 1, Needs action/ })).toBeInTheDocument();
    expect(screen.queryByText(/Unknown Issuance|Unassigned/)).not.toBeInTheDocument();
  });

  it("cards filter the list: each links to its card filter, keeping the other filters", () => {
    renderPage("", "/admin/bookings?payment_status=unpaid&card=on_hold");
    expect(screen.getByRole("link", { name: /^Unpaid:/ })).toHaveAttribute("href", "/admin/bookings?payment_status=unpaid&card=unpaid");
    const selected = screen.getByRole("link", { name: /^On Hold:/ });
    expect(selected).toHaveAttribute("aria-current", "true");
    expect(selected).toHaveAttribute("href", "/admin/bookings?payment_status=unpaid");  // clicking again clears it
    expect(screen.getByRole("link", { name: /^All:/ })).toHaveAttribute("href", "/admin/bookings?payment_status=unpaid");
  });

  it("shows only filters and columns with data, no Create manual booking, Assign or Add note", () => {
    renderPage();
    for (const label of ["Search", "Date range", "Date type", "Booking status", "Payment status", "Issuance status", "Supplier or source", "Agency"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    for (const hidden of [/Supplier status/, /Branch/, /Created by/, /Issued by/, /Ticket number/, /Create manual booking/, /^Assign$/, /Add note/]) {
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
    }
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual([
      "PNR", "Customer or agency", "Supplier / source", "Statuses", "Amount", "Created at", "Expiry at", "Actions",
    ]);
    expect(within(table).getAllByText("Rs 12,500")).toHaveLength(2);
    expect(within(table).getAllByRole("link", { name: /View booking/ })[0]).toHaveAttribute("href", "/admin/bookings/1");
    // The PNR is a link to the same booking page as View.
    expect(within(table).getByRole("link", { name: "PNR1" })).toHaveAttribute("href", "/admin/bookings/1");
  });

  it("a Ticket Sale Entry row (TSE-N) opens the entry, not a booking page; a booking row still opens its booking (#368)", () => {
    list.current = ok({ ...ADMIN_LIST, total: 2, items: [row("TSE-12", { pnr: null, provider: null }), row("1")] });
    renderPage();
    const rows = screen.getAllByRole("row").slice(1);
    expect(within(rows[0]).getByRole("link", { name: "TSE-12" })).toHaveAttribute("href", "/admin/finance/ticket-sales/12");
    expect(within(rows[0]).getByRole("link", { name: /(Open|View) booking TSE-12/ })).toHaveAttribute("href", "/admin/finance/ticket-sales/12");
    expect(within(rows[1]).getByRole("link", { name: "PNR1" })).toHaveAttribute("href", "/admin/bookings/1");
  });

  it("says how many test bookings are left out of the counts, and labels a manual entry (issues 469 and 472)", () => {
    list.current = ok({ ...ADMIN_LIST, cards: { ...ADMIN_LIST.cards, test_bookings: 2 }, total: 1, items: [row("TSE-12", { pnr: null, provider: null })] });
    renderPage();
    expect(screen.getByText("2 test bookings are not counted in these numbers.")).toBeInTheDocument();
    expect(screen.getAllByText("Manual entry TSE-12").length).toBeGreaterThan(0);
  });

  it("labels sample rows and truncates long agency names", () => {
    renderPage();
    const rows = screen.getAllByRole("row").slice(1);
    expect(within(rows[0]).queryByText("Imported")).not.toBeInTheDocument();
    expect(within(rows[1]).getByText("Imported")).toBeInTheDocument();
    expect(within(rows[1]).getByTitle(/A Very Long Agency Name/)).toHaveClass("truncate");
  });

  it("staff without supplier visibility get no Supplier / source column, filter or names", () => {
    list.current = ok(STAFF_LIST);
    renderPage();
    expect(screen.queryByLabelText("Supplier or source")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /Supplier/ })).not.toBeInTheDocument();
    expect(screen.queryByText("AirSial")).not.toBeInTheDocument();
  });

  it("hides Supplier / source when no provider is recorded, even for admins", () => {
    list.current = ok({ ...ADMIN_LIST, filter_options: { ...ADMIN_LIST.filter_options, providers: [] } });
    renderPage();
    expect(screen.queryByLabelText("Supplier or source")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /Supplier/ })).not.toBeInTheDocument();
  });

  it("Flights tab: its own cards, Source only when sent, time left and Open", () => {
    renderPage("flights", "/admin/bookings/flights");
    expect(list.product).toBe("flight");
    list.current = ok({ ...ADMIN_LIST, cards: { ...ADMIN_LIST.cards, hold_deadlines: 2, awaiting_issuance: 0, payment_pending: 3 } });
    renderPage("flights", "/admin/bookings/flights");
    expect(screen.getByRole("link", { name: /Hold deadlines: 2, Needs action/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Awaiting issuance: 0, Fine/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Payment pending: 3, Needs action/ })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Expiring within 2 hours: 1, Needs action/ }).at(-1)).toHaveAttribute("href", "/admin/bookings/flights?card=expiring_soon");
    expect(screen.queryByText("Issued today")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Source")).toBeInTheDocument();
    expect(screen.queryByText(/Request issuance|Hold payment|Airline|Route|Trip type|TTL/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Open booking/ })[0]).toHaveAttribute("href", "/admin/bookings/1");
  });

  it("only the Flights list shows the expiry date and time with the time left", () => {
    const expires_at = new Date(Date.now() + 25.5 * 3_600_000).toISOString();
    list.current = ok({ ...ADMIN_LIST, items: [row("1", { expires_at })] });
    const { unmount } = renderPage("flights", "/admin/bookings/flights");
    expect(screen.getByText(/^\d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2} · 1d left$/)).toBeInTheDocument();
    unmount();
    renderPage("group-ticketing", "/admin/bookings/group-ticketing");
    expect(screen.getByText("1d 1h left")).toBeInTheDocument();
  });

  it("Flights tab: a dashboard link opens with its card picked", () => {
    list.current = ok({ ...ADMIN_LIST, cards: { ...ADMIN_LIST.cards, hold_deadlines: 2, awaiting_issuance: 0, payment_pending: 3 } });
    renderPage("flights", "/admin/bookings/flights?card=payment_pending");
    const picked = screen.getByRole("link", { name: /^Payment pending:/ });
    expect(picked).toHaveAttribute("aria-current", "true");
    expect(picked).toHaveAttribute("href", "/admin/bookings/flights");  // clicking again clears it
  });

  it("All Bookings: the dashboard's Payment pending link opens with its chip picked (issue 368)", () => {
    list.current = ok({ ...ADMIN_LIST, cards: { ...ADMIN_LIST.cards, payment_pending: 3 } });
    renderPage("", "/admin/bookings?card=payment_pending");
    const picked = screen.getByRole("link", { name: /^Payment pending: 3, Needs action/ });
    expect(picked).toHaveAttribute("aria-current", "true");
    expect(picked).toHaveAttribute("href", "/admin/bookings");
  });

  it("Group Tickets tab lists group bookings in the Flights layout", () => {
    list.current = ok({ ...ADMIN_LIST, cards: { ...ADMIN_LIST.cards, hold_deadlines: 1 } });
    renderPage("group-ticketing", "/admin/bookings/group-ticketing");
    expect(list.product).toBe("group");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Hold deadlines:/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Awaiting issuance:/ })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Time left" })).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Amount" })).not.toBeInTheDocument();
  });

  it("a dashboard Unknown issuance link opens with its card picked", () => {
    list.current = ok({ ...ADMIN_LIST, cards: { ...ADMIN_LIST.cards, unknown_issuance: 1 } });
    renderPage("flights", "/admin/bookings/flights?card=unknown_issuance");
    expect(screen.getByRole("link", { name: /^Unknown issuance:/ })).toHaveAttribute("aria-current", "true");
  });

  it("a hidden tab's old address opens All Bookings", () => {
    for (const tab of ["hotels", "inquiries-requests"]) {
      const Where = () => <p>at {useLocation().pathname}</p>;
      const { unmount } = render(
        <MemoryRouter initialEntries={[`/admin/bookings/${tab}`]}>
          <Routes><Route path="/admin/bookings" element={<Where />} /><Route path="*" element={<AdminBookingsPage tab={tab} />} /></Routes>
        </MemoryRouter>,
      );
      expect(screen.getByText("at /admin/bookings")).toBeInTheDocument();
      unmount();
    }
  });

  it("shows gateway errors and an empty result clearly", () => {
    list.current = { data: undefined, error: new GatewayError("forbidden", "Your role can't view this data. A super admin can grant access."), isPending: false };
    const { unmount } = renderPage();
    expect(screen.getByRole("alert")).toHaveTextContent("Your role can't view this data.");
    unmount();
    list.current = ok({ ...STAFF_LIST, items: [], total: 0 });
    renderPage();
    expect(screen.getByText("No bookings match these filters.")).toBeInTheDocument();
  });

  it("pages only when there is more than one page", () => {
    list.current = ok({ ...STAFF_LIST, total: 120 });
    renderPage("", "/admin/bookings?page=2");
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
  });
});

function Where() {
  const location = useLocation();
  return <p>at {location.pathname}</p>;
}

function Url() {
  const location = useLocation();
  return <p data-testid="url">{location.pathname}{location.search}</p>;
}

describe("Bookings search in the URL (#54)", () => {
  beforeEach(() => {
    role.current = "super_admin";
    list.current = ok(ADMIN_LIST);
  });
  const renderAt = (url: string) =>
    render(<MemoryRouter initialEntries={[url]}><AdminBookingsPage /><Url /></MemoryRouter>);

  it("?search=REF (notification and hold links) fills the search box and filters the list", () => {
    renderAt("/admin/bookings?search=TRV-ABC123");
    expect(screen.getByLabelText("Search")).toHaveValue("TRV-ABC123");
    expect(list.q).toBe("TRV-ABC123");
  });

  it("?q= still works and wins over ?search=", () => {
    renderAt("/admin/bookings?q=PNR1&search=OTHER");
    expect(screen.getByLabelText("Search")).toHaveValue("PNR1");
    expect(list.q).toBe("PNR1");
  });

  it("typing a search and pressing Enter keeps it in the URL; clearing it removes it", () => {
    renderAt("/admin/bookings?payment_status=unpaid");
    const box = screen.getByLabelText("Search");
    fireEvent.change(box, { target: { value: " TRV-ABC123 " } });
    fireEvent.submit(box.closest("form")!);
    expect(screen.getByTestId("url")).toHaveTextContent("/admin/bookings?q=TRV-ABC123&payment_status=unpaid");
    expect(list.q).toBe("TRV-ABC123");
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    expect(screen.getByTestId("url")).toHaveTextContent(/^\/admin\/bookings\?payment_status=unpaid$/);
    expect(list.q).toBeUndefined();
  });

  it("a search with no match says so and offers Clear search", () => {
    list.current = ok({ ...STAFF_LIST, items: [], total: 0 });
    renderAt("/admin/bookings?search=NOPE99");
    expect(screen.getByText(/No bookings match/)).toHaveTextContent("No bookings match NOPE99.");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByTestId("url")).toHaveTextContent(/^\/admin\/bookings$/);
    expect(screen.getByLabelText("Search")).toHaveValue("");
  });
});

describe("old /admin/requests bookings screen", () => {
  const renderRequests = () =>
    render(
      <MemoryRouter initialEntries={["/admin/requests"]}>
        <Routes>
          <Route path="/admin/requests" element={<LegacyRequestsRoute />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );

  it("sends internal roles to the new Bookings register", () => {
    renderRequests();
    expect(screen.getByText("at /admin/bookings")).toBeInTheDocument();
  });

  it("sends agency roles to Bookings, like internal roles (their own agency's bookings)", () => {
    role.current = "agency_owner";
    renderRequests();
    expect(screen.getByText("at /admin/bookings")).toBeInTheDocument();
  });

  it("#75: a row shows the airline logo with the airline and flight number", () => {
    list.current = ok({ ...ADMIN_LIST, items: [{ ...ADMIN_LIST.items[0], airline_code: "PA", airline_name: "Airblue", flight_number: "PA401 / PA402" }, ADMIN_LIST.items[1]] });
    renderPage();
    expect(screen.getByRole("img", { name: "Airblue logo" })).toBeInTheDocument();
    expect(screen.getByText("Airblue · PA401 / PA402")).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: /logo$/ })).toHaveLength(1);   // no airline recorded: no logo, no empty box
  });
});
