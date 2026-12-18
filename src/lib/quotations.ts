// Ticket quotations (gateway /v1/quotations). The gateway prices, validates, decides who may change what and what each
// role sees; the site only shows what it returns. Markup is typed in Rs and sent as integer paisa.

import { gatewayGet, gatewayGetFile, gatewayPost, GatewayError } from "@/lib/gateway/client";
import { saveFile } from "@/lib/admin-bookings/api";
import type { components } from "@/lib/gateway/schema";

export type Quotation = components["schemas"]["QuotationView"];
export type QuotationList = components["schemas"]["QuotationList"];
export type QuotationCreate = components["schemas"]["QuotationCreate"];
export type QuotationRevise = components["schemas"]["QuotationRevise"];
export type QuotationAccepted = components["schemas"]["QuotationAccepted"];
export type QuotationShare = components["schemas"]["QuotationShare"];
export type Money = components["schemas"]["FlightMoney"];

export const QUOTATION_FILTERS = ["draft", "sent", "expiring", "expired", "accepted"] as const;
export type QuotationFilter = (typeof QUOTATION_FILTERS)[number];
export const QUOTATION_FILTER_LABEL: Record<QuotationFilter, string> = {
  draft: "Draft", sent: "Sent", expiring: "Expiring", expired: "Expired", accepted: "Accepted",
};
export const QUOTATIONS_PAGE_SIZE = 50;
export const QUOTATIONS_PATH = "/admin/bookings/quotations";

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

/** Opens WhatsApp with the quotation's message (the gateway's wa.me link). The tab is opened first, inside the click, so a
 *  pop-up blocker lets it through; it is closed again if the link can't be fetched. */
export async function shareOnWhatsApp(id: string) {
  const tab = window.open("", "_blank");
  try {
    const share = await shareQuotation(id);
    if (tab) {
      tab.opener = null;
      tab.location.href = share.whatsapp_url;
    } else {
      window.location.assign(share.whatsapp_url);
    }
  } catch (error) {
    tab?.close();
    throw error;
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
