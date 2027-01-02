import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError } from "@/lib/gateway/client";

// Finance > Accounts & Ledgers, "Bank and cash book": receiving accounts. Gateway calls are mocked;
// made-up account names.
const api = vi.hoisted(() => ({ fetchReceivingAccounts: vi.fn(), addReceivingAccount: vi.fn(), deactivateReceivingAccount: vi.fn(),
  updateReceivingAccount: vi.fn() }));
vi.mock("@/lib/finance/payment-accounts", async (original) => ({ ...(await original<object>()), ...api }));
const uploads = vi.hoisted(() => ({ uploadImage: vi.fn() }));
vi.mock("@/lib/admin-uploads", async (original) => ({ ...(await original<object>()), ...uploads }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import AccountsLedgersPage from "./AccountsLedgersPage";
import { chooseMore, openMore } from "@/test/more-menu";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

const LONG = "Meezan Bank, Travelian current account for Umrah and group ticketing collections, Gulberg branch";
const ACCOUNTS = { accounts: [
  { id: "a-1", method: "bank_transfer", label: LONG, active: true },
  { id: "a-2", method: "bank_transfer", label: "HBL collections", active: false },
  { id: "a-3", method: "jazzcash", label: "JazzCash business wallet", active: true },
] };

function renderPage(url = "/admin/finance/accounts-ledgers") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]}><AccountsLedgersPage /></MemoryRouter></QueryClientProvider>);
}
const table = () => screen.getByRole("table");

beforeEach(() => {
  vi.clearAllMocks();
  uploads.uploadImage.mockReset();
  api.fetchReceivingAccounts.mockResolvedValue(ACCOUNTS);
});

