import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gateway = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), file: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayGet: gateway.get, gatewayPost: gateway.post, gatewayGetFile: gateway.file,
}));
const saveFile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-bookings/api", () => ({ saveFile }));

import { GatewayError } from "@/lib/gateway/client";
import { shareImageOnWhatsApp } from "@/lib/quotations";
import { ShareQuoteDialog } from "./ShareQuoteDialog";

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const PREVIEW = { html: "<div class=\"page\">quotation</div>", fare: rs(90_000), markup: rs(4_500), markup_percent: 5, total: rs(94_500), valid_until: "2026-12-21T10:00:00Z" };
const SHARE = { image_text: "Fare quotation", image_whatsapp_url: "https://wa.me/?text=Fare%20quotation" };

const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ShareQuoteDialog searchId="search-123" fareIds={["f1"]} label="PK300 · Value" onClose={vi.fn()} /></MemoryRouter>
  </QueryClientProvider>);
const creates = () => gateway.post.mock.calls.filter(([path]) => path === "/v1/quotations");
const share = () => screen.getByRole("button", { name: "Share on WhatsApp" });
const image = () => screen.getByRole("button", { name: "Download image" });

beforeEach(() => {
  gateway.post.mockReset().mockImplementation(async (path: string) => (path === "/v1/quotations/preview" ? PREVIEW : { id: "q1" }));
  gateway.get.mockReset().mockResolvedValue(SHARE);
  gateway.file.mockReset().mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  saveFile.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("Share quote (issue 376)", () => {
  it("starts at the usual margin, shows the gateway's price and document, and saves nothing yet", async () => {
    open();
    expect(await screen.findByTitle("The quotation the customer will get")).toHaveAttribute("srcdoc", PREVIEW.html);
    expect(screen.getByLabelText("Margin")).toHaveValue("5");
    expect(screen.getByRole("button", { name: "Margin in percent" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Rs 94,500")).toBeInTheDocument();
    expect(gateway.post).toHaveBeenCalledWith("/v1/quotations/preview", { search_id: "search-123", fare_ids: ["f1"] }, expect.anything());
    expect(screen.queryByText(/valid until/i)).toBeNull();
    expect(creates()).toHaveLength(0);
  });

  it("asks the gateway again for a typed Rs margin, and can't share until that price is shown", async () => {
    open();
    await screen.findByTitle("The quotation the customer will get");
    fireEvent.click(screen.getByRole("button", { name: "Margin in Rs" }));
    fireEvent.change(screen.getByLabelText("Margin"), { target: { value: "1,500" } });
    expect(share()).toBeDisabled();
    await waitFor(() => expect(gateway.post).toHaveBeenLastCalledWith("/v1/quotations/preview",
      { search_id: "search-123", fare_ids: ["f1"], markup_minor: 150_000 }, expect.anything()), { timeout: 2000 });
    await waitFor(() => expect(share()).toBeEnabled());
  });

  it("sends the contact number with the name, to the preview and to the saved quotation (issue 558)", async () => {
    open();
    await screen.findByTitle("The quotation the customer will get");
    fireEvent.change(screen.getByLabelText("Customer name (optional)"), { target: { value: "Ayesha" } });
    fireEvent.change(screen.getByLabelText("Contact number (optional)"), { target: { value: " +92 300 1234567 " } });
    await waitFor(() => expect(gateway.post).toHaveBeenLastCalledWith("/v1/quotations/preview",
      { search_id: "search-123", fare_ids: ["f1"], customer_name: "Ayesha", customer_phone: "+92 300 1234567" }, expect.anything()), { timeout: 2000 });
    await waitFor(() => expect(image()).toBeEnabled());
    fireEvent.click(image());
    await waitFor(() => expect(creates()[0][1]).toMatchObject({ customer_name: "Ayesha", customer_phone: "+92 300 1234567" }));
  });

  it("refuses a margin that isn't one", async () => {
    open();
    await screen.findByTitle("The quotation the customer will get");
    fireEvent.change(screen.getByLabelText("Margin"), { target: { value: "150" } });
    expect(screen.getByText("Enter a percentage from 0 to 100.")).toBeInTheDocument();
    expect(share()).toBeDisabled();
  });

  it("on a computer: saves the quotation once, downloads the saved image and opens WhatsApp Web", async () => {
    const tab = { location: { href: "" }, close: vi.fn(), opener: {} };
    vi.stubGlobal("open", vi.fn(() => tab));
    open();
    await screen.findByTitle("The quotation the customer will get");
    fireEvent.click(share());
    await waitFor(() => expect(tab.location.href).toBe("https://web.whatsapp.com/"));
    expect(creates()[0][1]).toEqual({ search_id: "search-123", fare_ids: ["f1"], valid_until: PREVIEW.valid_until, expected_total_minor: 9_450_000, markup_percent: 5 });
    expect(saveFile).toHaveBeenCalledWith(expect.any(File), "fare-quotation.png");
    await waitFor(() => expect(image()).toBeEnabled());
    fireEvent.click(image());
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(2));
    expect(creates()).toHaveLength(1);
  });

  it("says when the fare changed and shows the new preview", async () => {
    gateway.post.mockImplementation(async (path: string) => {
      if (path === "/v1/quotations/preview") return { ...PREVIEW };
      throw new GatewayError("unavailable", "The fare changed since the preview. Check the new price, then share it again.", 409, "price_changed");
    });
    open();
    await screen.findByTitle("The quotation the customer will get");
    fireEvent.click(image());
    expect(await screen.findByRole("alert")).toHaveTextContent("The fare changed since the preview.");
    expect(saveFile).not.toHaveBeenCalled();
    await waitFor(() => expect(gateway.post.mock.calls.filter(([path]) => path === "/v1/quotations/preview")).toHaveLength(2));
  });
});

describe("sharing the image on a phone", () => {
  const file = new File(["png"], "fare-quotation.png", { type: "image/png" });
  const prepare = async () => ({ files: [file], text: "Fare quotation", whatsappUrl: SHARE.image_whatsapp_url });
  const phone = (shareSheet: () => Promise<void>) => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("navigator", { share: vi.fn(shareSheet), canShare: () => true });
    vi.stubGlobal("open", vi.fn());
  };

  it("hands the PNG to the share sheet, with no download and no new tab", async () => {
    phone(async () => undefined);
    expect(await shareImageOnWhatsApp(prepare)).toBe("shared");
    expect(navigator.share).toHaveBeenCalledWith({ files: [file] });
    expect(saveFile).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
  });

  it("asks for a second tap when the phone no longer counts the first, and is quiet when the sheet is closed", async () => {
    phone(async () => { throw Object.assign(new Error(), { name: "NotAllowedError" }); });
    expect(await shareImageOnWhatsApp(prepare)).toBe("tap_again");
    phone(async () => { throw Object.assign(new Error(), { name: "AbortError" }); });
    expect(await shareImageOnWhatsApp(prepare)).toBe("cancelled");
  });
});

describe("sharing the image on a computer", () => {
  const png = (name: string) => new File(["png"], name, { type: "image/png" });
  class Item { constructor(readonly items: Record<string, Promise<Blob>>) {} }
  const computer = (write: () => Promise<void>) => {
    const tab = { location: { href: "" }, close: vi.fn(), opener: {} };
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("navigator", { clipboard: { write: vi.fn(write) } });
    vi.stubGlobal("ClipboardItem", Item);
    vi.stubGlobal("open", vi.fn(() => tab));
    return tab;
  };
  const prepare = (...files: File[]) => async () => ({ files, text: "Fare quotation", whatsappUrl: SHARE.image_whatsapp_url });

  it("copies the image and opens WhatsApp Web with no text (issue 605)", async () => {
    const tab = computer(async () => undefined);
    expect(await shareImageOnWhatsApp(prepare(png("a.png")))).toBe("copied");
    expect(navigator.clipboard.write).toHaveBeenCalledTimes(1);
    expect(tab.location.href).toBe("https://web.whatsapp.com/");
    expect(saveFile).not.toHaveBeenCalled();
  });

  it("downloads the image when it can't be copied", async () => {
    const tab = computer(async () => { throw new Error("blocked"); });
    expect(await shareImageOnWhatsApp(prepare(png("a.png")))).toBe("downloaded");
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(tab.location.href).toBe("https://web.whatsapp.com/");
  });

  it("copies page 1 and downloads every page when there are several", async () => {
    computer(async () => undefined);
    expect(await shareImageOnWhatsApp(prepare(png("a-page-1.png"), png("a-page-2.png")))).toBe("copied_first_page");
    expect(saveFile).toHaveBeenCalledTimes(2);
  });
});

describe("Copy image and Copy message", () => {
  const write = vi.fn();
  const writeText = vi.fn();
  class Item { constructor(readonly items: Record<string, Promise<Blob>>) {} }
  const clipboard = (value: object | undefined) => vi.stubGlobal("navigator", { clipboard: value });
  const press = async (name: string) => {
    open();
    await screen.findByTitle("The quotation the customer will get");
    fireEvent.click(screen.getByRole("button", { name }));
  };

  beforeEach(() => {
    write.mockReset().mockImplementation(async ([item]: Item[]) => { await Object.values(item.items)[0]; });
    writeText.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("ClipboardItem", Item);
    clipboard({ write, writeText });
  });

  it("copies the saved PNG, saves the quotation and confirms", async () => {
    await press("Copy image");
    expect(await screen.findByRole("status")).toHaveTextContent("Image copied");
    const image = await write.mock.calls[0][0][0].items["image/png"];
    expect(image.type).toBe("image/png");
    expect(creates()).toHaveLength(1);
    expect(saveFile).not.toHaveBeenCalled();
  });

  it.each([
    ["has no clipboard", () => clipboard(undefined)],
    ["has no ClipboardItem", () => vi.stubGlobal("ClipboardItem", undefined)],
    ["refuses permission", () => write.mockRejectedValue(new DOMException("denied", "NotAllowedError"))],
  ])("downloads the PNG and says why when the browser %s", async (_, arrange) => {
    arrange();
    await press("Copy image");
    expect(await screen.findByRole("status")).toHaveTextContent("Copying images isn't supported here, so the image was downloaded.");
    expect(saveFile).toHaveBeenCalledWith(expect.any(File), "fare-quotation.png");
  });

  it("downloads nothing when the quotation can't be saved", async () => {
    gateway.post.mockImplementation(async (path: string) => {
      if (path === "/v1/quotations/preview") return PREVIEW;
      throw new GatewayError("unavailable", "Quotations are not available right now.", 503);
    });
    await press("Copy image");
    expect(await screen.findByRole("alert")).toHaveTextContent("Quotations are not available right now.");
    expect(saveFile).not.toHaveBeenCalled();
  });

  it("copies the same short text Share on WhatsApp sends, as plain text", async () => {
    await press("Copy message");
    expect(await screen.findByRole("status")).toHaveTextContent("Message copied");
    const blob: Blob = await write.mock.calls[0][0][0].items["text/plain"];
    expect(blob.type).toBe("text/plain");
    const text = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(blob); });
    expect(text).toBe(SHARE.image_text);
  });

  it("falls back to writeText, and says so when that is refused too", async () => {
    vi.stubGlobal("ClipboardItem", undefined);
    await press("Copy message");
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SHARE.image_text));
    expect(await screen.findByRole("status")).toHaveTextContent("Message copied");
    writeText.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    fireEvent.click(screen.getByRole("button", { name: "Copy message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The message couldn't be copied.");
  });
});
