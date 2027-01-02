// Ticket quotations (gateway /v1/quotations). The gateway prices, validates, decides who may change what and what each
// role sees; the site only shows what it returns. Markup is typed in Rs and sent as integer paisa.

import { gatewayGet, gatewayGetFile, gatewayPost, gatewayPut, GatewayError } from "@/lib/gateway/client";
import { saveFile } from "@/lib/admin-bookings/api";
import type { components } from "@/lib/gateway/schema";
import { FLIGHT_CABINS, repriceFlights, type FareView, type FlightSearch, type FlightView, type JourneyView, type RepriceView, type SearchLeg } from "@/lib/admin-search/flights";
import type { HoldDraft, HoldPick } from "@/lib/admin-search/hold";

export type Quotation = components["schemas"]["QuotationView"];
export type QuotationList = components["schemas"]["QuotationList"];
export type QuotationCreate = components["schemas"]["QuotationCreate"];
export type QuotationRevise = components["schemas"]["QuotationRevise"];
export type QuotationAccepted = components["schemas"]["QuotationAccepted"];
export type QuotationShare = components["schemas"]["QuotationShare"];
export type Money = components["schemas"]["FlightMoney"];
export type QuotationRevalidation = components["schemas"]["Revalidation"];

export const QUOTATION_FILTERS = ["draft", "sent", "expiring", "expired", "accepted"] as const;
export type QuotationFilter = (typeof QUOTATION_FILTERS)[number];
export const QUOTATION_FILTER_LABEL: Record<QuotationFilter, string> = {
  draft: "Draft", sent: "Sent", expiring: "Expiring", expired: "Expired", accepted: "Accepted",
};
export const QUOTATIONS_PAGE_SIZE = 50;
export const QUOTATIONS_PATH = "/admin/quotations";

const idOptions = (id: string, extra: { signal?: AbortSignal } = {}) => ({ ...extra, pathParams: { quotation_id: id } });

export const listQuotations = (params: { status?: QuotationFilter; q?: string; page: number }, signal?: AbortSignal) =>
  gatewayGet("/v1/quotations", { status: params.status, q: params.q, limit: QUOTATIONS_PAGE_SIZE, offset: (params.page - 1) * QUOTATIONS_PAGE_SIZE },
    { signal, unavailableMessage: "Quotations can't be loaded right now. Try again in a minute." });

export const createQuotation = (body: QuotationCreate) =>
  gatewayPost("/v1/quotations", body, { unavailableMessage: "The quotation couldn't be saved right now. Nothing was saved." }) as unknown as Promise<Quotation>;

export const sendQuotation = (id: string) =>
  gatewayPost("/v1/quotations/{quotation_id}/send", undefined as never, idOptions(id)) as unknown as Promise<Quotation>;

export const reviseQuotation = (id: string, body: QuotationRevise) =>
  gatewayPost("/v1/quotations/{quotation_id}/revise", body, idOptions(id)) as unknown as Promise<Quotation>;

export const acceptQuotation = (id: string, acceptPriceChange: boolean) =>
  gatewayPost("/v1/quotations/{quotation_id}/accept", { accept_price_change: acceptPriceChange }, idOptions(id)) as unknown as Promise<QuotationAccepted>;

export const shareQuotation = (id: string) => gatewayGet("/v1/quotations/{quotation_id}/share", undefined, idOptions(id));

export async function downloadQuotationPdf(id: string) {
  const file = await gatewayGetFile("/v1/quotations/{quotation_id}/pdf", "application/pdf", idOptions(id));
  saveFile(file, "travelian-quotation.pdf");
}

export type QuotationPreview = components["schemas"]["QuotationPreview"];
export type QuotationPreviewView = components["schemas"]["QuotationPreviewView"];

/** The image and price the customer would get for these fares and this margin; nothing is saved. */
export const previewQuotation = (body: QuotationPreview, signal?: AbortSignal) =>
  gatewayPost("/v1/quotations/preview", body, { signal, unavailableMessage: "The preview can't be made right now. Try again." });

const IMAGE_NAME = "fare-quotation.png";

