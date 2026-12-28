// Customer page links (PNR gap). Signed-in calls make, read and turn off a booking's link; the customer's page reads that
// one booking with the token from its address and no sign-in. The gateway decides everything a customer sees.
import { gatewayDelete, gatewayGet, gatewayPost } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type CustomerLinkState = components["schemas"]["CustomerLinkState"];
export type CustomerLinkCreated = components["schemas"]["CustomerLinkCreated"];
export type PublicTrip = components["schemas"]["PublicTrip"];
export type TripFlight = components["schemas"]["TripFlight"];

const options = (bookingId: string) => ({ pathParams: { booking_id: bookingId }, unavailableMessage: "Customer links aren't available right now. Try again in a moment." });

export const fetchCustomerLink = (bookingId: string) => gatewayGet("/v1/customer-links/{booking_id}", undefined, options(bookingId));
export const createCustomerLink = (bookingId: string) => gatewayPost("/v1/customer-links/{booking_id}", undefined as never, options(bookingId));
export const turnOffCustomerLink = (bookingId: string) => gatewayDelete("/v1/customer-links/{booking_id}", options(bookingId));

export class TripLinkError extends Error {
  constructor(readonly status: number) {
    super(`Trip link answered ${status}`);
  }
}

// The token goes in the request body, never in an address: nothing logs it, and no Referer can carry it.
async function call(path: "" | "/document", body: { token: string; format?: "pdf" | "png" }, signal?: AbortSignal): Promise<Response> {
  const base = (import.meta.env.VITE_TRAVELIAN_GATEWAY_BASE_URL?.trim() || "").replace(/\/+$/, "");
  if (!base) throw new TripLinkError(503);
  const response = await fetch(`${base}/v1/public/trip${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    referrerPolicy: "no-referrer", cache: "no-store", credentials: "omit", signal,
  });
  if (!response.ok) throw new TripLinkError(response.status);
  return response;
}

export const fetchPublicTrip = async (token: string, signal?: AbortSignal): Promise<PublicTrip> => (await call("", { token }, signal)).json();
export const fetchPublicTripDocument = async (token: string, format: "pdf" | "png"): Promise<Blob> => (await call("/document", { token, format })).blob();
