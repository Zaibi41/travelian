// Group final PNR list (Dashboard tracker) from travelian-api-gateway (/v1/admin/flight-operations/...), with the user's token.

import { gatewayGet, type GatewayOptions } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type GroupAwaitingFinalPnr = components["schemas"]["GroupAwaitingFinalPnr"];
export type GroupAwaitingFinalPnrItem = components["schemas"]["GroupAwaitingFinalPnrItem"];

/** The Dashboard tracker (#13): every paid group booking still waiting for the supplier's final PNR, soonest first. */
export const fetchGroupBookingsAwaitingFinalPnr = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/flight-operations/group-bookings-awaiting-final-pnr", undefined, options);
