// Finance (travelian#91 and the Finance issues): travelian-api-gateway /v1/admin/finance/*.
// The gateway checks the Finance permission on every call and does all money maths (integer paisa);
// this file only fetches and sends. Nothing here moves money.
import { gatewayGet, gatewayGetFile, gatewayPost, gatewayPut, type GatewayOptions, type GetQuery, type GetResponse, type PostBody, type PostResponse } from "@/lib/gateway/client";

export type AuditLogPage = GetResponse<"/v1/admin/finance/audit-log">;
export type AuditEntry = AuditLogPage["entries"][number];
export type AuditLogQuery = NonNullable<GetQuery<"/v1/admin/finance/audit-log">>;
export type BookingFinance = GetResponse<"/v1/admin/finance/bookings/{reference}">;
export type Refund = BookingFinance["refunds"][number];

export const fetchFinanceAccess = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/access", undefined, { ...options, unavailableMessage: "Finance access couldn't be checked." });

export const fetchAuditLog = (query: AuditLogQuery, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/audit-log", query, { ...options, unavailableMessage: "The audit log couldn't be loaded. Try again in a moment." });

export const fetchBookingFinance = (reference: string, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/bookings/{reference}", undefined, {
    ...options, pathParams: { reference }, unavailableMessage: "The booking's finance details couldn't be loaded.",
  });

export const addSupplierCharge = (reference: string, body: PostBody<"/v1/admin/finance/bookings/{reference}/supplier-charges">) =>
  gatewayPost("/v1/admin/finance/bookings/{reference}/supplier-charges", body, {
    pathParams: { reference }, unavailableMessage: "The charge couldn't be saved right now. Nothing was saved.",
  });

export const requestRefund = (reference: string, body: { amount_minor: number; method: Refund["method"]; reason: string }) =>
  gatewayPost("/v1/admin/finance/bookings/{reference}/refunds", body, {
    pathParams: { reference }, unavailableMessage: "The refund couldn't be recorded right now. Nothing was saved.",
  });

export const approveRefund = (refundId: string) =>
  gatewayPost("/v1/admin/finance/refunds/{refund_id}/approve", undefined as never, {
    pathParams: { refund_id: refundId }, unavailableMessage: "The refund couldn't be approved right now. Nothing was changed.",
  });

export const rejectRefund = (refundId: string, reason: string) =>
  gatewayPost("/v1/admin/finance/refunds/{refund_id}/reject", { reason }, {
    pathParams: { refund_id: refundId }, unavailableMessage: "The refund couldn't be rejected right now. Nothing was changed.",
  });

export const markRefundPaid = (refundId: string, body: { payout_reference: string; paid_at: string }) =>
  gatewayPost("/v1/admin/finance/refunds/{refund_id}/paid", body, {
    pathParams: { refund_id: refundId }, unavailableMessage: "The payout couldn't be recorded right now. Nothing was changed.",
  });

