import { expect, test, type Page, type Request } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 394: no running timer on any results page; when the gateway's validity ends, one popup asks for a new
// search. Intercepted gateway answers only (made-up fares). EXPIRED_SHOTS_DIR saves screenshots.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.EXPIRED_SHOTS_DIR;
const SECONDS = 600;
const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const TIMER_TEXT = /Expires in|valid until \d\d:\d\d|\(\d\d:\d\d left\)|Search expired|Fares expired|Rates expired/;

const validity = () => ({ expires_in_seconds: SECONDS, expires_at: new Date(Date.now() + SECONDS * 1000).toISOString() });
const flight = (id: string, from: string, to: string, day: string) => ({
  id, airline_code: "PA", airline_name: "Airblue", flight_number: "PA401", departure_local: `${day}T08:00`,
  arrival_local: `${day}T09:55`, duration_minutes: 115, stops: 0, stop_cities: [],
  fares: [{ id: `${id}-a`, name: "Value", baggage: "7 kg", selling_price: rs(14_500) }],
  segments: [{ flight_number: "PA401", airline_code: "PA", airline_name: "Airblue", origin: from, destination: to,
    departure_local: `${day}T08:00`, arrival_local: `${day}T09:55`, duration_minutes: 115 }],
});
const journey = (direction: string, from: string, to: string, day: string) => ({ direction, origin: from, destination: to, flights: [flight(direction, from, to, day)] });
const SEGMENTS = encodeURIComponent(JSON.stringify([{ from: "LHE", to: "DXB", date: "2099-01-10" }, { from: "DXB", to: "KHI", date: "2099-01-17" }]));

function flights(body: { return_date?: string | null; legs?: unknown[] }) {
  const base = { search_id: "s-394", status: "complete", ...validity() };
  if (body.legs) return { ...base, journeys: [], itineraries: [{ id: "i1", flights: [flight("a", "LHE", "DXB", "2099-01-10"), flight("b", "DXB", "KHI", "2099-01-17")],
    fares: [{ id: "v", fare_ids: ["v-1", "v-2"], name: "Value", booking_mode: "hold", selling_price: rs(104_702), refundable: false, legs: [{ name: "Value" }, { name: "Value" }] }] }] };
  return { ...base, journeys: [journey("outbound", "LHE", "DXB", "2099-01-10"), ...(body.return_date ? [journey("return", "DXB", "LHE", "2099-01-17")] : [])] };
}
const groups = () => ({ ...validity(), data: [{ id: "g1", sector: "LHE - DXB", airline: "PF", tickets: [{ id: "t1", sector: "LHE - DXB", airline: "PF",
  departure_date: "2099-01-10", remaining: 9, can_hold: true, stock: "supplier", selling_price: rs(68_000) }] }] });
const hotels = () => ({ search_id: "h-394", status: "complete", destination: "Dubai", ...validity(), hotels: [{ id: "h1", name: "Samaya Hotel", city: "Dubai",
  rates: [{ id: "r1", room_type: "Junior Suite", board: "Room only", nights: 2, cancellation: "non_refundable", total: rs(90_000), per_night: rs(45_000) }] }] });

const SEARCH_PATHS = /\/(flights|group-ticketing|hotels)\/search$/;

async function open(page: Page, url: string, { role, width = 1440 }: { role?: string; width?: number } = {}) {
  const searches: Request[] = [];
  await page.clock.install({ time: new Date("2026-12-20T09:00:00+05:00") });
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  await page.route("**/*", route => {
    const target = gatewayView(route.request().url());
    if (isGateway(target)) {
      if (SEARCH_PATHS.test(target.pathname)) {
        searches.push(route.request());
        const json = target.pathname.includes("group") ? groups() : target.pathname.includes("hotels") ? hotels() : flights(route.request().postDataJSON() ?? {});
        return route.fulfill({ json });
      }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(target) ? route.continue() : route.fulfill({ json: {} });
  });
  if (role) await page.addInitScript(group => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "expiry-test@travelian.com", groups: [group], name: "Expiry Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 86_400_000,
  })), role);
  await page.goto(url);
  return searches;
}

const popup = (page: Page) => page.getByRole("alertdialog", { name: "Your search has expired" });
const expire = (page: Page) => page.clock.fastForward("10:05");
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const results = async (page: Page) => expect(page.getByText(/PKR 14,500|PKR 29,000|PKR 104,702|PKR 68,000|Rs [\d,]+/).locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
const noTimer = async (page: Page) => {
  await expect(page.getByRole("timer")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(TIMER_TEXT);
};

/** Results, no timer; time passes; the popup; "Search again" asks for exactly the same search and the page works again. */
async function expireAndSearchAgain(page: Page, searches: Request[], shot?: string) {
  await results(page);
  await noTimer(page);
  await page.clock.fastForward("08:00");
  await expect(popup(page)).toHaveCount(0);
  await expire(page);
  await expect(popup(page)).toBeVisible();
  await expect(popup(page)).toContainText("Prices may have changed");
  await expect(popup(page)).toContainText("Fares and rooms change often. Search again to see current prices for the same trip.");
  await expect(popup(page).getByRole("button", { name: "Search again" })).toBeFocused();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (SHOTS && shot) await page.screenshot({ path: `${SHOTS}/${shot}.png`, animations: "disabled" });
  const before = searches.length;
  await popup(page).getByRole("button", { name: "Search again" }).click();
  await expect(popup(page)).toHaveCount(0);
  await results(page);
  expect(searches.length).toBe(before + 1);
  expect(searches[before].postDataJSON()).toEqual(searches[before - 1].postDataJSON());
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).pointerEvents)).not.toBe("none");
}

