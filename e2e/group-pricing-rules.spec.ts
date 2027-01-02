import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Pricing Rules > Group (gateway#106) at /admin/pricing?tab=rules&rules=group: rules on group fares by channel, group
// supplier, route and airline. Gateway answers are made up here; nothing reaches a real gateway. 390/768/1024/1440.
// PRICING_SHOTS_DIR saves screenshots.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.PRICING_SHOTS_DIR;

const SUPPLIERS = { suppliers: [
  { code: "southair", name: "Southair", product: "flights", status: "live", sources: [] },
  { code: "skypass", name: "Skypass", product: "groups", status: "live", sources: [] },
  { code: "fsd_ameer_e_millat", name: "FSD Ameer-e-Millat Group Ticketing", product: "groups", status: "live", sources: [] },
] };

type Rule = Record<string, unknown> & { id: string };
const ROUTE_RULE: Rule = { id: "g1", product: "groups", channel: "b2b", supplier: "fsd_ameer_e_millat", source: null, airline_code: "PK", route: "LHE-JED",
  kind: "fixed", amount_minor: -50_000, percent_bp: null, basis: "total", active: true, updated_at: "2026-12-01T10:00:00Z" };

async function open(page: Page, width: number, start: Rule[] = [], path = "/admin/pricing?tab=rules&rules=group") {
  const rules = [...start];
  const sent: { method: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (isGateway(url) || url.pathname.startsWith("/v1/")) {
      if (url.pathname === "/v1/admin/flight-pricing/suppliers") return route.fulfill({ json: SUPPLIERS });
      if (url.pathname === "/v1/admin/flight-pricing/group-routes") return route.fulfill({ json: { routes: ["ISB-RUH", "LHE-JED"] } });
      if (url.pathname === "/v1/admin/flight-pricing/rules" && request.method() === "GET") return route.fulfill({ json: { rules } });
      if (url.pathname === "/v1/admin/flight-pricing/rules" && request.method() === "POST") {
        const body = request.postDataJSON();
        sent.push({ method: "POST", body });
        const rule = { ...body, id: `r${rules.length + 1}`, updated_at: "2027-01-01T12:00:00Z" };
        rules.push(rule);
        return route.fulfill({ status: 201, json: rule });
      }
      const match = url.pathname.match(/^\/v1\/admin\/flight-pricing\/rules\/(.+)$/);
      if (match && request.method() === "PUT") {
        const body = request.postDataJSON();
        sent.push({ method: "PUT", body });
        const index = rules.findIndex(rule => rule.id === match[1]);
        rules[index] = { ...rules[index], ...body };
        return route.fulfill({ json: rules[index] });
      }
      if (match && request.method() === "DELETE") {
        sent.push({ method: "DELETE", body: match[1] });
        rules.splice(rules.findIndex(rule => rule.id === match[1]), 1);
        return route.fulfill({ json: { id: match[1], deleted: true } });
      }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pricing");
  return { sent };
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [390, 768, 1024, 1440]) {
  test(`${width}px: add, edit and delete a group rule`, async ({ page }) => {
    const { sent } = await open(page, width);
    await expect(page.getByRole("link", { name: "Group", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("No rules yet")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Supplier" })).toHaveText("Skypass");
    await expect(page.getByRole("combobox", { name: "Route" })).toHaveText("All routes");
    await expect(page.getByRole("combobox", { name: "Airline" })).toHaveText("All airlines");
    await expect(page.getByRole("combobox", { name: "Product" })).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/group-empty-${width}.png`, fullPage: true });

    await page.getByRole("combobox", { name: "Route" }).click();
    await page.getByRole("option", { name: "LHE-JED" }).click();
    await page.getByLabel("Rs per passenger").fill("1500");
    await page.getByRole("button", { name: "Save rule" }).click();
    await expect.poll(() => sent[0]).toEqual({ method: "POST", body: { product: "groups", channel: "both", supplier: "skypass", source: null,
      route: "LHE-JED", airline_code: null, kind: "fixed", amount_minor: 150_000, percent_bp: null, basis: "total", active: true } });
    const rule = page.getByTestId("group-rule");
    await expect(rule).toContainText("Skypass · Route: LHE-JED · Airline: All airlines · Channel: Both");
    await expect(rule).toContainText("+Rs 1,500 per passenger");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/group-saved-${width}.png`, fullPage: true });
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

    await rule.getByRole("button", { name: /^Edit rule/ }).click();
    await expect(page.getByRole("heading", { name: "Edit rule" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Route" })).toHaveText("LHE-JED");
    await page.getByRole("combobox", { name: "Route" }).click();
    await page.getByRole("option", { name: "All routes" }).click();
    await page.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: "Percentage (%)" }).click();
    await page.getByLabel("% per passenger").fill("-2.5");
    await expect(page.getByText("This sells below supplier price.")).toBeVisible();
    await page.getByRole("button", { name: "Update rule" }).click();
    await expect.poll(() => sent[1]?.body).toMatchObject({ route: null, kind: "percent", percent_bp: -250, amount_minor: 0 });
    await expect(rule).toContainText("-2.5% of the total fare per passenger");

    await rule.getByRole("button", { name: /^Delete rule/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Delete this rule?");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect.poll(() => sent[2]).toEqual({ method: "DELETE", body: "r1" });
    await expect(page.getByTestId("group-rule")).toHaveCount(0);
  });

  test(`${width}px: a long supplier name fits, and a route rule stays off the Flights tab`, async ({ page }) => {
    await open(page, width, [ROUTE_RULE]);
    await expect(page.getByTestId("group-rule")).toContainText("FSD Ameer-e-Millat Group Ticketing · Route: LHE-JED · Airline: PIA (PK) · Channel: B2B");
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/group-long-${width}.png`, fullPage: true });
    await page.getByRole("link", { name: "Flights", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Flight Pricing & Rules" })).toBeVisible();
    await expect(page.getByTestId("flight-rule")).toHaveCount(0);
  });

  test(`${width}px: a rule for all suppliers is chosen, never preselected, and stays off the Flights tab`, async ({ page }) => {
    const { sent } = await open(page, width);
    await expect(page.getByRole("combobox", { name: "Supplier" })).toHaveText("Skypass");
    await page.getByRole("combobox", { name: "Supplier" }).click();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/group-all-list-${width}.png` });
    await page.getByRole("option", { name: "All suppliers" }).click();
    await page.getByLabel("Rs per passenger").fill("-250");
    await page.getByRole("button", { name: "Save rule" }).click();
    await expect.poll(() => sent[0]?.body).toMatchObject({ supplier: "all", route: null, amount_minor: -25_000 });
    await expect(page.getByTestId("group-rule")).toContainText("All suppliers · Route: All routes");
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/group-all-saved-${width}.png`, fullPage: true });
    await page.getByRole("link", { name: "Flights", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Flight Pricing & Rules" })).toBeVisible();
    await expect(page.getByTestId("flight-rule")).toHaveCount(0);
  });
}
