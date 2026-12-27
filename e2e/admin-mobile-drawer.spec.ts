import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 466: the phone menu drawer closes after a page link, the X, Escape and Back, in the super admin, staff and
// agency panels. Finance and System only open and fold. Every gateway call answers 404. DRAWER_SHOTS_DIR saves shots.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.DRAWER_SHOTS_DIR;

async function signIn(page: Page, group: string, width: number) {
  await page.setViewportSize({ width, height: 844 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) return route.fulfill({ status: 404, json: { detail: "Not found." } });
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(value => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: [value], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })), group);
}

const drawer = (page: Page) => page.getByRole("dialog");
const toggle = (page: Page) => page.locator('[data-sidebar="trigger"]');
const open = async (page: Page) => { await toggle(page).click(); await expect(drawer(page)).toBeVisible(); };
/** Gone, and the page behind scrolls again (Radix's lock is released). */
async function closed(page: Page) {
  await expect(drawer(page)).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute("data-scroll-locked", /.*/);
}

for (const group of ["super_admin", "staff", "agency_owner"]) {
  test(`${group}: every menu link closes the drawer`, async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, group, 390);
    await page.goto("/admin");
    await open(page);
    await page.waitForTimeout(600); // slide-in
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/drawer-${group}-390.png`, animations: "disabled" });
    const x = await drawer(page).getByRole("button", { name: "Close menu" }).boundingBox();
    expect(Math.min(x!.width, x!.height)).toBeGreaterThanOrEqual(44);

    // The plain links, then each group's links. A group header only opens or folds: the drawer stays.
    const plain = await drawer(page).locator(".travelian-sidebar-nav a[href]").allInnerTexts();
    const headers = await drawer(page).locator(".travelian-sidebar-nav button[aria-expanded]").allInnerTexts();
    expect(plain.length).toBeGreaterThan(0);
    for (const name of plain) {
      if (!(await drawer(page).count())) await open(page);
      await drawer(page).locator(".travelian-sidebar-nav").getByRole("link", { name: name.trim(), exact: true }).click();
      await closed(page);
    }
    for (const header of headers) {
      await open(page);
      const trigger = drawer(page).locator(".travelian-sidebar-nav button[aria-expanded]", { hasText: header.trim() });
      if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
      await expect(drawer(page)).toBeVisible();
      const links = drawer(page).locator(`[id="${await trigger.getAttribute("aria-controls")}"] a[href]`);
      await expect(links.first()).toBeVisible();
      for (const name of await links.allInnerTexts()) {
        if (!(await drawer(page).count())) await open(page);
        if (await trigger.getAttribute("aria-expanded") !== "true") await trigger.click();
        await drawer(page).locator(".travelian-sidebar-nav").getByRole("link", { name: name.trim(), exact: true }).click();
        await closed(page);
      }
      // The group of the page just opened is shown open next time.
      await open(page);
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await drawer(page).getByRole("button", { name: "Close menu" }).click();
      await closed(page);
    }
  });

  test(`${group}: the page's own link, X, Escape and Back close the drawer`, async ({ page }) => {
    await signIn(page, group, 390);
    await page.goto("/admin");
    await open(page);
    await drawer(page).getByRole("link", { name: "Dashboard", exact: true }).click();
    await closed(page);
    await open(page);
    await drawer(page).getByRole("button", { name: "Close menu" }).click();
    await closed(page);
    await expect(toggle(page)).toBeFocused();
    await open(page);
    await page.keyboard.press("Escape");
    await closed(page);
    await expect(toggle(page)).toBeFocused();
    await open(page);
    await drawer(page).getByRole("link", { name: "Customers", exact: true }).click();
    await closed(page);
    await open(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin$/);
    await closed(page);
  });
}

for (const width of [768, 1024, 1440]) {
  test(`${width}px: the sidebar is beside the page, not a drawer`, async ({ page }) => {
    await signIn(page, "super_admin", width);
    await page.goto("/admin");
    await expect(page.locator(".travelian-sidebar-nav")).toBeVisible();
    await expect(drawer(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Close menu" })).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/drawer-desktop-${width}.png` });
  });
}
