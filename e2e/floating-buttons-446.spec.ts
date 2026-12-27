import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Results below desktop (travelian #446): the floating buttons never sit on a result card. Phones have WhatsApp in the
// filter bar; tablets have the buttons on the left. Gateway calls are answered here. M446_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M446_SHOTS_DIR;
const shot = async (page: Page, name: string, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const seg = (n: string, o: string, d: string, dep: string, arr: string, m: number, layover?: number) =>
  ({ flight_number: n, origin: o, destination: d, departure_local: dep, arrival_local: arr, duration_minutes: m, ...(layover ? { layover_minutes: layover } : {}) });
const fares = (id: string, prices: number[]) => prices.map((p, i) => ({ id: `${id}-${i}`, name: ["Eco Fly", "Extra Fly", "Prime Fly", "Business"][i], baggage: "7+20 kg", selling_price: rs(p) }));
const TK = { id: "o1", airline_code: "TK", airline_name: "Turkish Airlines", flight_number: "TK715 / TK1979", departure_local: "2026-12-08T15:10",
  arrival_local: "2026-12-09T14:15", duration_minutes: 1685, stops: 2, stop_cities: ["BAH", "IST"],
  segments: [seg("GF767", "LHE", "BAH", "2026-12-08T15:10", "2026-12-08T17:30", 260), seg("TK785", "BAH", "IST", "2026-12-08T23:30", "2026-12-09T04:00", 270, 360),
    seg("TK1979", "IST", "LHR", "2026-12-09T11:00", "2026-12-09T14:15", 255, 420)],
  fares: fares("o1", [496_150, 520_000, 610_000, 900_000]) };
const QR = { id: "o2", airline_code: "QR", airline_name: "Qatar Airways", flight_number: "QR629 / QR3", departure_local: "2026-12-08T04:10",
  arrival_local: "2026-12-08T13:00", duration_minutes: 830, stops: 1, stop_cities: ["KUL"],
  segments: [seg("QR629", "LHE", "KUL", "2026-12-08T04:10", "2026-12-08T06:00", 230), seg("QR3", "KUL", "LHR", "2026-12-08T09:55", "2026-12-08T13:00", 480, 235)],
  fares: fares("o2", [310_000]) };
const PK = { id: "o3", airline_code: "PK", airline_name: "Pakistan International Airlines", flight_number: "PK757", departure_local: "2026-12-08T09:00",
  arrival_local: "2026-12-08T14:00", duration_minutes: 540, stops: 0, stop_cities: [], segments: [seg("PK757", "LHE", "LHR", "2026-12-08T09:00", "2026-12-08T14:00", 540)],
  fares: fares("o3", [280_000, 300_000]) };
const BACK = { id: "r1", airline_code: "PK", airline_name: "Pakistan International Airlines", flight_number: "PK758", departure_local: "2026-12-15T16:00",
  arrival_local: "2026-12-16T05:00", duration_minutes: 480, stops: 0, stop_cities: [], segments: [seg("PK758", "LHR", "LHE", "2026-12-15T16:00", "2026-12-16T05:00", 480)],
  fares: fares("r1", [250_000]) };
const answer = (round: boolean) => ({ search_id: "s-446", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete",
  journeys: [{ direction: "outbound", origin: "LHE", destination: "LHR", flights: [TK, QR, PK] },
             ...(round ? [{ direction: "return", origin: "LHR", destination: "LHE", flights: [BACK] }] : [])] });

async function mock(page: Page, width: number, height = 844) {
  await page.setViewportSize({ width, height });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/public/flights/search") return route.fulfill({ json: answer(false) });
      if (url.pathname.endsWith("/payment-methods")) return route.fulfill({ json: { card: false, bank_transfer: false, jazzcash: false, flights: false } });
      if (url.pathname.includes("/documents")) return route.fulfill({ json: { documents: [] } });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(route.request().url()) ? route.continue() : route.fulfill({ json: { items: [], groups: [], results: [] } });
  });
}
const RESULTS = "/flights-search?from=LHE&to=LHR&depart=2026-12-08&trip=oneway&adults=1&sort=cheapest";

