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

/** Why a Travel Partner who is not approved yet cannot sign in, or null when sign-in may go on (no application, approved,
 *  or the gateway can't be reached: then the gateway still decides what the account may open). */
export async function partnerSignInBlock(): Promise<string | null> {
  try {
    const application = await loadMyApplication();
    switch (application?.application_status) {
      case "pending_review": return "Your Travel Partner application is under review. You can sign in once Travelian approves it.";
      case "more_information_required": return "Travelian needs more information for your Travel Partner application. The team will contact you; you can sign in once it is approved.";
      case "rejected": return "Your Travel Partner application was not approved. Contact Travelian if you think this is a mistake.";
      default: return null;
    }
  } catch {
    return null;
  }
}
