import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 469: test bookings are listed but in no count, and Bookings says so; the Actions column stays on screen.
// Local-only session and intercepted gateway responses.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const LIST = {
  source: "gateway_bookings", contains_sample_data: false,
  cards: { all_bookings: 0, confirmed: 0, on_hold: 0, cancelled: 0, unpaid: 0, expiring_soon: 0, expiring_window_hours: 2, test_bookings: 1 },
  filter_options: { agencies: [], providers: [] }, total: 1, limit: 50, offset: 0,
  items: [{ booking_id: "TRV-TEST-HTHFF4", pnr: "TEST2196DA", product: "flight", customer_or_agency: "Al Hudabia International Travels and Umrah Services Lahore",
    airline_name: "Pakistan International Airlines", flight_number: "PK301", provider: "Travelian Test", test: true,
    statuses: { booking: "held", payment: "unpaid", issuance: "not_issued" }, amount: { amount_minor: 2000, currency: "PKR" },
    created_at: "2026-12-22T09:00:00Z", expires_at: "2099-11-20T09:00:00Z", sample: false }],
};

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      return url.pathname === "/v1/admin/bookings" ? route.fulfill({ json: LIST }) : route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/bookings");
}

for (const width of [1440, 1280, 1024, 768, 390]) {
  test(`${width}px: the page says a test booking is not counted`, async ({ page }) => {
    await open(page, width);
    await expect(page.getByText("1 test booking is not counted in these numbers.")).toBeVisible({ timeout: 20_000 });
    const view = page.getByRole("link", { name: /booking TEST2196DA/ }).locator("visible=true");
    if (width >= 768) await expect(view).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await page.screenshot({ path: `test-results/test-bookings-note-${width}.png` });
  });
}
