import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Phone results and checkout (travelian #446-#453): the floating buttons never sit on cards or form fields, the filter
// bar steps aside while scrolling down, nothing in a card is clipped, and the checkout itinerary starts collapsed.
// Gateway calls are answered here. M446_SHOTS_DIR saves screenshots.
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
    // Layover text is complete, and no card content is wider than its box.
    const clipped = await page.locator('[data-testid="stop-places"]:visible').evaluateAll(all => all.filter(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1).map(el => el.textContent));
    expect(clipped).toEqual([]);
    const wide = await page.locator('[data-testid="flight-time-row"]:visible').evaluateAll(all => all.filter(el => el.scrollWidth > el.clientWidth + 1).length);
    expect(wide).toBe(0);
    await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" }).first()).toBeAttached();
  });
}

for (const width of [360, 390]) {
  test(`results ${width}px: the filter bar hides scrolling down and returns scrolling up`, async ({ page }) => {
    await mock(page, width);
    await page.goto(RESULTS);
    const bar = page.getByRole("region", { name: "Filter and sort results" });
    await expect(bar).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => window.scrollTo(0, 700));
    await page.waitForTimeout(100);
    await page.evaluate(() => window.scrollTo(0, 1100));
    await expect(bar).toHaveAttribute("data-away", "");
    // Slid up behind the header: nothing of it shows below the header.
    await expect.poll(async () => { const box = (await bar.boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(58);
    await shot(page, `results-scrolled-down-${width}`);
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect(bar).not.toHaveAttribute("data-away", "");
    await expect(bar).toBeInViewport({ ratio: 1 });
    await expect(bar.getByRole("link", { name: "Chat with Travelian on WhatsApp" })).toBeVisible();
    await shot(page, `results-scrolled-up-${width}`);
  });
}

const LONG = JSON.stringify([
  { flightNumber: "GF767", origin: "LHE", destination: "BAH", departureTime: "2026-12-08 15:10", arrivalTime: "2026-12-08 17:30" },
  { flightNumber: "TK785", origin: "BAH", destination: "IST", departureTime: "2026-12-08 23:30", arrivalTime: "2026-12-09 04:00" },
  { flightNumber: "TK1979", origin: "IST", destination: "LHR", departureTime: "2026-12-09 11:00", arrivalTime: "2026-12-09 14:15" },
]);
const booking = (stops: number, adults: number) => `/booking?${new URLSearchParams({
  type: "flight", flightId: "f1", airline: "Pakistan International Airlines", flightNo: "PK757", from: "LHE", to: "LHR", date: "Dec 08, 2026",
  cabin: "Economy", trip: "oneway", adults: String(adults), children: "0", infants: "0", price: "78155", currency: "PKR", fare: "Value",
  searchId: "s-1", fareIds: "fare-1",
  segments: JSON.stringify(JSON.parse(LONG).slice(0, stops + 1)),
})}`;

for (const [width, stops, adults] of [[360, 0, 1], [390, 1, 2], [768, 2, 4]] as const) {
  test(`checkout ${width}px, ${stops} stop(s), ${adults} traveler(s): collapsed summary and a clear form`, async ({ page }) => {
    await mock(page, width);
    await page.goto(booking(stops, adults));
    const details = page.getByRole("button", { name: "Details" });
    await expect(details).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("region", { name: "Flight", exact: true })).toBeHidden();
    await shot(page, `checkout-${width}`);
    expect((await page.locator("#passenger-0-title").boundingBox())!.y).toBeLessThan(844);
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("region", { name: "Flight", exact: true })).toBeVisible();
    await shot(page, `checkout-open-${width}`);
    await page.keyboard.press("Space");
    await expect(details).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#contact-phone")).toHaveAttribute("autocomplete", "tel-national");
    await expect(page.locator("#contact-email")).toHaveAttribute("autocomplete", "email");
    await expect(page.locator("#passenger-0-firstName")).toHaveAttribute("autocomplete", "off");
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect(page.getByRole("button", { name: "Move to top" })).toBeHidden();
    await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" })).toBeHidden();
    await shot(page, `checkout-scrolled-${width}`);
    await shot(page, `checkout-full-${width}`, true);
    // Empty form: the errors use the label's word and the page scrolls to the first one.
    await page.evaluate(() => window.scrollTo(0, 99999));
    await page.getByRole("button", { name: "Continue to review" }).click();
    await expect(page.getByText("Surname is required").first()).toBeVisible();
    await expect(page.getByText("Last name is required")).toHaveCount(0);
    await expect(page.locator("#passenger-0-title")).toBeInViewport();
    await page.waitForTimeout(800); // the smooth scroll to the first missing field
    const cnic = page.getByRole("radio", { name: "CNIC / B-form" }).first();
    await cnic.evaluate(el => { (document.activeElement as HTMLElement | null)?.blur(); el.scrollIntoView({ block: "center" }); });
    await cnic.click();
    await expect(cnic).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/shown on the/)).toContainText(adults === 1 ? "CNIC" : "passport or CNIC");
    await shot(page, `checkout-errors-${width}`);
  });
}

// #457-#459: group search and hotel search keep the floating buttons on their own strip below lg.
for (const width of [360, 390, 768]) {
  for (const path of ["/group-ticketing", "/hotels-search"]) {
    test(`${path} ${width}px: the floating buttons stay on the bottom strip`, async ({ page }) => {
      await mock(page, width);
      await page.goto(path);
      const dock = page.getByTestId("floating-dock");
      await expect(dock).toBeVisible({ timeout: 20_000 });
      const top = (await dock.boundingBox())!.y;
      await page.evaluate(() => window.scrollTo(0, 800));
      const whatsapp = page.getByRole("link", { name: "Chat with Travelian on WhatsApp" });
      expect((await whatsapp.boundingBox())!.y).toBeGreaterThanOrEqual(top);
      const up = page.getByRole("button", { name: "Move to top" });
      if (await up.isVisible()) {
        const [a, b] = [(await up.boundingBox())!, (await whatsapp.boundingBox())!];
        expect(a.y).toBeGreaterThanOrEqual(top);
        expect(a.x + a.width).toBeLessThan(b.x);
      }
      await shot(page, `dock${path.replace("/", "-")}-${width}`);
      // At the very bottom the footer ends above the strip.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.querySelector("footer")!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(top + 1);
      await shot(page, `dock-end${path.replace("/", "-")}-${width}`);
    });
  }
}

test("checkout 1440px: the itinerary is shown in full, as before", async ({ page }) => {
  await mock(page, 1440, 900);
  await page.goto(booking(2, 1));
  await expect(page.getByRole("region", { name: "Flight", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Details" })).toHaveCount(0);
  await shot(page, "checkout-1440");
});
