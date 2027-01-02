import { expect, test, type Page } from "@playwright/test";
import { docsShot } from "./support/docs-shot";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// Integrations: Suppliers and Payments on the gateway. Every call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const LONG = "Dhillu & Sahi Travel Services International Private Limited of Lahore";
const row = (code: string, name: string, product: string, priority: number, extra: Record<string, unknown> = {}) => ({
  code, name, product, priority, configured: true, enabled: true, status: "live", environment: "live", health: "ok", checked_at: "2026-11-29T09:00:00Z",
  last_ok_at: "2026-11-29T09:00:00Z", failing_since: null, error: null, secret: "SUPPLIER_USERNAME, SUPPLIER_PASSWORD", public_label: null, category: null, ...extra,
});

async function open(page: Page, tab: string, { width = 1440, status = 200, withTest = false } = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  let suppliers = [
    row("southair", "Southair", "flights", 1, { health: "failing", failing_since: "2026-11-27T11:44:00Z", error: "login_failed", last_ok_at: "2026-11-27T11:30:00Z" }),
    row("sooperfare", "SooperFare", "flights", 2), row("kyte", "Kyte", "flights", 3, { health: "not_set_up", configured: false, environment: "test" }),
    row("dhillu_sahi", LONG, "groups", 1), row("ratehawk", "RateHawk", "hotels", 1, { health: "unknown" }),
    row("payfast", "PayFast", "payments", 1), row("alfalah", "Bank Alfalah", "payments", 2, { environment: "test", enabled: false }),
    ...(withTest ? [row("travelian_test", "Travelian Test", "flights", 4, { secret: "none" })] : []),
  ];
  let switches = { admin_panel: true, agencies: true, website: false, price_minor: 2000 };
  let testFares = { show: false };
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const at = url.pathname, body = request.method() === "GET" ? null : request.postDataJSON();
    if (request.method() !== "GET") sent.push({ method: request.method(), path: at, body });
    if (at === "/v1/auth/me") return route.fulfill({ json: { role: "super_admin", modules: {} } });
    if (at === "/v1/admin/suppliers" && status !== 200) return route.fulfill({ status, json: { detail: "Suppliers are not available right now. Nothing was changed." } });
    if (at === "/v1/admin/suppliers/test-flight") {
      if (request.method() === "PUT") switches = { ...switches, ...body };
      return route.fulfill({ json: switches });
    }
    if (at === "/v1/admin/suppliers/group-test-fares") {
      if (request.method() === "PUT") testFares = body;
      return route.fulfill({ json: testFares });
    }
    if (at === "/v1/admin/suppliers/order") {
      suppliers = [...body.codes.map((code: string, i: number) => ({ ...suppliers.find(s => s.code === code)!, priority: i + 1 })), ...suppliers.filter(s => s.product !== body.product)];
    } else if (at.startsWith("/v1/admin/suppliers/")) suppliers = suppliers.map(s => s.code === at.split("/").pop() ? { ...s, ...body } : s);
    if (at.startsWith("/v1/admin/suppliers")) return route.fulfill({ json: { suppliers } });
    if (at === "/v1/admin/finance/payment-accounts") return route.fulfill({ json: { accounts: [
      { id: "b1", method: "bank_transfer", label: "HBL main", active: true, bank_name: "Habib Bank Limited", account_title: "Travelian Private Limited", account_number: "1234567890123", iban: "PK36SCBL0000001123456702" },
      { id: "j1", method: "jazzcash", label: "JazzCash", active: true, account_number: "03001234567" }] } });
    if (at.endsWith("/deactivate")) return route.fulfill({ json: { id: "b1", method: "bank_transfer", label: "HBL main", active: false } });
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(`/admin/integrations?tab=${tab}`);
  return sent;
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("Suppliers: compact rows, details, order, and turning one off asks first", async ({ page }) => {
  const sent = await open(page, "suppliers");
  await expect(page.getByRole("heading", { level: 1, name: "Integrations" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Flights", "Group Tickets", "Hotels"]);
  await expect(page.getByText("Transfers")).toHaveCount(0);
  await expect(page.getByText("Secret ID")).toHaveCount(0); // closed until opened
  await page.getByRole("button", { name: "Southair", exact: true }).click();
  await expect(page.getByText("Secret ID")).toBeVisible();
  await expect(page.getByText(/login failed/)).toBeVisible();

  await page.getByRole("button", { name: "Move Kyte up" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "PUT", path: "/v1/admin/suppliers/order",
    body: { product: "flights", codes: ["southair", "kyte", "sooperfare"], expected: ["southair", "sooperfare", "kyte"] } });
  await expect(page.getByRole("button", { name: "Move Kyte down" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Move Southair up" })).toBeDisabled();

  const southair = page.getByRole("switch", { name: "Southair on or off" });
  await southair.click();
  const dialog = page.getByRole("dialog", { name: "Turn off Southair?" });
  await expect(dialog).toContainText("Bookings already made with it keep working.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(southair).toBeChecked();
  await southair.click();
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(southair).not.toBeChecked();
  expect(sent.at(-1)).toEqual({ method: "PATCH", path: "/v1/admin/suppliers/southair", body: { enabled: false } });
});

test("Suppliers: Testing / Live asks first; payment gateways have no control", async ({ page }) => {
  const sent = await open(page, "suppliers");
  const kyte = page.getByRole("switch", { name: "Kyte Testing or Live" });
  await expect(kyte).toBeChecked();
  await kyte.click();
  const dialog = page.getByRole("dialog", { name: "Switch Kyte to Testing?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(kyte).toBeChecked();
  expect(sent.filter(call => call.path.startsWith("/v1/admin/suppliers"))).toHaveLength(0);
  await kyte.click();
  await dialog.getByRole("button", { name: "Switch to Testing" }).click();
  await expect(kyte).not.toBeChecked();
  expect(sent.at(-1)).toEqual({ method: "PATCH", path: "/v1/admin/suppliers/kyte", body: { status: "testing" } });
  await page.goto("/admin/integrations?tab=payments");
  await expect(page.getByRole("switch", { name: "PayFast on or off" })).toBeVisible();
  await expect(page.getByRole("switch", { name: /Testing or Live/ })).toHaveCount(0);
});

test("Suppliers: environment only through Edit, and a group supplier's public label and category", async ({ page }) => {
  const sent = await open(page, "suppliers");
  await page.getByRole("button", { name: "Kyte", exact: true }).click();
  await page.getByRole("button", { name: "Edit environment of Kyte" }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("It doesn't change the credentials.");
  await dialog.getByRole("combobox", { name: "Environment" }).click();
  await page.getByRole("option", { name: "Live" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent.at(-1)?.body).toEqual({ environment: "live" });

  await page.getByRole("button", { name: LONG, exact: true }).click();
  await page.getByRole("button", { name: `Edit group ticketing of ${LONG}` }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Public label").fill("Umrah Groups");
  await dialog.getByLabel("Category").fill("Umrah");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Umrah Groups")).toBeVisible();
  expect(sent.at(-1)?.body).toEqual({ public_label: "Umrah Groups", category: "Umrah" });
});

test("Payments: online gateways and bank accounts (no JazzCash wallet), on and off", async ({ page }) => {
  const sent = await open(page, "payments");
  await expect(page.getByRole("switch", { name: "PayFast on or off" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Bank Alfalah on or off" })).not.toBeChecked();
  await expect(page.getByText("Habib Bank Limited")).toBeVisible();
  await expect(page.getByText(/1234567890123 · PK36/)).toBeVisible();
  await expect(page.getByText("03001234567")).toHaveCount(0);
  await page.getByRole("switch", { name: "HBL main on or off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  await expect.poll(() => sent.at(-1)?.path).toBe("/v1/admin/finance/payment-accounts/b1/deactivate");
});

test("Suppliers: a failure shows a clear message", async ({ page }) => {
  await open(page, "suppliers", { status: 503 });
  await expect(page.getByText("Suppliers couldn't be loaded")).toBeVisible({ timeout: 15_000 });
});

for (const width of [1440, 1024, 768, 390]) {
  test(`Integrations fits at ${width}px`, async ({ page }) => {
    await open(page, "suppliers", { width });
    await page.getByRole("button", { name: LONG, exact: true }).click();
    await page.getByRole("button", { name: "Southair", exact: true }).click();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expectReadableText(page);
    await docsShot(page, `integrations-suppliers-${width}`);
    await page.goto("/admin/integrations?tab=payments");
    await expect(page.getByText("Habib Bank Limited")).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await docsShot(page, `integrations-payments-${width}`);
  });
}

test("Suppliers: the Testing card has the test flight switches and Show test fares, the website one asks first, nothing overflows", async ({ page }) => {
  const sent = await open(page, "suppliers", { withTest: true });
  const card = page.getByRole("region", { name: "Testing" });
  await expect(card).toBeVisible();
  await expect(page.getByRole("switch", { name: "Travelian Test Testing or Live" })).toHaveCount(0); // no status for it any more
  await expect(card.getByRole("switch", { name: "Test flight on Admin panel" })).toBeChecked();
  await expect(card.getByRole("switch", { name: "Test flight on Public website" })).not.toBeChecked();
  await card.getByRole("switch", { name: "Test flight on Agency accounts" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "PUT", path: "/v1/admin/suppliers/test-flight", body: { agencies: false } });
  await card.getByRole("switch", { name: "Test flight on Public website" }).click();
  const dialog = page.getByRole("dialog", { name: "Show the test flight on the public website?" });
  await expect(dialog).toContainText("Real customers will see a Rs 20 test flight");
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(card.getByRole("switch", { name: "Test flight on Public website" })).toBeChecked();
  const fares = card.getByRole("switch", { name: "Show test fares" });
  await expect(fares).not.toBeChecked();
  await fares.click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "PUT", path: "/v1/admin/suppliers/group-test-fares", body: { show: true } });
  await expect(fares).toBeChecked();
  for (const width of [1440, 768, 390]) {
    await docsShot(page, `integrations-testing-${width}`);
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBe(0);
  }
});
