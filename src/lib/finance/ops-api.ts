// Finance operations (Overview, Supplier Balances, Ticket Sale Entry, Supplier Refunds, Customer Dues, account split,
// and the booking-detail Supplier payment / payment difference / sold-through actions): travelian-api-gateway
// /v1/admin/finance/* and /v1/admin/bookings/{reference}/*. The gateway checks permissions, works out every figure
// (profit, balances, what an entry will do) and enforces the negative-balance block (D52). This file fetches and sends.
import {
  gatewayDelete, gatewayGet, gatewayPatch, gatewayPost, gatewayPut, type GatewayOptions, type GetQuery, type GetResponse, type PatchBody, type PostBody,
} from "@/lib/gateway/client";

export type FinanceOverview = GetResponse<"/v1/admin/finance/overview">;
export type OverviewQuery = NonNullable<GetQuery<"/v1/admin/finance/overview">>;
export type SupplierRow = GetResponse<"/v1/admin/finance/suppliers">["suppliers"][number];
export type SupplierLedger = GetResponse<"/v1/admin/finance/suppliers/{supplier_id}/ledger">;
export type LedgerItem = SupplierLedger["items"][number];
export type SaleRequest = PostBody<"/v1/admin/finance/ticket-sales">;
export type SalePreview = Awaited<ReturnType<typeof previewTicketSale>>;
export type TicketSale = GetResponse<"/v1/admin/finance/ticket-sales">["items"][number];
export type SaleOptions = GetResponse<"/v1/admin/finance/ticket-sales/options">;
export type SupplierRefundList = GetResponse<"/v1/admin/finance/supplier-refunds">;
export type SupplierRefund = SupplierRefundList["items"][number];
export type CustomerDues = GetResponse<"/v1/admin/finance/customer-dues">;
export type PendingTickets = GetResponse<"/v1/admin/finance/pending-tickets">;
export type FinanceAccounts = GetResponse<"/v1/admin/finance/accounts">;
export type FinanceAccount = FinanceAccounts["business"][number];
export type CashReceipt = NonNullable<FinanceAccounts["cash_receipts"]>[number];

const supplier = (supplierId: string, options?: GatewayOptions): GatewayOptions => ({ ...options, pathParams: { supplier_id: supplierId } });
const booking = (reference: string, message: string): GatewayOptions => ({ pathParams: { reference }, unavailableMessage: message });

