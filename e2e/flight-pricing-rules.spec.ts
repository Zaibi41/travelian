import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Pricing & Revenue > Flight Pricing & Rules at /admin/pricing/flights (the old /admin/flights redirects): every flight
// supplier with its status and rule count, and rules (supplier, SooperFare source, airline): a flat Rs amount or a
// percentage of the base or total fare, per passenger. Gateway
// answers are made up here; nothing reaches a real gateway. 390/768/1024/1440. PRICING_SHOTS_DIR saves screenshots.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.PRICING_SHOTS_DIR;

const SUPPLIERS = { suppliers: [
  { code: "southair", name: "Southair", product: "flights", status: "live", sources: [] },
  { code: "sooperfare", name: "SooperFare", product: "flights", status: "live", base_fare: true, sources: [
    { code: "PK", name: "PIA" }, { code: "PA", name: "Airblue" }, { code: "PF", name: "AirSial" },
    { code: "ONEAPI", name: "OneAPI (Fly Jinnah)" }, { code: "Z8", name: "South Air" }, { code: "SABRE", name: "Sabre (GDS)" }] },
  { code: "kyte", name: "Kyte", product: "flights", status: "not_public", sources: [] },
  { code: "skypass", name: "Skypass", product: "groups", status: "live", sources: [] },
] };

type Rule = { id: string; supplier: string; source: string | null; airline_code: string | null; amount_minor: number; active: boolean; updated_at: string;
  kind?: "fixed" | "percent"; percent_bp?: number | null; basis?: "base" | "total" };
const FIXED = { kind: "fixed", percent_bp: null, basis: "total" } as const;

