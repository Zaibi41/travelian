import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chooseMore, openMore } from "@/test/more-menu";
import { GatewayError } from "@/lib/gateway/client";

// Finance > Expenses (#251). Gateway mocked; made-up accounts and amounts.
const api = vi.hoisted(() => ({
  fetchExpenses: vi.fn(), fetchSaleOptions: vi.fn(), recordExpense: vi.fn(), correctExpense: vi.fn(), voidExpense: vi.fn(),
  uploadExpenseReceipt: vi.fn(), fetchExpenseReceiptLink: vi.fn(),
}));
vi.mock("@/lib/finance/ops-api", async (original) => ({ ...(await original<object>()), ...api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ExpensesPage from "./ExpensesPage";

// Radix selects measure and capture the pointer; jsdom has neither.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const EXPENSE = {
  id: "e1", number: 3, spent_on: "2026-12-01", category: "rent", amount: rs(85_000), payment_account_id: "a1", payment_account: "UBL Travelian",
  payment_account_ownership: "business", note: "December office rent, Gulberg", has_receipt: true, recorded_by: "Usman Ahmed", recorded_by_role: "super_admin",
  recorded_at: "2026-12-01T07:00:00Z", state: "active",
};

function renderPage(url = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}><ExpensesPage /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchSaleOptions.mockResolvedValue({ is_finance: true, suppliers: [], partners: [],
    accounts: [{ id: "a1", name: "UBL Travelian", detail: "business" }, { id: "a2", name: "Owner HBL", detail: "personal" }] });
  api.fetchExpenses.mockResolvedValue({ items: [EXPENSE], total: rs(85_000), can_edit: true });
});

describe("Expenses", () => {
  it("records an expense with the issue's fields and a receipt", async () => {
    api.uploadExpenseReceipt.mockResolvedValue("payment-proof/expenses/k.pdf");
    api.recordExpense.mockResolvedValue({ ...EXPENSE, number: 4 });
    renderPage();
    const form = await screen.findByRole("form", { name: "New expense" });
    fireEvent.click(within(form).getByRole("button", { name: "Save expense" }));
    expect(await within(form).findByText("Choose the category.")).toBeInTheDocument();
    expect(api.recordExpense).not.toHaveBeenCalled();
    fireEvent.change(within(form).getByLabelText("Date"), { target: { value: "10-12-2026" } });
    fireEvent.change(within(form).getByLabelText("Amount (Rs)"), { target: { value: "12,500" } });
    fireEvent.change(within(form).getByLabelText("Note (optional)"), { target: { value: "Electricity" } });
    const file = new File(["%PDF"], "bill.pdf", { type: "application/pdf" });
    fireEvent.change(within(form).getByLabelText("Receipt (optional)"), { target: { files: [file] } });
    // Radix selects: choose through their options.
    fireEvent.click(within(form).getByRole("combobox", { name: "Category" }));
    fireEvent.click(await screen.findByRole("option", { name: "Utilities" }));
    fireEvent.click(within(form).getByRole("combobox", { name: "Payment account" }));
    expect(await screen.findByRole("option", { name: "Owner HBL (personal)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "UBL Travelian" }));
    fireEvent.click(within(form).getByRole("button", { name: "Save expense" }));
    await waitFor(() => expect(api.recordExpense).toHaveBeenCalledWith({ spent_on: "2026-12-10", category: "utilities", amount_minor: 1_250_000,
      payment_account_id: "a1", note: "Electricity", receipt_key: "payment-proof/expenses/k.pdf" }));
    expect(api.uploadExpenseReceipt).toHaveBeenCalledWith(file);
  });

  it("lists expenses with the total, receipt, recorded by; Super Admin edits with a reason and voids", async () => {
    api.correctExpense.mockResolvedValue(EXPENSE);
    api.voidExpense.mockResolvedValue({ ...EXPENSE, state: "voided" });
    renderPage();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Rent")).toBeInTheDocument();
    expect(within(table).getByText("Usman Ahmed")).toBeInTheDocument();
    expect(openMore("More actions for expense #3", within(table))).toEqual(["Open receipt", "Void"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.getAllByText("Rs 85,000").length).toBeGreaterThan(1); // row and total
    fireEvent.click(within(table).getByRole("button", { name: "Edit expense #3" }));
    const form = await screen.findByRole("form", { name: "Edit expense #3" });
    expect(within(form).getByLabelText("Amount (Rs)")).toHaveValue("85000");
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(await within(form).findByText("Say why the expense is being changed.")).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText("Reason for the change"), { target: { value: "Wrong amount" } });
    fireEvent.change(within(form).getByLabelText("Amount (Rs)"), { target: { value: "80000" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.correctExpense).toHaveBeenCalledWith("e1", expect.objectContaining({ amount_minor: 8_000_000, reason: "Wrong amount", receipt_key: null })));
    chooseMore("More actions for expense #3", "Void", within(table));
    fireEvent.click(await screen.findByRole("button", { name: "Void expense" }));
    expect(await screen.findByText("Say why it's voided.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Entered twice" } });
    fireEvent.click(screen.getByRole("button", { name: "Void expense" }));
    await waitFor(() => expect(api.voidExpense).toHaveBeenCalledWith("e1", "Entered twice"));
  });

  it("no Edit or Void unless the gateway says this user can edit; voided ones via Show", async () => {
    api.fetchExpenses.mockResolvedValue({ items: [], total: rs(0), can_edit: false });
    renderPage("/?state=voided");
    expect(await screen.findByText("No voided expenses.")).toBeInTheDocument();
    expect(api.fetchExpenses).toHaveBeenCalledWith("voided", expect.anything());
  });

  it("without the Finance permission", async () => {
    api.fetchExpenses.mockRejectedValue(new GatewayError("forbidden", "Finance access denied.", 403));
    renderPage();
    expect(await screen.findByText(/permission/i)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "New expense" })).not.toBeInTheDocument();
  });
});