const pageName = (name: string, page: number, pages: number) => (pages === 1 ? name : name.replace(/\.png$/, `-page-${page}.png`));

/** A saved quotation as PNGs, one for each page of the document. */
export async function quotationImages(id: string): Promise<File[]> {
  const blobs: Blob[] = [];
  for (let page = 1, pages = 1; page <= pages; page += 1) {
    blobs.push(await gatewayGetFile("/v1/quotations/{quotation_id}/image", "image/png",
      { ...idOptions(id), onResponse: response => { pages = Number(response.headers.get("X-Page-Count")) || 1; } }, { page }));
  }
  return blobs.map((blob, index) => new File([blob], pageName(IMAGE_NAME, index + 1, blobs.length), { type: "image/png" }));
}

export async function downloadQuotationImage(id: string) {
  for (const file of await quotationImages(id)) saveFile(file, file.name);
}

export type PreparedShare = { files: File[]; text: string; whatsappUrl: string };

/** A saved quotation's images with the gateway's short message for it. */
export async function prepareImageShare(id: string): Promise<PreparedShare> {
  const [files, share] = await Promise.all([quotationImages(id), shareQuotation(id)]);
  return { files, text: share.image_text, whatsappUrl: share.image_whatsapp_url };
}

export type ImageShare = "shared" | "cancelled" | "tap_again" | "downloaded" | "copied" | "copied_first_page";

/** WhatsApp's address without the message: only the image is shared. */
const withoutText = (url: string) => url.split("?")[0];
/** On a computer a bare wa.me link stops at WhatsApp's "Open WhatsApp" page, so WhatsApp Web is opened directly (#605). */
const WHATSAPP_WEB = "https://web.whatsapp.com/";

/** Sends the quotation image on WhatsApp, image only, no text. A wa.me link can't attach a file, so on a phone the share
 *  sheet gets the image (the person picks WhatsApp); on a computer the image goes on the clipboard and WhatsApp Web
 *  opens, to paste it into a chat (downloaded when it can't be copied, and all pages are downloaded when there are several).
 *  The clipboard write starts first, inside the click, while the page is focused; then the tab is opened, still inside the
 *  click, so a pop-up blocker lets it through. "tap_again": the phone no longer counts the click (preparing took too long);
 *  a second tap with the prepared image opens the share sheet. */
export async function shareImageOnWhatsApp(prepare: () => Promise<PreparedShare>): Promise<ImageShare> {
  const phone = typeof navigator.share === "function" && Boolean(window.matchMedia?.("(pointer: coarse)").matches);
  const prepared = prepare();
  prepared.catch(() => undefined);
  let written: Promise<boolean> | null = null;
  if (!phone && canWrite()) {
    written = navigator.clipboard
      .write([new ClipboardItem({ "image/png": prepared.then(({ files }) => files[0]) })])
      .then(() => true, () => false);
  }
  const tab = phone ? null : window.open("", "_blank");
  try {
    const { files, whatsappUrl } = await prepared;
    if (phone && navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files });
        return "shared";
      } catch (error) {
        const name = (error as { name?: string }).name;
        if (name === "AbortError") return "cancelled";
        if (name === "NotAllowedError") return "tap_again";
        throw error;
      }
    }
    const copied = written ? await written : false;
    if (!copied || files.length > 1) for (const file of files) saveFile(file, file.name);
    const url = phone ? withoutText(whatsappUrl) : WHATSAPP_WEB;
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.location.assign(url);
    }
    if (!copied) return "downloaded";
    return files.length > 1 ? "copied_first_page" : "copied";
  } catch (error) {
    tab?.close();
    throw error;
  }
}

export const SHARE_NOTE: Partial<Record<ImageShare, string>> = {
  tap_again: "The image is ready. Tap Share on WhatsApp again.",
  copied: "Image copied. Choose a chat in WhatsApp and press Ctrl+V.",
  copied_first_page: "Page 1 copied. Choose a chat in WhatsApp and press Ctrl+V. A clipboard holds one image, so all pages were downloaded: attach the other pages from there.",
  downloaded: "Image downloaded. Attach it to the message in WhatsApp.",
};

export type ImageCopy = "copied" | "first_page" | "downloaded";

