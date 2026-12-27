import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Hotel booking end to end (gateway#97), website and admin. Gateway and PayFast answers are made up here; nothing
// reaches RateHawk, PayFast or the gateway.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const LONG_HOTEL = "The Grand Residence Al Haram Tower Hotel and Serviced Apartments by a Very Long Brand Name";
const LONG_ROOM = "Deluxe Double or Twin Room with City View and Two Single Beds, Non-Smoking, Extra Long Name";
const PAYFAST = "https://ipguat.apps.net.pk/Ecommerce/api/Transaction/PostTransaction";
const RATE = (id: string, total: number, room: string, cancellation = "free_until") => ({
  id, room_type: room, board: "Breakfast included", nights: 3, total: rs(total), per_night: rs(total / 3), cancellation,
  free_cancellation_until: cancellation === "free_until" ? "2099-02-08T12:00:00+00:00" : undefined, bookable: true,
});
const PHOTO = (n: number) => `https://cdn.worldota.net/t/640x400/content/aa/bb/photo-${n}.jpeg`;
// A 1x1 PNG: the fake image server's answer (photo-9 is "broken" and is skipped by the page).
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const HOTEL = { id: "hotel-aaaa-1111", name: LONG_HOTEL, images: [PHOTO(1), PHOTO(2), PHOTO(9), PHOTO(3)], star_rating: 5, city: "Makkah", country_code: "SA", address: "Ibrahim Al Khalil Road",
  rates: [RATE("rate-cheap-0001", 90_000, LONG_ROOM), RATE("rate-other-0002", 120_000, "Suite", "non_refundable")] };
const SHORT = { id: "hotel-bbbb-2222", name: "Inn", star_rating: 3, city: "Makkah", rates: [RATE("rate-inn-00003", 45_000, "Standard room", "charges_apply")] };
const QUOTE = (payOnline: boolean) => ({
  quote_id: "quote-0001", expires_at: "2099-02-01T10:00:00Z", hotel_name: LONG_HOTEL, room_type: LONG_ROOM, board: "Breakfast included",
  check_in: "2099-02-10", check_out: "2099-02-13", nights: 3, city: "Makkah", star_rating: 5,
  rooms: [{ adults: 2, children_ages: [7] }], total: rs(90_000), cancellation: "free_until",
  free_cancellation_until: "2099-02-08T12:00:00+00:00", price_changed: false, pay_online: payOnline,
  rate_comments: "Tourism fee payable at the hotel.\nCheck-in from 14:00.",
});

async function website(page: Page, payOnline: boolean) {
  const seen: { searches: unknown[]; bookings: unknown[]; posted: string | null } = { searches: [], bookings: [], posted: null };
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.url() === PAYFAST) {
      seen.posted = request.postData();
      return route.fulfill({ contentType: "text/html", body: "<html><body><h1>PayFast checkout</h1></body></html>" });
    }
    if (request.url().startsWith("https://cdn.worldota.net/")) {
      return request.url().includes("photo-9") ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "image/png", body: PNG });
    }
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(request.url()) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname.endsWith("/public/hotels/search")) {
      seen.searches.push(request.postDataJSON());
      return route.fulfill({ json: { search_id: "search-0001", expires_at: "2099-01-01T00:00:00Z", status: "complete", destination: "Makkah", hotels: [HOTEL, SHORT] } });
    }
    if (url.pathname.endsWith("/public/hotels/hotel")) {
      return route.fulfill({ json: { ...HOTEL, check_in: "2099-02-10", check_out: "2099-02-13", rooms: [{ adults: 2, children_ages: [7] }], expires_at: "2099-01-01T00:00:00Z" } });
    }
    if (url.pathname.endsWith("/public/hotels/price-check")) return route.fulfill({ json: QUOTE(payOnline) });
    if (url.pathname.endsWith("/card-fee")) return route.fulfill({ json: { percent: "2.5", fee: rs(2_250), total: rs(92_250) } });
    if (url.pathname.endsWith("/public/hotels/bookings")) {
      seen.bookings.push(request.postDataJSON());
      const reference = payOnline ? "TRV-H-ABC123" : "TRV-R-ABC123";
      return route.fulfill({ status: 201, json: { reference, access_token: "guest-token-1", booking: {
        reference, status: payOnline ? "held" : "requested", payment_status: "unpaid", live: payOnline, can_pay: payOnline,
        total: rs(90_000), paid: rs(0), hold_expires_at: payOnline ? new Date(Date.now() + 1_800_000).toISOString() : undefined, product: "hotel" } } });
    }
    if (url.pathname.endsWith("/bookings/TRV-H-ABC123/payments/payfast")) {
      return route.fulfill({ json: { action: PAYFAST, sandbox: true, fields: { MERCHANT_ID: "1", BASKET_ID: "TRV-H-ABC123", TXNAMT: "92250" } } });
    }
    return route.fulfill({ json: {} });
  });
  return seen;
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function fillGuests(page: Page) {
  for (const [index, label] of ["Adult 1", "Adult 2", "Child 1 (age 7)"].entries()) {
    await page.getByLabel(`${label} first name *`).fill(["Ali", "Sara", "Omar"][index]);
    await page.getByLabel(`${label} last name *`).fill("Khan");
  }
  await page.getByLabel("Mobile number *").fill("3001234567");
  await page.getByLabel("Email *").fill("ali@example.invalid");
}

