import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue #161 (Group Tickets on phones): tapping a sector (or Search) scrolls to the results heading and focuses it;
// sectors are picked in the "All available sectors" popup (travelian#553).
// Intercepted gateway answers only.

const money = { amount_minor: 9_000_000, currency: "PKR" };
const ticket = (id: string, sector: string, date: string) => {
  const [origin, destination] = sector.split(" - ");
  return { id, sector, airline: "PA", tickets: [{ id: `t-${id}`, sector, airline: "PA", flight_number: "PA470", departure_date: date, departure_time: "23:00",
    remaining: 9, baggage: "20", hand_carry: "7", selling_price: money, fare_terms: { notice: "Non-refundable.", refund: "Non-refundable" },
    legs: [{ direction: "outbound", flight_number: "PA470", origin, destination, departure_date: date, departure_time: "23:00", arrival_time: "03:15" }] }] };
};
const SECTORS = ["LHE - JED", "ISB - JED", "KHI - JED", "LHE - MED", "MUX - JED", "SKT - DXB"];
const SEARCH = { data: SECTORS.flatMap((sector, index) => [ticket(`g${index}a`, sector, "2026-12-27"), ticket(`g${index}b`, sector, "2026-12-29")]) };

async function mock(page: Page) {
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/public/group-ticketing/search") return route.fulfill({ json: SEARCH });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
}

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : Promise.resolve());
const form = (page: Page) => page.locator(".unified-search-content");

for (const width of [390, 360]) {
  test.describe(`phone ${width}px`, () => {
    test.use({ viewport: { width, height: 780 }, isMobile: true, hasTouch: true });

    test("a sector tap in the popup opens its results", async ({ page }) => {
      await mock(page);
      await page.goto("/group-ticketing");
      await expect(form(page).getByRole("button", { name: /→/ })).toHaveCount(0); // no chips on the form
      await form(page).getByRole("button", { name: "All available sectors" }).tap();
      const dialog = page.getByRole("dialog", { name: "All available sectors" });
      const sectors = dialog.getByRole("button", { name: /→/ });
      await expect(sectors).toHaveCount(SECTORS.length);
      await expect.poll(async () => (await dialog.boundingBox())!.width).toBeGreaterThanOrEqual(width - 1); // full screen, once opened
      await shot(page, `after-e2e-popup-${width}`);

      await sectors.filter({ hasText: "KHI → JED" }).tap();
      await expect(page).toHaveURL(/\/group-ticketing\/results\?from=KHI&to=JED&route=KHI-JED&type=oneway/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Group fare results: KHI to JED");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  });
}
