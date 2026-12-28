import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 467: the admin on phones: 44px controls, no sideways page scroll, tabs without a scrollbar, wide tables as
// stacked rows, and tabs with no endpoint hidden. Local-only session; gateway calls not listed here answer 404.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });
const LONG = "Muhammad Abdullah Rehmanullah";
const person = { id: "p1", title: "MR", first_name: LONG, last_name: "Khan Durrani", phone: "+923001234567",
  email: "a.very.long.email.address@example-travels.com", documents: [], passport_single_name: false };
const JSON_FOR: Record<string, unknown> = {
  "/v1/admin/customers": { results: [person], can_manage: true, can_add_document: true, can_merge: true },
  "/v1/admin/customers/recent": { results: [person], can_manage: true, can_add_document: true, can_merge: true },
};

async function open(page: Page, path: string, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      const body = JSON_FOR[url.pathname];
      return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
}

/** Visible buttons, fields and tabs under 44px high. */
const small = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(
  "header button, main button, main [role=tab], main input:not([type=checkbox]):not([type=radio]):not([type=file]), main nav a"))
  .filter(el => !el.closest(".sr-only, [aria-hidden=true]") && !["checkbox", "radio", "switch"].includes(el.getAttribute("role") ?? ""))
  .map(el => ({ name: (el.getAttribute("aria-label") || el.textContent || "").trim(), height: el.getBoundingClientRect().height }))
  .filter(el => el.height > 0 && el.height < 43.5));
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [390, 768]) {
  for (const path of ["/admin/bookings/new?tab=group-ticketing", "/admin/customers", "/admin/finance/accounts-ledgers", "/admin/payments", "/admin/system/logs?tab=errors"]) {
    test(`${path} at ${width}px: 44px controls and no sideways page scroll`, async ({ page }) => {
      await open(page, path, width);
      await page.waitForTimeout(800);
      expect(await small(page)).toEqual([]);
      expect(await overflow(page)).toBe(0);
    });
  }
}

test("phone: customers are stacked rows, Group Tickets fits one line, endpoint-less tabs are hidden", async ({ page }) => {
  await open(page, "/admin/customers");
  await expect(page.getByRole("link", { name: "Customers" }).last()).toBeVisible();
  await expect(page.getByRole("link", { name: "Communications" })).toHaveCount(0);
  const table = page.locator("table.stack-rows");
  await expect(table).toContainText(LONG);
  expect(await table.evaluate(node => node.parentElement!.scrollWidth - node.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "test-results/customers-467-390.png", fullPage: true });
  await page.goto("/admin/bookings/new?tab=group-ticketing");
  const tab = page.getByRole("link", { name: "Group Tickets", exact: true });
  expect((await tab.boundingBox())!.height).toBeLessThanOrEqual(52);
  await page.goto("/admin/bookings");
  await expect(page.getByRole("navigation", { name: "Bookings", exact: true }).getByRole("link", { name: "Group Tickets" })).toBeVisible();
  for (const name of ["Hotels", "Inquiries & Requests"]) await expect(page.getByRole("navigation", { name: "Bookings", exact: true }).getByRole("link", { name })).toHaveCount(0);
  expect(await page.locator(".tab-strip").first().evaluate(node => getComputedStyle(node).scrollbarWidth)).toBe("none");
});
