import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// PAYMENT_TEST_LISTING (gateway): a signed-in Super Admin sees a Rs 10 TEST group fare in the Group Ticketing results and
// books it through the normal checkout, with any online method checkout offers (here Bank Alfalah). The website only
// sends the sign-in token; the gateway decides who sees the fare. Intercepted gateway answers only. SHOTS_DIR saves shots.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.SHOTS_DIR;
const TEST_ID = "payment-test-rs10";
const ALFALAH_PAGE = "https://payments.bankalfalah.com/SSO/SSO/SSO";
const money = (minor: number) => ({ amount_minor: minor, currency: "PKR" });
const day = "2026-12-25";
const leg = (flight: string) => ({ direction: "outbound", flight_number: flight, origin: "LHE", destination: "JED", departure_date: day,
  departure_time: "10:00", arrival_time: "12:00" });
const TEST_GROUP = { id: "payment-test", sector: "LHE - JED", airline: "TEST", tickets: [{ id: TEST_ID, sector: "LHE - JED", airline: "TEST",
  flight_number: "TEST10", departure_date: day, departure_time: "10:00", remaining: 1, selling_price: money(1_000), legs: [leg("TEST10")],
  fare_terms: { refund: "Non-refundable", notice: "Payment test (Super Admin only): real money is charged and nothing is booked or issued." } }] };
const REAL_GROUP = { id: "g1", sector: "LHE - JED", airline: "PA", tickets: [{ id: "t-real", sector: "LHE - JED", airline: "PA", flight_number: "PA470",
  departure_date: day, departure_time: "23:00", remaining: 5, selling_price: money(16_000_000), legs: [leg("PA470")], fare_terms: { refund: "Non-refundable" } }] };

async function signIn(page: Page) {
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
}

async function mockGateway(page: Page) {
  const seen = { booked: [] as Record<string, unknown>[], bookAuth: [] as (string | undefined)[], alfalahStarts: 0, posted: "" };
  await page.route("**/*", route => {
    const request = route.request();
    if (request.url() === ALFALAH_PAGE) {
      seen.posted = request.postData() ?? "";
      return route.fulfill({ contentType: "text/html", body: "<html><body><h1>Bank Alfalah checkout</h1></body></html>" });
    }
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(request.url()) ? route.continue() : route.fulfill({ json: {} });
    const auth = request.headers().authorization;
    if (url.pathname === "/v1/public/group-ticketing/search") {
      // The gateway's rule, as far as this page can tell: the test fare comes back only with the Super Admin's token.
      return route.fulfill({ json: { expires_in_seconds: 600, data: auth === "Bearer local-test-only" ? [TEST_GROUP, REAL_GROUP] : [REAL_GROUP] } });
    }
    if (url.pathname.endsWith("/payment-methods")) return route.fulfill({ json: { card: true, alfalah: true, bank_transfer: false, jazzcash: false, flights: true } });
    if (url.pathname.endsWith("/card-fee")) return route.fulfill({ status: 204, body: "" });
    if (url.pathname === "/v1/public/group-ticketing/bookings") {
      seen.booked.push(request.postDataJSON());
      seen.bookAuth.push(auth);
      return route.fulfill({ status: 201, json: { reference: "TRV-T-LIST01", access_token: "guest-token", booking: { reference: "TRV-T-LIST01", status: "held",
        payment_status: "unpaid", live: true, can_pay: true, total: money(1_000), paid: money(0), hold_expires_at: new Date(Date.now() + 86_400_000).toISOString() } } });
    }
    if (url.pathname === "/v1/public/bookings/TRV-T-LIST01/payments/alfalah") {
      seen.alfalahStarts += 1;
      return route.fulfill({ json: { action: ALFALAH_PAGE, sandbox: false, fields: { AuthToken: "tok", RequestHash: "h", TransactionReferenceNumber: "TRVTLIST01X", TransactionAmount: "10" } } });
    }
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  return seen;
}

const RESULTS = `/group-ticketing/results?from=LHE&to=JED&depart=${day}&trip=oneway&adults=1`;

for (const [width, height] of [[390, 844], [1440, 900]]) {
  test(`${width}px: a signed-in Super Admin sees the Rs 10 test fare; it books through checkout and pays on Bank Alfalah`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await signIn(page);
    const seen = await mockGateway(page);
    await page.goto(RESULTS);
    const testLink = page.locator(`a[href*='groupTicketId=${TEST_ID}']`).first();
    await expect(testLink).toBeAttached({ timeout: 20_000 });
    await expect(page.getByText(/Rs\.?\s?10\b|PKR\s?10\b/).first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/test-fare-results-${width}.png` });

    await page.goto((await testLink.getAttribute("href"))!);
    await expect(page.getByLabel("Passport number").first()).toBeVisible({ timeout: 20_000 });
    const query = new URL(page.url()).search.slice(1);
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [`travelian.bookingDraft.${query}`, JSON.stringify({ passengerForms: [{
      passengerType: "adult", label: "Adult 1", title: "mr", firstName: "Test", lastName: "Admin", gender: "male", dob: "1990-01-01",
      docNumber: "AB1234567", expiryDate: "2032-01-01", nationality: "Pakistan", issuanceCountry: "Pakistan" }],
      email: "admin@example.invalid", phoneCode: "+92", phone: "3001234567" })]);
    await page.reload();
    await expect(page.getByLabel("Passport number").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /^Continue/ }).filter({ visible: true }).first().click();
    await page.getByRole("checkbox", { name: /match the passport/ }).click();
    await page.getByRole("checkbox", { name: /non-refundable and non-changeable/ }).click();
    await page.getByRole("button", { name: /^Continue/ }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { name: "Payment Method" })).toBeVisible();
    // Every online method checkout offers is there for the test: no test-only payment code.
    await expect(page.getByRole("radio", { name: /Credit\/Debit Card/ })).toBeVisible();
    await page.getByRole("radio", { name: /Bank Alfalah/ }).click();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/test-fare-payment-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: /Pay & Book/ }).filter({ visible: true }).first().click();
    await page.getByRole("dialog", { name: "Confirm payment" }).getByRole("button", { name: /^Confirm/ }).click();
    await expect(page.getByRole("heading", { name: "Bank Alfalah checkout" })).toBeVisible({ timeout: 15_000 });
    expect(seen.booked).toHaveLength(1);
    expect(seen.booked[0]).toMatchObject({ ticket_id: TEST_ID, adults: 1, payment_method: "card" });
    expect(seen.bookAuth[0]).toBe("Bearer local-test-only");
    expect(seen.alfalahStarts).toBe(1);
  });
}

test("a guest doesn't see the test fare (no token is sent)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockGateway(page);
  await page.goto(RESULTS);
  await expect(page.locator("a[href*='groupTicketId=t-real']").first()).toBeAttached({ timeout: 20_000 });
  await expect(page.locator(`a[href*='groupTicketId=${TEST_ID}']`)).toHaveCount(0);
});
