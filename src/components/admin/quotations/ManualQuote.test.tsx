import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const gateway = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayGet: gateway.get, gatewayPost: gateway.post, gatewayPut: gateway.put,
}));
const role = vi.hoisted(() => ({ current: "super_admin" }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current, modules: undefined }) }));

import type { PnrConversion } from "@/lib/pnr-converter";
import type { Quotation } from "@/lib/quotations";
import { AcceptManualDialog, QuoteTermsDialog, ReceivedDialog } from "./ManualDialogs";
import { ManualQuoteDialog } from "./ManualQuoteDialog";
import { blankDraft, blankExtra, draftFrom, fillFromPnr, toRequest, type Draft } from "./manualQuoteForm";

const money = (amount_minor: number) => ({ amount_minor, currency: "PKR" });
const hotel = { name: "Hotel Al Safwah", check_in: "2027-02-06", check_out: "2027-02-14", distance_m: "450", meals: "Breakfast" };
const umrah = (over: Partial<Draft> = {}): Draft => {
  const draft = blankDraft("umrah", new Date("2027-01-01T10:00:00Z"));
  return {
    ...draft, name: "15-day Standard", departure_city: "Lahore", departure_date: "2027-02-06", return_date: "2027-02-20",
    makkah: hotel, madinah: { ...hotel, check_in: "2027-02-14", check_out: "2027-02-20" }, inclusions: { ...draft.inclusions, visa: true },
    prices: { ...draft.prices, sharing: { count: "2", cost: "2,00,111.5" }, quad: { count: "0", cost: "220000" }, child: { count: "1", cost: "150000" }, infant: { count: "0", cost: "" } },
    ...over,
  };
};
const body = (product: "umrah" | "flight", draft: Draft) => {
  const made = toRequest(product, draft);
  if (!("body" in made)) throw new Error(JSON.stringify(made.errors));
  return made.body;
};
const errors = (product: "umrah" | "flight", draft: Draft) => {
  const made = toRequest(product, draft);
  return "errors" in made ? made.errors : {};
};

