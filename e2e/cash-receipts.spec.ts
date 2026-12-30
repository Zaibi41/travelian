import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Cash for the amount received (issue 546): Travelian's Ticket Sale Entry, entry details and Accounts & Ledgers; an
// agency's sale and payment dialogs. Every call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const LONG = "Muhammad Abdul Rehman Siddiqui-Chaudhry of Long Name Travel & Tours International";
const NOTE = "Cash handed over at the Gulberg counter by Muhammad Abdullah Rehmanullah, the agent's office boy";
const OPTIONS = { is_finance: true, suppliers: [], partners: [], accounts: [{ id: "a1", name: "UBL Travelian", detail: "business" }], cash_account: { id: "c1", name: "Cash" } };
const ENTRY = { id: "s21", number: 21, state: "confirmed", ticket_status: "issued", channel: "direct", customer_name: LONG,
  passengers: [{ name: LONG, sale: rs(65_000) }], pnr: "EOTU4F", route: "LHE-JED", submitted_at: "2026-12-27T05:00:00Z", sale: rs(65_000), received: rs(20_000),
  due: rs(45_000), payment_account: "Cash", cash_note: NOTE, history: [], can_void: true };
const account = (over: object) => ({ id: "a1", label: "UBL Travelian", method: "bank_transfer", ownership: "business", active: true, opening_balance: rs(0),
  sales_received: rs(100_000), top_ups_paid: rs(0), supplier_payments: rs(0), expenses: rs(0), agency_deposits: rs(0), current_balance: rs(100_000), ...over });
const BALANCES = { business: [account({})], personal: [], business_total: rs(100_000), personal_total: rs(0),
  cash: [account({ id: "c1", label: "Cash", method: "cash", sales_received: rs(20_000), current_balance: rs(20_000) })], cash_total: rs(20_000),
  cash_receipts: [{ number: 21, at: "2026-12-27T05:00:00Z", customer: LONG, amount: rs(20_000), note: NOTE }] };
const sale = { id: "s".repeat(36), number: 1, sold_on: "2026-12-20", passenger_name: LONG, customer_person_id: null, customer_name: null, customer_phone: null,
  passengers: 1, route: "Lahore - Dubai", airline: "PIA", pnr: "ABC123", ticket_number: null, travel_date: null, supplier_name: null, sale_minor: 12_500_000,
  cost_minor: null, note: null, booking_reference: null, received_minor: 5_000_000, due_minor: 7_500_000, profit_minor: null,
  cash_receipts: [{ entry_date: "2026-12-20", amount_minor: 5_000_000, account_name: "Cash", note: NOTE }] };
const AGENCY: Record<string, unknown> = {
  "/v1/agency/books/access": { ticket_sales: true, expenses: true, accounts: true, customer_dues: true },
  "/v1/agency/books/sales": { items: [sale], sale_minor: sale.sale_minor, received_minor: sale.received_minor, due_minor: sale.due_minor },
  "/v1/agency/books/options": { accounts: [{ id: "b1", name: "Habib Bank current account", kind: "bank" }, { id: "cash", name: "Cash", kind: "cash" }], categories: ["rent"] },
  "/v1/agency/books/bookings": { items: [] },
};

