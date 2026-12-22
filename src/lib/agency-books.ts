// The agency's own back office (travelian#443): travelian-api-gateway /v1/agency/books/* (the agency's own rows only) and,
// read only for Super Admin, /v1/admin/agencies/{agency_id}/books/*. The gateway works out every balance, total and due.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRole } from "@/contexts/RoleContext";
import { gatewayGet, gatewayGetFile, gatewayPost, gatewayPut, type GetResponse, type PostBody, type PutBody } from "@/lib/gateway/client";

export type BooksAccess = GetResponse<"/v1/agency/books/access">;
export type BooksAccount = GetResponse<"/v1/agency/books/accounts">["items"][number];
export type BooksLedger = GetResponse<"/v1/agency/books/ledger">;
export type LedgerRow = BooksLedger["entries"][number];
export type BooksSale = GetResponse<"/v1/agency/books/sales">["items"][number];
export type BooksDue = GetResponse<"/v1/agency/books/dues">["items"][number];
export type BooksExpense = GetResponse<"/v1/agency/books/expenses">["items"][number];
export type OwnBooking = GetResponse<"/v1/agency/books/bookings">["items"][number];
export type SaleFields = PutBody<"/v1/agency/books/sales/{sale_id}">;
export type NewSale = PostBody<"/v1/agency/books/sales">;
export type ExpenseBody = PostBody<"/v1/agency/books/expenses">;
export type Range = { date_from?: string; date_to?: string };
export type Report = "ticket-sales" | "expenses" | "ledger" | "customer-dues";

export const WALLET_ACCOUNT = "travelian_wallet";
export const CATEGORY_LABEL: Record<string, string> = {
  salaries: "Salaries", rent: "Rent", utilities: "Utilities", software: "Software", marketing: "Marketing", legal: "Legal", other: "Other",
};

const KEY = "agency-books";

/** Whose books: the signed-in agency's own (undefined), or one agency's for Super Admin (read only). */
const at = (agencyId: string | undefined) => ({ pathParams: { agency_id: agencyId ?? "" } });

export const useBooksAccounts = (agencyId?: string) => useQuery({
  queryKey: [KEY, agencyId ?? "own", "accounts"],
  queryFn: ({ signal }) => agencyId ? gatewayGet("/v1/admin/agencies/{agency_id}/books/accounts", undefined, { ...at(agencyId), signal })
    : gatewayGet("/v1/agency/books/accounts", undefined, { signal }),
});

export const useBooksLedger = (query: Range & { account_id?: string }, agencyId?: string) => useQuery({
  queryKey: [KEY, agencyId ?? "own", "ledger", query],
  queryFn: ({ signal }) => agencyId ? gatewayGet("/v1/admin/agencies/{agency_id}/books/ledger", query, { ...at(agencyId), signal })
    : gatewayGet("/v1/agency/books/ledger", query, { signal }),
});

export const useBooksSales = (range: Range, agencyId?: string) => useQuery({
  queryKey: [KEY, agencyId ?? "own", "sales", range],
  queryFn: ({ signal }) => agencyId ? gatewayGet("/v1/admin/agencies/{agency_id}/books/sales", range, { ...at(agencyId), signal })
    : gatewayGet("/v1/agency/books/sales", range, { signal }),
});

export const useBooksExpenses = (range: Range, agencyId?: string) => useQuery({
  queryKey: [KEY, agencyId ?? "own", "expenses", range],
  queryFn: ({ signal }) => agencyId ? gatewayGet("/v1/admin/agencies/{agency_id}/books/expenses", range, { ...at(agencyId), signal })
    : gatewayGet("/v1/agency/books/expenses", range, { signal }),
});

export const useBooksDues = (agencyId?: string) => useQuery({
  queryKey: [KEY, agencyId ?? "own", "dues"],
  queryFn: ({ signal }) => agencyId ? gatewayGet("/v1/admin/agencies/{agency_id}/books/dues", undefined, { ...at(agencyId), signal })
    : gatewayGet("/v1/agency/books/dues", undefined, { signal }),
});

export const useBooksOptions = () => useQuery({
  queryKey: [KEY, "own", "options"], queryFn: ({ signal }) => gatewayGet("/v1/agency/books/options", undefined, { signal }),
});

