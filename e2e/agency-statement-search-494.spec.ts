import { expect, test } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Agency statement search (travelian#494): by PNR, ticket number or passenger name, with From / To. Gateway calls are
// answered here. M494_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M494_SHOTS_DIR;
const line = (at: string, reference: string, pnr: string, passenger: string, ticket: string, balance: number) => ({
  at, kind: "booking", reference, note: "flight", debit_minor: 12_500_000, credit_minor: 0, balance_minor: balance,
  pnrs: [pnr], passengers: [passenger], ticket_numbers: [ticket],
});
const LEDGER = { currency: "PKR", billed_minor: 25_000_000, paid_minor: 0, balance_minor: 25_000_000, entries: [
  line("2026-12-20T08:00:00Z", "TRV-AAAA1111", "QWE123", "Muhammad Abdullah Chaudhry Al Hussaini", "214-1111111111", 25_000_000),
  line("2026-12-10T08:00:00Z", "TRV-BBBB2222", "ZXC789", "Ayesha Khan", "176-2222222222", 12_500_000),
] };
const WALLET = { currency: "PKR", balance_minor: 5_000_000, unpaid_holds_count: 2, unpaid_holds_minor: 25_000_000, held_minor: 5_000_000, available_minor: 0, entries: [] }; // travelian#497

for (const width of [390, 768, 1024, 1440]) {
  test(`agency statement search at ${width}px`, async ({ page }) => {
    await page.route("**/*", route => {
      const url = gatewayView(route.request().url());
      if (isGateway(url)) return route.fulfill({ json: url.pathname === "/v1/agency/ledger" ? LEDGER : url.pathname === "/v1/agency/wallet" ? WALLET : {} });
      return isLocal(url) ? route.continue() : route.fulfill({ body: "" });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
      email: "agency-test@travelian.com", groups: ["agency_owner"], name: "Agency Test", createdAt: new Date().toISOString(),
      accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
    })));
    await page.goto("/admin/finance/wallet");
    await expect(page.getByText("Due on unpaid holds:")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Held for bookings:")).toBeVisible();
    await expect(page.getByText("Available:")).toBeVisible();
    const table = page.getByRole("table", { name: "Account ledger, newest first" });
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    const search = page.getByRole("searchbox", { name: "Search" });
    for (const query of ["zxc789", "ayesha", "176-2222222222"]) {
      await search.fill(query);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("TRV-BBBB2222");
    }
    await expect(page).toHaveURL(/q=176/);
    await page.reload(); // the search stays in the address
    await expect(rows).toHaveCount(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/search-${width}.png`, fullPage: true });
    await search.fill("nobody");
    await expect(page.getByText("No lines match this search.")).toBeVisible();
    await search.fill("");
    await expect(rows).toHaveCount(2);
    await page.getByLabel("From", { exact: true }).fill("2026-12-15");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("TRV-AAAA1111");
    await expect(page.getByText("Balance owed")).toBeVisible();
    expect((await search.boundingBox())!.height).toBeGreaterThanOrEqual(width < 768 ? 44 : 32);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
