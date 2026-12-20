import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// A group fare whose supplier needs every traveler's passport issue date (the gateway sends needs_passport_issue_date):
// the website booking form asks "Date of Issue" for that fare only and sends it as document_issue_date. Other group
// fares are unchanged. Intercepted gateway answers only; nothing reaches a gateway. SHOTS_DIR saves screenshots.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.SHOTS_DIR;

const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const fare = (id: string, airline: string, flight: string, price: number, needsIssueDate: boolean) => ({ id, sector: "LHE - DXB", airline, tickets: [{
  id: `t-${id}`, sector: "LHE - DXB", airline, flight_number: flight, departure_date: "2026-12-25", departure_time: "04:00", remaining: 5,
  selling_price: money(price), fare_terms: { refund: "Non-refundable" }, ...(needsIssueDate ? { needs_passport_issue_date: true } : {}),
  legs: [{ direction: "outbound", flight_number: flight, origin: "LHE", destination: "DXB", departure_date: "2026-12-25", departure_time: "04:00",
    arrival_time: "06:45", baggage: "20", hand_carry: "7", baggage_label: "7+20 kg" }] }] });
const GROUPS = { expires_in_seconds: 600, data: [fare("issue", "EK", "EK623", 95_000, true), fare("plain", "PK", "PK203", 80_000, false)] };

const BOOKING = { type: "flight", flightId: "group-t-issue", airline: "Emirates", flightNo: "EK623", from: "LHE", to: "DXB", date: "Dec 25, 2026",
  cabin: "economy", trip: "oneway", adults: "1", children: "0", infants: "0", price: "95000", currency: "PKR", groupTicketId: "t-issue" };

async function mockGateway(page: Page) {
  const booked: Record<string, unknown>[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(request.url()) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/public/flights/search") return route.fulfill({ json: { search_id: "s-1", expires_at: new Date(Date.now() + 900_000).toISOString(), expires_in_seconds: 900,
      status: "complete", journeys: [{ direction: "outbound", origin: "LHE", destination: "DXB", flights: [] }] } });
    if (url.pathname === "/v1/public/group-ticketing/search") return route.fulfill({ json: GROUPS });
    if (url.pathname.endsWith("/payment-methods")) return route.fulfill({ json: { card: false, bank_transfer: true, jazzcash: false, flights: true,
      bank_accounts: [{ id: "acct-1", bank_name: "Meezan Bank", account_title: "Travelian Travel", account_number: "0101010101", iban: "PK00MEZN0000000101010101" }] } });
    if (url.pathname === "/v1/public/group-ticketing/bookings") {
      booked.push(request.postDataJSON());
      return route.fulfill({ status: 201, json: { reference: "TRV-G-ISSUE", access_token: "guest-token", booking: { reference: "TRV-G-ISSUE", status: "held",
        payment_status: "unpaid", live: true, can_pay: true, total: money(95_000), paid: money(0), hold_expires_at: new Date(Date.now() + 3_600_000).toISOString() } } });
    }
    return route.fulfill({ json: {} });
  });
  return booked;
}

const traveler = (issueDate?: string) => ({ passengerType: "adult", label: "Adult 1", title: "mr", firstName: "Ali", lastName: "Khan", gender: "male",
  dob: "1990-01-01", docNumber: "AB1234567", expiryDate: "2032-01-01", nationality: "Pakistan", issuanceCountry: "Pakistan", ...(issueDate ? { issueDate } : {}) });

async function openBooking(page: Page, issueDateFlag: boolean, issueDate?: string) {
  const query = new URLSearchParams({ ...BOOKING, ...(issueDateFlag ? { issueDate: "1" } : {}) }).toString();
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`travelian.bookingDraft.${query}`,
    JSON.stringify({ passengerForms: [traveler(issueDate)], email: "ali@example.invalid", phoneCode: "+92", phone: "3001234567" })]);
  await page.goto(`/booking?${query}`);
  await expect(page.getByLabel("Passport number").first()).toBeVisible({ timeout: 20_000 });
}

test("the results page passes the fare's issue-date flag to the booking page, only for that fare", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockGateway(page);
  await page.goto("/group-ticketing/results?from=LHE&to=DXB&depart=2026-12-25&trip=oneway&adults=1");
  const links = page.locator("a[href*='groupTicketId=']");
  await expect(links.first()).toBeAttached({ timeout: 20_000 });
  const hrefs = await links.evaluateAll(anchors => anchors.map(anchor => anchor.getAttribute("href") || ""));
  const issue = hrefs.find(href => href.includes("groupTicketId=t-issue"));
  const plain = hrefs.find(href => href.includes("groupTicketId=t-plain"));
  expect(issue).toContain("issueDate=1");
  expect(plain).toBeTruthy();
  expect(plain).not.toContain("issueDate=");
});

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
  test(`${width}px: Date of Issue is asked and required for a fare that needs it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockGateway(page);
    await openBooking(page, true);
    const field = page.getByText("Date of issue", { exact: true });
    await expect(field).toBeVisible();
    await page.getByRole("button", { name: /^Continue/ }).filter({ visible: true }).first().click();
    await expect(page.getByText("Issue date is required").first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/issue-date-required-${width}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
}

test("a group fare without the flag has no Date of Issue field", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockGateway(page);
  await openBooking(page, false);
  await expect(page.getByText("Date of issue", { exact: true })).toHaveCount(0);
});

test("the issue date is sent with the booking", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const booked = await mockGateway(page);
  await openBooking(page, true, "2021-05-04");
  await page.getByRole("button", { name: /^Continue/ }).filter({ visible: true }).first().click();
  await page.getByRole("checkbox", { name: /match the passport/ }).click();
  await page.getByRole("checkbox", { name: /non-refundable and non-changeable/ }).click();
  await page.getByRole("button", { name: /^Continue/ }).filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { name: "Payment Method" })).toBeVisible();
  await page.getByText("Bank Transfer", { exact: true }).click();
  await page.getByRole("button", { name: /Pay & Book/ }).filter({ visible: true }).first().click();
  await page.getByRole("dialog", { name: "Confirm payment" }).getByRole("button", { name: /^Confirm/ }).click();
  await expect.poll(() => booked.length).toBe(1);
  expect((booked[0].passengers as Record<string, unknown>[])[0]).toMatchObject({ document_number: "AB1234567", document_expiry: "2032-01-01",
    document_issue_date: "2021-05-04" });
});