describe("Accounts & Ledgers: Bank and cash book", () => {
  it("title, the one built tab, filters with counts including inactive, all accounts listed", async () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Accounts & Ledgers" })).toBeInTheDocument();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map(tab => tab.textContent)).toEqual(["Bank and cash book"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    await screen.findByRole("table");
    const filters = within(screen.getByRole("group", { name: "Method" })).getAllByRole("button");
    expect(filters.map(button => button.textContent)).toEqual(["All 3", "Bank transfer 2", "JazzCash 1", "1Link 0"]);
    expect(within(table()).getAllByRole("row")).toHaveLength(4);
    expect(within(table()).getByText(LONG)).toHaveAttribute("title", LONG);
    expect(within(table()).getByText(LONG).className).toContain("truncate");
    // Rows with two actions keep both behind one "⋯": Deactivate when active, Activate when not.
    expect(openMore(`More actions for ${LONG}`, within(table()))).toEqual(["Edit", "Deactivate"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(within(table()).getByText("Inactive")).toBeInTheDocument();
    expect(screen.getByText("3 accounts, 2 active")).toBeInTheDocument();
  });

  it("a method with no account shows the empty state; its button opens Add with that method", async () => {
    renderPage("/admin/finance/accounts-ledgers?method=1link");
    expect(await screen.findByText("No 1Link account is set up yet.")).toBeInTheDocument();
    expect(screen.getByText(/Add the account where 1Link payments arrive\. Staff can then pick it as "Received into" on the Payments tab\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add 1Link account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    expect(within(dialog).getByRole("combobox", { name: "Method" })).toHaveTextContent("1Link");
  });

  it("Add: defaults to Bank transfer under All, sends the name, and shows the gateway's error under the field", async () => {
    api.addReceivingAccount.mockRejectedValueOnce(new GatewayError("unavailable", "An active account with this name and method already exists.", 409));
    api.addReceivingAccount.mockResolvedValueOnce({ id: "a-9", method: "bank_transfer", label: "UBL", active: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    expect(within(dialog).getByRole("combobox", { name: "Method" })).toHaveTextContent("Bank transfer");
    expect(within(dialog).getByText(/don't include the full account number/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Account name"), { target: { value: "HBL collections" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save account" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent("An active account with this name and method already exists.");
    expect(within(dialog).getByLabelText("Account name")).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(within(dialog).getByLabelText("Account name"), { target: { value: "UBL" } });
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save account" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.addReceivingAccount).toHaveBeenLastCalledWith("bank_transfer", "UBL", { bank_name: null, account_title: null, account_number: null, iban: null, qr_asset_key: null });
    expect(api.fetchReceivingAccounts).toHaveBeenCalledTimes(2);   // the list reloads
  });

  it("Add under a method filter preselects that method", async () => {
    renderPage("/admin/finance/accounts-ledgers?method=jazzcash");
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    expect(within(await screen.findByRole("dialog")).getByRole("combobox", { name: "Method" })).toHaveTextContent("JazzCash");
  });

  it("Deactivate: confirm shows the account and the rules, then deactivates", async () => {
    api.deactivateReceivingAccount.mockResolvedValue({ ...ACCOUNTS.accounts[2], active: false });
    renderPage();
    await screen.findByRole("table");
    chooseMore("More actions for JazzCash business wallet", "Deactivate", within(table()));
    const dialog = await screen.findByRole("dialog", { name: "Deactivate account?" });
    expect(dialog).toHaveTextContent("JazzCash business wallet");
    expect(dialog).toHaveTextContent('Staff will no longer be able to choose it as "Received into" for new payments.');
    expect(dialog).toHaveTextContent("Payments already recorded keep this account. Accounts are never deleted.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.deactivateReceivingAccount).toHaveBeenCalledWith("a-3");
  });

  it("a role the gateway refuses sees a notice, not the card", async () => {
    api.fetchReceivingAccounts.mockRejectedValue(new GatewayError("forbidden", "Accounts & Ledgers access denied.", 403));
    renderPage();
    expect(await screen.findByText("Not available for your role")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add account" })).not.toBeInTheDocument();
  });

  it("Add with a QR image: the uploaded key is saved; a failed upload shows why and saves no broken image", async () => {
    uploads.uploadImage.mockRejectedValueOnce(new Error("Image upload failed: file too large (2 MB max)."));
    uploads.uploadImage.mockResolvedValueOnce({ assetKey: "payment-qr/ok.png", publicUrl: "https://assets.example/payment-qr/ok.png" });
    api.addReceivingAccount.mockResolvedValue({ id: "a-9", method: "bank_transfer", label: "UBL", active: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    fireEvent.change(within(dialog).getByLabelText("Account name"), { target: { value: "UBL" } });
    const picker = within(dialog).getByLabelText("QR code image");
    fireEvent.change(picker, { target: { files: [new File(["x"], "big.png", { type: "image/png" })] } });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Image upload failed: file too large (2 MB max).");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save account" }));
    await waitFor(() => expect(api.addReceivingAccount).toHaveBeenCalledTimes(1));
    expect(api.addReceivingAccount.mock.calls[0][2].qr_asset_key).toBeNull(); // nothing half-uploaded is saved
  });

  it("Add with a QR image that uploads: its key is saved and previewed", async () => {
    uploads.uploadImage.mockResolvedValueOnce({ assetKey: "payment-qr/ok.png", publicUrl: "https://assets.example/payment-qr/ok.png" });
    api.addReceivingAccount.mockResolvedValue({ id: "a-9", method: "bank_transfer", label: "UBL", active: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    fireEvent.change(within(dialog).getByLabelText("Account name"), { target: { value: "UBL" } });
    fireEvent.change(within(dialog).getByLabelText("QR code image"), { target: { files: [new File(["x"], "qr.webp", { type: "image/webp" })] } });
    expect(await within(dialog).findByAltText("QR code preview")).toHaveAttribute("src", "https://assets.example/payment-qr/ok.png");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save account" }));
    await waitFor(() => expect(api.addReceivingAccount).toHaveBeenCalled());
    expect(api.addReceivingAccount.mock.calls[0][2].qr_asset_key).toBe("payment-qr/ok.png");
  });

  it("Edit a bank account: replace the QR image, or remove it", async () => {
    api.fetchReceivingAccounts.mockResolvedValue({ accounts: [{ id: "a-1", method: "bank_transfer", label: "Meezan", active: true, bank_name: "Meezan Bank",
      account_title: "Travelian (Private) Limited", account_number: "0101-0105555555", qr_url: "https://assets.example/payment-qr/old.png" }] });
    api.updateReceivingAccount.mockResolvedValue({ id: "a-1", method: "bank_transfer", label: "Meezan", active: true });
    uploads.uploadImage.mockResolvedValueOnce({ assetKey: "payment-qr/new.png", publicUrl: "https://assets.example/payment-qr/new.png" });
    renderPage();
    await screen.findAllByRole("button", { name: "More actions for Meezan" });
    chooseMore("More actions for Meezan", "Edit");
    let dialog = await screen.findByRole("dialog", { name: "Edit Meezan" });
    expect(within(dialog).getByAltText("QR code preview")).toHaveAttribute("src", "https://assets.example/payment-qr/old.png");
    fireEvent.change(within(dialog).getByLabelText("QR code image"), { target: { files: [new File(["x"], "qr.png", { type: "image/png" })] } });
    await waitFor(() => expect(within(dialog).getByAltText("QR code preview")).toHaveAttribute("src", "https://assets.example/payment-qr/new.png"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateReceivingAccount).toHaveBeenCalledTimes(1));
    expect(api.updateReceivingAccount.mock.calls[0]).toEqual(["a-1", { bank_name: null, account_title: null, account_number: null, iban: null,
      qr_asset_key: "payment-qr/new.png", remove_qr: false }]);

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    chooseMore("More actions for Meezan", "Edit");
    dialog = await screen.findByRole("dialog", { name: "Edit Meezan" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove QR" }));
    expect(within(dialog).getByText("The QR image will be removed when you save.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateReceivingAccount).toHaveBeenCalledTimes(2));
    expect(api.updateReceivingAccount.mock.calls[1][1]).toMatchObject({ qr_asset_key: null, remove_qr: true });
  });
  it("Add a JazzCash account: title, full number and QR image are saved (no bank name or IBAN)", async () => {
    uploads.uploadImage.mockResolvedValueOnce({ assetKey: "payment-qr/jc.png", publicUrl: "https://assets.example/payment-qr/jc.png" });
    api.addReceivingAccount.mockResolvedValue({ id: "a-9", method: "jazzcash", label: "JazzCash wallet", active: true });
    renderPage("/admin/finance/accounts-ledgers?method=jazzcash");
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    expect(within(dialog).queryByLabelText("Bank name")).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("IBAN")).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Account name"), { target: { value: "JazzCash wallet" } });
    fireEvent.change(within(dialog).getByLabelText("Account title"), { target: { value: "Travelian" } });
    fireEvent.change(within(dialog).getByLabelText("Account number"), { target: { value: "03001234567" } });
    fireEvent.change(within(dialog).getByLabelText("QR code image"), { target: { files: [new File(["x"], "qr.png", { type: "image/png" })] } });
    expect(await within(dialog).findByAltText("QR code preview")).toHaveAttribute("src", "https://assets.example/payment-qr/jc.png");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save account" }));
    await waitFor(() => expect(api.addReceivingAccount).toHaveBeenCalled());
    expect(api.addReceivingAccount.mock.calls[0]).toEqual(["jazzcash", "JazzCash wallet", { bank_name: null, account_title: "Travelian",
      account_number: "03001234567", iban: null, qr_asset_key: "payment-qr/jc.png" }]);
  });

  it("Edit a JazzCash account: number and QR image (replace or remove); 1Link has no Edit", async () => {
    api.fetchReceivingAccounts.mockResolvedValue({ accounts: [
      { id: "a-2", method: "jazzcash", label: "Wallet", active: true, account_title: "Travelian", account_number: "03001234567",
        qr_url: "https://assets.example/payment-qr/old.png" },
      { id: "a-3", method: "1link", label: "One", active: true },
    ] });
    api.updateReceivingAccount.mockResolvedValue({ id: "a-2", method: "jazzcash", label: "Wallet", active: true });
    renderPage();
    await screen.findAllByRole("button", { name: "More actions for Wallet" });
    expect(screen.getAllByRole("button", { name: "Deactivate One" })[0]).toBeInTheDocument();
    chooseMore("More actions for Wallet", "Edit");
    expect(screen.queryByRole("button", { name: "More actions for One" })).not.toBeInTheDocument();   // one action: a plain button
    const dialog = await screen.findByRole("dialog", { name: "Edit Wallet" });
    expect(within(dialog).queryByLabelText("IBAN")).not.toBeInTheDocument();
    expect(within(dialog).getByAltText("QR code preview")).toHaveAttribute("src", "https://assets.example/payment-qr/old.png");
    fireEvent.change(within(dialog).getByLabelText("Account number"), { target: { value: "03111111111" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove QR" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateReceivingAccount).toHaveBeenCalledTimes(1));
    expect(api.updateReceivingAccount.mock.calls[0][1]).toMatchObject({ account_number: "03111111111", qr_asset_key: null, remove_qr: true });
  });

  it("#76: Add a bank account with a logo: uploaded as a bank logo and saved with the account", async () => {
    uploads.uploadImage.mockResolvedValueOnce({ assetKey: "bank-logo/hbl.png", publicUrl: "https://assets.example/bank-logo/hbl.png" });
    api.addReceivingAccount.mockResolvedValue({ id: "a-9", method: "bank_transfer", label: "HBL", active: true });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add account" });
    fireEvent.change(within(dialog).getByLabelText("Account name"), { target: { value: "HBL" } });
    expect(within(dialog).getByText(/without one, the bank's initials are shown/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Bank logo"), { target: { files: [new File(["x"], "hbl.png", { type: "image/png" })] } });
    expect(await within(dialog).findByAltText("Bank logo preview")).toHaveAttribute("src", "https://assets.example/bank-logo/hbl.png");
    expect(uploads.uploadImage).toHaveBeenCalledWith("bank_logo", expect.any(File));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save account" }));
    await waitFor(() => expect(api.addReceivingAccount).toHaveBeenCalled());
    expect(api.addReceivingAccount.mock.calls[0][2]).toMatchObject({ logo_asset_key: "bank-logo/hbl.png", qr_asset_key: null });
  });

  it("#76: Edit: the current logo is shown, can be replaced or removed; a failed upload saves nothing", async () => {
    api.fetchReceivingAccounts.mockResolvedValue({ accounts: [{ id: "a-1", method: "bank_transfer", label: "Meezan", active: true, bank_name: "Meezan Bank",
      account_title: "Travelian (Private) Limited", account_number: "0101-0105555555", logo_url: "https://assets.example/bank-logo/old.png" }] });
    api.updateReceivingAccount.mockResolvedValue({ id: "a-1", method: "bank_transfer", label: "Meezan", active: true });
    uploads.uploadImage.mockRejectedValueOnce(new Error("Image upload failed: file too large (2 MB max)."));
    uploads.uploadImage.mockResolvedValueOnce({ assetKey: "bank-logo/new.png", publicUrl: "https://assets.example/bank-logo/new.png" });
    renderPage();
    expect((await screen.findAllByAltText("Bank logo for Meezan"))[0]).toHaveAttribute("src", "https://assets.example/bank-logo/old.png");
    chooseMore("More actions for Meezan", "Edit");
    let dialog = await screen.findByRole("dialog", { name: "Edit Meezan" });
    expect(within(dialog).getByAltText("Bank logo preview")).toHaveAttribute("src", "https://assets.example/bank-logo/old.png");
    fireEvent.change(within(dialog).getByLabelText("Bank logo"), { target: { files: [new File(["x"], "big.png", { type: "image/png" })] } });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("file too large");
    fireEvent.change(within(dialog).getByLabelText("Bank logo"), { target: { files: [new File(["x"], "new.png", { type: "image/png" })] } });
    await waitFor(() => expect(within(dialog).getByAltText("Bank logo preview")).toHaveAttribute("src", "https://assets.example/bank-logo/new.png"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateReceivingAccount).toHaveBeenCalledTimes(1));
    expect(api.updateReceivingAccount.mock.calls[0][1]).toMatchObject({ logo_asset_key: "bank-logo/new.png" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    chooseMore("More actions for Meezan", "Edit");
    dialog = await screen.findByRole("dialog", { name: "Edit Meezan" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove logo" }));
    expect(within(dialog).getByText(/The bank logo will be removed when you save/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateReceivingAccount).toHaveBeenCalledTimes(2));
    expect(api.updateReceivingAccount.mock.calls[1][1]).toMatchObject({ remove_logo: true });
    expect(api.updateReceivingAccount.mock.calls[1][1].logo_asset_key).toBeUndefined();
  });
});
