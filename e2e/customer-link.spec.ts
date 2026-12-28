import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// The customer link: the public page at /trip#<token> and the booking page's "Customer link" dialog. Local only,
// intercepted gateway responses, synthetic data.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const TOKEN = "t".repeat(43);
const LONG = "Muhammad Abdullah Rehmanullah Khan Durrani";
const TRIP = {
  brand: { agency: true, name: "A Travel Agency With A Very Long Registered Business Name", phone: "+923000000001",
    email: "bookings.and.ticketing.department@a-very-long-agency-domain.invalid", website: "https://agency.invalid" },
  reference: "TRV-PE49ZP", pnr: "CAEDEC", status: "Ticketed", document: "eticket",
  flights: [
    { direction: "outbound", airline_code: "PK", airline_name: "Pakistan International Airlines", flight_number: "PK 211", origin: "KHI", origin_city: "Karachi",
      destination: "DXB", destination_city: "Dubai", departure_local: "2099-11-10T08:30", arrival_local: "2099-11-10T10:45", duration: "2h 15m", stops: "Non-stop",
      cabin: "Economy", baggage: "20 kg", meal: "Meal included" },
    { direction: "return", airline_code: "EK", airline_name: "Emirates", flight_number: "EK 602", origin: "DXB", origin_city: "Dubai", destination: "KHI",
      destination_city: "Karachi", departure_local: "2099-11-20T22:00", arrival_local: "2099-11-21T01:05", stops: "1 stop",
      baggage: "Baggage info not available", meal: "Meal info not available" },
  ],
  passengers: [{ name: `Mr ${LONG}`, type: "Adult", ticket_number: "214-1234567890" }],
};

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function openTrip(page: Page, width: number, answer: { status: number; json: unknown }, hash = `#${TOKEN}`) {
  const calls: { url: string; body: string; referer: string }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/public/trip") {
        calls.push({ url: route.request().url(), body: route.request().postData() ?? "", referer: route.request().headers().referer ?? "" });
        return route.fulfill(answer);
      }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.goto(`/trip${hash}`);
  return calls;
}

for (const width of [1440, 1024, 768, 390, 360]) {
  test(`the customer page fits at ${width}px in the agency's branding, and keeps the token out of addresses`, async ({ page }) => {
    const calls = await openTrip(page, width, { status: 200, json: TRIP });
    await expect(page.getByRole("heading", { level: 1, name: "Your trip" })).toBeVisible();
    await expect(page.getByText(`Mr ${LONG}`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Download e-ticket (PDF)" })).toBeVisible();
    expect((await page.getByRole("button", { name: "Download e-ticket (PDF)" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('meta[name="robots"]').last()).toHaveAttribute("content", "noindex, nofollow");
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    await expect(page.getByText("Travelian")).toHaveCount(0);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(call.url).not.toContain(TOKEN);
      expect(call.referer).toBe("");
      expect(JSON.parse(call.body)).toEqual({ token: TOKEN });
    }
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `customer page at ${width}px`);
    await page.screenshot({ path: `test-results/trip-${width}.png`, fullPage: true });
  });
}

test("a link that doesn't work says so, with nobody's branding", async ({ page }) => {
  await openTrip(page, 390, { status: 404, json: { detail: "This page is not available." } });
  await expect(page.getByRole("alert")).toContainText("This page is not available.");
  await expect(page.getByRole("button", { name: /Download|Try again/ })).toHaveCount(0);
  await expect(page.getByText("Travelian")).toHaveCount(0);
  const calls = await openTrip(page, 390, { status: 404, json: {} }, "");
  await expect(page.getByRole("alert")).toContainText("This page is not available.");
  expect(calls).toHaveLength(0);
});

for (const width of [1440, 1024, 768, 390]) {
  test(`the Customer link dialog creates, shares and turns off at ${width}px`, async ({ page }) => {
    const url = `https://travelian.pk/trip#${TOKEN}`;
    let active = false;
    await page.setViewportSize({ width, height: 800 });
    await page.route("**/*", route => {
      const address = gatewayView(route.request().url());
      if (isGateway(address)) {
        const method = route.request().method();
        if (address.pathname === "/v1/customer-links/TRV-PE49ZP") {
          if (method === "POST") { active = true; return route.fulfill({ status: 201, json: { url, expires_at: "2099-12-21T19:00:00Z" } }); }
          if (method === "DELETE") active = false;
          return route.fulfill({ json: active ? { active, expires_at: "2099-12-21T19:00:00Z" } : { active } });
        }
        if (address.pathname === "/v1/admin/bookings/TRV-PE49ZP") {
          return route.fulfill({ json: { source: "gateway_bookings", booking_id: "TRV-PE49ZP", pnr: "CAEDEC", product: "flight", customer_or_agency: LONG,
            statuses: { booking: "held", payment: "unpaid", issuance: "not_issued" }, amount: { amount_minor: 100, currency: "PKR" },
            deadline: null, created_at: "2026-11-09T13:28:58Z", fare: {}, sections_not_available: [] } });
        }
        return route.fulfill({ status: 404, json: { detail: "Not found." } });
      }
      return isLocal(address) ? route.continue() : route.fulfill({ json: {} });
    });
    await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
      email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
      accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
    })));
    await page.goto("/admin/bookings/TRV-PE49ZP");
    await page.getByRole("button", { name: "Customer link" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Create link" }).click();
    await expect(dialog.getByRole("textbox", { name: "Link" })).toHaveValue(url);
    await expect(dialog.getByRole("button", { name: "Copy link" })).toBeInViewport();
    await expect(dialog.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", new RegExp("^https://wa\\.me/\\?text=.*trip%23"));
    await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
    expect(await overflow(page)).toBe(0);
    await page.screenshot({ path: `test-results/customer-link-${width}.png` });
    await dialog.getByRole("button", { name: "Turn off link" }).click();
    await dialog.getByRole("group", { name: "Turn off link" }).getByRole("button", { name: "Turn off link" }).click();
    await expect(dialog.getByRole("status")).toHaveText("No link is on for this booking.");
    await expect(dialog.getByRole("textbox", { name: "Link" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
}
