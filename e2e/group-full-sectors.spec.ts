import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Group Ticketing sectors as the supplier flies them: a fare with a stop (ISB-MCT-RUH, SKT-DXB-DMM) or a return
// (LHE-JED-LHE) is its own sector, next to the non-stop one (ISB-RUH); picking it shows that route's fares only.
// 390 and 1440. Intercepted gateway answers only; dates are ahead of today so the test doesn't go stale.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const day = (ahead: number) => {
  const date = new Date();
  date.setDate(date.getDate() + ahead);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const money = { amount_minor: 8_000_000, currency: "PKR" };
const leg = (flight: string, origin: string, destination: string, date: string, direction = "outbound") =>
  ({ direction, flight_number: flight, origin, destination, departure_date: date, departure_time: "10:00", arrival_time: "13:00", baggage: "20", hand_carry: "7" });
const group = (id: string, sector: string, airline: string, legs: ReturnType<typeof leg>[]) => ({ id, sector, airline, tickets: [{
  id: `t-${id}`, sector, airline, flight_number: legs[0].flight_number, departure_date: legs[0].departure_date, departure_time: "10:00",
  remaining: 5, baggage: "20", hand_carry: "7", selling_price: money, fare_terms: { notice: "Non-refundable.", refund: "Non-refundable" }, legs }] });

const SEARCH = { expires_in_seconds: 600, data: [
  group("n1", "ISB - RUH", "PA", [leg("PA270", "ISB", "RUH", day(20))]),
  group("n2", "ISB - RUH", "PA", [leg("PA270", "ISB", "RUH", day(22))]),
  group("v1", "ISB - MCT - RUH", "SALAM AIR", [leg("OV562", "ISB", "MCT", day(21)), leg("OV401", "MCT", "RUH", day(21))]),
  group("v2", "ISB - RUH", "SALAM AIR", [leg("OV562", "ISB", "MCT", day(23)), leg("OV401", "MCT", "RUH", day(23))]),
  group("s1", "SKT - DMM", "FZ", [leg("FZ336", "SKT", "DXB", day(24)), leg("FZ863", "DXB", "DMM", day(24))]),
  group("r1", "LAHORE - JEDDAH - LAHORE", "PA", [leg("PA470", "LHE", "JED", day(25)), leg("PA471", "JED", "LHE", day(40), "return")]),
] };

async function open(page: Page, width: number, path = "/group-ticketing") {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      // The website search reads the public search; the agency admin search reads the inventory (same answer shape).
      if (["/v1/public/group-ticketing/search", "/v1/group-ticketing/inventory", "/v1/group-ticketing/search"].includes(url.pathname)) return route.fulfill({ json: SEARCH });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.goto(path);
}

/** An agency user: the admin search with the sector chips (Travelian staff have the gateway New Booking search, no chips). */
async function agencySession(page: Page) {
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "agency-test@travelian.com", groups: ["agency_owner"], name: "Agency Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
}

for (const width of [390, 1440]) {
  test(`${width}px: a stop or a return is its own sector; picking it shows that route only`, async ({ page }) => {
    await open(page, width);
    const select = page.getByRole("combobox", { name: /Select available sector/ });
    const chips = page.locator(".unified-search-content").getByRole("button", { name: /→/ });
    await expect(chips.first()).toBeVisible({ timeout: 20_000 });
    // The default routes show until the search answers: wait for the searched ones.
    await expect(page.locator(".unified-search-content").getByRole("button", { name: /ISB → RUH/ }).first()).toBeAttached({ timeout: 20_000 });
    // Every route as flown, the non-stop one apart from the one via Muscat.
    const labels = await chips.allInnerTexts();
    if (width >= 640) {
      // Desktop: four chips, the rest in the sector list.
      await select.click();
      labels.push(...await page.getByRole("option").allInnerTexts());
      await page.keyboard.press("Escape");
    }
    const text = labels.join(" | ");
    for (const route of ["ISB → MCT → RUH", "ISB → RUH", "SKT → DXB → DMM", "LHE → JED → LHE"]) expect(text).toContain(route);

    const viaMuscat = chips.filter({ hasText: "ISB → MCT → RUH" });
    if (width < 640) await viaMuscat.scrollIntoViewIfNeeded();
    await viaMuscat.click();
    await expect(page).toHaveURL(/\/group-ticketing\/results\?from=ISB&to=RUH&route=ISB-MCT-RUH/);
    const cards = page.locator("main .shadow-card").filter({ has: page.getByRole("button", { name: "Flight Details" }) });
    await expect(cards.first()).toBeVisible({ timeout: 20_000 });
    await expect(cards).toHaveCount(2); // the two Salam Air fares via Muscat; not the two non-stop ones
    for (const card of await cards.all()) await expect(card).toContainText(/Salam/i);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test("the sector cards on Group Ticketing show the whole route", async ({ page }) => {
  await open(page, 1440);
  await expect(page.getByRole("heading", { name: "Popular Group Sectors" })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("main")).toContainText(/ISB\s*MCT\s*RUH/);
});

for (const width of [390, 768, 1440]) {
  test(`${width}px: no fare counts on Group Ticketing: chips, sector list and sector cards show the route only`, async ({ page }) => {
    await open(page, width);
    const chips = page.locator(".unified-search-content").getByRole("button", { name: /→/ });
    await expect(chips.first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Popular Group Sectors" })).toBeVisible();
    const main = page.locator("main");
    await expect(main.getByText(/\d+\s+available/)).toHaveCount(0);
    await expect(main.getByText(/\d+\s+group departures?/)).toHaveCount(0);
    if (width >= 640) {
      await page.getByRole("combobox", { name: /Select available sector/ }).click();
      const options = await page.getByRole("option").allInnerTexts();
      expect(options.some(option => option.includes("ISB → MCT → RUH"))).toBe(true);
      expect(options.join(" | ")).not.toMatch(/\d+ available/);
      await page.keyboard.press("Escape");
    }
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/group-no-counts-${width}.png`, fullPage: true });
  });
}

for (const width of [390, 1440]) {
  test(`${width}px: no fare counts on the homepage Group Ticketing tab or an agency's admin group search`, async ({ page }) => {
    await open(page, width, "/");
    await page.getByRole("tab", { name: "Group Ticketing" }).or(page.getByRole("button", { name: "Group Ticketing", exact: true })).first().click();
    let chips = page.locator(".unified-search-content").getByRole("button", { name: /→/ });
    await expect(chips.first()).toBeVisible({ timeout: 20_000 });
    expect((await chips.allInnerTexts()).join(" | ")).not.toMatch(/\d+\s+available|\(\d+\)/);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/home-group-${width}.png` });

    await agencySession(page);
    await page.goto("/admin/bookings/new?tab=group-ticketing");
    chips = page.getByRole("button", { name: /→/ });
    await expect(chips.first()).toBeVisible({ timeout: 20_000 });
    expect((await chips.allInnerTexts()).join(" | ")).not.toMatch(/\d+\s+available|\(\d+\)/);
    if (width >= 640) {
      await page.getByRole("combobox", { name: /Select available sector/ }).click();
      expect((await page.getByRole("option").allInnerTexts()).join(" | ")).not.toMatch(/\d+ available/);
      await page.keyboard.press("Escape");
    }
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/admin-group-${width}.png` });
  });
}
