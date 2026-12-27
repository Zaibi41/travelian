import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// travelian#495: Booking > Fare: reissue, void and penalty charges as their own entries. Made-up data, local-only session.
const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const profit = { selling: rs(50_000), fees_charged: rs(0), supplier_charge: rs(46_000), supplier_charge_basis: "recorded", servicing: rs(3_000),
  payment_fees: rs(0), refunds: rs(0), profit: rs(4_000), missing: [] };
const DETAIL = {
  source: "gateway_bookings", booking_id: "TRV-PE49ZP", pnr: "CAEDEC", product: "flight", customer_or_agency: "Test Customer With A Rather Long Family Name",
  statuses: { booking: "ticket_issued", payment: "paid", issuance: "issued" }, amount: rs(50_000), created_at: "2026-11-09T13:28:58Z",
  fare: { billable_price: rs(50_000), supplier_cost: rs(43_000), profit },
};
const FINANCE = { reference: "TRV-PE49ZP", payment_fees: [], refunds: [], refundable: rs(0), supplier_charges: [
  { id: "c1", amount: rs(43_000), source: "issuance", recorded_at: "2026-11-09T14:00:00Z" },
  { id: "c2", amount: rs(3_000), source: "penalty", reason: "Airline no-show penalty for a passenger who did not travel on the outbound sector", supplier_reference: "ADM-1234567890", recorded_at: "2026-11-12T09:00:00Z" },
] };

async function open(page: Page, width: number, finance: unknown = FINANCE) {
  const sent: unknown[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/admin/bookings/TRV-PE49ZP") return route.fulfill({ json: DETAIL });
      if (url.pathname === "/v1/admin/finance/bookings/TRV-PE49ZP") return route.fulfill({ json: finance });
      if (url.pathname.endsWith("/supplier-charges")) { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 201, json: finance }); }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/bookings/TRV-PE49ZP/fare");
  return sent;
}

for (const width of [1440, 1024, 768, 390]) {
  test(`charges are listed and recorded at ${width}px`, async ({ page }) => {
    const sent = await open(page, width);
    const card = page.getByRole("region", { name: "Airline charges and fees" });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText("Penalty", { exact: true })).toBeVisible();
    await expect(card.getByText("Rs 43,000")).toHaveCount(0); // the ticket's own charge is not one of these
    await expect(page.getByText("Of which reissue, void and penalty")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/servicing-${width}.png`, fullPage: true });
    await card.getByRole("button", { name: "Record charge" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByText("Choose reissue, void or penalty.")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: "Void" }).click();
    await dialog.getByLabel("Amount (Rs)").fill("1,500");
    await dialog.getByLabel("Reason").fill("Void fee");
    if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/servicing-dialog-${width}.png` });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => sent).toEqual([{ charge_type: "void", amount_minor: 150_000, reason: "Void fee", supplier_reference: null }]);
  });
}

test("nothing is offered when the gateway leaves the charges out", async ({ page }) => {
  await open(page, 1440, { reference: "TRV-PE49ZP", payment_fees: [], refunds: [], refundable: rs(0) });
  await expect(page.getByRole("region", { name: "Fare" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Airline charges and fees")).toHaveCount(0);
});
