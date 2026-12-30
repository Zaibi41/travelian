import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { overflow } from "./support/finance";
import { CONVERSION } from "./support/pnr-fixture";

// PNR to itinerary (issue 475): paste, convert, and the one-click actions, at 390, 768, 1024 and 1440 with a long passenger
// name. Every gateway call is answered here; the booking text and names are invented.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const sent: { path: string; query: string; body: unknown }[] = [];

async function open(page: Page, { width = 1440, role = "agency_owner", fail = false } = {}) {
  sent.length = 0;
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const at = url.pathname;
    if (at === "/v1/auth/me") return route.fulfill({ json: { role, modules: { dashboard: "view", bookings: "edit", finance: "view" } } });
    if (at.startsWith("/v1/agent-tools/")) {
      sent.push({ path: at, query: url.search, body: route.request().postDataJSON() });
      if (at.endsWith("/itinerary")) return route.fulfill({ body: "%PDF-1.4", contentType: "application/pdf" });
      return fail ? route.fulfill({ status: 503, json: { detail: "The converter is not available right now." } }) : route.fulfill({ json: CONVERSION });
    }
    if (at === "/v1/agency/books/access") return route.fulfill({ json: { ticket_sales: true, expenses: true, accounts: true, customer_dues: true } });
    if (at === "/v1/agency/books/sales") return route.fulfill({ json: { items: [], sale_minor: 0, received_minor: 0, due_minor: 0 } });
    if (at === "/v1/agency/books/options") return route.fulfill({ json: { accounts: [] } });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["agency_owner"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/quotations/pnr-converter");
}

async function convert(page: Page) {
  await page.getByRole("button", { name: "Sample" }).click();
  await page.getByRole("button", { name: "Convert" }).click();
  await expect(page.getByRole("list", { name: "Flights" })).toBeVisible();
}

for (const width of [1440, 1024, 768, 390]) {
  test(`PNR to itinerary fits at ${width}px with 44px buttons`, async ({ page }) => {
    await open(page, { width });
    await expect(page.getByRole("button", { name: "Convert" })).toBeDisabled();
    await convert(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("PNR to itinerary");
    await expect(page.getByRole("heading", { name: "Round-trip" })).toBeVisible();
    await expect(page.getByText("Layover 3h 45m in DXB").first()).toBeVisible();
    await expect(page.getByText("Unknown airline code Q7. Check it.")).toBeVisible();
    await expect(page.getByText("Infant", { exact: true })).toBeVisible();
    await expect(page.getByText("Child", { exact: true })).toBeVisible();
    expect(await overflow(page)).toBe(0);
    if (width === 390) {
      for (const name of ["Convert", "Sample", "Share quote", "Make quote", "Itinerary PDF", "Itinerary PNG"]) {
        expect((await page.getByRole("button", { name }).boundingBox())!.height, name).toBeGreaterThanOrEqual(44);
      }
    }
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/pnr-${width}.png`, fullPage: true });
  });
}

test("itinerary file, Ticket Sale Entry filled in, and the search for Share quote", async ({ page }) => {
  await open(page);
  await convert(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Itinerary PDF" }).click();
  expect((await download).suggestedFilename()).toBe("SAMPLE-itinerary.pdf");
  expect(sent.at(-1)).toMatchObject({ path: "/v1/agent-tools/pnr/itinerary", query: "?format=pdf" });
  expect(page.url()).not.toContain("SAMPLE");
  await page.getByRole("link", { name: "Ticket Sale Entry" }).last().click();
  const dialog = page.getByRole("dialog", { name: "New ticket sale" });
  await expect(dialog.getByLabel("PNR")).toHaveValue("SAMPLE");
  await expect(dialog.getByLabel("Route")).toHaveValue("KHI-DXB-LHR-DXB-KHI");
  await expect(dialog.getByLabel("Travel date")).toHaveValue("2027-01-15");
  await expect(dialog.getByLabel("Passengers")).toHaveValue("4");
  await expect(dialog.getByLabel("Passenger name")).toHaveValue(CONVERSION.passengers[0].name);
  await page.goBack();
  await convert(page);
  await page.getByRole("button", { name: "Share quote" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings\/new\?tab=flights&trip=roundtrip&from=KHI&to=LHR&date=2027-01-15&return=2027-01-29/);
});

test("Make quote opens the flight form filled from the PNR", async ({ page }) => {
  await open(page);
  await convert(page);
  await page.getByRole("button", { name: "Make quote" }).click();
  const dialog = page.getByRole("dialog", { name: "New quote" });
  await expect(dialog.getByRole("tab", { name: "Flight" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("group", { name: "Flight 1", exact: true }).getByLabel("From (airport code)")).toHaveValue("KHI");
  await expect(dialog.getByLabel("Trip type")).toContainText("Return");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
});

test("Travelian staff: Ticket Sale Entry is filled with each passenger", async ({ page }) => {
  await open(page, { role: "super_admin" });
  await convert(page);
  await page.route("**/v1/admin/finance/**", route => {
    const url = route.request().url();
    if (url.includes("preview")) return route.fulfill({ status: 404, json: { detail: "Not found." } });
    return route.fulfill({ json: url.includes("options") ? { is_finance: true, accounts: [], suppliers: [], partners: [] } : { items: [], total: 0 } });
  });
  await page.getByRole("main").getByRole("link", { name: "Ticket Sale Entry" }).click();
  const form = page.getByRole("form", { name: "Ticket Sale Entry" });
  await form.getByRole("tab", { name: "2 · Trip" }).click();
  await expect(form.getByLabel("Route")).toHaveValue("KHI-DXB-LHR-DXB-KHI");
  await expect(form.getByLabel("PNR")).toHaveValue("SAMPLE");
  await form.getByRole("tab", { name: "3 · Passengers" }).click();
  await expect(form.getByRole("group", { name: "Passenger 4" })).toBeVisible();
});

test("a failed conversion says why", async ({ page }) => {
  await open(page, { fail: true });
  await page.getByRole("button", { name: "Sample" }).click();
  await page.getByRole("button", { name: "Convert" }).click();
  await expect(page.getByRole("alert")).toContainText("The converter is not available right now.");
});

test("a customer account is sent away", async ({ page }) => {
  await open(page, { role: "customer" });
  await expect(page.getByText("Access Denied")).toBeVisible();
  await expect(page.getByRole("button", { name: "Convert" })).toHaveCount(0);
});