export const fetchFinanceOverview = (query: OverviewQuery, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/overview", query, { ...options, unavailableMessage: "The Finance overview couldn't be loaded. Try again in a moment." });

// ------------------------------------------------------------------ Supplier Balances
export const fetchSuppliers = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/suppliers", undefined, { ...options, unavailableMessage: "Supplier balances couldn't be loaded. Try again in a moment." });

export const fetchSupplierLedger = (supplierId: string, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/suppliers/{supplier_id}/ledger", undefined, supplier(supplierId, { ...options, unavailableMessage: "The ledger couldn't be loaded." }));

export const addSupplier = (body: PostBody<"/v1/admin/finance/suppliers">) =>
  gatewayPost("/v1/admin/finance/suppliers", body, { unavailableMessage: "The supplier couldn't be added right now. Nothing was saved." });

export const setSupplierThreshold = (supplierId: string, lowThresholdMinor: number | null) =>
  gatewayPatch("/v1/admin/finance/suppliers/{supplier_id}", { low_threshold_minor: lowThresholdMinor, fields: ["low_threshold_minor"] },
    supplier(supplierId, { unavailableMessage: "The threshold couldn't be saved right now. Nothing was changed." }));

/** Name, type, settlement tag and low-balance threshold. The gateway refuses a name or type change on a supplier connected by API. */
export const updateSupplier = (supplierId: string, body: PatchBody<"/v1/admin/finance/suppliers/{supplier_id}">) =>
  gatewayPatch("/v1/admin/finance/suppliers/{supplier_id}", body, supplier(supplierId, { unavailableMessage: "The supplier couldn't be saved right now. Nothing was changed." }));

/** Off Supplier Balances and Purchased from; its history keeps its name. Adding the same name again brings it back. */
export const deleteSupplier = (supplierId: string) =>
  gatewayDelete("/v1/admin/finance/suppliers/{supplier_id}", supplier(supplierId, { unavailableMessage: "The supplier couldn't be deleted right now. Nothing was changed." }));

export const setSupplierOpening = (supplierId: string, body: PostBody<"/v1/admin/finance/suppliers/{supplier_id}/opening">) =>
  gatewayPost("/v1/admin/finance/suppliers/{supplier_id}/opening", body,
    supplier(supplierId, { unavailableMessage: "The opening balance couldn't be saved right now. Nothing was saved." }));

export const addSupplierTopUp = (supplierId: string, body: PostBody<"/v1/admin/finance/suppliers/{supplier_id}/top-ups">) =>
  gatewayPost("/v1/admin/finance/suppliers/{supplier_id}/top-ups", body,
    supplier(supplierId, { unavailableMessage: "The top-up couldn't be saved right now. Nothing was saved." }));

// ------------------------------------------------------------------ Ticket Sale Entry
export const fetchSaleOptions = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/ticket-sales/options", undefined, { ...options, unavailableMessage: "The form's lists couldn't be loaded." });

export const previewTicketSale = (body: SaleRequest, options?: GatewayOptions) =>
  gatewayPost("/v1/admin/finance/ticket-sales/preview", body, { ...options, unavailableMessage: "What this entry will do couldn't be worked out right now." });

export const saveTicketSale = (body: SaleRequest) =>
  gatewayPost("/v1/admin/finance/ticket-sales", body, { unavailableMessage: "The sale couldn't be saved right now. Nothing was saved." });

type SalesQuery = NonNullable<GetQuery<"/v1/admin/finance/ticket-sales">>;
/** supplier: a supplier id, or NO_PLATFORM for entries with none (Travelian — Direct). issued: only entries issued on
 *  those days (YYYY-MM-DD, Pakistan time; #317). */
export const fetchTicketSales = (state?: SalesQuery["state"], supplier?: string, issued: { from?: string; to?: string } = {}, options?: GatewayOptions) => {
  const query: SalesQuery = { ...(state ? { state } : {}), ...(supplier ? { supplier } : {}), ...(issued.from ? { issued_from: issued.from } : {}),
    ...(issued.to ? { issued_to: issued.to } : {}) };
  return gatewayGet("/v1/admin/finance/ticket-sales", Object.keys(query).length ? query : undefined, { ...options, unavailableMessage: "Ticket sales couldn't be loaded." });
};

/** "Purchased from" with no supplier: nothing is deducted (the old "None"; stored the same way, so older entries show it too). */
export const NO_PLATFORM = "none";
export const NO_PLATFORM_LABEL = "Travelian — Direct (no platform)";

export type TicketSaleDetail = GetResponse<"/v1/admin/finance/ticket-sales/entry/{number}">;
export const fetchTicketSale = (number: number, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/ticket-sales/entry/{number}", undefined, { ...options, pathParams: { number: String(number) }, unavailableMessage: "The entry couldn't be loaded." });

export const confirmTicketSale = (saleId: string) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/confirm", undefined as never,
    { pathParams: { sale_id: saleId }, unavailableMessage: "The sale couldn't be confirmed right now. Nothing was changed." });

export const rejectTicketSale = (saleId: string, reason: string) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/reject", { reason },
    { pathParams: { sale_id: saleId }, unavailableMessage: "The sale couldn't be rejected right now. Nothing was changed." });

// Editing (correcting) and voiding a saved entry: Super Admin only. The gateway refuses anyone else; `can_edit` on the
// list only says whether to show the buttons.
export const previewTicketSaleCorrection = (saleId: string, body: SaleRequest, options?: GatewayOptions) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/correct/preview", body,
    { ...options, pathParams: { sale_id: saleId }, unavailableMessage: "What this edit will do couldn't be worked out right now." });

export const correctTicketSale = (saleId: string, body: PostBody<"/v1/admin/finance/ticket-sales/{sale_id}/correct">) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/correct", body,
    { pathParams: { sale_id: saleId }, unavailableMessage: "The changes couldn't be saved right now. Nothing was changed." });

export const voidTicketSale = (saleId: string, reason: string) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/void", { reason },
    { pathParams: { sale_id: saleId }, unavailableMessage: "The entry couldn't be voided right now. Nothing was changed." });

// Group tickets: final PNR, ticket numbers and the ticket PDF; then Send to passenger on WhatsApp (opens WhatsApp with
// the gateway's message; staff press send). Finance: any entry; other staff: their own (the gateway decides).
export const recordFinalPnr = (saleId: string, body: PostBody<"/v1/admin/finance/ticket-sales/{sale_id}/final-pnr">) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/final-pnr", body,
    { pathParams: { sale_id: saleId }, unavailableMessage: "The final PNR couldn't be saved right now. Nothing was changed." });

const PDF_MAX_BYTES = 10 * 1024 * 1024;