export const COPY_NOTE: Record<ImageCopy, string> = {
  copied: "Image copied",
  first_page: "Page 1 copied. A clipboard holds one image: use Download image for every page.",
  downloaded: "Copying images isn't supported here, so the image was downloaded.",
};
export const MESSAGE_COPIED = "Message copied";
export const MESSAGE_COPY_FAILED = "The message couldn't be copied. Allow clipboard access and try again.";

const canWrite = () => typeof navigator.clipboard?.write === "function" && typeof ClipboardItem === "function";

/** Puts the quotation PNG (its first page) on the clipboard, to paste into a WhatsApp chat. Where the browser can't copy
 *  images, or permission is refused, the PNGs are downloaded instead. Call it inside the click: the clipboard takes the image
 *  while it is still being made (Safari refuses a write that starts later). A failure to make the image is thrown, not
 *  downloaded around. */
export async function copyQuotationImage(prepare: () => Promise<File[]>): Promise<ImageCopy> {
  const images = prepare();
  if (canWrite()) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": images.then(files => files[0]) })]);
      return (await images).length > 1 ? "first_page" : "copied";
    } catch {
      // unsupported or not allowed: download below (a failure to make the image is thrown by the await there)
    }
  }
  for (const file of await images) saveFile(file, file.name);
  return "downloaded";
}

/** Copies the short WhatsApp text of a quotation as plain text; false when the browser doesn't allow it. A failure to get the
 *  text is thrown. */
export async function copyQuotationMessage(prepare: () => Promise<string>): Promise<boolean> {
  const message = prepare();
  if (canWrite()) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": message.then(text => new Blob([text], { type: "text/plain" })) })]);
      return true;
    } catch {
      // some browsers take text only through writeText
    }
  }
  const text = await message;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Rs typed by the person -> integer paisa; null when it isn't an amount of 0 or more. */
export function markupToMinor(text: string): number | null {
  const value = text.trim() === "" ? 0 : Number(text.trim().replace(/,/g, ""));
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000) return null;
  return Math.round(value * 100);
}

/** What went wrong, in the gateway's words when it gave them (a 403's reason is kept apart by the client). */
export function quotationError(error: unknown, fallback = "Nothing was saved. Try again."): string {
  if (error instanceof GatewayError) {
    if (error.kind === "forbidden") return typeof error.extra.detail === "string" && error.extra.detail ? error.extra.detail : "Your role can't use quotations.";
    return error.message;
  }
  return fallback;
}

/** The gateway's price_changed answer to accept (409): what the fare was and is now. */
export function priceChange(error: unknown): { quoted: Money; current: Money; total: Money } | null {
  if (!(error instanceof GatewayError) || error.status !== 409 || error.code !== "price_changed") return null;
  const { quoted_fare, current_fare, current_total } = error.extra as Record<string, Money | undefined>;
  return quoted_fare && current_fare && current_total ? { quoted: quoted_fare, current: current_fare, total: current_total } : null;
}

/** How many quotations are drafted, not sent or accepted, and still valid, in this role's scope (the Search page's Quotes pending
 *  card). A real zero is 0; an error means no data: the card is then hidden, never shown as 0. */
export const quotationsPending = (signal?: AbortSignal) =>
  gatewayGet("/v1/quotations/summary", undefined, { signal, unavailableMessage: "Quotations can't be counted right now." }).then(summary => summary.pending);

export type ManualQuotationCreate = components["schemas"]["ManualQuotationCreate"];
export type ManualQuotationPreviewView = components["schemas"]["ManualQuotationPreviewView"];

/** The image and prices of a quote typed by hand; nothing is saved. */
export const previewManualQuotation = (body: ManualQuotationCreate, signal?: AbortSignal) =>
  gatewayPost("/v1/quotations/manual/preview", body, { signal, unavailableMessage: "The preview can't be made right now. Try again." });

export const createManualQuotation = (body: ManualQuotationCreate) =>
  gatewayPost("/v1/quotations/manual", body, { unavailableMessage: "The quotation couldn't be saved right now. Nothing was saved." }) as unknown as Promise<Quotation>;

