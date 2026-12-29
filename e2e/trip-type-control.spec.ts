import { expect, test } from "@playwright/test";
import { isLocal } from "./support/gateway";

// Issue 548: One-way | Round-trip | Multi-city are three equal buttons, at least 44px tall on phones, whichever is
// selected. Nothing reaches a real gateway.
for (const width of [360, 390, 768, 1024, 1440]) {
  test(`trip type buttons are equal in size at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (isLocal(url) && !url.pathname.startsWith("/__gateway")) return route.continue();
      return route.fulfill({ status: 503, json: { detail: "test" } });
    });
    await page.goto("/");
    const group = page.getByRole("group", { name: "Trip type" });
    for (const name of ["Round-trip", "Multi-city", "One-way"]) {
      await group.getByRole("button", { name, exact: true }).click();
      await expect(group.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
      const sizes = await group.getByRole("button").evaluateAll(buttons =>
        buttons.map(button => { const box = button.getBoundingClientRect(); return `${box.width.toFixed(1)}x${box.height}`; }));
      expect(new Set(sizes).size).toBe(1);
      expect(Number(sizes[0].split("x")[1])).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
