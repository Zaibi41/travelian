import { expect, test } from "@playwright/test";
import { BEFORE, openAdmin, overflow, rs, shot } from "./support/finance";
import { chooseMore } from "./support/more-menu";
import { expectReadableText } from "./support/type-scale";

// travelian#226: Finance > Wallets is B2B agency wallets (B2C customers have no wallet; supplier balances are on Supplier
// Balances). Made-up agencies and amounts, one with a long name; before = live site.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
if (process.env.FINANCE_BASE_URL) test.use({ baseURL: process.env.FINANCE_BASE_URL });

const wallet = (id: string, name: string, balance: number, low: boolean) => ({
  agency_id: id, agency_name: name, agency_status: "active", balance: rs(balance), deposits: rs(balance + 10_000),
  last_deposit_at: "2026-11-21T06:00:00Z", low, low_threshold: rs(100_000),
});
const WALLETS = { wallets: [
  wallet("ag-1", "Karachi Travels", 90_000, true),
  { ...wallet("ag-2", "Al Noor International Travel and Tours Private Limited (Gulberg Branch)", 453_000, false), unpaid_holds_count: 2, unpaid_holds: rs(125_000), held: rs(125_000), available: rs(328_000) },
  // travelian#497: a short wallet holds only what is there. Low is the gateway's answer on the available amount.
  { ...wallet("ag-3", "Sialkot Air Services", 40_000, true), unpaid_holds_count: 1, unpaid_holds: rs(75_000), held: rs(40_000), available: rs(0) },
], total_balance: rs(583_000), low_count: 2 };
const STATEMENT = { wallet: WALLETS.wallets[1], entries: [
  { at: "2026-11-21T05:00:00Z", kind: "deposit", amount: rs(500_000), balance_after: rs(500_000), reference: "IBFT-998877", account: "Meezan Bank" },
  { at: "2026-11-22T05:00:00Z", kind: "adjustment", amount: rs(-47_000), balance_after: rs(453_000), reason: "Ticket TRV-SF1234 charged to the agency" },
] };
// The statement drawer also shows the agency's account ledger (its own endpoint, a different shape).
const LEDGER = { agency_id: "ag-2", agency_name: WALLETS.wallets[1].agency_name, billed: rs(300_000), paid: rs(250_000), balance: rs(50_000), wallet_balance: rs(453_000), entries: [
  { at: "2026-11-21T05:00:00Z", kind: "booking", booking_reference: "TRV-SF1234", debit: rs(300_000), credit: rs(0), balance: rs(300_000), note: null },
  { at: "2026-11-22T05:00:00Z", kind: "payment", booking_reference: "TRV-SF1234", debit: rs(0), credit: rs(250_000), balance: rs(50_000), note: null },
] };
const answer = (path: string) => path === "/v1/admin/finance/agency-wallets" ? WALLETS
  : path.endsWith("/ledger") ? LEDGER
  : path.startsWith("/v1/admin/finance/agency-wallets/") ? STATEMENT : undefined;

for (const width of [1440, 768, 390]) {
  test(`wallets at ${width}px`, async ({ page }) => {
    await openAdmin(page, "/admin/wallet", width, answer);
    if (!BEFORE) await expect(page.getByText("Rs 90,000").locator("visible=true").first()).toBeVisible();
    if (!BEFORE) await expect(page.getByText("Rs 125,000").locator("visible=true").first()).toBeAttached();
    if (!BEFORE) await expect(page.getByText("Rs 328,000").locator("visible=true").first()).toBeAttached();
    if (!BEFORE) await expect(page.getByText("of Rs 75,000 due").locator("visible=true").first()).toBeAttached();
    await shot(page, `wallets-${width}`);
    if (BEFORE) return;
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `wallets at ${width}px`);
  });
}

test("wallet statement at 390px", async ({ page }) => {
  test.skip(BEFORE);
  await openAdmin(page, "/admin/wallet", 390, answer);
  await chooseMore(page, /More actions for Al Noor International/, "Statement");
  await expect(page.getByRole("dialog")).toContainText("IBFT-998877");
  await shot(page, "wallet-statement-390");
});