describe("the Umrah price fields", () => {
  it("sends each room type, child and infant cost per person in paisa, and no totals", () => {
    const sent = body("umrah", umrah({ prices: { ...umrah().prices, triple: { count: "0", cost: "240000" }, double: { count: "1", cost: "280000" }, infant: { count: "1", cost: "40000" } } }));
    expect(sent.prices).toEqual([
      { kind: "sharing", count: 2, cost_minor: 20_011_150 }, { kind: "quad", count: 0, cost_minor: 22_000_000 },
      { kind: "triple", count: 0, cost_minor: 24_000_000 }, { kind: "double", count: 1, cost_minor: 28_000_000 },
      { kind: "child", count: 1, cost_minor: 15_000_000 }, { kind: "infant", count: 1, cost_minor: 4_000_000 },
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/total_minor|price_minor|subtotal/);
    expect(sent.umrah?.makkah).toEqual({ name: "Hotel Al Safwah", check_in: "2027-02-06", check_out: "2027-02-14", distance_m: 450, meals: "Breakfast" });
    expect(sent).not.toHaveProperty("markup_minor");  // the gateway starts at the last used
  });

  it("needs a room type with a traveler, and a cost for travelers that are counted", () => {
    const none = umrah();
    none.prices.sharing = { count: "0", cost: "" };
    none.prices.quad = { count: "0", cost: "" };
    none.prices.child = { count: "1", cost: "" };
    expect(errors("umrah", none)).toMatchObject({ rooms: expect.any(String), "price-child": "Enter the child cost." });
    expect(errors("umrah", umrah({ makkah: { ...hotel, check_out: "2027-02-06" } }))).toHaveProperty("makkah-check_out");
  });
});

describe("extra lines, discount, contact and PNR", () => {
  it("sends visa and service lines, the discount and the contact tick", () => {
    const sent = body("umrah", umrah({
      extras: [{ ...blankExtra("visa"), country: "Saudi Arabia", visa_type: "Umrah", entries: "Single", processing_time: "5 days", count: "3", price: "25000" },
        { ...blankExtra("service"), name: "Car", count: "2", price: "10000" }],
      discount: "1,000", customer_phone: "+923001234567", customer_email: "a@example.com", show_contact: true,
    }));
    expect(sent.extra_lines).toEqual([
      { kind: "visa", country: "Saudi Arabia", visa_type: "Umrah", entries: "Single", processing_time: "5 days", passengers: 3, fee_minor: 2_500_000 },
      { kind: "service", name: "Car", quantity: 2, rate_minor: 1_000_000 },
    ]);
    expect(sent).toMatchObject({ discount_minor: 100_000, show_contact: true, customer_phone: "+923001234567", customer_email: "a@example.com" });
    expect(errors("umrah", umrah({ extras: [blankExtra("visa")], discount: "x", customer_email: "nope" })))
      .toMatchObject({ "extra-0-country": expect.any(String), "extra-0-price": expect.any(String), discount: expect.any(String), customer_email: expect.any(String) });
  });

  it("fills the flight rows and passenger counts from a converted PNR, and reads a saved quote back", () => {
    const result = {
      trip_type: "round_trip",
      flights: [1, 2].map(journey => ({ journey, airline_code: "PK", airline_name: "PIA", flight_number: "211", departure_local: "2027-03-01T08:30", arrival_local: "2027-03-01T10:45",
        origin: { code: journey === 1 ? "KHI" : "DXB" }, destination: { code: journey === 1 ? "DXB" : "KHI" }, day_offset: 0 })),
      passengers: [{ type: "adult", name: "A" }, { type: "adult", name: "B" }, { type: "child", name: "C" }],
    } as unknown as PnrConversion;
    const filled = fillFromPnr(blankDraft("flight"), result);
    filled.prices.adult.cost = "100000";
    filled.prices.child.cost = "80000";
    const sent = body("flight", filled);
    expect(sent.trip_type).toBe("roundtrip");
    expect(sent.flights?.map(flight => [flight.direction, flight.origin, flight.flight_number])).toEqual([["outbound", "KHI", "PK211"], ["return", "DXB", "PK211"]]);
    expect(sent.prices.map(line => [line.kind, line.count])).toEqual([["adult", 2], ["child", 1]]);
    expect(body("flight", draftFrom(sent)).prices).toEqual(sent.prices);
  });
});

const wrap = (ui: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => { gateway.get.mockReset(); gateway.post.mockReset(); gateway.put.mockReset(); role.current = "super_admin"; });

const quote = (over: Partial<Quotation> = {}) => ({
  id: "q-1", source: "manual", total: money(9_000_000), customer_name: "Ayesha", flights: [], trip: { departure_date: "2027-02-06" }, ...over,
}) as unknown as Quotation;

describe("manual quote dialogs", () => {
  it("sends only what was added: no dates, distance, meals, price per person or valid-until", () => {
    const bare = umrah({ departure_city: "", departure_date: "", return_date: "",
      makkah: { name: "Hotel One", check_in: "", check_out: "", distance_m: "", meals: "" },
      madinah: { name: "Hotel Two", check_in: "", check_out: "", distance_m: "", meals: "" } });
    const sent = body("umrah", bare);
    expect(sent).toMatchObject({ show_per_person: false, show_validity: false });
    expect(JSON.parse(JSON.stringify(sent.umrah))).toMatchObject({ makkah: { name: "Hotel One" } });
    expect(Object.keys(JSON.parse(JSON.stringify(sent.umrah!.makkah)))).toEqual(["name"]);
    expect(errors("umrah", umrah({ makkah: { name: "Hotel One", check_in: "2027-02-06", check_out: "", distance_m: "", meals: "" } })))
      .toHaveProperty("makkah-check_out");
  });

  it("shows the gateway's preview and saves exactly what was previewed", async () => {
    const preview = { image: btoa("png"), total: money(23_000_000), markup: money(1_000_000), valid_until: "2027-01-02T10:00:00Z" };
    gateway.post.mockImplementation(async (path: string) => (path.endsWith("/preview") ? preview : quote({ total: money(23_000_000) })));
    wrap(<ManualQuoteDialog onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save quote" }));
    expect(screen.getByText("Fill in or correct the marked fields.")).toBeInTheDocument();
    expect(gateway.post).not.toHaveBeenCalled();
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    type("Package name and length", "15-day Standard");
    type("Departure city (optional)", "Lahore");
    type("Departure date (optional)", "2027-02-06");
    type("Return date (optional)", "2027-02-20");
    for (const city of ["Makkah", "Madinah"]) {
      type(`${city} hotel name`, "Hotel");
      type(`${city} check-in (optional)`, "2027-02-06");
      type(`${city} check-out (optional)`, "2027-02-10");
      type(`${city} meals (optional)`, "Breakfast");
    }
    type("Metres to the Haram (optional)", "450");
    type("Metres to Masjid an-Nabawi (optional)", "200");
    fireEvent.click(screen.getByRole("checkbox", { name: "Visa" }));
    type("Sharing cost per person (Rs)", "220000");
    type("Sharing travelers", "1");
    expect(await screen.findByRole("img", { name: "The image the customer will get" }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByLabelText("Markup")).toHaveValue("10000");
    fireEvent.click(screen.getByRole("button", { name: "Save quote" }));
    expect(await screen.findByText("Quotation saved")).toBeInTheDocument();
    expect(gateway.post).toHaveBeenLastCalledWith("/v1/quotations/manual",
      expect.objectContaining({ expected_total_minor: 23_000_000, valid_until: preview.valid_until, markup_minor: 1_000_000 }), expect.anything());
    for (const name of ["Share on WhatsApp", "Copy image", "Copy message", "Download image", "Download PDF"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("revises a manual quote with everything typed and the new valid-until time", async () => {
    const typed = body("umrah", umrah({ markup: { mode: "amount", value: "10000" } }));
    const preview = { image: btoa("png"), total: money(23_000_000), markup: money(1_000_000), valid_until: "2027-01-02T10:00:00Z" };
    gateway.post.mockImplementation(async (path: string) => (path.endsWith("/preview") ? preview : quote()));
    wrap(<ManualQuoteDialog editing={quote({ status: "expired", manual: typed } as Partial<Quotation>)} onClose={vi.fn()} />);
    expect(screen.queryByRole("tab")).toBeNull();  // the product can't change
    expect(await screen.findByRole("img", { name: "The image the customer will get" }, { timeout: 3000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Quotation saved");
    expect(gateway.post).toHaveBeenLastCalledWith("/v1/quotations/{quotation_id}/revise",
      expect.objectContaining({ valid_until: preview.valid_until, manual: expect.objectContaining({ product: "umrah", markup_minor: 1_000_000 }) }), expect.anything());
  });

  it("accepting only accepts, then offers Ticket Sale Entry to back office and not to an agency", async () => {
    gateway.post.mockResolvedValue({ quotation: quote() });
    const first = wrap(<AcceptManualDialog quotation={quote()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByRole("link", { name: "Open Ticket Sale Entry" })).toBeInTheDocument();
    expect(gateway.post).toHaveBeenCalledTimes(1);
    first.unmount();
    role.current = "agency_owner";
    wrap(<AcceptManualDialog quotation={quote()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Quotation accepted")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open Ticket Sale Entry" })).toBeNull();
  });

  it("notes the amount received in paisa with the print tick", async () => {
    gateway.post.mockResolvedValue(quote());
    wrap(<ReceivedDialog quotation={quote()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Amount received (Rs)"), { target: { value: "50,000" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(gateway.post).toHaveBeenCalledWith("/v1/quotations/{quotation_id}/received", { received_minor: 5_000_000, show_balance: true }, expect.anything()));
  });

  it("loads and saves the quote terms", async () => {
    gateway.get.mockResolvedValue({ quote_terms: "Old terms" });
    gateway.put.mockResolvedValue({ quote_terms: "New terms" });
    const onClose = vi.fn();
    wrap(<QuoteTermsDialog onClose={onClose} />);
    const box = await screen.findByLabelText("Terms (up to 300 characters)");
    expect(box).toHaveValue("Old terms");
    expect(box).toHaveAttribute("maxlength", "300");
    fireEvent.change(box, { target: { value: " New terms " } });
    fireEvent.click(screen.getByRole("button", { name: "Save terms" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(gateway.put).toHaveBeenCalledWith("/v1/quotations/terms", { quote_terms: "New terms" });
  });
});
