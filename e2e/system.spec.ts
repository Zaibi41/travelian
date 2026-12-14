import { expect, test, type Page } from "@playwright/test";
import { docsShot } from "./support/docs-shot";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// System: Settings, Logs > Errors and Jobs on the gateway. Every call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const SETTINGS = { emails: ["ops@travelian.pk"], email_enabled: true, email_ready: true, reminder_enabled: false, reminder_hours: 24,
  reminder_text: "Dear [Passenger Name], have a safe journey.", reminder_placeholders: ["[Passenger Name]", "[Flight No.]"], updated_at: null };
const ERRORS = [
  { id: 2, at: "2026-11-29T09:00:00Z", area: "supplier", message: "Southair login failed because the supplier returned a page instead of an answer, twice", booking_reference: null, detail: "error_code: login_failed\nwhere: app.vendors.flights.southair.client:120" },
  { id: 1, at: "2026-11-29T08:00:00Z", area: "booking", message: "Group hold release failed", booking_reference: "TRV-AB12CD", detail: null },
];
const JOBS = [
  { id: "supplier_balances", name: "Supplier balance check", last_run_at: "2026-11-29T09:00:00Z", ok: false, message: "Southair didn't answer. The last known balance is shown.", next_run_at: "2026-11-29T09:30:00Z" },
  { id: "journey_reminders", name: "Safe journey reminders", last_run_at: null, ok: null, message: null, next_run_at: null },
];

async function open(page: Page, path: string, { width = 1440, emailReady = true } = {}) {
  const sent: { method: string; path: string; query: string; body: unknown }[] = [];
  let settings = { ...SETTINGS, email_ready: emailReady };
  let jobs = JOBS;
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const at = url.pathname;
    sent.push({ method: request.method(), path: at, query: url.search, body: request.postData() ? request.postDataJSON() : null });
    if (at === "/v1/auth/me") return route.fulfill({ json: { role: "super_admin", modules: {} } });
    if (at === "/v1/admin/system/notifications") {
      if (request.method() === "PUT") settings = { ...settings, ...request.postDataJSON() };
      return route.fulfill({ json: settings });
    }
    if (at.endsWith("/test-email")) return route.fulfill({ json: { sent: true, message: "Test email sent to 2 addresses." } });
    if (at === "/v1/admin/system/errors") return route.fulfill({ json: { items: ERRORS, total: 2 } });
    if (at.endsWith("/run")) jobs = jobs.map(job => job.id === "supplier_balances" ? { ...job, ok: true, message: null } : job) as typeof JOBS;
    if (at.startsWith("/v1/admin/system/jobs")) return route.fulfill({ json: { jobs, failed: 1 } });
    if (at === "/v1/admin/airline-ticket-name-rules") return route.fulfill({ json: { rules: [], can_edit: true } });  // issue 333: a card on Settings
    if (at === "/v1/admin/finance/audit-log") return route.fulfill({ json: { entries: [], total: 0, names: {}, people: [] } });
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  return sent;
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("Settings: the saved email, several emails, the reminder text follows the lead time, Save sticks to the bottom", async ({ page }) => {
  const sent = await open(page, "/admin/system/settings");
  const save = page.getByRole("button", { name: "Save Settings" });
  await expect(page.getByLabel("Admin notification email", { exact: true })).toHaveValue("ops@travelian.pk");
  await expect(save).toBeInViewport();
  await expect(save).toBeDisabled();
  await expect(page.getByText(/SMS|Twilio/)).toHaveCount(0);
  await page.getByRole("button", { name: "Add email" }).click();
  await page.getByLabel("Admin notification email 2").fill("wrong");
  await save.click();
  await expect(page.getByRole("alert")).toHaveText("wrong isn't a valid email address.");
  await page.getByLabel("Admin notification email 2").fill("admin@travelian.pk");
  await page.getByLabel("Reminder lead time (hours)").fill("6");
  await expect(page.getByText("Email the customer one safe journey message 6 hours before the flight.")).toBeVisible();
  await page.getByLabel("Enable reminders").click();
  await expect(page.getByRole("button", { name: "Send test" })).toBeDisabled(); // only what is saved is tested
  await save.click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  expect(sent.find(call => call.method === "PUT")?.body).toEqual({ emails: ["ops@travelian.pk", "admin@travelian.pk"], email_enabled: true,
    reminder_enabled: true, reminder_hours: 6, reminder_text: SETTINGS.reminder_text });
  await page.getByRole("button", { name: "Send test" }).click();
  await expect(page.getByText("Test email sent to 2 addresses.")).toBeVisible();
});

test("Settings: says when email isn't switched on on the server", async ({ page }) => {
  await open(page, "/admin/system/settings", { emailReady: false });
  await expect(page.getByText("Email isn't switched on on the server")).toBeVisible();
});

test("Logs > Errors: area filter in the URL, booking link, details", async ({ page }) => {
  const sent = await open(page, "/admin/system/logs?tab=errors&area=supplier");
  await expect(page.getByText("Group hold release failed")).toBeVisible();
  expect(sent.find(call => call.path === "/v1/admin/system/errors")?.query).toContain("area=supplier");
  await expect(page.getByRole("link", { name: "TRV-AB12CD" })).toHaveAttribute("href", "/admin/bookings/TRV-AB12CD");
  await page.getByRole("button", { name: "View details" }).click();
  await expect(page.getByText(/where: app\.vendors/)).toBeVisible();
});

test("Logs > Jobs: last result and Run now", async ({ page }) => {
  const sent = await open(page, "/admin/system/logs?tab=jobs");
  await expect(page.getByText("Failed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Run Supplier balance check now" }).click();
  await expect(page.getByText("Supplier balance check: done.")).toBeVisible();
  await expect(page.getByText("Failed", { exact: true })).toHaveCount(0);
  expect(sent.some(call => call.method === "POST" && call.path === "/v1/admin/system/jobs/supplier_balances/run")).toBe(true);
});

for (const width of [1440, 1024, 768, 390]) {
  test(`System fits at ${width}px`, async ({ page }) => {
    await open(page, "/admin/system/settings", { width });
    for (const [path, text, name] of [["/admin/system/settings", "Safe journey reminders", "settings"], ["/admin/system/logs?tab=errors", "Group hold release failed", "errors"],
      ["/admin/system/logs?tab=jobs", "Supplier balance check", "jobs"]] as const) {
      await page.goto(path);
      await expect(page.locator("main").getByText(text).first()).toBeVisible();
      expect(await overflow(page), path).toBeLessThanOrEqual(0);
      await expectReadableText(page);
      await page.waitForTimeout(400);
      await docsShot(page, `system-${name}-${width}`);
    }
  });
}
