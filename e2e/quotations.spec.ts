import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { overflow } from "./support/finance";

// The Quotations page: the list at 390, 768 and 1440 with a long customer name and agency name, a status as text, and the
// actions the gateway allows. Intercepted gateway answers only.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const money = (amount_minor: number) => ({ amount_minor, currency: "PKR" });
const LONG = "Muhammad Abdul Rahman Al-Farooqi International Travel and Tours Private Limited";
const quote = (id: string, over: Record<string, unknown> = {}) => ({
  id, status: "draft", expiring: false, customer_name: LONG, quoted_by: LONG,
  trip: { origin: "KHI", destination: "DXB", departure_date: "2026-12-20", return_date: "2026-12-27", multi_city: false, cabin: "economy" },
  travelers: { adults: 2, children: 1, infants: 0 }, flights: [], fare: money(14_500_000), markup: money(250_000), total: money(14_750_000),
  valid_until: "2026-12-19T10:00:00Z", revision: 1, created_at: "2026-12-18T10:00:00Z", share_token: "t".repeat(24), can_change: true, ...over,
});
const LIST = { total: 3, items: [
  quote("11111111-1111-1111-1111-111111111111"),
  quote("22222222-2222-2222-2222-222222222222", { status: "sent", expiring: true, customer_name: "Ayesha Khan" }),
  quote("33333333-3333-3333-3333-333333333333", { status: "accepted", can_change: false, customer_name: undefined }),
] };

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/auth/me") return route.fulfill({ json: { role: "super_admin", modules: {} } });
    if (url.pathname === "/v1/quotations") return route.fulfill({ json: LIST });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/quotations");
}

for (const width of [1440, 768, 390]) {
  test(`Quotations list fits at ${width}px`, async ({ page }) => {
    await open(page, width);
    const list = page.getByRole("region", { name: "Quotations" });
    await expect(list).toContainText("KHI → DXB");
    await expect(page.getByRole("heading", { level: 1, name: "Quotations" })).toBeVisible();
    await expect(list.getByText("Draft", { exact: true }).first()).toBeVisible();
    await expect(list.getByText("Expiring", { exact: true })).toBeVisible();
    await expect(list.getByText("Accepted", { exact: true })).toBeVisible();
    await expect(list.getByRole("button", { name: /Accept quotation/ }).first()).toBeVisible();
    expect(await overflow(page)).toBe(0);
    if (width < 768) {
      // #467: the filters are short 44px rows on a phone.
      const filters = page.getByRole("region", { name: "Filters" });
      expect((await filters.boundingBox())!.height).toBeLessThanOrEqual(130);
      for (const field of [filters.getByRole("textbox", { name: "Search" }), filters.getByRole("combobox", { name: "Status" })]) {
        expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    }
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/quotations-${width}.png`, fullPage: true });
  });
}

test("an old Bookings > Quotations link opens the Quotations page with its filter", async ({ page }) => {
  await open(page, 1440);
  await page.goto("/admin/bookings/quotations?status=draft");
  await expect(page).toHaveURL(/\/admin\/quotations\?status=draft$/);
  for (const name of ["Hotel voucher", "PNR to itinerary"]) await expect(page.locator(".travelian-sidebar-nav").getByRole("link", { name })).toBeVisible();
});
