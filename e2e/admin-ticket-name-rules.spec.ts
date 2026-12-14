import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 333: Settings > Ticket-name rules. Intercepted gateway answers (made-up); nothing reaches a real gateway.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const RULES = [
  { airline_code: "EY", airline_name: "Etihad Airways", filler: "FNU", source: "Zaibi41/travelian#333", checked_on: "2026-12-14" },
  { airline_code: "QR", airline_name: "Qatar Airways With A Very Long Airline Name For The Layout Test", filler: "FNU",
    source: "Written reply from the supplier's airline desk, saved in the shared mailbox for later checks", checked_on: "2026-12-01" },
];

async function open(page: Page, width: number) {
  const puts: unknown[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/admin/airline-ticket-name-rules" && request.method() === "GET") return route.fulfill({ json: { rules: RULES, can_edit: true } });
      if (url.pathname.startsWith("/v1/admin/airline-ticket-name-rules/") && request.method() === "PUT") {
        puts.push({ path: url.pathname, body: request.postDataJSON() });
        return route.fulfill({ json: { ...request.postDataJSON(), airline_code: "PK", checked_on: request.postDataJSON().checked_on } });
      }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/settings");
  return puts;
}

for (const width of [390, 768, 1024, 1440]) {
  test(`ticket-name rules list and add rule fit at ${width}px`, async ({ page }) => {
    const puts = await open(page, width);
    await expect(page.getByText("Etihad Airways (EY)")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/rules-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Add rule" }).click();
    const dialog = page.getByRole("dialog", { name: "Add ticket-name rule" });
    await expect(dialog.getByRole("button", { name: "Save rule" })).toBeDisabled();
    await dialog.getByLabel("Airline code").fill("pk");
    await dialog.getByLabel("Airline name").fill("Example Air");
    await dialog.getByLabel("Source").fill("Airline desk, written reply");
    await expect(dialog.getByRole("button", { name: "Save rule" })).toBeInViewport();
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/rule-dialog-${width}.png` });
    await dialog.getByRole("button", { name: "Save rule" }).click();
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]).toMatchObject({ path: "/v1/admin/airline-ticket-name-rules/PK", body: { airline_name: "Example Air", filler: "FNU", source: "Airline desk, written reply" } });
  });
}
