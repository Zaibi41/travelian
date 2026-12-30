import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// travelian #472: a manual entry in a Bookings list opens its read-only details, and the Ticket Sale Entry form is
// shorter. Intercepted gateway answers only. M472_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M472_SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, animations: "disabled" }); };

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const AGENCY = "Karachi Travels and Tours (Private) Limited, Saddar branch";
const ENTRY = {
  id: "s21", number: 21, state: "confirmed", ticket_status: "issued", channel: "b2b", agency_name: AGENCY, customer_name: "Muhammad Abdullah Rehmanullah Khan Durrani",
  passengers: [{ name: "Muhammad Abdullah Rehmanullah Khan Durrani", ticket_number: "2141111111111", cost: rs(67_000), sale: rs(69_674) }], pnr: "EOTU4F", route: "LHE-JED",
  submitted_at: "2026-12-27T05:00:00Z", booked_at: "2026-12-27T05:00:00Z", issued_at: "2026-12-27T05:30:00Z", sale: rs(69_674), received: rs(50_000), due: rs(19_674),
  purchased_from: "Fly Jinnah / Air Arabia Pakistan regional office direct airline ID", supplier_type: "own_airline_id", cost: rs(67_000), profit: rs(2_674),
  notes: "Customer pays the rest on Friday.", payment_account: "UBL Business", can_void: true, editable: null,
  history: [{ at: "2026-12-27T05:40:00Z", number: 21, label: "Saved and confirmed", by_name: "Owner", by_role: "super_admin" }],
};
const LIST = {
  contains_sample_data: false, total: 1, limit: 50, offset: 0, filter_options: { agencies: [] },
  cards: { all_bookings: 1, confirmed: 1, on_hold: 0, cancelled: 0, unpaid: 0, expiring_soon: 0, expiring_window_hours: 2, payment_pending: 0 },
  items: [{ booking_id: "TSE-21", pnr: "EOTU4F", product: "flight", customer_or_agency: AGENCY, statuses: { booking: "confirmed", payment: "paid", issuance: "issued" },
    amount: rs(69_674), created_at: "2026-12-27T05:00:00Z", sample: false }],
};
const OPTIONS = { is_finance: true, suppliers: [], accounts: [{ id: "a1", name: "UBL Business", detail: "business" }], partners: [] };

async function open(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: 900 });
  const json: Record<string, unknown> = {
    "/v1/admin/bookings": LIST, "/v1/admin/finance/ticket-sales/entry/21": ENTRY, "/v1/admin/finance/ticket-sales/options": OPTIONS,
    "/v1/admin/finance/ticket-sales": { can_confirm: true, can_edit: true, items: [] },
    "/v1/admin/finance/ticket-sales/preview": { profit: rs(0), due: rs(0), problems: [], confirmed_on_save: true, effects: [] },
  };
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      const body = json[url.pathname];
      return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [390, 768, 1440]) {
  test(`a manual entry opens read-only details and Back returns, at ${width}px`, async ({ page }) => {
    await open(page, width, "/admin/bookings");
    await expect(page.getByText("Manual entry TSE-21").first()).toBeVisible({ timeout: 20_000 });
    await shot(page, `bookings-${width}`);
    await page.getByRole("link", { name: /booking EOTU4F/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Ticket Sale Entry TSE-21" })).toBeVisible();
    await expect(page.getByText("Saved and confirmed")).toBeVisible();
    await expect(page.getByRole("button", { name: "Void" })).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, `details-${width}`);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/admin\/bookings$/);
  });

  test(`the new entry form is short and quiet before Save, at ${width}px`, async ({ page }) => {
    await open(page, width, "/admin/finance/ticket-sales");
    const form = page.getByRole("form", { name: "Ticket Sale Entry" });
    await form.getByRole("tab", { name: "2 · Trip" }).click({ timeout: 20_000 });
    await expect(form.getByLabel("PNR")).toBeVisible();
    await expect(form.getByLabel("Route")).toBeVisible();
    // Issue 583: no Booked on, Issued on or Status on this form.
    for (const label of ["Booked on (PKT)", "Issued on (PKT)", "Status"]) await expect(form.getByLabel(label)).toHaveCount(0);
    await form.getByRole("tab", { name: "4 · Purchase & sale" }).click();
    await expect(form.getByText("Some details need correcting")).toHaveCount(0);
    await expect(form.getByLabel("Notes (optional)")).toBeHidden();
    await shot(page, `form-${width}`);
    await form.getByRole("button", { name: "More details" }).click();
    for (const label of ["Supplier booking reference (optional)", "Notes (optional)"]) await expect(form.getByLabel(label)).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await shot(page, `form-more-${width}`);
  });
}
