import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// The agency's own back office (issue 443) and Super Admin's read-only view of it. Every call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const LONG = "Muhammad Abdul Rehman Siddiqui-Chaudhry of Long Name Travel & Tours International";
const sale = { id: "s".repeat(36), number: 1, sold_on: "2026-12-20", passenger_name: LONG, customer_person_id: null, customer_name: LONG,
  customer_phone: "+92 3001234567", passengers: 2, route: "Lahore - Dubai - Lahore", airline: "PIA", pnr: "ABC123", ticket_number: null, travel_date: "2027-01-10",
  supplier_name: "My own consolidator with a long name", sale_minor: 12_500_000, cost_minor: 11_000_000, note: null, booking_reference: null,
  received_minor: 5_000_000, due_minor: 7_500_000, profit_minor: 1_500_000 };
const account = { id: "a".repeat(36), kind: "bank", name: "Habib Bank Limited, Model Town branch current account", active: true,
  opening_balance_minor: 100_000, balance_minor: 5_100_000, read_only: false };
const wallet = { id: "travelian_wallet", kind: "wallet", name: "Travelian wallet", active: true, opening_balance_minor: 0, balance_minor: 2_000_000, read_only: true };
const expense = { id: "e".repeat(36), spent_on: "2026-12-21", category: "rent", amount_minor: 4_000_000, account_id: account.id, account_name: account.name,
  note: "Office rent for December, second floor, main boulevard", has_receipt: true };
const DATA: Record<string, unknown> = {
  accounts: { items: [account, wallet] },
  ledger: { opening_minor: 100_000, in_minor: 5_000_000, out_minor: 0, closing_minor: 5_100_000, entries: [{ id: "l".repeat(36), date: "2026-12-20",
    account_name: account.name, kind: "sale_receipt", description: `Payment for ticket sale 1: ${LONG}`, in_minor: 5_000_000, out_minor: 0, balance_minor: 5_100_000, voidable: true }] },
  sales: { items: [sale], sale_minor: sale.sale_minor, received_minor: sale.received_minor, due_minor: sale.due_minor },
  expenses: { items: [expense], total_minor: expense.amount_minor },
  dues: { items: [{ ...sale, days_outstanding: 2 }], due_minor: sale.due_minor },
  options: { accounts: [{ id: account.id, name: account.name }], categories: ["rent", "other"] },
  bookings: { items: [] },
};
const NONE = { ticket_sales: false, expenses: false, accounts: false, customer_dues: false };
const ALL = { ticket_sales: true, expenses: true, accounts: true, customer_dues: true };

async function open(page: Page, path: string, { width = 1440, role = "agency_owner", access = ALL, empty = false } = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const at = url.pathname;
    if (request.method() !== "GET") { sent.push({ method: request.method(), path: at, body: request.postDataJSON() }); return route.fulfill({ status: 201, json: { id: "x" } }); }
    if (at === "/v1/auth/me") return route.fulfill({ json: { role, modules: role === "super_admin" ? {} : { dashboard: "view", bookings: "edit", customers: "edit", finance: "view" } } });
    if (at === "/v1/agency/books/access") return route.fulfill({ json: access });
    const books = at.match(/\/books\/(\w+)$/)?.[1];
    if (books && books in DATA) {
      const data = DATA[books] as { items?: unknown[]; entries?: unknown[] };
      return route.fulfill({ json: empty && books !== "options" ? { ...data, items: [], entries: [] } : data });
    }
    if (at === "/v1/admin/agencies/a1/profile") return route.fulfill({ json: { agency_id: "a1", agency_name: "Sky Travels", city: "Lahore", parent_agency_id: null,
      parent_agency_name: null, agency_status: "active", application_status: "approved", submitted_at: "2026-11-20T09:00:00Z", revision: 1, contact_name: "Bilal",
      contact_email: "bilal@example.com", contact_phone: "+923001234567", user_count: 1, sub_agency_count: 0, wallet_balance_minor: 0 } });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(groups => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: [groups], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })), role);
  await page.goto(path);
  return sent;
}

const SCREENS = [
  ["ticket-sales", "Ticket Sale Entry"], ["expenses", "Expenses"], ["accounts-ledgers", "Accounts & Ledgers"], ["customer-dues", "Customer Dues"],
] as const;

for (const width of [390, 768, 1440]) {
  for (const [path, title] of SCREENS) {
    test(`${title} at ${width}px`, async ({ page }) => {
      await open(page, `/admin/finance/${path}`, { width });
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(page.getByRole("button", { name: "PDF" })).toBeVisible();
      await expect(page.getByRole("table")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expectReadableText(page);
      if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${path}-${width}.png`, fullPage: true });
    });
  }
}

test("a new sale with money received is sent in paisa", async ({ page }) => {
  const sent = await open(page, "/admin/finance/ticket-sales", { width: 390 });
  await page.getByRole("button", { name: "New sale" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: "Save sale" }).click();
  await expect(form.getByText("Enter the passenger's name.")).toBeVisible();
  await form.getByLabel("Passenger name").fill("Ali Khan");
  await form.getByLabel("Sale price (Rs)").fill("1,000");
  await form.getByLabel("Received now (Rs)").fill("400");
  await form.getByLabel("Money went into").click();
  await page.getByRole("option", { name: /Habib Bank/ }).click();
  // The modal rule: title and close stay on screen while the long form scrolls inside.
  await expect(form.getByRole("heading", { name: "New ticket sale" })).toBeInViewport();
  await expect(form.getByRole("button", { name: "Close" })).toBeInViewport();
  await expect(form.getByRole("button", { name: "Save sale" })).toBeInViewport();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/new-sale-390.png` });
  await form.getByRole("button", { name: "Save sale" }).click();
  await expect(form).toHaveCount(0);
  expect(sent.at(-1)).toMatchObject({ method: "POST", path: "/v1/agency/books/sales", body: { sale_minor: 100_000, received_minor: 40_000, account_id: account.id } });
});

test("empty screens say so", async ({ page }) => {
  await open(page, "/admin/finance/ticket-sales", { empty: true });
  await expect(page.getByText("No ticket sales here yet.")).toBeVisible();
});

test("agency staff see only the Finance screens the owner switched on", async ({ page }) => {
  await open(page, "/admin/finance/expenses", { role: "agency_staff", access: { ...NONE, expenses: true } });
  await expect(page.getByRole("link", { name: "Expenses" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ticket Sale Entry" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Accounts & Ledgers" })).toHaveCount(0);
});

test("Super Admin reads an agency's ledger on the agency page, with nothing to change it", async ({ page }) => {
  await open(page, "/admin/agencies/a1?tab=ledger", { role: "super_admin" });
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("button", { name: /Void|New account|Money in/ })).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/admin-ledger-1440.png`, fullPage: true });
});
