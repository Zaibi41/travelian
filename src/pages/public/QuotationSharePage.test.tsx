import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuotationLinkError } from "@/lib/public-quotation";

const api = vi.hoisted(() => ({ get: vi.fn(), file: vi.fn(), image: vi.fn() }));
vi.mock("@/lib/public-quotation", async importOriginal => ({ ...(await importOriginal<object>()), fetchPublicQuotation: api.get, fetchPublicQuotationPdf: api.file, fetchPublicQuotationImage: api.image }));
const saveFile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-bookings/api", () => ({ saveFile }));

// Travelian's header, footer and WhatsApp button live in PublicLayout: here only whether the page is inside it matters.
vi.mock("@/components/public/PublicLayout", () => ({ PublicLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="travelian-layout">{children}</div> }));

import QuotationSharePage from "./QuotationSharePage";

const flight = (extra = {}) => ({ direction: "outbound", origin: "ISB", destination: "DXB", airline_code: "PK", airline_name: "Pakistan International Airlines", flight_number: "PK 211",
  departure_local: "2026-12-20T08:30", arrival_local: "2026-12-20T11:10", duration_minutes: 220, stops: 0, stop_cities: [], fare_name: "Economy Value", baggage: "30 kg", meal: "Meal", ...extra });
const quotation = (extra = {}) => ({ quoted_by: "Sigma Travel Pvt Ltd", customer_name: "Muhammad Abbas", trip: { origin: "Islamabad", destination: "Dubai", departure_date: "2026-12-20", return_date: "2026-12-28", multi_city: false, cabin: "Economy" },
  travelers: { adults: 2, children: 1, infants: 0 }, flights: [flight(), flight({ direction: "return", origin: "DXB", destination: "ISB", stops: 1, stop_cities: ["DOH"], baggage: null, meal: null })],
  total: { amount_minor: 18_500_000, currency: "PKR" }, valid_until: "2099-01-01T10:00:00Z", expired: false, accepted: false, ...extra });
const show = () => render(<HelmetProvider><MemoryRouter initialEntries={["/quotation/abc123"]}><Routes><Route path="/quotation/:token" element={<QuotationSharePage />} /></Routes></MemoryRouter></HelmetProvider>);

beforeEach(() => { api.get.mockReset(); api.file.mockReset(); api.image.mockReset(); saveFile.mockReset(); });
afterEach(() => vi.useRealTimers());

