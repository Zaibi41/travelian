import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuotationLinkError } from "@/lib/public-quotation";

const api = vi.hoisted(() => ({ get: vi.fn(), page: vi.fn(), file: vi.fn(), images: vi.fn() }));
vi.mock("@/lib/public-quotation", async importOriginal => ({ ...(await importOriginal<object>()),
  fetchPublicQuotation: api.get, fetchPublicQuotationPage: api.page, fetchPublicQuotationPdf: api.file, fetchPublicQuotationImages: api.images }));
const saveFile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-bookings/api", () => ({ saveFile }));

// Travelian's header, footer and WhatsApp button live in PublicLayout: here only whether the page is inside it matters.
vi.mock("@/components/public/PublicLayout", () => ({ PublicLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="travelian-layout">{children}</div> }));

import QuotationSharePage from "./QuotationSharePage";

const PAGE = "<div class=\"page\">The gateway's document</div>";
const quotation = (extra = {}) => ({ quoted_by: "Sigma Travel Pvt Ltd", expired: false, accepted: false, ...extra });
const documentFrame = () => screen.findByTitle("Quotation from Sigma Travel Pvt Ltd");
const show = () => render(<HelmetProvider><MemoryRouter initialEntries={["/quotation/abc123"]}><Routes><Route path="/quotation/:token" element={<QuotationSharePage />} /></Routes></MemoryRouter></HelmetProvider>);

beforeEach(() => { api.get.mockReset(); api.page.mockReset().mockResolvedValue(PAGE); api.file.mockReset(); api.images.mockReset(); saveFile.mockReset(); });
afterEach(() => vi.useRealTimers());

describe("quotation share page", () => {
  it("shows the gateway's document as it is, with no layout of its own, and runs none of its scripts", async () => {
    api.get.mockResolvedValue(quotation());
    show();
    const frame = await documentFrame();
    expect(frame).toHaveAttribute("srcdoc", PAGE);
    expect(frame).toHaveAttribute("sandbox", "allow-same-origin");
    expect(screen.getByRole("heading", { level: 1, name: "Fare quotation" })).toBeInTheDocument();
    expect(api.page).toHaveBeenCalledWith("abc123", expect.anything());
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

  it("an agency's quotation has nothing of Travelian's around it", async () => {
    api.get.mockResolvedValue(quotation({ agency_contact: {} }));
    api.file.mockResolvedValue(new Blob(["pdf"]));
    show();
    await documentFrame();
    expect(screen.queryByTestId("travelian-layout")).toBeNull();
    expect(document.body.textContent).not.toMatch(/travelian/i);
    await waitFor(() => expect(document.title).toBe("Your fare quotation | Sigma Travel Pvt Ltd"));
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.anything(), "fare-quotation.pdf"));
  });

  it("says plainly when it has expired", async () => {
    api.get.mockResolvedValue(quotation({ expired: true }));
    show();
    expect(await screen.findByText(/This quotation has expired/)).toBeInTheDocument();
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

  it("Download image saves one PNG for each page (issue 372); the PDF stays beside it", async () => {
    api.get.mockResolvedValue(quotation());
    api.images.mockResolvedValueOnce([new Blob(["1"])]).mockResolvedValueOnce([new Blob(["1"]), new Blob(["2"])]);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Download image" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.anything(), "Travelian-fare-quotation.png"));
    expect(api.images).toHaveBeenCalledWith("abc123");
    fireEvent.click(screen.getByRole("button", { name: "Download image" }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.anything(), "Travelian-fare-quotation-page-2.png"));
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
});
