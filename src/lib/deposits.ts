// Finance > Deposits (issue 381): an agency's bank-transfer receipt, and Finance approving or rejecting it.
// travelian-api-gateway /v1/agency/deposits* and /v1/admin/finance/deposits*. The gateway takes the agency from the
// token, checks every permission and does all money work (integer paisa); this file only fetches and sends.
import { useQuery } from "@tanstack/react-query";
import { useRole } from "@/contexts/RoleContext";
import { GatewayError, gatewayGet, gatewayPost, type GatewayOptions, type GetQuery, type GetResponse, type PostBody } from "@/lib/gateway/client";

export type AgencyDeposit = GetResponse<"/v1/agency/deposits">["items"][number];
export type DepositAccount = GetResponse<"/v1/agency/deposit-accounts">["accounts"][number];
export type AdminDeposit = GetResponse<"/v1/admin/finance/deposits">["items"][number];
export type AdminDepositQuery = NonNullable<GetQuery<"/v1/admin/finance/deposits">>;
export type DepositStatus = AdminDeposit["status"];
export type DepositRequest = PostBody<"/v1/agency/deposits">;

export const DEPOSIT_STATUS: Record<DepositStatus, { label: string; severity: "action" | "fine" | "critical" }> = {
  pending: { label: "Pending", severity: "action" },
  approved: { label: "Approved", severity: "fine" },
  rejected: { label: "Rejected", severity: "critical" },
};

/** "2026-12-10" → "10 Dec 2026" (a calendar day: no time zone shift). */
export const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const fetchDepositAccounts = (options?: GatewayOptions) =>
  gatewayGet("/v1/agency/deposit-accounts", undefined, { ...options, unavailableMessage: "Travelian's bank accounts couldn't be loaded." });

export const fetchMyDeposits = (offset: number, limit: number, options?: GatewayOptions) =>
  gatewayGet("/v1/agency/deposits", { limit, offset }, { ...options, unavailableMessage: "Your deposits couldn't be loaded." });

export const fetchMyReceiptLink = (depositId: string) =>
  gatewayGet("/v1/agency/deposits/{deposit_id}/receipt-link", undefined,
    { pathParams: { deposit_id: depositId }, unavailableMessage: "The receipt can't be opened right now." });

/** An agency is told what to do, never to check the gateway (issue 442). Used when the request got no answer, or an
 *  answer without its own reason. */
async function forAgency<T>(request: Promise<T>, message: string): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof GatewayError && error.kind === "unavailable" && (!error.status || /admin service/.test(error.message))) throw new Error(message);
    throw error;
  }
}

const NOT_SENT = "The deposit couldn't be sent. Nothing was saved. Check your connection and try again, or contact Travelian if it keeps happening.";

export const checkDuplicateDeposit = (query: NonNullable<GetQuery<"/v1/agency/deposits/duplicate-check">>) =>
  forAgency(gatewayGet("/v1/agency/deposits/duplicate-check", query, { unavailableMessage: "The deposit couldn't be checked. Nothing was saved." }), NOT_SENT);

export const submitDeposit = (body: DepositRequest) =>
  // No answer to the save itself: it may or may not have arrived, so the list is checked before sending again.
  forAgency(gatewayPost("/v1/agency/deposits", body, { unavailableMessage: "The deposit couldn't be saved right now. Nothing was saved." }),
    "We couldn't confirm that the deposit was sent. Check My deposits, and try again if it isn't listed. Contact Travelian if it keeps happening.");

export const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

/** Why this file can't be sent, or null. The gateway and storage check again. */
export function receiptProblem(file: File | null): string | null {
  if (!file) return "Attach the receipt or screenshot.";
  if (!(RECEIPT_TYPES as readonly string[]).includes(file.type)) return "Attach a JPG, PNG, WebP or PDF file.";
  if (file.size > RECEIPT_MAX_BYTES) return "The receipt must be 5 MB or smaller.";
  return null;
}

/** Uploads the receipt straight to private storage (a one-time signed POST from the gateway); returns its key. */
export async function uploadDepositReceipt(file: File): Promise<string> {
  const type = RECEIPT_TYPES.find(candidate => candidate === file.type);
  const problem = receiptProblem(file);
  if (!type || problem) throw new Error(problem ?? "Attach a JPG, PNG, WebP or PDF file.");
  const signed = await forAgency(gatewayPost("/v1/agency/deposits/receipt-upload", { content_type: type },
    { unavailableMessage: "Receipt upload isn't available right now." }), NOT_SENT);
  const form = new FormData();
  Object.entries(signed.fields).forEach(([key, value]) => form.append(key, value));
  form.append("file", file);
  let response: Response;
  try {
    response = await fetch(signed.url, { method: "POST", body: form });
  } catch {
    throw new Error("The receipt couldn't be uploaded: the storage server couldn't be reached. Check the connection and try again.");
  }
  if (!response.ok) throw new Error("The receipt couldn't be uploaded. Nothing was saved. Try again.");
  return signed.asset_key;
}

// ---------------------------------------------------------------------------------------------------------- Finance

export const ADMIN_DEPOSITS_KEY = ["finance", "deposits"] as const;

export const fetchDepositQueue = (query: AdminDepositQuery, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/deposits", query, { ...options, unavailableMessage: "Deposits couldn't be loaded. Try again in a moment." });

const one = (depositId: string, unavailableMessage: string) => ({ pathParams: { deposit_id: depositId }, unavailableMessage });

export const fetchDepositDetail = (depositId: string) =>
  gatewayGet("/v1/admin/finance/deposits/{deposit_id}", undefined, one(depositId, "The deposit couldn't be loaded."));

export const fetchDepositReceiptLink = (depositId: string) =>
  gatewayGet("/v1/admin/finance/deposits/{deposit_id}/receipt-link", undefined, one(depositId, "The receipt can't be opened right now."));

export const approveDeposit = (depositId: string) =>
  gatewayPost("/v1/admin/finance/deposits/{deposit_id}/approve", undefined as never, one(depositId, "The deposit couldn't be approved. Nothing was changed."));

export const rejectDeposit = (depositId: string, reason: string) =>
  gatewayPost("/v1/admin/finance/deposits/{deposit_id}/reject", { reason }, one(depositId, "The deposit couldn't be rejected. Nothing was changed."));

/** Deposits waiting for Finance, for the menu count and the Dashboard card. `undefined` = not known or not for this user
 *  (the gateway refuses anyone without the Finance permission): show nothing, never 0. */
export function usePendingDepositCount(): number | undefined {
  const { currentRole, modules } = useRole();
  const enabled = currentRole === "super_admin" || ((currentRole === "admin" || currentRole === "staff") && (!modules || !!modules.finance));
  const query = useQuery({
    queryKey: [...ADMIN_DEPOSITS_KEY, "pending-count"],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/finance/deposits/pending-count", undefined, { signal }),
    enabled, retry: false, refetchInterval: 60_000, staleTime: 30_000,
  });
  return enabled && !query.isError ? query.data?.pending : undefined;
}
