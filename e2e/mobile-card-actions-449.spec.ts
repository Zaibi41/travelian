import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Phone and tablet result cards (travelian #449): the card's buttons span its content width, and with more than two
// fares the next one shows partly. Gateway calls are answered here. M449_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M449_SHOTS_DIR;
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

for (const width of [360, 390, 768]) {
  test(`results ${width}px: buttons line up with the card, more fares are visibly there`, async ({ page }) => {
    await mock(page, width);
    await page.goto(RESULTS);
    await expect(page.getByRole("button", { name: "Flight Details" }).first()).toBeVisible({ timeout: 20_000 });
    const cardOf = (airline: string) => page.locator("main .shadow-card").filter({ hasText: airline }).filter({ has: page.getByTestId("card-actions") }).last();
    for (const airline of ["PIA", "Qatar Airways", "Turkish Airlines"]) { // 2, 1 and 4 fares
      const actions = (await cardOf(airline).getByTestId("card-actions").boundingBox())!;
      const times = (await cardOf(airline).getByTestId("flight-time-row").filter({ visible: true }).boundingBox())!;
      expect(Math.abs(actions.x + actions.width - times.x - times.width), `${airline} right edge`).toBeLessThanOrEqual(1);
      expect(actions.width, `${airline} width`).toBeGreaterThanOrEqual(times.width - 1);
      await expect(cardOf(airline).getByRole("button", { name: "Book", exact: true })).toBeVisible();
    }
    if (width < 640) {
      // Four fares: the third starts on screen and runs past the edge, so it is seen to continue.
      const third = (await cardOf("Turkish Airlines").locator("button", { hasText: "Prime Fly" }).boundingBox())!;
      expect(third.x).toBeLessThan(width - 30);
      expect(third.x + third.width).toBeGreaterThan(width - 20);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await shot(page, `results-${width}`, true);
  });
}
