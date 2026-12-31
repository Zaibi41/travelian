import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Group Tickets and Hotels on phones (issues 454-459). Gateway answers are made up here. SHOTS saves screenshots.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.SHOTS;
const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const WIDTHS = [360, 390, 768, 1024, 1440];

type Leg = [string, string, string, string, string, ("outbound" | "return")?, string?];
const fare = (id: string, sector: string, price: number, legs: Leg[]) => {
  const flights = legs.map(([origin, destination, date, departs, lands, direction = "outbound", arrives]) => ({
    direction, flight_number: "PA470", origin, destination, departure_date: date, departure_time: departs, arrival_time: lands, ...(arrives ? { arrival_date: arrives } : {}),
  }));
  return { id, sector, airline: "PA", tickets: [{ id: `t-${id}`, sector, airline: "PA", flight_number: "PA470", departure_date: flights[0].departure_date,
    departure_time: flights[0].departure_time, remaining: 9, baggage: "20", hand_carry: "7", selling_price: rs(price), fare_terms: { notice: "Non-refundable.", refund: "Non-refundable" }, legs: flights }] };
};
const FARES = [
  // Known duration, return with a 1-stop way back.
  fare("g1", "LHE - JED", 175_000, [["LHE", "JED", "2027-01-05", "01:00", "04:15"], ["JED", "MCT", "2027-01-15", "05:00", "09:00", "return"], ["MCT", "LHE", "2027-01-15", "12:00", "16:00", "return"]]),
  // The return lands "before" it leaves (the supplier's arrival date is the departure day): no duration.
  fare("g2", "LHE - JED", 150_000, [["LHE", "JED", "2027-01-06", "01:00", "04:15"], ["JED", "LHE", "2027-01-15", "22:45", "05:35", "return", "2027-01-15"]]),
  // One-way with no usable duration.
  fare("g3", "LHE - JED", 110_000, [["LHE", "JED", "2027-01-09", "22:45", "05:35", "outbound", "2027-01-09"]]),
];
const SECTORS = ["LHE - JED", "ISB - MCT - JED", "KHI - JED", "LHE - MED"];
const hotel = (n: number) => ({ id: `hotel-${n}`, name: n === 1 ? "Samaya Hotel Deira With A Very Long Name For Testing The Card Layout" : `Hotel ${n}`,
  ...(n % 2 === 0 ? { images: ["https://cdn.worldota.net/t/640x400/photo.png"] } : {}), star_rating: 4, city: "Dubai", country_code: "AE",
  rates: [{ id: `rate-${n}`, room_type: "Room", board: "Room only", nights: 3, total: rs(13_680), per_night: rs(4_560), cancellation: "non_refundable", bookable: true }] });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