for (const width of [390, 768, 1024, 1440]) {
  test(`website: search, choose a room, enter guests and pay by card at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const seen = await website(page, true);
    await page.goto("/hotels-search?location=Makkah&checkIn=2099-02-10&checkOut=2099-02-13&adults=2&children=1&ages=7&rooms=1");
    await expect(page.getByRole("heading", { name: LONG_HOTEL })).toBeVisible();
    expect(seen.searches[0]).toEqual({ destination: "Makkah", check_in: "2099-02-10", check_out: "2099-02-13", rooms: [{ adults: 2, children_ages: [7] }] });
    await expect(page.getByText("Rs 30,000").first()).toBeVisible(); // cheapest per night, in Rs
    await expect(page.getByRole("img", { name: LONG_HOTEL })).toHaveAttribute("src", PHOTO(1)); // main photo on the card
    await expect(page.getByText(/AIRSIAL|RATEHAWK|ratehawk|HOTELBEDS|Hotelbeds/)).toHaveCount(0);
    expect(await overflow(page)).toBe(0);

    await page.getByRole("link", { name: "Select Room" }).first().click();
    await expect(page).toHaveURL(/\/hotel\/hotel-aaaa-1111\?search=search-0001/);
    await expect(page.getByRole("heading", { level: 1, name: LONG_HOTEL })).toBeVisible();
    await expect(page.getByText("Free cancellation until 8 Feb 2099, 12:00 UTC").first()).toBeVisible();
    await expect(page.getByText("Non-refundable")).toBeVisible();
    const photos = page.getByRole("region", { name: `Photos of ${LONG_HOTEL}` });
    await expect(photos.getByRole("button", { name: /^Show photo/ })).toHaveCount(3); // the broken photo is skipped
    await photos.getByRole("button", { name: "Show photo 2" }).click();
    await expect(photos.getByRole("img", { name: `${LONG_HOTEL}, photo 2 of 3` })).toHaveAttribute("src", PHOTO(2));
    expect(await overflow(page)).toBe(0);

    await page.getByRole("link", { name: `Select ${LONG_ROOM}, Breakfast included` }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Complete your hotel booking" })).toBeVisible();
    await expect(page.getByText("Rs 2,250, you pay Rs 92,250")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Hotel remarks" })).toBeVisible();
    await expect(page.getByText(/Tourism fee payable at the hotel\.\s+Check-in from 14:00\./)).toBeVisible();
    await page.getByRole("button", { name: "Pay Rs 92,250" }).click();
    await expect(page.getByText("Check the highlighted fields.")).toBeVisible();
    expect(seen.bookings).toHaveLength(0);
    await fillGuests(page);
    expect(await overflow(page)).toBe(0);
    await page.getByRole("button", { name: "Pay Rs 92,250" }).click();
    await expect(page.getByRole("heading", { name: "PayFast checkout" })).toBeVisible();
    expect(seen.bookings[0]).toEqual({
      quote_id: "quote-0001", confirmed_total: rs(90_000),
      contact: { first_name: "Ali", last_name: "Khan", phone_code: "92", phone: "3001234567", email: "ali@example.invalid" },
      rooms: [{ guests: [{ first_name: "Ali", last_name: "Khan" }, { first_name: "Sara", last_name: "Khan" }, { first_name: "Omar", last_name: "Khan" }] }],
    });
    expect(seen.posted).toContain("BASKET_ID=TRV-H-ABC123");
  });
}

test("website: with online payment off, the booking is a request and nothing is charged", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await website(page, false);
  await page.goto("/booking/hotel?search=search-0001&rate=rate-cheap-0001&hotel=hotel-aaaa-1111");
  await fillGuests(page);
  await expect(page.getByText(/Nothing is charged now/)).toBeVisible();
  await page.getByRole("button", { name: "Send booking request" }).click();
  await expect(page.getByRole("heading", { name: "Booking request received" })).toBeVisible();
  await expect(page.getByText("TRV-R-ABC123")).toBeVisible();
  expect(seen.posted).toBeNull();
  await page.getByRole("link", { name: "Go to My Bookings" }).click();
  await expect(page.getByRole("heading", { name: LONG_HOTEL })).toBeVisible();
  await expect(page.getByText("10 Feb 2099")).toBeVisible();
  expect(await overflow(page)).toBe(0);
});

test("website: the search asks each child's age before searching", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await website(page, true);
  await page.goto("/hotels-search?location=Makkah&checkIn=2099-02-10&checkOut=2099-02-13&adults=2&children=0&rooms=1");
  await page.getByRole("button", { name: "Guests and rooms" }).click();
  await page.getByRole("button", { name: "Add children" }).click();
  await expect(page.getByLabel("Child 1 age")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Search/ }).filter({ visible: true }).first().click();
  await expect(page.getByText("Choose each child's age in Guests & Rooms.")).toBeVisible();
  await page.getByLabel("Child 1 age").selectOption("7");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Search/ }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/ages=7/);
});

test("website: a confirmed hotel booking offers its voucher on My Bookings", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let voucher = 0;
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname.endsWith("/hotel-voucher")) { voucher += 1; return route.fulfill({ contentType: "application/pdf", body: "%PDF-1.4" }); }
    if (url.pathname.endsWith("/bookings/TRV-H-ABC123")) {
      return route.fulfill({ json: { reference: "TRV-H-ABC123", status: "issued", payment_status: "paid", live: true, can_pay: false, total: rs(90_000), paid: rs(90_000), product: "hotel" } });
    }
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(([name, room]) => localStorage.setItem("travelian.bookings.v1", JSON.stringify([{
    id: "TRV-H-ABC123", pnr: "", type: "hotel", status: "pending_payment", createdAt: "2099-01-01T00:00:00Z",
    hotel: { name, city: "Makkah", checkIn: "2099-02-10", checkOut: "2099-02-13", nights: 3, room, board: "Breakfast included" },
    travelers: [{ title: "", firstName: "Ali", lastName: "Khan", docType: "passport", docNumber: "" }], contact: { phone: "+923001234567" },
    addons: [], paymentMethod: "card", pricing: { base: 90000, addons: 0, taxes: 0, total: 90000, currency: "PKR" },
    gateway: { reference: "TRV-H-ABC123", token: "guest-token-1", live: true },
  }])), [LONG_HOTEL, LONG_ROOM]);
  await page.goto("/my-bookings");
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Hotel voucher" }).click();
  expect((await download).suggestedFilename()).toBe("TRV-H-ABC123-hotel-voucher.pdf");
  expect(voucher).toBe(1);
  expect(await overflow(page)).toBe(0);
});

// ---------- admin ----------

const STAY = (state: string) => ({
  hotel_name: LONG_HOTEL, address: "Ibrahim Al Khalil Road", city: "Makkah", country_code: "SA", star_rating: 5, check_in: "2099-02-10", check_out: "2099-02-13",
  nights: 3, room_type: LONG_ROOM, board: "Breakfast included", cancellation: "free_until", free_cancellation_until: "2099-02-08T12:00:00+00:00",
  rooms: [{ adults: 2, children_ages: [7], guests: [{ first_name: "Ali", last_name: "Khan" }, { first_name: "Sara", last_name: "Khan" }, { first_name: "Omar", last_name: "Khan" }] }],
  state, voucher_available: state === "confirmed", can_check_status: state === "processing", supplier_amount: "USD 300.00", exchange_rate: "280.0000",
});
const DETAIL = (state: string) => ({
  source: "gateway_bookings", booking_id: "TRV-H-ABC123", product: "hotel", customer_or_agency: "Ali Khan",
  statuses: { booking: state === "confirmed" ? "confirmed" : "held", payment: "unpaid", issuance: state === "confirmed" ? "issued" : "processing" },
  amount: rs(90_000), created_at: "2099-01-01T00:00:00Z", passengers: [], audit: [], sections_not_available: ["itinerary", "payments", "tickets", "servicing"],
  hotel_stay: STAY(state),
});

async function admin(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
}

for (const width of [390, 768, 1024, 1440]) {
  test(`admin: a hotel booking shows its stay, guests and voucher at ${width}px`, async ({ page }) => {
    await admin(page, width);
    const seen = { checks: 0, vouchers: 0, state: "processing" };
    await page.route("**/*", route => {
      const request = route.request();
      const url = gatewayView(request.url());
      if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
      if (url.pathname === "/v1/admin/bookings/TRV-H-ABC123/hotel-check") { seen.checks += 1; seen.state = "confirmed"; return route.fulfill({ json: STAY("confirmed") }); }
      if (url.pathname === "/v1/admin/bookings/TRV-H-ABC123/hotel-voucher") { seen.vouchers += 1; return route.fulfill({ contentType: "application/pdf", body: "%PDF-1.4" }); }
      if (url.pathname === "/v1/admin/bookings/TRV-H-ABC123") return route.fulfill({ json: DETAIL(seen.state) });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    });
    await page.goto("/admin/bookings/TRV-H-ABC123");
    const card = page.getByRole("region", { name: "Hotel stay" });
    await expect(card).toBeVisible();
    await expect(card.getByText("Hotel confirming")).toBeVisible();
    await expect(card.getByText("Omar Khan (child, 7)")).toBeVisible();
    await expect(card.getByText("USD 300.00 at Rs 280 per USD")).toBeVisible();
    await expect(page.getByRole("button", { name: /itinerary/i })).toHaveCount(0);
    expect(await overflow(page)).toBe(0);
    await card.getByRole("button", { name: "Check status" }).click();
    await expect(card.getByText("Confirmed at the hotel")).toBeVisible();
    expect(seen.checks).toBe(1);
    const download = page.waitForEvent("download");
    await card.getByRole("button", { name: "Download voucher (PDF)" }).click();
    expect((await download).suggestedFilename()).toBe("TRV-H-ABC123-hotel-voucher.pdf");
    expect(seen.vouchers).toBe(1);
  });
}

test("admin: Settings saves the hotel USD to PKR rate", async ({ page }) => {
  await admin(page, 1024);
  const saved: unknown[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/admin/system/notifications") {
      return route.fulfill({ json: { emails: [], email_enabled: false, email_ready: false, reminder_enabled: false, reminder_hours: 24, reminder_text: "", reminder_placeholders: [] } });
    }
    if (url.pathname === "/v1/admin/system/hotel-exchange-rate") {
      if (request.method() === "PUT") { saved.push(request.postDataJSON()); return route.fulfill({ json: { usd_to_pkr: "280.5", updated_at: "2099-01-01T00:00:00Z", supplier_prices_in: "USD" } }); }
      return route.fulfill({ json: { usd_to_pkr: null, supplier_prices_in: "USD" } });
    }
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.goto("/admin/system/settings");
  await expect(page.getByText("Not set: hotel prices stay in USD and hotels can't be booked.")).toBeVisible();
  await page.getByLabel("Rs for 1 US dollar").fill("12");
  await page.getByRole("button", { name: "Save rate" }).click();
  await expect(page.getByText(/between 50 and 2000/)).toBeVisible();
  expect(saved).toHaveLength(0);
  await page.getByLabel("Rs for 1 US dollar").fill("280.5");
  await page.getByRole("button", { name: "Save rate" }).click();
  await expect(page.getByText("Last changed", { exact: false })).toBeVisible();
  expect(saved).toEqual([{ usd_to_pkr: "280.5" }]);
});
