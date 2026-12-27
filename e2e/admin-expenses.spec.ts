import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { chooseMore } from "./support/more-menu";

// Finance > Expenses (#251): form, list, edit and void at every width. Local-only session and made-up gateway answers.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const LONG_ACCOUNT = "Meezan Bank Travelian (Private) Limited current account, Gulberg III branch Lahore";
const LONG_NOTE = "Annual subscription for the accounting software, all branches, invoice INV-2026-12-0042 paid in full by bank transfer";
const EXPENSES = { can_edit: true, total: rs(1_097_500), items: [
  { id: "e1", number: 3, spent_on: "2026-12-10", category: "software", amount: rs(12_500), payment_account_id: "a2", payment_account: LONG_ACCOUNT,
    payment_account_ownership: "business", note: LONG_NOTE, has_receipt: true, recorded_by: "Muhammad Usman Ahmed Khan Niazi", recorded_by_role: "super_admin",
    recorded_at: "2026-12-10T07:00:00Z", state: "active" },
  { id: "e2", number: 2, spent_on: "2026-12-01", category: "salaries", amount: rs(1_000_000), payment_account_id: "a1", payment_account: "UBL Travelian",
    payment_account_ownership: "business", note: null, has_receipt: false, recorded_by: "Finance", recorded_by_role: "staff", recorded_at: "2026-12-01T07:00:00Z", state: "active" },
  { id: "e3", number: 1, spent_on: "2026-12-01", category: "legal", amount: rs(85_000), payment_account_id: "a3", payment_account: "Owner HBL",
    payment_account_ownership: "personal", note: "Company registration renewal", has_receipt: false, recorded_by: null, recorded_by_role: "super_admin", recorded_at: "2026-12-01T06:00:00Z", state: "active" },
] };
const OPTIONS = { is_finance: true, suppliers: [], partners: [],
  accounts: [{ id: "a1", name: "UBL Travelian", detail: "business" }, { id: "a2", name: LONG_ACCOUNT, detail: "business" }, { id: "a3", name: "Owner HBL", detail: "personal" }] };

async function open(page: Page, width: number, expenses: unknown = EXPENSES) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      const body = ({ "/v1/admin/finance/expenses": expenses, "/v1/admin/finance/ticket-sales/options": OPTIONS } as Record<string, unknown>)[url.pathname];
      return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/finance/expenses");
  await expect(page.getByRole("heading", { level: 1, name: "Expenses" })).toBeVisible();
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (width: number, name: string) => process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/expenses-${width}-${name}.png`, animations: "disabled" as const, fullPage: true } : {};

for (const width of [1440, 1024, 768, 390]) {
  test(`Expenses fit at ${width}px`, async ({ page }) => {
    await open(page, width);
    await expect(page.getByRole("cell", { name: "Software / subscriptions" })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.screenshot(shot(width, "list"));

    const form = page.getByRole("form", { name: "New expense" });
    await form.getByRole("combobox", { name: "Payment account" }).click();
    await expect(page.getByRole("option", { name: "Owner HBL (personal)" })).toBeInViewport();
    await page.getByRole("option", { name: LONG_ACCOUNT }).click();
    await expect(form.getByRole("combobox", { name: "Payment account" })).toContainText("Meezan");
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Edit expense #3" }).click();
    const edit = page.getByRole("form", { name: "Edit expense #3" });
    await expect(edit.getByLabel("Reason for the change")).toBeVisible();
    await page.screenshot(shot(width, "edit"));
    await edit.getByRole("button", { name: "Cancel edit" }).click();

    await chooseMore(page, "More actions for expense #2", "Void");
    await expect(page.getByRole("button", { name: "Void expense", exact: true })).toBeInViewport();
    await page.screenshot({ ...shot(width, "void"), fullPage: false });
    await page.keyboard.press("Escape");
  });
}

test("an empty list says so, not a zero table", async ({ page }) => {
  await open(page, 1440, { items: [], total: rs(0), can_edit: true });
  await expect(page.getByText("No expenses recorded yet.")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});
