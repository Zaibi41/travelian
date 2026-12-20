import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Website multi-city: the search sends every flight; each gateway itinerary is one card with a Flight 1 / Flight 2
// timeline and whole-trip fares; Book sends one fare id per flight to checkout. Intercepted gateway answers only.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const seg = (n: string, from: string, to: string, dep: string, arr: string) =>
  ({ flight_number: n, airline_code: "PA", airline_name: "Airblue", origin: from, destination: to, departure_local: dep, arrival_local: arr, duration_minutes: 150 });
const flight = (id: string, n: string, from: string, to: string, dep: string, arr: string) => ({
  id, airline_code: "PA", airline_name: "Airblue", flight_number: n, departure_local: dep, arrival_local: arr, duration_minutes: 150,
  stops: 0, stop_cities: [], segments: [seg(n, from, to, dep, arr)], fares: [],
});
const tripFare = (id: string, name: string, price: number, bags: [string, string]) => ({
  id, fare_ids: [`${id}-1`, `${id}-2`], name, booking_mode: "hold", selling_price: rs(price), refundable: false,
  legs: [{ name, baggage: bags[0] }, { name, baggage: bags[1] }],
});
const answer = () => ({
  search_id: "s-multi", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete", journeys: [],
  itineraries: [{
    id: "i1", flights: [flight("a", "PA410", "LHE", "DXB", "2026-12-20T08:00", "2026-12-20T10:30"), flight("b", "PA111", "DXB", "KHI", "2026-12-27T12:00", "2026-12-27T15:20")],
    fares: [tripFare("v", "Value", 104_702, ["20 kg", "30 kg"]), tripFare("f", "Flexi", 120_000, ["30 kg", "30 kg"])],
  }],
});

async function mock(page: Page, seen: { body?: { legs?: unknown[] } }) {
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/public/flights/search") { seen.body = route.request().postDataJSON(); return route.fulfill({ json: answer() }); }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
}
const SEGMENTS = JSON.stringify([{ from: "LHE", to: "DXB", date: "2026-12-20" }, { from: "DXB", to: "KHI", date: "2026-12-27" }]);
const QUERY = `from=LHE&to=DXB&depart=2026-12-20&trip=multicity&segments=${encodeURIComponent(SEGMENTS)}&adults=1&children=0&infants=0&cabin=Economy`;

for (const width of [390, 768, 1024, 1440]) {
  test(`website multi-city ${width}px: one card per itinerary, both flights, whole-trip price`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-08T09:00:00+05:00"));
    await page.setViewportSize({ width, height: 900 });
    const seen: { body?: { legs?: unknown[] } } = {};
    await mock(page, seen);
    await page.goto(`/flights-search?${QUERY}`);
    await expect(page.getByText("PKR 104,702").locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
    expect(seen.body?.legs).toHaveLength(2);
    await expect(page.getByText("Multi-city search isn't available")).toHaveCount(0);
    await expect(page.getByText("Flight 2").locator("visible=true").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await expect(page.getByText(/sooperfare/i)).toHaveCount(0);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/web-multicity-${width}.png`, fullPage: true });
  });
}

for (const width of [390, 1440]) {
  test(`website round trip ${width}px: a SooperFare pair is one card at the pair's price`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-08T09:00:00+05:00"));
    await page.setViewportSize({ width, height: 900 });
    await mock(page, {});
    await page.goto("/flights-search?from=LHE&to=DXB&depart=2026-12-20&return=2026-12-27&trip=roundtrip&adults=1&children=0&infants=0&cabin=Economy");
    await expect(page.getByText("PKR 104,702").locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/web-roundtrip-${width}.png`, fullPage: true });
  });
}