/** Floating (fixed) buttons that are on screen and cross anything in a result card. */
const covered = (page: Page) => page.evaluate(() => {
  const floating = [...document.querySelectorAll<HTMLElement>('a[aria-label="Chat with Travelian on WhatsApp"], button[aria-label="Move to top"]')]
    .filter(el => getComputedStyle(el).position === "fixed" && el.getClientRects().length);
  const content = [...document.querySelectorAll<HTMLElement>("main .shadow-card p, main .shadow-card button, main .shadow-card a, main .shadow-card span")]
    .filter(el => el.getClientRects().length && !el.closest("aside"));
  const cross = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const hits = floating.flatMap(f => content.filter(c => !c.contains(f) && cross(f.getBoundingClientRect(), c.getBoundingClientRect())).map(c => c.textContent));
  if (floating.length === 2 && cross(floating[0].getBoundingClientRect(), floating[1].getBoundingClientRect())) hits.push("buttons overlap");
  return hits;
});

for (const width of [360, 390, 768]) {
  test(`results ${width}px: floating buttons clear the cards, nothing is clipped`, async ({ page }) => {
    await mock(page, width);
    await page.goto(RESULTS);
    await expect(page.getByRole("button", { name: "Flight Details" }).first()).toBeVisible({ timeout: 20_000 });
    await shot(page, `results-${width}`, true);
    const height = await page.evaluate(() => document.querySelector("footer")!.getBoundingClientRect().top + window.scrollY - window.innerHeight);
    for (let y = 0; y <= height; y += 300) {
      await page.evaluate(top => window.scrollTo(0, top), y);
      expect(await covered(page), `scrolled to ${y}`).toEqual([]);
    }
    await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" }).first()).toBeAttached();
    if (width < 768) {
      await page.evaluate(() => window.scrollTo(0, 900));
      await page.waitForTimeout(100);
      await page.evaluate(() => window.scrollTo(0, 700));
      await expect(page.getByRole("region", { name: "Filter and sort results" }).getByRole("link", { name: "Chat with Travelian on WhatsApp" })).toBeInViewport();
    }
  });
}

const groupFare = (i: number) => {
  const leg = { direction: "outbound", flight_number: "PA470", origin: "LHE", destination: "JED", departure_date: `2027-01-0${i + 1}`, departure_time: "01:00", arrival_time: "04:15" };
  return { id: `g${i}`, sector: "LHE - JED", airline: "PA", tickets: [{ id: `t${i}`, sector: "LHE - JED", airline: "PA", flight_number: "PA470", departure_date: leg.departure_date,
    departure_time: leg.departure_time, remaining: 9, baggage: "20", hand_carry: "7", selling_price: rs(150_000 + i), fare_terms: { notice: "Non-refundable.", refund: "Non-refundable" }, legs: [leg] }] };
};

for (const width of [360, 390, 768]) {
  test(`group results ${width}px: floating buttons clear the cards`, async ({ page }) => {
    await mock(page, width);
    await page.route("**/*", route => new URL(gatewayView(route.request().url())).pathname === "/v1/public/group-ticketing/search"
      ? route.fulfill({ json: { data: [0, 1, 2, 3, 4].map(groupFare) } }) : route.fallback());
    await page.goto("/group-ticketing/results?from=LHE&to=JED");
    await expect(page.getByRole("button", { name: "Book", exact: true }).first()).toBeVisible({ timeout: 20_000 });
    const height = await page.evaluate(() => document.querySelector("footer")!.getBoundingClientRect().top + window.scrollY - window.innerHeight);
    for (let y = 0; y <= height; y += 200) {
      await page.evaluate(top => window.scrollTo(0, top), y);
      expect(await covered(page), `scrolled to ${y}`).toEqual([]);
    }
    await shot(page, `group-results-${width}`);
  });
}

for (const width of [360, 390, 430, 480]) {
  test(`results ${width}px: every sort label fits its button`, async ({ page }) => {
    await mock(page, width);
    for (const sort of ["cheapest", "price-desc", "duration-asc", "duration-desc", "departure-asc"]) {
      await page.goto(RESULTS.replace("sort=cheapest", `sort=${sort}`));
      const label = page.getByRole("region", { name: "Filter and sort results" }).getByRole("button", { name: /^Sort:/ }).locator("span.truncate");
      await expect(label).toBeVisible({ timeout: 20_000 });
      expect(await label.evaluate(el => el.scrollWidth - el.clientWidth), sort).toBeLessThanOrEqual(0);
    }
  });
}
