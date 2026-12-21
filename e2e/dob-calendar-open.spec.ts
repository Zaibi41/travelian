import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// #429: the Date of birth field opens its calendar from a click on the text or the icon, and from Enter / Space; Escape
// closes it; typing a date still works. Adult, Child and Infant forms, at phone, tablet and desktop widths.
const FLIGHT = {
  type: "flight", flightId: "f1", airline: "Example Air", flightNo: "EX786", from: "LHE", to: "DXB", date: "Dec 08, 2026",
  cabin: "Economy", trip: "oneway", adults: "1", children: "1", infants: "1", price: "45000", currency: "PKR", fare: "Value",
  searchId: "s-1", fareIds: "fare-1",
};
const query = new URLSearchParams(FLIGHT).toString();
const shots = process.env.DOB_SHOTS;

async function mockGateway(page: Page) {
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname.endsWith("/payment-methods")) return route.fulfill({ json: { card: false, bank_transfer: false, jazzcash: false, flights: false } });
      if (url.pathname.includes("/documents")) return route.fulfill({ json: { documents: [] } });
      return route.fulfill({ json: {} });
    }
    return isLocal(route.request().url()) ? route.continue() : route.fulfill({ json: { items: [], groups: [], results: [] } });
  });
}

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
  test(`date of birth opens from the whole field at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockGateway(page);
    await page.goto(`/booking?${query}`);
    for (const index of [0, 1, 2]) {
      const dob = page.locator(`#passenger-${index}-dob`);
      await dob.evaluate(el => el.scrollIntoView({ block: "center" }));
      const calendar = page.locator('[role="dialog"][data-state="open"]');
      // Click on the text.
      await dob.click();
      await expect(calendar).toBeVisible();
      const box = await calendar.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(height);
      if (shots) await page.screenshot({ path: `${shots}-${width}-${index}-text.png` });
      // Typing keeps working while it is open.
      await page.keyboard.type("14031990");
      await expect(dob).toHaveValue("14/03/1990");
      await expect(dob).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(calendar).toHaveCount(0);
      await dob.fill("");
      // Click on the icon.
      await page.locator(`#passenger-${index}-dob`).locator("xpath=..").getByRole("button", { name: "Open calendar" }).click();
      await expect(calendar).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(calendar).toHaveCount(0);
      // Keyboard.
      await dob.focus();
      await page.keyboard.press("Enter");
      await expect(calendar).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(calendar).toHaveCount(0);
      await dob.focus();
      await page.keyboard.press("Space");
      await expect(calendar).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(calendar).toHaveCount(0);
      // A second click on the text while open keeps it open.
      await dob.click();
      await dob.click();
      await expect(calendar).toBeVisible();
      await page.keyboard.press("Escape");
    }
  });
}