async function open(page: Page, width: number, path = "/admin/pricing?tab=rules", start: Rule[] = []) {
  const rules = [...start];
  const sent: { method: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (isGateway(url) || url.pathname.startsWith("/v1/")) {
      if (url.pathname === "/v1/admin/flight-pricing/suppliers") return route.fulfill({ json: SUPPLIERS });
      if (url.pathname === "/v1/admin/flight-pricing/rules" && request.method() === "GET") return route.fulfill({ json: { rules } });
      if (url.pathname === "/v1/admin/flight-pricing/rules" && request.method() === "POST") {
        const body = request.postDataJSON();
        sent.push({ method: "POST", body });
        const rule = { ...body, id: `r${rules.length + 1}`, updated_at: "2026-11-27T12:00:00Z" };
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
  await expect(page.getByRole("heading", { level: 2, name: "Flight Pricing & Rules" })).toBeVisible();
  return { rules, sent };
}

const scrollSettled = async (page: Page) => {
  let last = -1;
  await expect.poll(async () => {
    const now = await page.evaluate(() => window.scrollY + (document.querySelector("main")?.getBoundingClientRect().top ?? 0) * 1000);
    const same = now === last;
    last = now;
    return same;
  }, { intervals: [150] }).toBe(true);
};
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("the old /admin/flights and /admin/pricing/flights links open Pricing → Rules", async ({ page }) => {
  await open(page, 1440, "/admin/flights");
  await expect(page).toHaveURL(/\/admin\/pricing\?tab=rules$/);
  await page.goto("/admin/pricing/flights");
  await expect(page).toHaveURL(/\/admin\/pricing\?tab=rules$/);
});

for (const width of [390, 768, 1024, 1440]) {
  test(`${width}px: suppliers listed; add, edit and delete a -100 rule`, async ({ page }) => {
    const { sent } = await open(page, width);
    const suppliers = page.getByTestId("flight-supplier");
    await expect(suppliers).toHaveCount(4);
    await expect(suppliers.nth(0)).toContainText("Southair");
    await expect(suppliers.nth(0)).toContainText("Live");
    await expect(suppliers.nth(1)).toContainText("Sources: PIA, Airblue, AirSial, OneAPI (Fly Jinnah), South Air, Sabre (GDS)");
    await expect(suppliers.nth(2)).toContainText("Staff searches only");
    await expect(page.getByText("No rules yet")).toBeVisible();
    // Old tabs on the old system are hidden.
    for (const tab of ["Deals & Promotions", "Supplier Priority", "API Health", "Failed Searches", "Fare Simulator"]) {
      await expect(page.getByRole("tab", { name: tab })).toHaveCount(0);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/empty-${width}.png`, fullPage: true });

    // Add: SooperFare, source PIA, airline PIA, -100.
    await page.getByRole("button", { name: "Add rule for SooperFare" }).click();
    await scrollSettled(page); // "Add rule" scrolls smoothly to the form
    await page.getByLabel("Source").click();
    await page.getByRole("option", { name: "PIA" }).click();
    await page.getByRole("combobox", { name: "Airline" }).click();
    await page.getByPlaceholder("Search airline or code").fill("PK");
    await page.getByRole("option", { name: /PIA/ }).first().click();
    await page.getByLabel("Rs per passenger").fill("-100");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/form-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Save rule" }).click();
    await expect.poll(() => sent[0]).toEqual({ method: "POST", body: { product: "flights", channel: "both", supplier: "sooperfare", source: "PK", airline_code: "PK", ...FIXED, amount_minor: -10_000, active: true } });
    const rule = page.getByTestId("flight-rule");
    await expect(rule).toHaveCount(1);
    await expect(rule).toContainText("Flights · SooperFare · Source: PIA · Airline: PIA (PK) · Channel: Both");
    await expect(rule).toContainText("-Rs 100 per passenger");
    await expect(rule).toContainText("Active");
    await expect(page.getByTestId("flight-supplier").nth(1)).toContainText("1 rule");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/saved-${width}.png`, fullPage: true });
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

    // Edit: Rs 200 off, switched off.
    await rule.getByRole("button", { name: /^Edit rule/ }).click();
    await expect(page.getByRole("heading", { name: "Edit rule" })).toBeVisible();
    await page.getByLabel("Rs per passenger").fill("-200");
    await page.getByRole("switch").click();
    await page.getByRole("button", { name: "Update rule" }).click();
    await expect.poll(() => sent[1]).toEqual({ method: "PUT", body: { product: "flights", channel: "both", supplier: "sooperfare", source: "PK", airline_code: "PK", ...FIXED, amount_minor: -20_000, active: false } });
    await expect(rule).toContainText("-Rs 200 per passenger");
    await expect(rule).toContainText("Off");

    // Delete, after confirming.
    await rule.getByRole("button", { name: /^Delete rule/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Delete this rule?");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect.poll(() => sent[2]).toEqual({ method: "DELETE", body: "r1" });
    await expect(page.getByTestId("flight-rule")).toHaveCount(0);
  });
}

test("an amount of 0 or with paisa is refused before sending", async ({ page }) => {
  const { sent } = await open(page, 1440);
  await page.getByRole("button", { name: "Add rule for Southair" }).click();
  await page.getByLabel("Rs per passenger").fill("0");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByRole("alert")).toContainText("whole rupees");
  expect(sent).toHaveLength(0);
});

test("a group rule for agencies: product and channel are sent; a negative amount warns; Kyte says who its rules reach", async ({ page }) => {
  const { sent } = await open(page, 1440);
  await expect(page.getByTestId("flight-supplier").filter({ hasText: "Kyte" })).toContainText("Rules apply, but only to staff and agency searches");
  await page.getByRole("combobox", { name: "Product" }).click();
  await page.getByRole("option", { name: "Groups" }).click();
  await expect(page.getByRole("combobox", { name: "Supplier" })).toHaveText("Skypass");
  await page.getByRole("combobox", { name: "Channel" }).click();
  await page.getByRole("option", { name: "B2B" }).click();
  await page.getByLabel("Rs per passenger").fill("500");
  await expect(page.getByText("This sells below supplier price.")).toHaveCount(0);
  await page.getByLabel("Rs per passenger").fill("-500");
  await expect(page.getByText("This sells below supplier price.")).toBeVisible();
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByTestId("flight-rule")).toContainText("Groups · Skypass · Airline: Any · Channel: B2B");
  expect(sent.at(-1)?.body).toEqual({ product: "groups", channel: "b2b", supplier: "skypass", source: null, airline_code: null, ...FIXED, amount_minor: -50_000, active: true });
});

for (const width of [390, 768, 1024, 1440]) {
  test(`${width}px: a percentage rule on the base fare or the total fare, plus or minus`, async ({ page }) => {
    const { sent } = await open(page, width);
    // A flat amount has no "Apply on": it is the same on the base or the total.
    await page.getByRole("button", { name: "Add rule for SooperFare" }).click();
    await scrollSettled(page);
    await expect(page.getByRole("combobox", { name: "Apply on" })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: "Percentage (%)" }).click();
    await expect(page.getByRole("combobox", { name: "Apply on" })).toHaveText("Total fare");
    await page.getByRole("combobox", { name: "Apply on" }).click();
    await page.getByRole("option", { name: "Base fare" }).click();
    await page.getByLabel("% per passenger").fill("-5");
    await expect(page.getByText("-5 takes 5% of the base fare off; 2.5 adds 2.5%.")).toBeVisible();
    await expect(page.getByText("This sells below supplier price.")).toBeVisible();
    await expect(page.getByText(/doesn't send a base fare/)).toHaveCount(0); // SooperFare sends one
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/percent-form-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Save rule" }).click();
    await expect.poll(() => sent[0]?.body).toEqual({ product: "flights", channel: "both", supplier: "sooperfare", source: null, airline_code: null,
      kind: "percent", amount_minor: 0, percent_bp: -500, basis: "base", active: true });
    const rule = page.getByTestId("flight-rule");
    await expect(rule).toContainText("-5% of the base fare per passenger");
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

    // Edit: the form opens with the percentage; +2.5% of the total.
    await rule.getByRole("button", { name: /^Edit rule/ }).click();
    await expect(page.getByLabel("% per passenger")).toHaveValue("-5");
    await expect(page.getByRole("combobox", { name: "Apply on" })).toHaveText("Base fare");
    await page.getByRole("combobox", { name: "Apply on" }).click();
    await page.getByRole("option", { name: "Total fare" }).click();
    await page.getByLabel("% per passenger").fill("2.5");
    await expect(page.getByText("This sells below supplier price.")).toHaveCount(0);
    await page.getByRole("button", { name: "Update rule" }).click();
    await expect.poll(() => sent[1]?.body).toMatchObject({ kind: "percent", amount_minor: 0, percent_bp: 250, basis: "total" });
    await expect(rule).toContainText("+2.5% of the total fare per passenger");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/percent-saved-${width}.png`, fullPage: true });
  });
}

test("a base-fare percentage for a supplier with no base fare says it adds nothing (#300)", async ({ page }) => {
  const { sent } = await open(page, 1440);
  await page.getByRole("button", { name: "Add rule for Southair" }).click();
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Percentage (%)" }).click();
  await page.getByRole("combobox", { name: "Apply on" }).click();
  await page.getByRole("option", { name: "Base fare" }).click();
  await expect(page.getByText("Southair doesn't send a base fare, so a percentage of the base fare adds nothing to its fares.")).toBeVisible();
  await page.getByLabel("% per passenger").fill("5");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect.poll(() => sent[0]?.body).toMatchObject({ supplier: "southair", kind: "percent", percent_bp: 500, basis: "base" });
});

test("a group percentage is of the total fare, with no Apply on choice", async ({ page }) => {
  const { sent } = await open(page, 1440);
  await page.getByRole("button", { name: "Add rule for Skypass" }).click();
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Percentage (%)" }).click();
  await expect(page.getByRole("combobox", { name: "Apply on" })).toHaveCount(0);
  await page.getByLabel("% per passenger").fill("-3");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect.poll(() => sent[0]?.body).toMatchObject({ product: "groups", supplier: "skypass", kind: "percent", percent_bp: -300, basis: "total", amount_minor: 0 });
  await expect(page.getByTestId("flight-rule")).toContainText("-3% of the total fare per passenger");
});

test("a percentage of 0, over 50 or with three decimals is refused before sending", async ({ page }) => {
  const { sent } = await open(page, 1440);
  await page.getByRole("button", { name: "Add rule for Southair" }).click();
  await page.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Percentage (%)" }).click();
  for (const [value, message] of [["0", "Enter the percentage"], ["51", "at most 50%"], ["2.555", "up to two decimals"]] as const) {
    await page.getByLabel("% per passenger").fill(value);
    await page.getByRole("button", { name: "Save rule" }).click();
    await expect(page.getByRole("alert")).toContainText(message);
  }
  expect(sent).toHaveLength(0);
});
