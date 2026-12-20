import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// The confirmation page's "Download Summary" (and My Bookings' e-ticket) downloads the gateway's itinerary PDF, the
// admin's itinerary design, with the booking's private token. If the gateway can't give it, the summary made in the
// browser is downloaded instead. Intercepted gateway answers only; nothing reaches a gateway.

if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
const SHOTS = process.env.SHOTS_DIR;

const money = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const fare = (id: string, airline: string, flight: string, price: number, needsIssueDate: boolean) => ({ id, sector: "LHE - DXB", airline, tickets: [{
  id: `t-${id}`, sector: "LHE - DXB", airline, flight_number: flight, departure_date: "2026-12-25", departure_time: "04:00", remaining: 5,
  selling_price: money(price), fare_terms: { refund: "Non-refundable" }, ...(needsIssueDate ? { needs_passport_issue_date: true } : {}),
  legs: [{ direction: "outbound", flight_number: flight, origin: "LHE", destination: "DXB", departure_date: "2026-12-25", departure_time: "04:00",
    arrival_time: "06:45", baggage: "20", hand_carry: "7", baggage_label: "7+20 kg" }] }] });
const GROUPS = { data: [fare("issue", "EK", "EK623", 95_000, true), fare("plain", "PK", "PK203", 80_000, false)] };

const BOOKING = { type: "flight", flightId: "group-t-issue", airline: "Emirates", flightNo: "EK623", from: "LHE", to: "DXB", date: "Dec 25, 2026",
  cabin: "economy", trip: "oneway", adults: "1", children: "0", infants: "0", price: "95000", currency: "PKR", groupTicketId: "t-issue" };

async function mockGateway(page: Page, itinerary: "pdf" | "fail" = "pdf") {
  const booked: Record<string, unknown>[] = [];
  const itineraryTokens: (string | undefined)[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(request.url()) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/public/flights/search") return route.fulfill({ json: { search_id: "s-1", expires_at: new Date(Date.now() + 900_000).toISOString(), expires_in_seconds: 900,
      status: "complete", journeys: [{ direction: "outbound", origin: "LHE", destination: "DXB", flights: [] }] } });
    if (url.pathname === "/v1/public/group-ticketing/search") return route.fulfill({ json: GROUPS });
    if (url.pathname.endsWith("/payment-methods")) return route.fulfill({ json: { card: false, bank_transfer: true, jazzcash: false, flights: true,
      bank_accounts: [{ id: "acct-1", bank_name: "Meezan Bank", account_title: "Travelian Travel", account_number: "0101010101", iban: "PK00MEZN0000000101010101" }] } });
    if (url.pathname === "/v1/public/bookings/TRV-G-ISSUE/itinerary.pdf") {
      itineraryTokens.push(request.headers()["x-booking-token"]);
      return itinerary === "pdf" ? route.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.4 itinerary" })
        : route.fulfill({ status: 503, json: { detail: "Booking details are not available right now." } });
    }
    if (url.pathname === "/v1/public/group-ticketing/bookings") {
      booked.push(request.postDataJSON());
      return route.fulfill({ status: 201, json: { reference: "TRV-G-ISSUE", access_token: "guest-token", booking: { reference: "TRV-G-ISSUE", status: "held",
        payment_status: "unpaid", live: true, can_pay: true, total: money(95_000), paid: money(0), hold_expires_at: new Date(Date.now() + 3_600_000).toISOString() } } });
    }
    return route.fulfill({ json: {} });
  });
  return { booked, itineraryTokens };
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


async function bookAndConfirm(page: Page) {
  await openBooking(page, true, "2021-05-04");
  await page.getByRole("button", { name: /^Continue/ }).filter({ visible: true }).first().click();
  await page.getByRole("checkbox", { name: /match the passport/ }).click();
  await page.getByRole("checkbox", { name: /non-refundable and non-changeable/ }).click();
  await page.getByRole("button", { name: /^Continue/ }).filter({ visible: true }).first().click();
  await page.getByText("Bank Transfer", { exact: true }).click();
  await page.getByRole("button", { name: /Pay & Book/ }).filter({ visible: true }).first().click();
  await page.getByRole("dialog", { name: "Confirm payment" }).getByRole("button", { name: /^Confirm/ }).click();
  await expect(page.getByRole("button", { name: /Download Summary/ })).toBeVisible({ timeout: 15_000 });
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  test(`${width}px: Download Summary gives the gateway's itinerary PDF`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const seen = await mockGateway(page);
    await bookAndConfirm(page);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download Summary/ }).click();
    expect((await download).suggestedFilename()).toBe("TRV-G-ISSUE-itinerary.pdf");
    expect(seen.itineraryTokens).toEqual(["guest-token"]);
  });
}

test("if the gateway can't give the itinerary, the browser summary is downloaded instead", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const seen = await mockGateway(page, "fail");
  await bookAndConfirm(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download Summary/ }).click();
  expect((await download).suggestedFilename()).not.toBe("TRV-G-ISSUE-itinerary.pdf");
  expect(seen.itineraryTokens).toHaveLength(1);
});
