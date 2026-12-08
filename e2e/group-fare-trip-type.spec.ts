import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// A one-way group fare is shown on one-way searches only: never as a fare of a round trip (it has no return).
// A group fare with a return on the searched return date is still shown on that round trip. Intercepted answers only.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const leg = (direction: string, from: string, to: string, date: string) =>
  ({ direction, flight_number: direction === "outbound" ? "PF718" : "PF719", origin: from, destination: to, departure_date: date, departure_time: "11:10", arrival_time: "13:55" });
const group = (id: string, price: number, legs: ReturnType<typeof leg>[]) => ({ id, sector: "LHE - DXB", airline: "PF", tickets: [{
  id: `t-${id}`, sector: "LHE - DXB", airline: "PF", flight_number: "PF718", departure_date: "2026-12-17", departure_time: "11:10", remaining: 9,
  baggage: "20", hand_carry: "7", selling_price: money(price), fare_terms: { notice: "Non-refundable.", refund: "Non-refundable" }, legs }] });
const GROUPS = { data: [
  group("one", 68_000, [leg("outbound", "LHE", "DXB", "2026-12-17")]),
  group("ret", 99_000, [leg("outbound", "LHE", "DXB", "2026-12-17"), leg("return", "DXB", "LHE", "2027-01-22")]),
] };
// The live AirSial flight the group fare is on (as in the reported screen), one-way or with its return.
const live = (id: string, number: string, dep: string, arr: string) => ({ id, airline_code: "PF", airline_name: "AirSial", flight_number: number,
  departure_local: dep, arrival_local: arr, duration_minutes: 225, stops: 0, stop_cities: [],
  fares: [{ id: `${id}-std`, name: "Standard", baggage: "7+20 kg", selling_price: money(59_000), booking_mode: "hold" }] });
const EMPTY = (roundTrip: boolean) => ({ search_id: "s", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), status: "complete",
  journeys: [{ direction: "outbound", origin: "LHE", destination: "DXB", flights: [live("o", "PF718", "2026-12-17T11:10", "2026-12-17T13:55")] },
    ...(roundTrip ? [{ direction: "return", origin: "DXB", destination: "LHE", flights: [live("r", "PF719", "2027-01-22T15:40", "2027-01-22T19:50")] }] : [])] });

async function open(page: Page, query: string, roundTrip: boolean) {
  await page.clock.setFixedTime(new Date("2026-12-08T09:00:00+05:00"));
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/public/group-ticketing/search") return route.fulfill({ json: GROUPS });
      if (url.pathname === "/v1/public/flights/search") return route.fulfill({ json: EMPTY(roundTrip) });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.goto(`/flights-search?${query}`);
}

test("round trip: the one-way group fare is not offered; the group fare with that return is", async ({ page }) => {
  await open(page, "from=LHE&to=DXB&depart=2026-12-17&trip=roundtrip&return=2027-01-22&adults=1&children=0&infants=0&cabin=Economy", true);
  await expect(page.getByText("PKR 99,000").locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("PKR 68,000")).toHaveCount(0);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/group-roundtrip.png`, fullPage: false });
});

test("round trip on another return date: no group fare", async ({ page }) => {
  await open(page, "from=LHE&to=DXB&depart=2026-12-17&trip=roundtrip&return=2027-01-10&adults=1&children=0&infants=0&cabin=Economy", true);
  await expect(page.getByText("PKR 118,000").locator("visible=true").first()).toBeVisible({ timeout: 20_000 });  // the live round trip
  await expect(page.getByText("PKR 68,000")).toHaveCount(0);
  await expect(page.getByText("PKR 99,000")).toHaveCount(0);
});

test("one way: the group fares are offered as before", async ({ page }) => {
  await open(page, "from=LHE&to=DXB&depart=2026-12-17&trip=oneway&adults=1&children=0&infants=0&cabin=Economy", false);
  await expect(page.getByText("PKR 68,000").locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
});