const PUBLIC = {
  "one-way": "/flights-search?from=LHE&to=DXB&depart=2099-01-10&trip=oneway&adults=2&children=1&cabin=Business",
  "round-trip": "/flights-search?from=LHE&to=DXB&depart=2099-01-10&return=2099-01-17&trip=roundtrip&adults=1",
  "multi-city": `/flights-search?from=LHE&to=DXB&depart=2099-01-10&trip=multicity&segments=${SEGMENTS}&adults=1`,
  "group results": "/group-ticketing/results?from=LHE&to=DXB&adults=1",
};
for (const [name, url] of Object.entries(PUBLIC)) {
  test(`website ${name}: no timer, popup when the time is up, Search again repeats the search`, async ({ page }) => {
    await expireAndSearchAgain(page, await open(page, url), `public-${name.replace(" ", "-")}-1440`);
  });
}

for (const [role, label] of [["super_admin", "Super Admin"], ["agency_owner", "Agency Owner"]]) {
  const admin = {
    "one-way": "tab=flights&from=LHE&to=DXB&date=2099-01-10&adults=1",
    "round-trip": "tab=flights&trip=roundtrip&from=LHE&to=DXB&date=2099-01-10&return=2099-01-17&adults=1",
    "group ticketing": "tab=group-ticketing&from=LHE&to=DXB&adults=1",
    hotels: "tab=hotels&dest=Dubai&dk=region&did=6053839&in=2099-01-10&out=2099-01-12",
  };
  for (const [name, query] of Object.entries(admin)) {
    test(`${label} ${name}: popup, Search again, Back to home is New Booking`, async ({ page }) => {
      const searches = await open(page, `/admin/bookings/new?${query}`, { role });
      await expireAndSearchAgain(page, searches, `${role}-${name.replace(" ", "-")}-1440`);
      await page.clock.fastForward("10:05");
      await popup(page).getByRole("button", { name: "Back to home" }).click();
      await expect(page).toHaveURL(/\/admin\/bookings\/new$/);
      await expect(popup(page)).toHaveCount(0);
    });
  }
}

test("website: Back to home opens the public home page", async ({ page }) => {
  await open(page, PUBLIC["one-way"]);
  await results(page);
  await expire(page);
  await popup(page).getByRole("button", { name: "Back to home" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test("agency results at /admin/flights-search: popup, Back to home is New Booking", async ({ page }) => {
  const searches = await open(page, "/admin/flights-search?from=LHE&to=DXB&depart=2099-01-10&adults=1", { role: "agency_owner" });
  await expireAndSearchAgain(page, searches, "agency-flights-search-1440");
  await page.clock.fastForward("10:05");
  await popup(page).getByRole("button", { name: "Back to home" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings\/new$/);
});

for (const url of [PUBLIC["one-way"], "/admin/bookings/new?tab=flights&from=LHE&to=DXB&date=2099-01-10&adults=1"]) {
  test(`${url.startsWith("/admin") ? "admin" : "website"}: a background tab or a sleeping computer shows the popup on return`, async ({ page }) => {
    await open(page, url, url.startsWith("/admin") ? { role: "super_admin" } : {});
    await results(page);
    await page.clock.pauseAt(new Date("2026-12-20T09:05:00+05:00"));  // timers stop
    await page.clock.setSystemTime(new Date("2026-12-20T11:00:00+05:00"));  // the clock moves on without them
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(popup(page)).toBeVisible();
  });
}

for (const width of [390, 768, 1440]) {
  test(`popup at ${width}px: centred, above Flight Details, only its buttons close it`, async ({ page }) => {
    await open(page, PUBLIC["one-way"], { width });
    await results(page);
    await page.getByRole("button", { name: "Flight Details" }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expire(page);
    await expect(popup(page)).toBeVisible();
    const box = (await popup(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(2);
    // On top: the point at its middle belongs to the popup, not to the window underneath.
    expect(await popup(page).evaluate(node => { const r = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
    for (const button of await popup(page).getByRole("button").all()) expect(await button.evaluate((node: HTMLElement) => node.offsetHeight)).toBeGreaterThanOrEqual(44);  // unscaled: the popup zooms in
    await expect(popup(page).getByRole("button")).toHaveText(["Search again", "Back to home"]);
    await page.keyboard.press("Tab");
    await expect(popup(page).getByRole("button", { name: "Back to home" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(popup(page).getByRole("button", { name: "Search again" })).toBeFocused();
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 5);
    await expect(popup(page)).toBeVisible();
    await page.keyboard.press("Tab");  // the click left nothing focused: Tab comes back into the popup
    expect(await popup(page).evaluate(node => node.contains(document.activeElement))).toBe(true);
    await popup(page).getByRole("button", { name: "Search again" }).focus();
    const scrolled = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 600);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/popup-over-details-${width}.png`, animations: "disabled" });
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await results(page);
    await expire(page);
    await expect(popup(page)).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/popup-${width}.png`, animations: "disabled" });
  });
}
