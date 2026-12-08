import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Rs 10 PayFast payment test: created in admin Settings, paid on /payment/test through the live checkout code.
// Gateway and PayFast answers are made up here; nothing reaches either.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const PAYFAST = "https://ipg1.apps.net.pk/Ecommerce/api/Transaction/PostTransaction";
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("admin Settings creates a Rs 10 test booking and links to its payment page", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  const sent: unknown[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/admin/system/notifications") {
      return route.fulfill({ json: { emails: [], email_enabled: false, email_ready: false, reminder_enabled: false, reminder_hours: 24, reminder_text: "", reminder_placeholders: [] } });
    }
    if (url.pathname === "/v1/admin/system/hotel-exchange-rate") return route.fulfill({ json: { usd_to_pkr: "280", supplier_prices_in: "USD" } });
    if (url.pathname === "/v1/admin/system/payment-test") {
      sent.push(request.postDataJSON());
      return route.fulfill({ status: 201, json: { reference: "TRV-T-ABC123", amount_minor: 1000, pay_url: "https://travelian.pk/payment/test?ref=TRV-T-ABC123&token=tok-1" } });
    }
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.goto("/admin/system/settings");
  await page.getByLabel("Hotel booking").check();
  await page.getByRole("button", { name: "Create Rs 10 test booking" }).click();
  await expect(page.getByText("TRV-T-ABC123")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open payment page" })).toHaveAttribute("href", "https://travelian.pk/payment/test?ref=TRV-T-ABC123&token=tok-1");
  expect(sent).toEqual([{ product: "hotel" }]); // only the product: the gateway fixes the amount
});

for (const width of [390, 768, 1440]) {
  test(`the payment page pays the gateway's amount through PayFast at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let posted: string | null = null;
    let paid = false;
    await page.route("**/*", route => {
      const request = route.request();
      if (request.url() === PAYFAST) { posted = request.postData(); return route.fulfill({ contentType: "text/html", body: "<h1>PayFast checkout</h1>" }); }
      const url = gatewayView(request.url());
      if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
      if (url.pathname.endsWith("/bookings/TRV-T-ABC123")) {
        expect(request.headers()["x-booking-token"]).toBe("tok-1");
        return route.fulfill({ json: { reference: "TRV-T-ABC123", status: paid ? "confirmed" : "held", payment_status: paid ? "paid" : "unpaid", live: true,
          can_pay: !paid, product: "group", total: rs(10), paid: rs(paid ? 10 : 0), card_fee: paid ? null : { percent: "2.5", fee: { amount_minor: 25, currency: "PKR" }, total: { amount_minor: 1025, currency: "PKR" } } } });
      }
      if (url.pathname.endsWith("/bookings/TRV-T-ABC123/payments/payfast")) {
        return route.fulfill({ json: { action: PAYFAST, sandbox: false, fields: { BASKET_ID: "TRVTABC123X", TXNAMT: "10.25" } } });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto("/payment/test?ref=TRV-T-ABC123&token=tok-1");
    await expect(page.getByRole("heading", { level: 1, name: "PayFast test payment" })).toBeVisible();
    await expect(page.getByText("A group booking (test only, nothing is booked)")).toBeVisible();
    expect(await overflow(page)).toBe(0);
    await expect(page.getByText("Rs 0.25")).toBeVisible(); // the card fee, to the paisa
    await page.getByRole("button", { name: "Pay Rs 10.25 with PayFast" }).click();
    await expect(page.getByRole("heading", { name: "PayFast checkout" })).toBeVisible();
    expect(posted).toContain("TXNAMT=10.25");
    paid = true;
    await page.goto("/my-bookings");
    await expect(page.getByRole("heading", { name: "PayFast test payment (Rs 10)" })).toBeVisible();
    await expect(page.getByText(/Issuance|issuing|confirming/i)).toHaveCount(0);
  });
}

test("an incomplete link says what to do", async ({ page }) => {
  await page.goto("/payment/test?ref=TRV-T-ABC123");
  await expect(page.getByRole("alert")).toHaveText(/Create a new test booking in the admin Settings/);
});
