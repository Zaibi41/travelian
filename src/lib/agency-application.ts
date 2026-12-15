// Travel Partner application (B2B agency request). Data: travelian-api-gateway /v1/agencies/applications only.
// Status and approval are decided by the gateway and Travelian staff, never by the browser.

import { gatewayGet, gatewayPost, GatewayError } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type AgencyApplication = components["schemas"]["AgencyApplicationResponse"];
export type AgencyApplicationInput = components["schemas"]["AgencyApplicationRequest"];

/** The signed-in user's application, or null when they have not applied yet. */
export async function loadMyApplication(): Promise<AgencyApplication | null> {
  try {
    return await gatewayGet("/v1/agencies/applications/me");
  } catch (error) {
    if (error instanceof GatewayError && error.kind === "not_found") return null;
    throw error;
  }
}

export const submitApplication = (body: AgencyApplicationInput) =>
  gatewayPost("/v1/agencies/applications", body) as Promise<AgencyApplication>;