describe("quotation share page", () => {
  it("shows the trip, flights, who it is from and for, the total and a Download PDF button", async () => {
    api.get.mockResolvedValue(quotation());
    show();
    await screen.findByText("Islamabad → Dubai"); // the loading screen has the same heading: wait for the quotation
    expect(screen.getByRole("heading", { level: 1, name: "Fare quotation" })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("abc123", expect.anything());
    expect(screen.getByText(/From Sigma Travel Pvt Ltd · For Muhammad Abbas/)).toBeInTheDocument();
    expect(screen.getByText("Islamabad → Dubai")).toBeInTheDocument();
    expect(screen.getByText(/20 Dec 2026 · Return 28 Dec 2026 · Economy · 2 Adults, 1 Child/)).toBeInTheDocument();
    expect(screen.getAllByText("Pakistan International Airlines PK 211")).toHaveLength(2);
    expect(screen.getAllByText("08:30")).toHaveLength(2);
    expect(screen.getByText(/Non-stop · Economy Value · Baggage 30 kg · Meal Meal/)).toBeInTheDocument();
    expect(screen.getByText(/1 stop \(DOH\)/)).toBeInTheDocument();
    expect(screen.queryByText(/valid until/i)).toBeNull();
    expect(screen.getByText(/Rs\s*185,000/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();
    expect(screen.queryByText(/WhatsApp/i)).toBeNull();
  });

  it("Travelian's own quotation keeps the site's layout, title and PDF name", async () => {
    api.get.mockResolvedValue(quotation({ quoted_by: "Travelian" }));
    api.file.mockResolvedValue(new Blob(["pdf"]));
    show();
    expect(await screen.findByTestId("travelian-layout")).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("Your fare quotation | Travelian"));
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.anything(), "Travelian-fare-quotation.pdf"));
  });

  it("an agency's quotation shows the agency's filled-in contact details and nothing of Travelian's", async () => {
    api.get.mockResolvedValue(quotation({ agency_contact: { phone: "+92 300 1234567", website: "https://sigma.example.pk" } }));
    api.file.mockResolvedValue(new Blob(["pdf"]));
    show();
    expect(await screen.findByRole("link", { name: "+92 300 1234567" })).toHaveAttribute("href", "tel:+923001234567");
    expect(screen.getByRole("link", { name: "https://sigma.example.pk" })).toHaveAttribute("href", "https://sigma.example.pk");
    expect(screen.getAllByRole("link")).toHaveLength(2); // no email filled in: no email line
    expect(screen.queryByTestId("travelian-layout")).toBeNull();
    expect(document.body.textContent).not.toMatch(/travelian/i);
    await waitFor(() => expect(document.title).toBe("Your fare quotation | Sigma Travel Pvt Ltd"));
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.anything(), "fare-quotation.pdf"));
  });

  it("an agency with nothing filled in shows no contact block, and still nothing of Travelian's", async () => {
    api.get.mockResolvedValue(quotation({ agency_contact: {} }));
    show();
    await screen.findByText("Islamabad → Dubai");
    expect(screen.queryByRole("contentinfo")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByTestId("travelian-layout")).toBeNull();
    expect(document.body.textContent).not.toMatch(/travelian/i);
  });

  it("missing baggage and meal are left out, not shown as null or 'not available'", async () => {
    api.get.mockResolvedValue(quotation({ flights: [flight({ baggage: null, meal: undefined })] }));
    show();
    await screen.findByText("Islamabad → Dubai");
    expect(screen.queryByText(/null|undefined|not available|Baggage|Meal/i)).toBeNull();
  });

  it("says plainly when it has expired", async () => {
    api.get.mockResolvedValue(quotation({ expired: true }));
    show();
    expect(await screen.findByText(/This quotation has expired/)).toBeInTheDocument();
    expect(screen.queryByText(/Valid until/)).toBeNull();
  });

  it("says plainly when it has been accepted", async () => {
    api.get.mockResolvedValue(quotation({ accepted: true }));
    show();
    expect(await screen.findByText("This quotation has been accepted.")).toBeInTheDocument();
  });

  it("a link that isn't valid says so (404)", async () => {
    api.get.mockRejectedValue(new QuotationLinkError(404));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("This quotation link isn't valid or has expired.");
  });

  it("too many opens says to wait (429)", async () => {
    api.get.mockRejectedValue(new QuotationLinkError(429));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests. Wait a minute");
  });

  it("any other failure says to try again", async () => {
    api.get.mockRejectedValue(new Error("down"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn't open this quotation right now");
  });

  it("shows a skeleton only after a second of waiting", async () => {
    vi.useFakeTimers();
    api.get.mockReturnValue(new Promise(() => undefined));
    show();
    expect(screen.queryByLabelText("Loading your quotation")).toBeNull();
    act(() => { vi.advanceTimersByTime(1_100); });
    expect(screen.getByLabelText("Loading your quotation")).toHaveAttribute("aria-busy", "true");
  });

  it("Download image saves the PNG (issue 372); the PDF stays beside it", async () => {
    api.get.mockResolvedValue(quotation());
    api.image.mockResolvedValue(new Blob(["png"]));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Download image" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.anything(), "Travelian-fare-quotation.png"));
    expect(api.image).toHaveBeenCalledWith("abc123");
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();
  });

  it("Download PDF saves the file, and a failure says so", async () => {
    api.get.mockResolvedValue(quotation());
    api.file.mockResolvedValueOnce(new Blob(["pdf"]));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
    expect(api.file).toHaveBeenCalledWith("abc123");
    api.file.mockRejectedValueOnce(new QuotationLinkError(429));
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(await screen.findByText(/Too many requests/)).toBeInTheDocument();
  });
});

