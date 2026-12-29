import { expect, test, type Page } from "@playwright/test";
import { isLocal } from "./support/gateway";

// Issue 549: on phones each multi-city flight's From and To are laid out like One-way's, with its own swap button.
// Nothing reaches a real gateway.

const card = (page: Page) => page.locator(".travelian-search-card");
const origins = (page: Page) => card(page).getByRole("combobox", { name: "Origin" });
const destinations = (page: Page) => card(page).getByRole("combobox", { name: "Destination" });
const swap = (page: Page, flight: number) => card(page).getByRole("button", { name: `Swap origin and destination of Flight ${flight}` });

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (isLocal(url) && !url.pathname.startsWith("/__gateway")) return route.continue();
    return route.fulfill({ status: 503, json: { detail: "test" } });
  });
  await page.goto("/");
}

/** The From and To boxes, and how far the swap button's centre is above the To box. */
async function layout(page: Page, leg: number, button: ReturnType<typeof swap>) {
  const from = (await origins(page).nth(leg).boundingBox())!;
  const to = (await destinations(page).nth(leg).boundingBox())!;
  const round = (await button.boundingBox())!;
  return { x: from.x, width: from.width, toX: to.x, toWidth: to.width, gap: to.y - from.y - from.height,
    buttonX: round.x, aboveTo: to.y - round.y - round.height / 2 };
}

async function choose(page: Page, field: ReturnType<typeof origins>, code: string, sheetName: string) {
  const sheet = page.getByRole("dialog", { name: sheetName });
  await page.waitForTimeout(300);
  if (!(await sheet.isVisible())) await field.click();
  await sheet.getByRole("combobox").fill(code.toLowerCase());
  await sheet.getByRole("option", { name: new RegExp(code) }).first().click();
  await page.waitForTimeout(400);
  // Choosing a destination opens the date next (#148); close it.
  if (await page.getByRole("dialog", { name: "Select flight date" }).isVisible()) await page.keyboard.press("Escape");
}

for (const width of [360, 390]) {
  test(`multi-city From and To match One-way at ${width}px`, async ({ page }) => {
    await open(page, width);
    const oneWay = await layout(page, 0, card(page).getByRole("button", { name: "Swap origin and destination", exact: true }));
    await card(page).getByRole("button", { name: "Multi-city", exact: true }).click();
    await card(page).getByRole("button", { name: "Add Flight" }).click();
    await card(page).getByRole("button", { name: "Add Flight" }).click();
    for (const leg of [0, 1, 2, 3]) {
      const flight = await layout(page, leg, swap(page, leg + 1));
      for (const key of Object.keys(oneWay) as (keyof typeof oneWay)[]) expect(Math.abs(flight[key] - oneWay[key]), `Flight ${leg + 1} ${key}`).toBeLessThanOrEqual(1);
    }
    await card(page).getByRole("button", { name: "Remove Flight 4" }).click();
    await expect(card(page).getByRole("button", { name: /^Swap origin and destination of Flight/ })).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("swap changes only its own flight, keeps messages with their fields and the next From pre-filled", async ({ page }) => {
  await open(page, 390);
  await card(page).getByRole("button", { name: "Multi-city", exact: true }).click();
  await choose(page, origins(page).first(), "LHE", "Where from?");
  await choose(page, destinations(page).first(), "DXB", "Where to?");
  await expect(origins(page).nth(1)).toHaveValue("DXB Dubai");

  await swap(page, 1).click();
  await expect(origins(page).first()).toHaveValue("DXB Dubai");
  await expect(destinations(page).first()).toHaveValue("LHE Lahore");
  await expect(origins(page).nth(1)).toHaveValue("LHE Lahore");
  await expect(destinations(page).nth(1)).toHaveValue("");

  // Flight 2 has no destination: its message follows the empty field across a swap.
  await card(page).getByRole("button", { name: "Search Flights" }).click();
  await page.keyboard.press("Escape");
  const flight2 = card(page).getByRole("region", { name: "Flight 2" });
  await expect(flight2.getByText("Choose a destination")).toBeVisible();
  await swap(page, 2).click();
  await expect(destinations(page).nth(1)).toHaveValue("LHE Lahore");
  await expect(flight2.getByText("Choose an origin")).toBeVisible();
  await expect(flight2.getByText("Choose a destination")).toHaveCount(0);
  await expect(origins(page).first()).toHaveValue("DXB Dubai");
  await expect(destinations(page).first()).toHaveValue("LHE Lahore");
});

for (const width of [768, 1440]) {
  test(`no per-flight swap button at ${width}px`, async ({ page }) => {
    await open(page, width);
    await card(page).getByRole("button", { name: "Multi-city", exact: true }).click();
    await expect(card(page).getByRole("button", { name: /^Swap origin and destination of Flight/ })).toHaveCount(0);
  });
}
