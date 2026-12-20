import { expect, test } from "@playwright/test";
import { openAdmin, overflow, rs, shot } from "./support/finance";
import { expectReadableText } from "./support/type-scale";

// travelian#381: Finance > Deposits, agency and Finance sides, at 390 / 768 / 1024 / 1440. Made-up agencies, accounts and
// amounts, with long names. Gateway answers come from this file.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const paisa = (rupees: number) => rs(rupees).amount_minor;
const LONG = "Al Noor International Travel and Tours Private Limited (Gulberg Branch)";
const account = { id: "a1", method: "bank_transfer", label: "Travelian current account for agency deposits (Gulberg)",
  bank_name: "Example National Bank of Pakistan Limited", account_title: "Example Travel Company Private Limited", account_number: "00001111222233334444", iban: "PK00EXMP0000001111222233" };
const base = { amount_minor: paisa(1_250_000), currency: "PKR", paid_on: "2026-12-18", reference: "IBFT-99887766554433221100-GULBERG", account_id: "a1",
  account_label: account.label, bank_name: account.bank_name, account_title: account.account_title, submitted_at: "2026-12-18T09:00:00Z", has_receipt: true };
const mine = [{ ...base, id: "d1", status: "pending" }, { ...base, id: "d2", status: "approved", amount_minor: paisa(50_000) },
  { ...base, id: "d3", status: "rejected", rejection_reason: "No money arrived in the account. Check the transaction ID with your bank and send it again." }];
const queue = mine.map(d => ({ ...d, agency_id: "ag-1", agency_name: LONG, submitted_by_user_id: "u1", submitted_by_name: "Muhammad Abdul Rehman Siddiqui",
  receipt_type: "image/png", receipt_size: 1000 }));
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const answer = (path: string) =>
  path === "/v1/agency/deposits" ? { items: mine, total: 3 }
  : path === "/v1/agency/deposit-accounts" ? { accounts: [account] }
  : path === "/v1/admin/finance/deposits" ? { items: queue, total: 3, pending_count: 1 }
  : path === "/v1/admin/finance/deposits/pending-count" ? { pending: 1 }
  : path.endsWith("/receipt-link") ? { url: PIXEL, expires_in_seconds: 300 }
  : path.startsWith("/v1/admin/finance/deposits/") ? { deposit: queue[0], possible_duplicates: [{ ...queue[1], id: "d9" }] }
  : path === "/v1/admin/finance/agency-wallets" ? { wallets: [], total_balance: rs(0), low_count: 0 }
  : path.endsWith("/ticket-sales/options") ? { accounts: [{ id: "a1", name: account.label }] }
  : undefined;

for (const width of [1440, 1024, 768, 390]) {
  test(`agency deposits at ${width}px`, async ({ page }) => {
    await openAdmin(page, "/admin/finance/deposits", width, answer, "agency_owner");
    await expect(page.getByText("Pending").locator("visible=true").first()).toBeVisible();
    await shot(page, `deposits-agency-${width}`);
    expect(await page.evaluate(() => Array.from(document.querySelectorAll("table")).filter(t => t.offsetParent)
      .map(t => t.parentElement!.scrollWidth - t.parentElement!.clientWidth).filter(extra => extra > 0))).toEqual([]);
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `agency deposits at ${width}px`);
    await page.getByRole("button", { name: "Add deposit" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio")).toBeVisible();
    await shot(page, `deposits-add-${width}`);
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    await expect(dialog.getByRole("button", { name: "Save" })).toBeVisible();
  });

  test(`deposit queue at ${width}px`, async ({ page }) => {
    await openAdmin(page, "/admin/finance/deposits", width, answer);
    await expect(page.getByText(LONG).locator("visible=true").first()).toBeVisible();
    await shot(page, `deposits-queue-${width}`);
    expect(await overflow(page)).toBe(0);
    // The action is reachable without scrolling the table sideways.
    if (width >= 1280) await expect(page.getByRole("button", { name: /^Review deposit/ }).locator("visible=true").first()).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => Array.from(document.querySelectorAll("table")).filter(t => t.offsetParent)
      .map(t => t.parentElement!.scrollWidth - t.parentElement!.clientWidth).filter(extra => extra > 0))).toEqual([]);
    await expectReadableText(page, `deposit queue at ${width}px`);
    await page.getByRole("button", { name: /^Review deposit/ }).locator("visible=true").first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByText("Possible duplicate")).toBeVisible();
    await shot(page, `deposits-review-${width}`);
    await expect(drawer.getByRole("button", { name: "Approve" })).toBeInViewport();
    expect(await drawer.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  });
}