export const useOwnBookings = (enabled: boolean) => useQuery({
  queryKey: [KEY, "own", "bookings"], enabled, queryFn: ({ signal }) => gatewayGet("/v1/agency/books/bookings", undefined, { signal }),
});

/** The screens this agency user may use (the sidebar hides the rest; the gateway refuses them anyway). */
export function useBooksAccess() {
  const { currentRole } = useRole();
  return useQuery({
    queryKey: [KEY, "own", "access", currentRole], enabled: currentRole === "agency_owner" || currentRole === "agency_staff",
    queryFn: ({ signal }) => gatewayGet("/v1/agency/books/access", undefined, { signal }),
  });
}

export const useStaffAccess = () => useQuery({
  queryKey: [KEY, "own", "staff-access"], queryFn: ({ signal }) => gatewayGet("/v1/agency/books/staff-access", undefined, { signal }),
});

/** Every saved change can move several figures, so all of the books are read again. */
export function useRefreshBooks() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: [KEY] });
}

const NOTHING = { unavailableMessage: "That couldn't be saved right now. Nothing was changed." };

export const addAccount = (body: PostBody<"/v1/agency/books/accounts">) => gatewayPost("/v1/agency/books/accounts", body, NOTHING);
export const updateAccount = (id: string, body: PutBody<"/v1/agency/books/accounts/{account_id}">) =>
  gatewayPut("/v1/agency/books/accounts/{account_id}", body, { ...NOTHING, pathParams: { account_id: id } });
export const addMoney = (body: PostBody<"/v1/agency/books/entries">) => gatewayPost("/v1/agency/books/entries", body, NOTHING);
export const voidEntry = (id: string, reason: string) =>
  gatewayPost("/v1/agency/books/entries/{entry_id}/void", { reason }, { ...NOTHING, pathParams: { entry_id: id } });
export const addSale = (body: NewSale) => gatewayPost("/v1/agency/books/sales", body, NOTHING);
export const updateSale = (id: string, body: SaleFields) => gatewayPut("/v1/agency/books/sales/{sale_id}", body, { ...NOTHING, pathParams: { sale_id: id } });
export const voidSale = (id: string, reason: string) =>
  gatewayPost("/v1/agency/books/sales/{sale_id}/void", { reason }, { ...NOTHING, pathParams: { sale_id: id } });
export const receivePayment = (id: string, body: PostBody<"/v1/agency/books/sales/{sale_id}/payments">) =>
  gatewayPost("/v1/agency/books/sales/{sale_id}/payments", body, { ...NOTHING, pathParams: { sale_id: id } });
export const saveExpense = (id: string | null, body: ExpenseBody) => id
  ? gatewayPut("/v1/agency/books/expenses/{expense_id}", body, { ...NOTHING, pathParams: { expense_id: id } })
  : gatewayPost("/v1/agency/books/expenses", body, NOTHING);
export const receiptLink = (id: string) =>
  gatewayGet("/v1/agency/books/expenses/{expense_id}/receipt", undefined, { pathParams: { expense_id: id } });
export const setStaffAccess = (userId: string, body: BooksAccess) =>
  gatewayPut("/v1/agency/books/staff-access/{user_id}", body, { ...NOTHING, pathParams: { user_id: userId } });

export async function uploadReceipt(file: File) {
  const signed = await gatewayPost("/v1/agency/books/receipt-upload", { content_type: file.type }, NOTHING);
  if (file.size > signed.max_bytes) throw new Error("The receipt is larger than 10 MB.");
  const form = new FormData();
  Object.entries(signed.fields).forEach(([name, value]) => form.append(name, value));
  form.append("file", file);
  const uploaded = await fetch(signed.url, { method: "POST", body: form });
  if (!uploaded.ok) throw new Error("The receipt couldn't be uploaded. Try again.");
  return signed.asset_key;
}

export async function downloadReport(report: Report, type: "xlsx" | "pdf", query: Range & { account_id?: string }) {
  const media = type === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const blob = await gatewayGetFile("/v1/agency/books/export/{report}.{file_type}", media, { pathParams: { report, file_type: type } }, query);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report}.${type}`;
  link.click();
  URL.revokeObjectURL(url);
}