/** Uploads the ticket PDF straight to private storage (a one-time signed POST from the gateway); returns its key. */
export async function uploadTicketPdf(file: File): Promise<string> {
  if (file.type !== "application/pdf") throw new Error("Choose a PDF file.");
  if (file.size > PDF_MAX_BYTES) throw new Error("The ticket PDF must be 10 MB or smaller.");
  const signed = await gatewayPost("/v1/admin/finance/ticket-sales/ticket-pdf/upload", undefined as never,
    { unavailableMessage: "Ticket PDF upload isn't available right now." });
  const form = new FormData();
  Object.entries(signed.fields).forEach(([key, value]) => form.append(key, value));
  form.append("file", file);
  let response: Response;
  try {
    response = await fetch(signed.url, { method: "POST", body: form });
  } catch {
    throw new Error("The ticket PDF couldn't be uploaded: the storage server couldn't be reached. Check the connection and try again.");
  }
  if (!response.ok) throw new Error("The ticket PDF couldn't be uploaded. Try again; if it keeps failing, save without it.");
  return signed.ticket_pdf_key;
}

export const fetchTicketPdfLink = (saleId: string) =>
  gatewayGet("/v1/admin/finance/ticket-sales/{sale_id}/ticket-pdf", undefined,
    { pathParams: { sale_id: saleId }, unavailableMessage: "The ticket PDF can't be opened right now." });

export const fetchTicketWhatsApp = (saleId: string) =>
  gatewayGet("/v1/admin/finance/ticket-sales/{sale_id}/whatsapp", undefined,
    { pathParams: { sale_id: saleId }, unavailableMessage: "The WhatsApp message couldn't be prepared right now." });

export const addTicketSaleCharge = (saleId: string, body: PostBody<"/v1/admin/finance/ticket-sales/{sale_id}/charges">) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/charges", body,
    { pathParams: { sale_id: saleId }, unavailableMessage: "The charge couldn't be saved right now. Nothing was saved." });

// ------------------------------------------------------------------ Expenses (#251)
export type Expense = GetResponse<"/v1/admin/finance/expenses">["items"][number];
export type ExpenseRequest = PostBody<"/v1/admin/finance/expenses">;
export type ExpenseCategory = Expense["category"];
export const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: "salaries", label: "Salaries" }, { value: "rent", label: "Rent" }, { value: "utilities", label: "Utilities" },
  { value: "software", label: "Software / subscriptions" }, { value: "marketing", label: "Marketing" },
  { value: "legal", label: "Legal / professional" }, { value: "other", label: "Other" },
];

export const fetchExpenses = (state: "active" | "voided", options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/expenses", { state }, { ...options, unavailableMessage: "Expenses couldn't be loaded." });

export const recordExpense = (body: ExpenseRequest) =>
  gatewayPost("/v1/admin/finance/expenses", body, { unavailableMessage: "The expense couldn't be saved right now. Nothing was saved." });

export const correctExpense = (expenseId: string, body: ExpenseRequest & { reason: string }) =>
  gatewayPut("/v1/admin/finance/expenses/{expense_id}", body,
    { pathParams: { expense_id: expenseId }, unavailableMessage: "The changes couldn't be saved right now. Nothing was changed." });

export const voidExpense = (expenseId: string, reason: string) =>
  gatewayPost("/v1/admin/finance/expenses/{expense_id}/void", { reason },
    { pathParams: { expense_id: expenseId }, unavailableMessage: "The expense couldn't be voided right now. Nothing was changed." });

export const fetchExpenseReceiptLink = (expenseId: string) =>
  gatewayGet("/v1/admin/finance/expenses/{expense_id}/receipt", undefined,
    { pathParams: { expense_id: expenseId }, unavailableMessage: "The receipt can't be opened right now." });

const RECEIPT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;

/** Uploads a receipt (PDF or image) straight to private storage (a one-time signed POST from the gateway); returns its key. */
export async function uploadExpenseReceipt(file: File): Promise<string> {
  const type = RECEIPT_TYPES.find(t => t === file.type);
  if (!type) throw new Error("Choose a PDF, JPG, PNG or WebP file.");
  if (file.size > RECEIPT_MAX_BYTES) throw new Error("The receipt must be 10 MB or smaller.");
  const signed = await gatewayPost("/v1/admin/finance/expenses/receipt/upload", { content_type: type },
    { unavailableMessage: "Receipt upload isn't available right now." });
  const form = new FormData();
  Object.entries(signed.fields).forEach(([key, value]) => form.append(key, value));
  form.append("file", file);
  let response: Response;
  try {
    response = await fetch(signed.url, { method: "POST", body: form });
  } catch {
    throw new Error("The receipt couldn't be uploaded: the storage server couldn't be reached. Check the connection and try again.");
  }
  if (!response.ok) throw new Error("The receipt couldn't be uploaded. Try again; if it keeps failing, save without it.");
  return signed.receipt_key;
}

// Unpaid to supplier ("Not paid yet"), until Finance marks it paid by bank transfer.
export type SupplierPayables = GetResponse<"/v1/admin/finance/supplier-payables">;

export const fetchSupplierPayables = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/supplier-payables", undefined, { ...options, unavailableMessage: "Unpaid supplier costs couldn't be loaded." });

export const markSupplierPaid = (saleId: string, body: PostBody<"/v1/admin/finance/ticket-sales/{sale_id}/supplier-paid">) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/supplier-paid", body,
    { pathParams: { sale_id: saleId }, unavailableMessage: "It couldn't be marked paid right now. Nothing was changed." });