describe("quotation link requests", () => {
  const original = globalThis.fetch;
  afterEach(() => { globalThis.fetch = original; vi.unstubAllEnvs(); });

  it("reads the quotation with a plain request: no token, no sign-in", async () => {
    vi.stubEnv("VITE_TRAVELIAN_GATEWAY_BASE_URL", "https://api.example.test/");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ quoted_by: "X" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const { fetchPublicQuotation } = await vi.importActual<typeof import("@/lib/public-quotation")>("@/lib/public-quotation");
    expect(await fetchPublicQuotation("a b/c")).toEqual({ quoted_by: "X" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.example.test/v1/public/quotations/a%20b%2Fc");
    expect(init.headers).toEqual({ Accept: "application/json" });
  });

  it("a refusal carries its status", async () => {
    vi.stubEnv("VITE_TRAVELIAN_GATEWAY_BASE_URL", "https://api.example.test");
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 404 })) as unknown as typeof fetch;
    const { fetchPublicQuotation } = await vi.importActual<typeof import("@/lib/public-quotation")>("@/lib/public-quotation");
    await expect(fetchPublicQuotation("x")).rejects.toMatchObject({ status: 404 });
  });

  it("an agency's logo sits in the header with the agency name as its alt text; a broken image falls back to the name as text", async () => {
    api.get.mockResolvedValue(quotation({ logo_url: "https://api.example.com/v1/public/quotations/abc123/logo" }));
    show();
    const logo = await screen.findByRole("img", { name: "Sigma Travel Pvt Ltd" });
    expect(logo).toHaveAttribute("src", "https://api.example.com/v1/public/quotations/abc123/logo");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    fireEvent.error(logo);
    expect(screen.queryByRole("img", { name: "Sigma Travel Pvt Ltd" })).toBeNull();
    expect(screen.getAllByText("Sigma Travel Pvt Ltd").length).toBeGreaterThan(0);
  });

  it("no logo_url (Travelian's own, or an agency without one): no image", async () => {
    api.get.mockResolvedValue(quotation());
    show();
    await screen.findByText("Islamabad → Dubai");
    expect(screen.queryByRole("img", { name: "Sigma Travel Pvt Ltd" })).toBeNull();
  });

  it("a group quotation shows its flights without inventing stops, and the non-refundable group note", async () => {
    api.get.mockResolvedValue(quotation({ product: "group", flights: [flight({ stops: undefined, stop_cities: [], fare_name: undefined, baggage: "7+20 kg" })] }));
    show();
    await screen.findByText("Islamabad → Dubai");
    expect(screen.queryByText(/Non-stop|stop/)).toBeNull();
    expect(screen.getByText(/Baggage 7\+20 kg/)).toBeInTheDocument();
    expect(screen.getByText(/Group fares are non-refundable/)).toBeInTheDocument();
  });
});

describe("an Umrah quotation", () => {
  const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
  const hotel = { name: "Hotel Al Safwah", check_in: "2027-02-06", check_out: "2027-02-14", nights: 8, distance_m: 450, meals: "Breakfast" };
  const umrah = (extra = {}) => quotation({
    product: "umrah", flights: [], trip: { origin: "Lahore", destination: "Umrah", departure_date: "2027-02-06", return_date: "2027-02-20", multi_city: false, cabin: "" },
    package: { name: "15-day Standard", departure_city: "Lahore", departure_date: "2027-02-06", return_date: "2027-02-20", makkah: hotel,
      madinah: { ...hotel, name: "Hotel Taiba", nights: 6, distance_m: 200 }, inclusions: { visa: true, transport: false, ziyarat: false, ticket: false } },
    price_lines: [{ kind: "sharing", label: "Sharing", count: 2, price: rs(202_611) }, { kind: "quad", label: "Quad", count: 0, price: rs(222_500) }],
    extra_lines: [{ kind: "service", name: "Private car", quantity: 1, rate_minor: 1_000_000, amount: rs(10_000) }],
    subtotal: rs(415_222), discount: rs(5_000), total: rs(410_222), notes: "Passport valid for 6 months.", ...extra });

  it("shows the package, hotels, price per person, discount and total, with no cost or markup", async () => {
    api.get.mockResolvedValue(umrah());
    const view = show();
    expect(await screen.findByRole("heading", { level: 2, name: "15-day Standard" })).toBeInTheDocument();
    expect(screen.getByText("Makkah: Hotel Al Safwah")).toBeInTheDocument();
    expect(screen.getByText("8 nights · 450 m to the Haram")).toBeInTheDocument();
    expect(screen.getByText("Ticket not included")).toBeInTheDocument();
    expect(screen.getByText("Sharing × 2")).toBeInTheDocument();
    expect(screen.getByText("Quad")).toBeInTheDocument();
    expect(screen.getByText("Private car")).toBeInTheDocument();
    expect(screen.getByText(/-Rs\s*5,000/)).toBeInTheDocument();
    expect(screen.getByText(/Rs\s*410,222/)).toBeInTheDocument();
    expect(screen.getByText(/Valid until .* PKT/)).toBeInTheDocument();
    expect(view.container.textContent).not.toMatch(/cost|markup|supplier|Balance due/i);
  });

  it("shows the balance and the customer's contact only when the gateway sends them", async () => {
    api.get.mockResolvedValue(umrah({ received: rs(100_000), balance: rs(310_222), customer_phone: "+923001234567" }));
    show();
    expect(await screen.findByText("Balance due")).toBeInTheDocument();
    expect(screen.getByText("+923001234567")).toBeInTheDocument();
  });
});