/** Plain-language names for audit actions (unknown ones are shown as written). */
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  ticket_sale_submitted: "Ticket sale submitted",
  ticket_sale_confirmed: "Ticket sale confirmed",
  ticket_sale_rejected: "Ticket sale rejected",
  ticket_sale_corrected: "Ticket sale corrected",
  user_invited: "User added",
  user_role_changed: "User role changed",
  user_enabled: "User enabled",
  user_disabled: "User disabled",
  user_password_reset: "Password reset",
  user_mfa_reset: "Authenticator reset",
  role_permissions_changed: "Role permissions changed",
  agency_created: "Agency added",
  agency_updated: "Agency changed",
  agency_user_added: "Agency user added",
  receiving_account_edited: "Account edited",
  receiving_account_deactivated: "Account deactivated",
  announcement_posted: "Announcement posted",
  announcement_changed: "Announcement changed",
  announcement_ended: "Announcement ended",
  announcement_deleted: "Announcement deleted",
  notification_settings_saved: "Settings changed",
  test_email_sent: "Test email sent",
  job_run_now: "Job run by hand",
  pricing_rule_added: "Pricing rule added",
  pricing_rule_changed: "Pricing rule changed",
  pricing_rule_deleted: "Pricing rule deleted",
  agency_pricing_rule_added: "Agency pricing rule added",
  agency_pricing_rule_changed: "Agency pricing rule changed",
  agency_pricing_rule_deleted: "Agency pricing rule deleted",
  supplier_turned_on: "Supplier turned on",
  supplier_turned_off: "Supplier turned off",
  supplier_changed: "Supplier changed",
  supplier_order_changed: "Supplier order changed",
  ticket_sale_voided: "Ticket sale voided",
  ticket_sale_deleted: "Ticket sale voided",
  supplier_charge_recorded: "Supplier charge recorded",
  payment_fee_recorded: "Payment fee recorded",
  refund_requested: "Refund requested",
  refund_approved: "Refund approved",
  refund_rejected: "Refund rejected",
  refund_paid: "Refund marked paid",
  setting_changed: "Setting changed",
  payment_slip_confirmed: "Payment slip confirmed",
  payment_slip_rejected: "Payment slip rejected",
  payments_exported: "Payments exported",
  supplier_balance_checked: "Supplier balance checked",
  supplier_top_up_recorded: "Supplier top-up recorded",
  supplier_adjustment_recorded: "Supplier balance adjusted",
  report_exported: "Report exported",
  statement_imported: "Statement imported",
  bank_match_confirmed: "Bank match confirmed",
  bank_match_rejected: "Bank match rejected",
  supplier_charges_checked: "Supplier charges checked",
  mismatch_explained: "Mismatch explained",
  mismatch_resolved: "Mismatch resolved",
};

export const auditActionLabel = (action: string) => AUDIT_ACTION_LABEL[action] ?? action.replace(/_/g, " ");