export const recordFeePayment = (saleId: string, body: PostBody<"/v1/admin/finance/ticket-sales/{sale_id}/fee-payments">) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/fee-payments", body,
    { pathParams: { sale_id: saleId }, unavailableMessage: "The payment couldn't be saved right now. Nothing was saved." });

export const markChargesPaid = (saleId: string, body: PostBody<"/v1/admin/finance/ticket-sales/{sale_id}/charges/supplier-paid">) =>
  gatewayPost("/v1/admin/finance/ticket-sales/{sale_id}/charges/supplier-paid", body,
    { pathParams: { sale_id: saleId }, unavailableMessage: "It couldn't be marked paid right now. Nothing was changed." });

export type SourceType = NonNullable<TicketSale["supplier_type"]>;
export const SOURCE_TYPE_LABEL: Record<SourceType, string> = {
  own_airline_id: "Own Airline ID", b2b_partner: "B2B Partner", group_supplier: "Group Supplier",
};
export const SUPPLIER_PAYMENT_LABEL: Record<NonNullable<TicketSale["supplier_payment"]>, string> = {
  balance: "Supplier wallet", bank_transfer: "Bank transfer", unpaid: "Not paid yet",
};
export const TICKET_STATUS_LABEL: Record<TicketSale["ticket_status"], string> = {
  issued: "Issued", on_hold: "On hold", awaiting_final_pnr: "Awaiting final PNR",
};

