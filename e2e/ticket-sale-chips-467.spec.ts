import { expect, test } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Issue 467: on phones the Channel chips of Ticket Sale Entry sit in an even row of 44px targets. Since issue 583 the
// entry is in tabs and "Purchased from" is a list.
// Local-only session and made-up gateway answers. SHOT_DIR saves screenshots.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const JSON_FOR: Record<string, unknown> = {
  "/v1/admin/finance/ticket-sales/options": { is_finance: true, accounts: [], partners: [], suppliers: [] },
  "/v1/admin/finance/ticket-sales": { can_confirm: true, can_edit: true, items: [] },
  "/v1/admin/finance/ticket-sales/preview": { profit: rs(0), due: rs(0), problems: [], confirmed_on_save: true, effects: [] },
};

for (const width of [360, 390, 768, 1024, 1440]) {
  test(`Ticket Sale Entry chips at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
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
    await page.goto("/admin/finance/ticket-sales");
    const form = page.getByRole("form", { name: "Ticket Sale Entry" });
    await expect(form).toBeVisible({ timeout: 20_000 });
    for (const [name, perRow] of [["Channel", 3]] as const) {
      const group = form.getByRole("radiogroup", { name });
      const boxes = await group.getByRole("radio").evaluateAll(els => els.map(el => {
        const box = el.getBoundingClientRect();
        return { top: Math.round(box.top), width: Math.round(box.width), height: box.height, clipped: el.scrollWidth > el.clientWidth + 1 };
      }));
      console.log(width, name, JSON.stringify(boxes));
      if (process.env.SHOT_DIR) await group.locator("..").screenshot({ path: `${process.env.SHOT_DIR}/chips-${width}-${name.split(" ")[0]}.png` });
      if (width >= 640) continue;
      expect(boxes.every(box => box.height >= 43.5 && !box.clipped)).toBe(true);
      expect(Math.max(...boxes.map(box => box.width)) - Math.min(...boxes.map(box => box.width))).toBeLessThanOrEqual(1);
      expect(boxes.filter(box => box.top === boxes[0].top)).toHaveLength(perRow);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/page-${width}.png`, fullPage: true, animations: "disabled" });
  });
}