export const recordQuotationReceived = (id: string, received_minor: number, show_balance: boolean) =>
  gatewayPost("/v1/quotations/{quotation_id}/received", { received_minor, show_balance }, idOptions(id)) as unknown as Promise<Quotation>;

export const getQuoteTerms = (signal?: AbortSignal) => gatewayGet("/v1/quotations/terms", undefined, { signal });
export const saveQuoteTerms = (quote_terms: string | null) => gatewayPut("/v1/quotations/terms", { quote_terms });

/** Records the booking made from a quotation. Only now is the quotation accepted (the gateway checks the booking is this fare). */
export const recordQuotationBooking = (id: string, bookingId: string) =>
  gatewayPost("/v1/quotations/{quotation_id}/booking", { booking_id: bookingId }, idOptions(id)) as unknown as Promise<Quotation>;

const isCabin = (value: string): value is FlightSearch["cabin"] => FLIGHT_CABINS.some(cabin => cabin.value === value);

/** What the booking page needs to hold the fare of an accepted-for-booking quotation: the search the gateway just made for it
 *  (revalidation) repriced, with the flights and fares named as on the quotation. Only the quotation's own facts are shown; every
 *  amount is the gateway's. The quotation id travels with it so the booking is recorded on the quotation once it exists. */
export function holdDraftFromQuotation(quotation: Quotation, revalidation: QuotationRevalidation, quote: RepriceView, acceptPriceChange: boolean): HoldDraft {
  const { trip, flights, travelers } = quotation;
  if (flights.length === 0 || revalidation.fare_ids.length !== flights.length) {
    throw new Error("This quotation's fare can't be continued to a booking from here. Search the flight again and book it from the results.");
  }
  const picks: HoldPick[] = flights.map((leg, index) => {
    const fare = { id: revalidation.fare_ids[index], name: leg.fare_name ?? "Fare", booking_mode: quote.booking_mode, baggage: leg.baggage ?? null, meal: leg.meal ?? null } as FareView;
    const flight = {
      id: `${quotation.id}-${index}`, airline_code: leg.airline_code, airline_name: leg.airline_name, arrival_local: leg.arrival_local,
      departure_local: leg.departure_local, duration_minutes: leg.duration_minutes, flight_number: leg.flight_number, fares: [fare],
      segments: [], stop_cities: leg.stop_cities, stops: leg.stops,
    } as FlightView;
    const journey = { direction: leg.direction, origin: leg.origin, destination: leg.destination, flights: [flight] } as JourneyView;
    return { journey, flight, fare };
  });
  const legs: SearchLeg[] = flights.map(leg => ({ from: leg.origin, to: leg.destination, date: leg.departure_local?.slice(0, 10) }));
  const request: FlightSearch = {
    trip: trip.multi_city ? "multicity" : trip.return_date ? "roundtrip" : "oneway",
    ...(trip.multi_city ? { legs } : {}),
    from: trip.origin, to: trip.destination, date: trip.departure_date, returnDate: trip.return_date ?? undefined,
    adults: travelers.adults, children: travelers.children, infants: travelers.infants,
    cabin: isCabin(trip.cabin) ? trip.cabin : "economy",
  };
  return {
    mode: quote.booking_mode === "request" ? "request" : "hold", searchId: revalidation.search_id, request, picks, quote,
    confirmedAt: new Date().toISOString(), acceptPriceChange: acceptPriceChange || quote.price_changed, quotationId: quotation.id,
  };
}

/** Accepting a quotation = the gateway revalidates the fare (nothing is saved), then the fare is repriced for the hold; the caller
 *  opens the booking page with the returned draft. A price change comes back as the gateway's 409 (see priceChange). */
export async function continueQuotationToBooking(quotation: Quotation, acceptPriceChange: boolean): Promise<HoldDraft> {
  const { revalidation } = await acceptQuotation(quotation.id, acceptPriceChange);
  if (!revalidation) throw new Error("This quotation has no fare to hold.");
  const quote = await repriceFlights(revalidation.search_id, revalidation.fare_ids);
  return holdDraftFromQuotation(quotation, revalidation, quote, acceptPriceChange);
}
