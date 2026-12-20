import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Admin Search > Flights, Multi-city. Nothing reaches a real gateway or supplier: a local-only session and
// intercepted gateway answers shaped like the gateway's itineraries.
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date("2026-11-01T09:00:00+05:00")); });
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const flight = (id: string, name: string, number: string, dep: string, arr: string, stops = 0) => ({
  id, airline_code: number.slice(0, 2), airline_name: name, flight_number: number, departure_local: dep, arrival_local: arr,
  duration_minutes: 200, stops, stop_cities: stops ? ["MCT"] : [], segments: [], fares: [],
});
const tripFare = (id: string, name: string, price: number, bags: [string, string]) => ({
  id, fare_ids: [`${id}-1`, `${id}-2`], name, booking_mode: "hold", selling_price: rs(price), refundable: false,
  supplier: "sooperfare", supplier_cost: rs(price - 2000), legs: [{ name, baggage: bags[0] }, { name, baggage: bags[1] }],
});
const SEARCH = {
  search_id: "m-e2e", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete",
  providers: [{ name: "sooperfare", status: "responded" }], journeys: [],
  itineraries: [
    { id: "i1", flights: [flight("a", "Airblue", "PA410", "2026-11-20T08:00", "2026-11-20T10:30"), flight("b", "Airblue", "PA111", "2026-11-27T12:00", "2026-11-27T15:20")],
      fares: [tripFare("v", "Value", 104_702, ["20 kg", "30 kg"]),
        { ...tripFare("vf", "Value + Flexi", 112_000, ["20 kg", "30 kg"]), fare_ids: ["v-1", "f-2"], legs: [{ name: "Value", baggage: "20 kg" }, { name: "Flexi", baggage: "30 kg" }] },
        tripFare("f", "Flexi", 120_000, ["30 kg", "30 kg"]), tripFare("x", "Xtra", 130_000, ["40 kg", "40 kg"])] },
    { id: "i2", flights: [flight("c", "Oman Air International Airline With A Very Long Name", "WY5173 / WY603", "2026-11-20T03:00", "2026-11-20T09:40", 1),
      flight("d", "Oman Air", "WY612 / WY6806", "2026-11-27T10:00", "2026-11-27T18:00", 1)],
      fares: [tripFare("e", "Economy Comfort", 156_782, ["30 kg", "30 kg"])] },
  ],
};
const QUOTE = {
  quote_id: "q-m", expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), selling_total: rs(104_702), new_total: rs(104_702), new_price_per_adult: rs(104_702),
  passengers: [{ type: "ADT", count: 1, selling_each: rs(104_702) }], price_changed: false, booking_enabled: true, booking_mode: "hold", documents: [],
};
const QUERY = "trip=multicity&legs=LHE-DXB-2026-11-20,DXB-KHI-2026-11-27";

async function open(page: Page, width: number, seen: { search?: unknown; reprice?: unknown }, query = QUERY) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/live-ticketing/flights/search") { seen.search = route.request().postDataJSON(); return route.fulfill({ json: SEARCH }); }
      if (url.pathname === "/v1/live-ticketing/flights/reprice") { seen.reprice = route.request().postDataJSON(); return route.fulfill({ json: QUOTE }); }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => {
    localStorage.setItem("travelian.session.v1", JSON.stringify({
      email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
      accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
    }));
  });
  await page.goto(`/admin/bookings/new?tab=flights&${query}`);
  await expect(page.getByRole("region", { name: "Results" })).toBeVisible();
}

for (const width of [1440, 1024, 768, 390]) {
  test(`admin multi-city: flights form and itinerary cards fit at ${width}px`, async ({ page }) => {
    const seen: { search?: { legs?: unknown[] } } = {};
    await open(page, width, seen);
    expect(seen.search?.legs).toHaveLength(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await expect(page.getByRole("group", { name: "Flight 1" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Flight 2" })).toBeVisible();
    const cards = page.getByRole("region", { name: "Results" }).getByRole("article");
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText("Rs 104,702");
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/admin-multicity-${width}.png`, fullPage: true });
  });
}

test("admin multi-city: Book checks every flight's fare at once and opens the booking page", async ({ page }) => {
  const seen: { reprice?: { fare_ids?: string[] } } = {};
  await open(page, 1440, seen);
  const card = page.getByRole("region", { name: "Results" }).getByRole("article").first();
  // A fare per flight: Value out, Flexi back, at the gateway's price for that pair.
  await card.getByRole("tab", { name: /DXB → KHI/ }).click();
  await card.getByRole("radio", { name: /Flexi/ }).click();
  await expect(card.getByText("Total", { exact: true }).locator("..")).toContainText("Rs 112,000");
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/admin-fare-per-flight.png`, fullPage: true });
  await card.getByRole("button", { name: "Book PA410 PA111 Value + Flexi" }).click();
  await expect(page).toHaveURL(/\/admin\/search\/flights\/hold/);
  expect(seen.reprice?.fare_ids).toEqual(["v-1", "f-2"]);
  await expect(page.getByText("PA410", { exact: false }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("PA111", { exact: false }).first()).toBeVisible();
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/admin-multicity-hold.png`, fullPage: true });
});

for (const width of [1440, 390]) {
  test(`admin round trip: SooperFare pairs show as Outbound / Return cards at ${width}px`, async ({ page }) => {
    await open(page, width, {}, "trip=roundtrip&from=LHE&to=DXB&date=2026-11-20&return=2026-11-27");
    const card = page.getByRole("region", { name: "Results" }).getByRole("article").first();
    await expect(card).toContainText("Outbound");
    await expect(card).toContainText("Return");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/admin-roundtrip-${width}.png`, fullPage: true });
  });
}