/** "amount_minor: 45770 → 43770"-style lines, money in rupees for *_minor keys. */
/** `names`: names for the ids inside the values (users, agencies, accounts, bookings). */
export function describeChange(before: unknown, after: unknown, names: Record<string, string> = {}): string[] {
  const asRecord = (value: unknown) => (value && typeof value === "object" ? value as Record<string, unknown> : {});
  const b = asRecord(before), a = asRecord(after);
  const show = (key: string, value: unknown): string => {
    if (value === null || value === undefined) return "—";
    if (key.endsWith("_minor") && typeof value === "number") return `Rs ${(value / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
    if (Array.isArray(value)) return value.map(item => show("", item)).join(", ") || "—";
    if (typeof value === "boolean") return value ? "yes" : "no";
    if (typeof value === "object") return JSON.stringify(value);
    return names[String(value)] ?? String(value);
  };
  const label = (key: string) => key.replace(/_minor$|_user_id$|_id$/, "").replace(/_/g, " ");
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].map(key =>
    key in b && key in a ? `${label(key)}: ${show(key, b[key])} → ${show(key, a[key])}`
      : key in a ? `${label(key)}: ${show(key, a[key])}` : `${label(key)} was ${show(key, b[key])}`);
}

// ---------------------------------------------------------------- Finance > Payments (#69, #74, #76, gateway#56)

export type PaymentList = GetResponse<"/v1/admin/finance/payments">;
export type FinancePayment = PaymentList["payments"][number];
export type PaymentListQuery = NonNullable<GetQuery<"/v1/admin/finance/payments">>;
export type RefundsDue = GetResponse<"/v1/admin/finance/refunds-due">;
export type PaymentSettings = GetResponse<"/v1/admin/finance/settings/payments">;

export const fetchFinancePayments = (query: PaymentListQuery, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/payments", query, { ...options, unavailableMessage: "Payments couldn't be loaded. Try again in a moment." });

export const exportFinancePayments = (query: Omit<PaymentListQuery, "limit" | "offset">) =>
  gatewayGetFile("/v1/admin/finance/payments.csv", "text/csv", { unavailableMessage: "The export couldn't be made right now." }, query);

export const fetchSlipLink = (slipId: string) =>
  gatewayGet("/v1/admin/finance/slips/{slip_id}/link", undefined, {
    pathParams: { slip_id: slipId }, unavailableMessage: "The slip can't be opened right now. Try again in a moment.",
  });

export const confirmSlip = (slipId: string, body: { amount_minor: number; account_id: string; payer_reference?: string | null; received_at: string }) =>
  gatewayPost("/v1/admin/finance/slips/{slip_id}/confirm", body, {
    pathParams: { slip_id: slipId }, unavailableMessage: "The payment couldn't be confirmed right now. Nothing was recorded.",
  });

export const rejectSlip = (slipId: string, reason: string) =>
  gatewayPost("/v1/admin/finance/slips/{slip_id}/reject", { reason }, {
    pathParams: { slip_id: slipId }, unavailableMessage: "The slip couldn't be rejected right now. Nothing was changed.",
  });

export const fetchRefundsDue = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/refunds-due", undefined, { ...options, unavailableMessage: "Refunds due couldn't be loaded." });

export const fetchPaymentSettings = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/settings/payments", undefined, { ...options, unavailableMessage: "Payment settings couldn't be loaded." });

export const updatePaymentSettings = (body: { card_fee_bps?: number | null; card_fee_on_group?: boolean | null; reason?: string | null }) =>
  gatewayPut("/v1/admin/finance/settings/payments", body, { unavailableMessage: "The setting couldn't be saved. Nothing was changed." });

/** "3" or "2.5" percent -> basis points (300, 250); null when not 0–10 with up to 2 decimals. Text parsing only. */
export function percentToBps(text: string): number | null {
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return bps <= 1000 ? bps : null;
}

export const bpsLabel = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

// ---------------------------------------------------------------- Finance > Wallets (#68)
export type SupplierWallet = GetResponse<"/v1/admin/finance/supplier-balances">["wallets"][number];
export type WalletHistoryItem = GetResponse<"/v1/admin/finance/supplier-balances/{provider}/history">["items"][number];

export const fetchSupplierWallets = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/supplier-balances", undefined, { ...options, unavailableMessage: "Supplier balances couldn't be loaded. Try again in a moment." });

export const refreshSouthair = () =>
  gatewayPost("/v1/admin/finance/supplier-balances/southair/refresh", undefined as never, { unavailableMessage: "Southair couldn't be read right now." });

export const recordWalletEntry = (provider: string, kind: "top-ups" | "adjustments",
                                  body: { amount_minor: number; reference?: string | null; reason?: string | null; occurred_at: string }) =>
  gatewayPost(kind === "top-ups" ? "/v1/admin/finance/supplier-balances/{provider}/top-ups" : "/v1/admin/finance/supplier-balances/{provider}/adjustments",
    body, { pathParams: { provider }, unavailableMessage: "It couldn't be saved right now. Nothing was recorded." });

export const setWalletThreshold = (provider: string, thresholdMinor: number | null) =>
  gatewayPut("/v1/admin/finance/supplier-balances/{provider}/threshold", { threshold_minor: thresholdMinor }, {
    pathParams: { provider }, unavailableMessage: "The alert level couldn't be saved. Nothing was changed.",
  });

export const fetchWalletHistory = (provider: string, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/supplier-balances/{provider}/history", undefined, {
    ...options, pathParams: { provider }, unavailableMessage: "The history couldn't be loaded.",
  });

// ---------------------------------------------------------------- Reports (#70)
export type FinanceReport = GetResponse<"/v1/admin/finance/reports">;
export type FinanceReportQuery = NonNullable<GetQuery<"/v1/admin/finance/reports">>;
export const REPORT_SECTIONS = ["summary", "profit_by_booking", "receivables", "supplier_spend", "payments_by_method"] as const;

export const fetchFinanceReport = (query: FinanceReportQuery, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/reports", query, { ...options, unavailableMessage: "The report couldn't be loaded. Try again in a moment." });

export const exportReportXlsx = (query: FinanceReportQuery) =>
  gatewayGetFile("/v1/admin/finance/reports.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    { unavailableMessage: "The export couldn't be made right now." }, query);

export const exportReportCsv = (query: FinanceReportQuery & { section: (typeof REPORT_SECTIONS)[number] }) =>
  gatewayGetFile("/v1/admin/finance/reports.csv", "text/csv", { unavailableMessage: "The export couldn't be made right now." }, query);

/** Save a Blob the gateway sent as a file. */
export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

// ---------------------------------------------------------------- Reconciliation (#71)
export type StatementPreview = PostResponse<"/v1/admin/finance/reconciliation/preview">;
export type StatementImportBody = PostBody<"/v1/admin/finance/reconciliation/imports">;
export type StatementImportResult = PostResponse<"/v1/admin/finance/reconciliation/imports">;
export type StatementImport = GetResponse<"/v1/admin/finance/reconciliation/imports">["imports"][number];
export type StatementLine = GetResponse<"/v1/admin/finance/reconciliation/imports/{import_id}/lines">["lines"][number];
export type Mismatch = GetResponse<"/v1/admin/finance/reconciliation/mismatches">["mismatches"][number];

export const previewStatement = (file_name: string, content: string) =>
  gatewayPost("/v1/admin/finance/reconciliation/preview", { file_name, content }, { unavailableMessage: "The file couldn't be read right now." });

export const importStatement = (body: StatementImportBody) =>
  gatewayPost("/v1/admin/finance/reconciliation/imports", body, { unavailableMessage: "The import couldn't be done right now. Nothing was imported." });

export const fetchStatementImports = (kind: StatementImport["kind"], options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/reconciliation/imports", { kind }, { ...options, unavailableMessage: "Imports couldn't be loaded." });

export const fetchStatementLines = (importId: string, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/reconciliation/imports/{import_id}/lines", undefined, {
    ...options, pathParams: { import_id: importId }, unavailableMessage: "The statement lines couldn't be loaded.",
  });

export const decideBankMatch = (lineId: string, accept: boolean) =>
  gatewayPost(accept ? "/v1/admin/finance/reconciliation/lines/{line_id}/confirm" : "/v1/admin/finance/reconciliation/lines/{line_id}/reject",
    undefined as never, { pathParams: { line_id: lineId }, unavailableMessage: "It couldn't be saved right now. Nothing was changed." });

export const runSupplierCheck = () =>
  gatewayPost("/v1/admin/finance/reconciliation/supplier-check", undefined as never, { unavailableMessage: "The check couldn't run right now." });

export const fetchMismatches = (status: "open" | "explained" | "resolved" | "all", options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/reconciliation/mismatches", { status }, { ...options, unavailableMessage: "Mismatches couldn't be loaded." });

export const resolveMismatch = (id: string, status: "explained" | "resolved", reason: string) =>
  gatewayPost("/v1/admin/finance/reconciliation/mismatches/{mismatch_id}/resolve", { status, reason }, {
    pathParams: { mismatch_id: id }, unavailableMessage: "It couldn't be saved right now. Nothing was changed.",
  });

// Bank Alfalah settlement check (travelian#498): read only, nothing is stored.
export type AlfalahFile = PostBody<"/v1/admin/finance/reconciliation/alfalah/preview">;
export type AlfalahCheck = PostBody<"/v1/admin/finance/reconciliation/alfalah/match">;
export type AlfalahResult = PostResponse<"/v1/admin/finance/reconciliation/alfalah/match">;
export type AlfalahRow = AlfalahResult["matched"][number];

export const previewAlfalahFile = (body: AlfalahFile) =>
  gatewayPost("/v1/admin/finance/reconciliation/alfalah/preview", body, { unavailableMessage: "The file couldn't be read right now." });

export const matchAlfalahFile = (body: AlfalahCheck) =>
  gatewayPost("/v1/admin/finance/reconciliation/alfalah/match", body, { unavailableMessage: "The file couldn't be checked right now." });

export const MISMATCH_LABEL: Record<string, string> = {
  payfast_line_not_found: "PayFast line not in Travelian", payfast_amount_differs: "PayFast amount differs", payfast_net_differs: "PayFast net differs",
  payment_not_in_payfast: "Card payment not in PayFast file", bank_credit_unmatched: "Bank credit not matched", payment_not_in_bank: "Payment not on statement",
  ticket_without_charge: "Ticket without supplier charge", charge_differs_from_cost: "Charge differs from cost",
  supplier_line_not_found: "Supplier line not in Travelian", supplier_statement_differs: "Supplier statement differs",
};