// ------------------------------------------------------------------ Supplier Refunds, Customer Dues, accounts
export const fetchSupplierRefunds = (query: NonNullable<GetQuery<"/v1/admin/finance/supplier-refunds">>, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/supplier-refunds", query, { ...options, unavailableMessage: "Supplier refunds couldn't be loaded." });

export const openSupplierRefund = (body: PostBody<"/v1/admin/finance/supplier-refunds">) =>
  gatewayPost("/v1/admin/finance/supplier-refunds", body, { unavailableMessage: "The refund couldn't be saved right now. Nothing was saved." });

export const moveSupplierRefund = (refundId: string, body: PostBody<"/v1/admin/finance/supplier-refunds/{refund_id}/status">) =>
  gatewayPost("/v1/admin/finance/supplier-refunds/{refund_id}/status", body,
    { pathParams: { refund_id: refundId }, unavailableMessage: "The status couldn't be changed right now. Nothing was changed." });

export const applySupplierRefund = (refundId: string, body: PostBody<"/v1/admin/finance/supplier-refunds/{refund_id}/apply">) =>
  gatewayPost("/v1/admin/finance/supplier-refunds/{refund_id}/apply", body,
    { pathParams: { refund_id: refundId }, unavailableMessage: "The credit couldn't be applied right now. Nothing was changed." });

export const fetchCustomerDues = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/customer-dues", undefined, { ...options, unavailableMessage: "Customer dues couldn't be loaded." });

export const fetchPendingTickets = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/pending-tickets", undefined, { ...options, unavailableMessage: "Pending tickets couldn't be loaded." });

export const fetchFinanceAccounts = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/accounts", undefined, { ...options, unavailableMessage: "Account balances couldn't be loaded." });

export const updateFinanceAccount = (accountId: string, body: { ownership?: "business" | "personal" | null; opening_balance_minor?: number | null }) =>
  gatewayPatch("/v1/admin/finance/accounts/{account_id}", body,
    { pathParams: { account_id: accountId }, unavailableMessage: "The account couldn't be saved right now. Nothing was changed." });

// ------------------------------------------------------------------ Booking detail (issue #202)
export const setSupplierBillable = (reference: string, body: { billable_minor: number; supplier_id?: string | null; note?: string | null }) =>
  gatewayPut("/v1/admin/bookings/{reference}/supplier-billing", body, booking(reference, "The billable amount couldn't be saved right now. Nothing was changed."));

export const settleSupplierBilling = (reference: string, body: { method: "fresh" | "refund_credit"; refund_id?: string | null }) =>
  gatewayPost("/v1/admin/bookings/{reference}/supplier-billing/settle", body, booking(reference, "The settlement couldn't be saved right now. Nothing was changed."));

export const acceptPaymentShortfall = (reference: string, body: { reason_kind: "discount" | "goodwill" | "channel_rate"; note: string }) =>
  gatewayPost("/v1/admin/bookings/{reference}/payment-shortfall", body, booking(reference, "The difference couldn't be accepted right now. Nothing was changed."));

export const setSoldThrough = (reference: string, soldThrough: string | null) =>
  gatewayPut("/v1/admin/bookings/{reference}/sold-through", { sold_through: soldThrough }, booking(reference, "Sold through couldn't be saved right now."));

export const SHORTFALL_REASONS = [
  { value: "discount", label: "Discount given" },
  { value: "goodwill", label: "Goodwill" },
  { value: "channel_rate", label: "Reseller / channel rate" },
] as const;

export const SUPPLIER_STATUS: Record<SupplierRow["status"], { label: string; severity?: "critical" | "action" | "fine" }> = {
  ok: { label: "OK", severity: "fine" },
  low: { label: "Low", severity: "action" },
  negative: { label: "Negative", severity: "critical" },
  not_set_up: { label: "Not set up" },
};

export const REFUND_STATUS: Record<SupplierRefund["status"], string> = {
  requested: "Requested", chased: "Chased", received: "Received", written_off: "Written off",
};

export const CHANNEL_LABEL: Record<TicketSale["channel"], string> = { direct: "Direct Customer", b2b: "B2B Partner", other: "Other / Sub-agent" };

export const LEDGER_KIND: Record<LedgerItem["kind"], string> = {
  opening: "Opening balance", top_up: "Top-up", adjustment: "Adjustment", refund_credit: "Refund credit", booking_charge: "Booking",
  ticket_sale: "Ticket Sale Entry", ticket_sale_reversal: "Ticket Sale Entry reversed", balance_check: "Balance read",
};

/** "super_admin" → "Super Admin"; "system" for automatic actions. */
export const roleName = (role?: string | null) => (role ? role.replace(/_/g, " ").replace(/\b\w/g, letter => letter.toUpperCase()) : "—");

// ------------------------------------------------------------------ Agency wallets (D3: B2B agencies only)
export type AgencyWalletList = GetResponse<"/v1/admin/finance/agency-wallets">;
export type AgencyWallet = AgencyWalletList["wallets"][number];
export type AgencyWalletStatement = GetResponse<"/v1/admin/finance/agency-wallets/{agency_id}">;

const agency = (agencyId: string, options?: GatewayOptions): GatewayOptions => ({ ...options, pathParams: { agency_id: agencyId } });

export const fetchAgencyWallets = (options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/agency-wallets", undefined, { ...options, unavailableMessage: "Agency wallets couldn't be loaded. Try again in a moment." });

export const fetchAgencyWalletStatement = (agencyId: string, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/agency-wallets/{agency_id}", undefined, agency(agencyId, { ...options, unavailableMessage: "The statement couldn't be loaded." }));

export const fetchAgencyAccountLedger = (agencyId: string, options?: GatewayOptions) =>
  gatewayGet("/v1/admin/finance/agency-wallets/{agency_id}/ledger", undefined, agency(agencyId, { ...options, unavailableMessage: "The account ledger couldn't be loaded." }));

export const addAgencyWalletEntry = (agencyId: string, body: PostBody<"/v1/admin/finance/agency-wallets/{agency_id}/entries">) =>
  gatewayPost("/v1/admin/finance/agency-wallets/{agency_id}/entries", body, agency(agencyId, { unavailableMessage: "It couldn't be saved right now. Nothing was saved." }));

export const setAgencyWalletLow = (agencyId: string, lowThresholdMinor: number | null) =>
  gatewayPut("/v1/admin/finance/agency-wallets/{agency_id}/low", { low_threshold_minor: lowThresholdMinor },
    agency(agencyId, { unavailableMessage: "The low-balance level couldn't be saved right now." }));