async function mock(page: Page, fares = FARES) {
  await page.route("**/*", route => {
    const request = route.request();
    if (request.url().startsWith("https://cdn.worldota.net/")) return route.fulfill({ contentType: "image/png", body: PNG });
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(request.url()) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/public/group-ticketing/search") {
      const listed = request.postDataJSON()?.origin ? fares : SECTORS.map((sector, i) => fare(`s${i}`, sector, 90_000, [[sector.slice(0, 3), sector.slice(-3), "2027-01-05", "01:00", "04:15"]]));
      return route.fulfill({ json: { data: listed } });
    }
    if (url.pathname.endsWith("/public/hotels/search")) {
      return route.fulfill({ json: { search_id: "s1", expires_at: "2099-01-01T00:00:00Z", status: "complete", destination: "Dubai", hotels: Array.from({ length: 45 }, (_, i) => hotel(i + 1)) } });
    }
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
}

const shot = async (page: Page, name: string, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };
const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const height = async (page: Page, locator: ReturnType<Page["locator"]>) => (await locator.boundingBox())!.height;

for (const width of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("group results: no duration placeholder, strip of fare dates, two-line legs", async ({ page }) => {
      await mock(page);
      await page.goto("/group-ticketing/results?from=LHE&to=JED");
      await expect(page.getByRole("button", { name: "Book", exact: true }).first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("Duration TBA")).toHaveCount(0);
      const strip = page.locator("button[data-selected]");
      await expect(strip).toHaveCount(3);
      await expect(strip).toHaveText([/5 Jan.*175,000/, /6 Jan.*150,000/, /9 Jan.*110,000/]);
      expect(await sideScroll(page)).toBe(0);
      if (width < 1024) {
        const legs = page.getByTestId("group-leg").filter({ visible: true });
        await expect(legs).toHaveCount(4);
        await expect(legs.filter({ hasText: "·" })).toHaveCount(0);
        for (const leg of await legs.all()) {
          expect(await leg.evaluate(el => [...el.querySelectorAll("*")].every(child => child.getBoundingClientRect().right <= el.getBoundingClientRect().right + 0.5))).toBe(true);
          expect(await height(page, leg.getByTestId("group-leg-route"))).toBeLessThanOrEqual(20);
        }
      }
      await shot(page, `group-results-${width}`, true);
      // A picked date keeps the seven-day strip.
      await strip.nth(1).click();
      await expect(page).toHaveURL(/depart=2027-01-06/);
      await expect(strip).toHaveCount(7);
      await shot(page, `group-picked-${width}`);
    });

    test("group search page: All available sectors, 12px tagline, 44px Travelers", async ({ page }) => {
      await mock(page);
      await page.goto("/group-ticketing");
      await expect(page.getByRole("button", { name: "All available sectors" })).toBeVisible();
      expect(await page.locator(".brand-tagline").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
      if (width < 1024) expect(await height(page, page.getByRole("button", { name: /1 Traveler/ }))).toBeGreaterThanOrEqual(44);
      expect(await sideScroll(page)).toBe(0);
      await shot(page, `group-search-${width}`);
    });

    test("hotels: no filters before a search, full year, smaller placeholder, Show more on phones", async ({ page }) => {
      await mock(page);
      await page.goto("/hotels-search");
      await expect(page.getByRole("heading", { name: "Find your next stay" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Filters" })).toHaveCount(0);
      await expect(page.getByLabel("Sort hotels")).toHaveCount(0);
      await expect(page.getByLabel("Check-in", { exact: true })).toHaveValue(new RegExp(`^\\d{2}-\\d{2}-${new Date(Date.now() + 7 * 86_400_000).getFullYear()}$`));
      expect(await page.locator(".brand-tagline").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
      await shot(page, `hotels-empty-${width}`);
      await page.getByRole("textbox", { name: "Destination" }).fill("Dub");
      await expect(page.getByText("City, area or hotel name")).toBeVisible();
      await shot(page, `hotels-typing-${width}`);

      await page.goto("/hotels-search?location=Dubai&checkIn=2099-02-10&checkOut=2099-02-13&adults=2&rooms=1");
      await expect(page.getByText("45 properties found")).toBeVisible();
      await expect(page.getByLabel("Sort hotels")).toBeVisible();
      if (width < 1024) expect(await height(page, page.getByRole("button", { name: "Filters" }))).toBeGreaterThanOrEqual(44);
      const rooms = page.getByRole("link", { name: "Select Room" }).filter({ visible: true });
      await expect(rooms).toHaveCount(width < 768 ? 20 : 45);
      expect(await sideScroll(page)).toBe(0);
      const noPhoto = page.getByRole("link", { name: /^View Samaya/ }).first();
      if (width < 768) expect(await height(page, noPhoto)).toBeLessThanOrEqual(64);
      await noPhoto.scrollIntoViewIfNeeded();
      await shot(page, `hotels-results-${width}`);
      if (width < 768) {
        await page.getByRole("button", { name: "Show more hotels (25 left)" }).click();
        await expect(rooms).toHaveCount(40);
        await page.getByRole("button", { name: "Show more hotels (5 left)" }).click();
        await expect(rooms).toHaveCount(45);
        await page.getByLabel("Sort hotels").selectOption("price-asc");
        await expect(rooms).toHaveCount(20);
      }
    });
  });
}

for (const width of [360, 390, 768]) {
  test(`group results: a route with fares on one date only, long city names, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    // Stops with long city names, both ways, all leaving on one date.
    await mock(page, [fare("one", "LHE - JED", 120_000, [["LHE", "KUL", "2027-01-05", "01:00", "08:15"], ["KUL", "JED", "2027-01-05", "12:00", "18:00"],
      ["JED", "AUH", "2027-01-15", "05:00", "09:00", "return"], ["AUH", "LHE", "2027-01-15", "12:00", "16:00", "return"]])]);
    await page.goto("/group-ticketing/results?from=LHE&to=JED");
    await expect(page.locator("button[data-selected]")).toHaveText([/5 Jan.*120,000/]);
    for (const leg of await page.getByTestId("group-leg").filter({ visible: true }).all()) {
      expect(await leg.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(await sideScroll(page)).toBe(0);
    await shot(page, `group-one-date-${width}`);
  });
}

/** Floating (fixed) buttons that cross anything in a hotel card (#459). */
const covered = (page: Page) => page.evaluate(() => {
  const floating = [...document.querySelectorAll<HTMLElement>('a[aria-label="Chat with Travelian on WhatsApp"], button[aria-label="Move to top"]')]
    .filter(el => getComputedStyle(el).position === "fixed" && el.getClientRects().length);
  const content = [...document.querySelectorAll<HTMLElement>("main .shadow-card p, main .shadow-card h2, main .shadow-card h3, main .shadow-card a, main .shadow-card span")]
    .filter(el => el.getClientRects().length && !el.closest("aside"));
  const cross = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  return floating.flatMap(f => content.filter(c => !c.contains(f) && cross(f.getBoundingClientRect(), c.getBoundingClientRect())).map(c => c.textContent));
});

for (const width of [360, 390, 768]) {
  test(`hotel results ${width}px: floating buttons never cover a card`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mock(page);
    await page.goto("/hotels-search?location=Dubai&checkIn=2099-02-10&checkOut=2099-02-13&adults=2&rooms=1");
    await expect(page.getByText("45 properties found")).toBeVisible();
    const end = await page.evaluate(() => document.querySelector("footer")!.getBoundingClientRect().top + window.scrollY - window.innerHeight);
    for (let y = 0; y <= end; y += 350) {
      await page.evaluate(top => window.scrollTo({ top, behavior: "instant" }), y);
      expect(await covered(page), `scrolled to ${y}`).toEqual([]);
    }
    await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" }).filter({ visible: true })).toHaveCount(1);
  });
}
