import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Date price bar above the admin flight results (issue 329). Intercepted gateway responses only.
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date("2026-11-01T09:00:00+05:00")); });
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const SEARCH = {
  search_id: "s-e2e", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete",
  journeys: [{ direction: "outbound", origin: "LHE", destination: "KHI", flights: [
    { id: "f1", airline_code: "Z8", airline_name: "South Air", flight_number: "Z8266", departure_local: "2026-11-19T00:25", arrival_local: "2026-11-19T02:35",
      duration_minutes: 130, stops: 0, stop_cities: [], fares: [{ id: "a", name: "EB", selling_price: rs(13_997), booking_mode: "hold" }] }] }],
};
const day = (date: string, price?: number) => ({ date, checked: true, available: Boolean(price), ...(price ? { lowest_price: rs(price) } : {}) });
const CALENDAR = { origin: "LHE", destination: "KHI", pending: false, days: [day("2026-11-16", 14_200), day("2026-11-17"), day("2026-11-18", 15_100), day("2026-11-19", 20_000), day("2026-11-21", 13_500)] };

async function open(page: Page, width: number, query: string, calendarDelayMs = 0) {
  await page.setViewportSize({ width, height: 900 });
  const searches: string[] = [];
  await page.route("**/*", async route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/live-ticketing/flights/search") { searches.push(route.request().postData() ?? ""); return route.fulfill({ json: SEARCH }); }
      if (url.pathname === "/v1/live-ticketing/flights/calendar") {
        if (calendarDelayMs) await new Promise(resolve => setTimeout(resolve, calendarDelayMs));
        return route.fulfill({ json: CALENDAR });
      }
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
  return searches;
}

for (const width of [1440, 1024, 768, 390]) {
  test(`admin flights date bar at ${width}px`, async ({ page }) => {
    await open(page, width, "from=LHE&to=KHI&date=2026-11-19");
    const bar = page.getByRole("region", { name: "Fares by date" });
    await expect(bar.getByRole("button")).toHaveCount(7);
    await expect(bar.getByRole("button", { name: /Thu, Nov 19/ })).toContainText("Rs 13,997");
    await expect(bar.getByRole("button", { name: /Tue, Nov 17/ })).toContainText("Check fares");
    await expect(bar.getByRole("button", { name: /Mon, Nov 16/ })).toContainText("Rs 14,200");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await page.screenshot({ path: `/tmp/claude-1000/s/906636660347/scratchpad/329/bar-${width}.png` });
  });
}

test("loading state, then a click on a date searches it and updates the field and the address", async ({ page }) => {
  const searches = await open(page, 1440, "from=LHE&to=KHI&date=2026-11-19", 1500);
  const bar = page.getByRole("region", { name: "Fares by date" });
  await expect(bar.getByText("Loading fare").first()).toBeAttached();
  await page.screenshot({ path: "/tmp/claude-1000/s/906636660347/scratchpad/329/bar-loading.png" });
  await expect(bar.getByRole("button", { name: /Sun, Nov 22/ })).toContainText("Check fares");
  await bar.getByRole("button", { name: /Sat, Nov 21/ }).click();
  await expect(page).toHaveURL(/date=2026-11-21/);
  await expect(page.getByLabel("Departure date")).toHaveValue("21 Nov 2026");
  await expect.poll(() => searches.some(body => body.includes("2026-11-21"))).toBe(true);
  expect(searches.at(-1)).toContain("2026-11-21");
});

test("a search for today starts the bar today (no past dates)", async ({ page }) => {
  await open(page, 1440, "from=LHE&to=KHI&date=2026-11-01");
  const bar = page.getByRole("region", { name: "Fares by date" });
  await expect(bar.getByRole("button").first()).toContainText("Sun, Nov 1");
});
