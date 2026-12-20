import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 328: when the gateway says a discount applies, a result shows the price without it struck through and
// "Save Rs X" under the price; a fare with no discount shows neither. Results only (checkout unchanged).
// Intercepted gateway responses only. SAVING_SHOTS_DIR saves screenshots.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.SAVING_SHOTS_DIR;

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const priced = (id: string, name: string, total: number, saving?: number) => ({
  id, name, baggage: "7+20 kg", baggage_detail: "7 kg hand carry + 20 kg checked", selling_price: rs(total), total_price: rs(total),
  passenger_prices: [{ type: "ADT", count: 1, selling_each: rs(total) }],
  ...(saving ? { original_total: rs(total + saving), saving: rs(saving) } : {}),
});
const seg = (n: string, dep: string, arr: string, m: number) => ({ flight_number: n, origin: "LHE", destination: "KHI", departure_local: dep, arrival_local: arr, duration_minutes: m });
const FLIGHTS = [
  { id: "f1", airline_code: "PK", airline_name: "Pakistan International Airlines", flight_number: "PK305", departure_local: "2026-12-25T18:00",
    arrival_local: "2026-12-25T19:45", duration_minutes: 105, stops: 0, stop_cities: [], segments: [seg("PK305", "2026-12-25T18:00", "2026-12-25T19:45", 105)],
    fares: [priced("a", "Value", 29_120, 576), priced("b", "Flexi", 33_950, 672)] },
  { id: "f2", airline_code: "XY", airline_name: "A Very Long Airline Name That Keeps Going International", flight_number: "XY266",
    departure_local: "2026-12-25T21:00", arrival_local: "2026-12-25T22:45", duration_minutes: 105, stops: 0, stop_cities: [],
    segments: [seg("XY266", "2026-12-25T21:00", "2026-12-25T22:45", 105)], fares: [priced("z", "Economy", 31_000)] },
];
const answer = () => ({ search_id: "s-saving", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete",
  journeys: [{ direction: "outbound", origin: "LHE", destination: "KHI", flights: FLIGHTS }] });

async function mock(page: Page) {
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/public/flights/search") return route.fulfill({ json: answer() });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
}
const card = (page: Page, airline: string) => page.locator("main .shadow-card").filter({ has: page.getByRole("button", { name: airline, exact: true }) }).first();
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [390, 768, 1024, 1440]) {
  test(`website ${width}px: a discounted fare shows the struck price and Save; no discount shows neither`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mock(page);
    await page.goto("/flights-search?from=LHE&to=KHI&depart=2026-12-25&trip=oneway&adults=1");
    await expect(page.getByRole("button", { name: "Flight Details" }).first()).toBeVisible({ timeout: 20_000 });
    const pia = card(page, "PIA");
    await expect(pia.locator("s").filter({ hasText: "29,696" }).filter({ visible: true }).first()).toBeVisible();
    await expect(pia.getByText(/^Save (PKR|Rs) 576$/).filter({ visible: true }).first()).toBeVisible();
    await expect(pia.getByText(/^Save (PKR|Rs) 672$/).filter({ visible: true }).first()).toBeVisible(); // the Flexi tile has its own
    const other = card(page, "A Very Long Airline Name That Keeps Going International");
    await expect(other.locator("s")).toHaveCount(0);
    await expect(other.getByText(/^Save /)).toHaveCount(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    if (SHOTS) {
      await pia.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/saving-${width}.png`, fullPage: false });
    }
  });
}
