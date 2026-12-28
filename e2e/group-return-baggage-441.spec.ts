import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 441: a return group fare with another allowance on the way back shows Outbound and Return apart (card and
// checkout); equal allowances stay one line. Intercepted gateway answers only. GB_SHOTS_DIR saves screenshots.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.GB_SHOTS_DIR;

const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const leg = (flight: string, direction: "outbound" | "return", back: boolean, bags: number[]) => ({
  direction, flight_number: flight, origin: back ? "JED" : "LHE", destination: back ? "LHE" : "JED",
  departure_date: back ? "2027-02-18" : "2027-01-29", departure_time: "10:00", arrival_date: back ? "2027-02-18" : "2027-01-29", arrival_time: "15:00",
  baggage: bags.join("+"), hand_carry: "7", baggage_label: `${[7, ...bags].join("+")} kg`,
  baggage_detail: `7 kg hand carry + ${bags.map(kg => `${kg} kg`).join(" + ")} checked`, meal: "No",
});
const group = (id: string, airline: string, flights: [string, string], back: number[]) => ({ id, sector: "LHE - JED", airline, tickets: [{
  id: `t-${id}`, sector: "LHE - JED", airline, flight_number: flights[0], departure_date: "2027-01-29", departure_time: "10:00", remaining: 5,
  selling_price: money(184_000), baggage: "23", hand_carry: "7", baggage_label: "7+23 kg", baggage_detail: "7 kg hand carry + 23 kg checked",
  fare_terms: { refund: "Non-refundable" }, legs: [leg(flights[0], "outbound", false, [23]), leg(flights[1], "return", true, back)] }] });
const GROUPS = { expires_in_seconds: 600, data: [group("g1", "SV", ["SV733", "SV732"], [23, 23]), group("g2", "PA", ["PA470", "PA471"], [23])] };
const NO_FLIGHTS = () => ({ search_id: "s-gb", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete",
  journeys: [{ direction: "outbound", origin: "LHE", destination: "JED", flights: [] }] });

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/public/flights/search") return route.fulfill({ json: NO_FLIGHTS() });
      if (url.pathname === "/v1/public/group-ticketing/search") return route.fulfill({ json: GROUPS });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.goto("/group-ticketing/results?from=LHE&to=JED&depart=2027-01-29&adults=1");
  await expect(page.getByRole("button", { name: "Flight Details" }).first()).toBeVisible({ timeout: 20_000 });
}
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const card = (page: Page, airline: string) => page.locator("main .shadow-card").filter({ has: page.getByRole("button", { name: airline, exact: true }) }).first();
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

for (const width of [390, 768, 1440]) {
  test(`${width}px: another allowance on the way back shows both directions`, async ({ page }) => {
    await open(page, width);
    const saudia = card(page, "Saudia");
    await saudia.scrollIntoViewIfNeeded();
    await expect(saudia.getByText(/Outbound: .*7\+23 kg/).locator("visible=true").first()).toBeVisible();
    const back = saudia.getByText(/Return: .*7\+23\+23 kg/).locator("visible=true").first();
    await expect(back).toBeVisible();
    // Neither line is clamped away or cut off.
    expect(await back.evaluate(el => { const box = el.parentElement!; return box.scrollHeight - box.clientHeight <= 1 && box.scrollWidth - box.clientWidth <= 1; })).toBe(true);
    await expect(card(page, "Airblue").getByText(/Return: /).locator("visible=true")).toHaveCount(0);
    await noSideScroll(page);
    await shot(page, `card-${width}`);

    await saudia.getByRole("button", { name: "Flight Details" }).click();
    const table = page.getByRole("dialog").getByRole("table", { name: "Baggage by fare" });
    await expect(table.getByRole("row", { name: /, Outbound$/ })).toContainText("23 kg");
    await expect(table.getByRole("row", { name: /, Return$/ })).toContainText("23+23 kg");
    await table.scrollIntoViewIfNeeded();
    await shot(page, `popup-${width}`);
    await page.keyboard.press("Escape");

    await saudia.getByRole("button", { name: /Select|Book/ }).locator("visible=true").first().click();
    await expect(page.getByText("Checked baggage (return)").first()).toBeAttached({ timeout: 20_000 });
    await shot(page, `checkout-${width}`);
    await noSideScroll(page);
  });
}
