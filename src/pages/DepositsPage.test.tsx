import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError } from "@/lib/gateway/client";

// Finance > Deposits (issue 381). Gateway mocked; made-up agencies and amounts.
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), role: { currentRole: "agency_owner", modules: null as null | Record<string, string> } }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: api.get, gatewayPost: api.post }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => api.role }));

import DepositsPage from "./DepositsPage";
import { PendingDepositsCard } from "@/components/admin/dashboard/PendingDepositsCard";

const MINE = { id: "d1", status: "rejected", amount_minor: 500_000, currency: "PKR", paid_on: "2026-12-01", reference: "IBFT-1", account_id: "a1",
  account_label: "Meezan current", bank_name: "Meezan Bank", account_title: "Travelian", submitted_at: "2026-12-01T10:00:00Z", rejection_reason: "No money arrived", has_receipt: true };
const ADMIN = { ...MINE, status: "pending", rejection_reason: null, agency_id: "ag-1", agency_name: "Karachi Travels", submitted_by_user_id: "u1", submitted_by_name: "Ali", receipt_type: "application/pdf", receipt_size: 10 };
const ACCOUNTS = { accounts: [{ id: "a1", method: "bank_transfer", label: "Meezan current", bank_name: "Meezan Bank", account_title: "Travelian", account_number: "0123456789" }] };

const renderWith = (node: React.ReactNode, path = "/admin/finance/deposits") => render(
  <MemoryRouter initialEntries={[path]}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
});

describe("Deposits: agency", () => {
  beforeEach(() => {
    api.role = { currentRole: "agency_owner", modules: null };
    api.get.mockImplementation(async (path: string) => path === "/v1/agency/deposit-accounts" ? ACCOUNTS
      : path === "/v1/agency/deposits/duplicate-check" ? [{ ...MINE, status: "pending", rejection_reason: null }]
      : { items: [MINE], total: 1 });
    api.post.mockImplementation(async (path: string) => path === "/v1/agency/deposits/receipt-upload"
      ? { url: "https://s3.example/post", fields: { key: "k" }, asset_key: "payment-proof/deposits/x.pdf", max_bytes: 5 } : { deposit: MINE, possible_duplicates: [] });
  });

  it("lists own deposits with the rejection reason and asks no Finance endpoint", async () => {
    renderWith(<DepositsPage />);
    expect((await screen.findAllByText("No money arrived")).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { level: 1, name: "Deposits" })).toBeInTheDocument();
    expect(api.get.mock.calls.every(([path]) => String(path).startsWith("/v1/agency/"))).toBe(true);
  });

  it("checks the fields, warns about a duplicate, then saves integer paisa", async () => {
    renderWith(<DepositsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Add deposit" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose the Travelian account");
    fireEvent.click(await within(dialog).findByRole("radio", { name: /Meezan Bank/ }));
    fireEvent.change(within(dialog).getByLabelText("Amount (Rs)"), { target: { value: "5,000" } });
    fireEvent.change(within(dialog).getByLabelText(/^Reference/), { target: { value: "IBFT-1" } });
    fireEvent.change(within(dialog).getByLabelText(/^Attachment/), { target: { files: [new File(["x"], "slip.pdf", { type: "application/pdf" })] } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("This may already be sent")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save anyway" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/v1/agency/deposits", expect.objectContaining({
      account_id: "a1", amount_minor: 500_000, reference: "IBFT-1", receipt_key: "payment-proof/deposits/x.pdf",
    }), expect.anything()));
  });
});

describe("Deposits: Finance", () => {
  beforeEach(() => {
    api.role = { currentRole: "super_admin", modules: null };
    api.get.mockImplementation(async (path: string) => path === "/v1/admin/finance/deposits" ? { items: [ADMIN], total: 1, pending_count: 1 }
      : path === "/v1/admin/finance/deposits/{deposit_id}" ? { deposit: ADMIN, possible_duplicates: [{ ...ADMIN, id: "d2", agency_name: "Lahore Tours" }] }
      : path.endsWith("receipt-link") ? { url: "https://s3.example/r.pdf?sig=1", expires_in_seconds: 300 }
      : path.endsWith("agency-wallets") ? { wallets: [] } : path.endsWith("options") ? { accounts: [] } : { pending: 1 });
    api.post.mockResolvedValue({ ...ADMIN, status: "rejected" });
  });

  it("passes the URL filters to the gateway", async () => {
    renderWith(<DepositsPage />, "/admin/finance/deposits?status=pending&q=IB&from=2026-12-01");
    await screen.findAllByText("Karachi Travels");
    expect(api.get).toHaveBeenCalledWith("/v1/admin/finance/deposits", { limit: 50, offset: 0, status: "pending", q: "IB", date_from: "2026-12-01" }, expect.anything());
  });

  it("shows duplicates and rejects only with a reason", async () => {
    renderWith(<DepositsPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: /Review deposit IBFT-1/ }))[0]);
    expect(await screen.findByText("Possible duplicate")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject deposit" }));
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "No money arrived" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject deposit" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/v1/admin/finance/deposits/{deposit_id}/reject", { reason: "No money arrived" }, expect.anything()));
  });

  it("keeps the gateway's refusal of an own deposit in the approve dialog", async () => {
    api.post.mockRejectedValue(new GatewayError("forbidden", "You can't approve or reject a deposit you submitted yourself.", 403));
    renderWith(<DepositsPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: /Review deposit IBFT-1/ }))[0]);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve deposit" }));
    expect(await screen.findByText(/deposit you submitted yourself/)).toBeInTheDocument();
  });
});

describe("Deposits: Dashboard card", () => {
  it("shows a real zero as fine", async () => {
    api.role = { currentRole: "super_admin", modules: null };
    api.get.mockResolvedValue({ pending: 0 });
    renderWith(<PendingDepositsCard />);
    expect(await screen.findByRole("link", { name: /Pending deposits: 0/ })).toBeInTheDocument();
  });

  it("is hidden without Finance, and when the gateway refuses", async () => {
    api.role = { currentRole: "agency_owner", modules: null };
    const { container, unmount } = renderWith(<PendingDepositsCard />);
    expect(container).toBeEmptyDOMElement();
    expect(api.get).not.toHaveBeenCalled();
    unmount();
    api.role = { currentRole: "admin", modules: { finance: "view" } };
    api.get.mockRejectedValue(new GatewayError("forbidden", "no", 403));
    const second = renderWith(<PendingDepositsCard />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(second.container).toBeEmptyDOMElement();
  });
});