async function open(page: Page, width: number, path: string, role: string, json: Record<string, unknown>) {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (request.method() !== "GET") { sent.push({ path: url.pathname, body: request.postDataJSON() }); }
    if (url.pathname === "/v1/auth/me") return route.fulfill({ json: { role, modules: { dashboard: "view", bookings: "edit", customers: "edit", finance: "edit" } } });
    const body = json[url.pathname];
    return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(group => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: [group], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })), role);
  await page.goto(path);
  return sent;
}

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const shot = async (page: Page, name: string, fullPage = true) => {
  if (!process.env.SHOT_DIR) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.SHOT_DIR}/cash-${name}.png`, animations: "disabled", fullPage });
};

for (const width of [390, 768, 1440]) {
  test(`Travelian: Cash on the ticket sale, its details and Accounts & Ledgers at ${width}px`, async ({ page }) => {
    const sent = await open(page, width, "/admin/finance/ticket-sales", "super_admin", {
      "/v1/admin/finance/ticket-sales/options": OPTIONS, "/v1/admin/finance/ticket-sales": { can_confirm: true, can_edit: true, items: [] },
      "/v1/admin/finance/ticket-sales/preview": { profit: rs(0), due: rs(0), problems: [], confirmed_on_save: true, effects: [] },
      "/v1/admin/finance/ticket-sales/entry/21": ENTRY, "/v1/admin/finance/accounts": BALANCES, "/v1/admin/finance/payment-accounts": { accounts: [] },
    });
    const form = page.getByRole("form", { name: "Ticket Sale Entry" });
    await form.getByRole("tab", { name: "4 · Purchase & sale" }).click();
    await form.getByLabel("Amount received (Rs)").fill("20000");
    await expect(form.getByLabel("Cash note (optional)")).toHaveCount(0);
    await form.getByLabel("Customer paid into").evaluate(el => el.scrollIntoView({ block: "center" }));
    await form.getByLabel("Customer paid into").click();
    await page.getByRole("option", { name: "Cash", exact: true }).click();
    await form.getByLabel("Cash note (optional)").fill(NOTE);
    await expect.poll(() => sent.at(-1)?.body.cash_note).toBe(NOTE);
    expect(sent.at(-1)?.body.payment_account_id).toBe("c1");
    await fits(page);
    await shot(page, `tse-form-${width}`);

    await page.goto("/admin/finance/ticket-sales/21");
    await expect(page.getByRole("heading", { level: 1, name: "Ticket Sale Entry TSE-21" })).toBeVisible();
    await expect(page.getByText(NOTE)).toBeVisible();
    await fits(page);
    await shot(page, `tse-details-${width}`);

    await page.goto("/admin/finance/accounts-ledgers");
    await expect(page.getByRole("heading", { name: "Account balances" })).toBeVisible();
    await expect(page.getByText("UBL Travelian").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Cash", exact: true })).toBeVisible();
    await fits(page);
    await shot(page, `accounts-${width}`);
  });

  test(`Agency: Cash and its note on a new sale and a payment at ${width}px`, async ({ page }) => {
    const sent = await open(page, width, "/admin/finance/ticket-sales", "agency_owner", AGENCY);
    await page.getByRole("button", { name: "New sale" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("Passenger name").fill("Ali Khan");
    await form.getByLabel("Sale price (Rs)").fill("1000");
    await form.getByLabel("Received now (Rs)").fill("400");
    await form.getByLabel("Money went into").click();
    await page.getByRole("option", { name: "Cash", exact: true }).click();
    await form.getByLabel("Cash note (optional)").fill("Ali at the counter");
    await form.getByLabel("Cash note (optional)").scrollIntoViewIfNeeded();
    await shot(page, `agency-sale-${width}`, false);
    await form.getByRole("button", { name: "Save sale" }).click();
    await expect.poll(() => sent.at(-1)?.body).toMatchObject({ account_id: "cash", cash_note: "Ali at the counter", received_minor: 40_000 });

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: /More/ }).first().click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await expect(page.getByRole("dialog").getByText(NOTE, { exact: false })).toBeVisible();
    await page.getByRole("dialog").getByText("Received in cash").scrollIntoViewIfNeeded();
    await shot(page, `agency-edit-${width}`, false);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Record a payment for sale #1" }).first().click();
    const payment = page.getByRole("dialog");
    await payment.getByLabel("Money went into").click();
    await page.getByRole("option", { name: "Cash", exact: true }).click();
    await payment.getByLabel("Cash note (optional)").fill("Sara");
    await shot(page, `agency-payment-${width}`, false);
    await payment.getByRole("button", { name: "Record payment" }).click();
    await expect.poll(() => sent.at(-1)?.body).toMatchObject({ account_id: "cash", note: "Sara" });
  });
}
