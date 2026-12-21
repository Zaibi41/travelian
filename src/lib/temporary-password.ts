// A temporary password Travelian staff issued to an agency (issue 426). The gateway knows whether it is still to be
// replaced, makes the change in Cognito itself and enforces the expiry; this only asks.
import { gatewayGet, gatewayPost, GatewayError } from "@/lib/gateway/client";

/** The gateway's temporary passwords start with this; invites that Cognito emails don't. */
export const TEMPORARY_PREFIX = "Trv-";

export const temporaryPasswordStatus = (accessToken?: string) => gatewayGet("/v1/auth/me/password", undefined, accessToken ? { accessToken } : {});

export async function updateTemporaryPassword(currentPassword: string, newPassword: string) {
  try {
    await gatewayPost("/v1/auth/me/password", { current_password: currentPassword, new_password: newPassword });
  } catch (error) {
    if (error instanceof GatewayError && error.status === 403) throw new Error("Your temporary password has expired. Ask Travelian to reset it.");
    throw error;
  }
}
