// A shared quotation, read by its token with no sign-in (gateway /v1/public/quotations/{token}). The customer has no
// account, so this is a plain request without a token. The gateway sends only what the customer may see; this file never adds to it.
import type { components } from "@/lib/gateway/schema";

export type PublicQuotation = components["schemas"]["PublicQuotationView"];
export type QuoteFlight = components["schemas"]["QuoteFlight"];

export class QuotationLinkError extends Error {
  constructor(readonly status: number) {
    super(`Quotation link answered ${status}`);
  }
}

/** What the customer is told when a link can't be opened. 404: wrong or withdrawn link. 429: too many opens from one place. */
export function quotationProblemMessage(error: unknown): string {
  if (error instanceof QuotationLinkError) {
    if (error.status === 404) return "This quotation link isn't valid or has expired. Ask the person who sent it for a new link.";
    if (error.status === 429) return "Too many requests. Wait a minute and open the link again.";
  }
  return "We couldn't open this quotation right now. Please try again in a moment.";
}

async function call(path: string, accept: string, signal?: AbortSignal): Promise<Response> {
  const base = (import.meta.env.VITE_TRAVELIAN_GATEWAY_BASE_URL?.trim() || "").replace(/\/+$/, "");
  if (!base) throw new QuotationLinkError(503);
  const response = await fetch(`${base}/v1/public/quotations/${path}`, { headers: { Accept: accept }, signal });
  if (!response.ok) throw new QuotationLinkError(response.status);
  return response;
}

export const fetchPublicQuotation = async (token: string, signal?: AbortSignal): Promise<PublicQuotation> =>
  (await call(encodeURIComponent(token), "application/json", signal)).json();

export const fetchPublicQuotationPdf = async (token: string): Promise<Blob> =>
  (await call(`${encodeURIComponent(token)}/pdf`, "application/pdf")).blob();

/** The document itself, as the gateway draws it. */
export const fetchPublicQuotationPage = async (token: string, signal?: AbortSignal): Promise<string> =>
  (await call(`${encodeURIComponent(token)}/document`, "text/html", signal)).text();

/** One PNG for each page of the document. */
export async function fetchPublicQuotationImages(token: string): Promise<Blob[]> {
  const images: Blob[] = [];
  for (let page = 1, pages = 1; page <= pages; page += 1) {
    const response = await call(`${encodeURIComponent(token)}/image?page=${page}`, "image/png");
    pages = Number(response.headers.get("X-Page-Count")) || 1;
    images.push(await response.blob());
  }
  return images;
}
