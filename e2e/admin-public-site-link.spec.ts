import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue #433: the user menu's "View public site" opens https://travelian.pk in a new tab (rel noopener) for staff
// and agency users alike, whichever site address the menu is opened on. Local-only session; gateway calls answer 404.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

async function open(page: Page, group: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) return route.fulfill({ status: 404, json: { detail: "Not found." } });
    return isLocal(url) ? route.continue() : route.fulfill({ json: { items: [], groups: [], results: [] } });
  });
  await page.addInitScript(g => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: [g], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })), group);
  await page.goto("/admin");
  await page.getByRole("button", { name: /Open account menu/ }).click();
  return page.getByRole("menuitem", { name: "View public site" });
}

for (const [group, width] of [["super_admin", 1440], ["agency_owner", 390]] as const) {
  test(`${group} at ${width}px: View public site opens travelian.pk in a new tab`, async ({ page }) => {
    const item = await open(page, group, width);
    await expect(item).toBeVisible();
    await expect(item).toHaveAttribute("href", "https://travelian.pk");
    await expect(item).toHaveAttribute("target", "_blank");
    await expect(item).toHaveAttribute("rel", /noopener/);
    await page.screenshot({ path: `/tmp/claude-1000/s/354302340673/scratchpad/menu-${width}.png` });
  });
}
