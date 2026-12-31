import { calendarButton } from "./support/date-field";
import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// travelian #470: the agency booking flow on a phone: fare cards, the traveler form and its bar, the hold result,
// booking details and the bookings list. Intercepted gateway answers only. M470_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M470_SHOTS_DIR;
const shot = async (page: Page, name: string, fullPage = true) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const FARE = { id: "x1", name: "EB", baggage: "No checked baggage", selling_price: rs(13_597), supplier: "southair", supplier_cost: rs(13_330) };
const SEARCH = {
  search_id: "s-e2e", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete",
  providers: [{ name: "southair", status: "responded" }],
  journeys: [{
    direction: "outbound", origin: "LHE", destination: "KHI",
    flights: [{ id: "f1", airline_code: "Z8", airline_name: "South Air International Regional Airways Limited", flight_number: "Z8266",
      departure_local: "2027-03-19T00:25", arrival_local: "2027-03-19T02:35", duration_minutes: 130, stops: 0, stop_cities: [], fares: [FARE, { ...FARE, id: "x2", name: "Economy Saver Flexible Plus", baggage: "7+30 kg", refundable: true, selling_price: rs(1_234_567) }] },
      { id: "f2", airline_code: "TK", airline_name: "Turkish Airlines", flight_number: "TK715 / TK1979", departure_local: "2027-03-19T15:10", arrival_local: "2027-03-20T14:15", duration_minutes: 1685, stops: 2, stop_cities: ["BAH", "IST"], fares: [{ ...FARE, id: "y1" }] }],
  }],
};
const QUOTE = {
  quote_id: "q-e2e", expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), selling_total: rs(15_316), new_total: rs(15_316),
  old_total: null, passengers: [{ type: "ADT", count: 1, selling_each: rs(13_597) }, { type: "INF", count: 1, selling_each: rs(1_719) }],
  price_changed: false, booking_enabled: true, new_price_per_adult: rs(13_597), old_price_per_adult: rs(13_597),
  price_difference_per_adult: rs(0), supplier_total: rs(15_015), margin: rs(301),
};
const HOLD = { booking_id: "TRV-PE49ZP", pnr: "CAEDEC", time_limit: new Date(Date.now() + 23 * 3600_000).toISOString(), selling_total: rs(15_316), label: "UAT test data", warnings: [] };
const DETAIL = {
  source: "gateway_bookings", sample: true, booking_id: "TRV-PE49ZP", pnr: "CAEDEC", product: "flight", statuses: { booking: "held", payment: "unpaid", issuance: "not_issued" },
  amount: rs(15_316), fare: { billable_price: rs(15_316) }, sections_not_available: [], can_reveal_identity: false, can_record_payments: false, can_issue_tickets: false,
  customer: { first_name: "Muhammad Abdullah", last_name: "Rehmanullah Khan Durrani", phone: "+92 3001234567", email: "a.very.long.customer.address@example.invalid" },
  passengers: [
    { position: 0, type: "ADT", title: "MR", first_name: "Muhammad Abdullah", last_name: "Rehmanullah Khan Durrani", date_of_birth: "1990-01-31", id_type: "PSPT", document_number: "AB1234567" },
    { position: 1, type: "INF", title: "MISS", first_name: "Baby", last_name: "Passenger", date_of_birth: "2026-03-02", id_type: "PSPT", document_number: "AB7654321", infant_of_position: 0 },
  ],
};

// Saved people (made-up, full values, as the gateway returns them).
const savedDoc = (id: string, number: string) => ({ id, id_type: "PSPT", document_country: "PAK", document_number: number, document_expiry: "2031-01-01", document_validity: "valid" });
const PEOPLE = [
  { id: "p-00000001", title: "MR", first_name: "Muhammad Abdullah", last_name: "Rehmanullah Khan Durrani", date_of_birth: "1990-01-31", nationality: "PAK",
    phone: "+92 3001234567", email: "abdullah@a-very-long-company-domain-name.example.invalid", documents: [savedDoc("d-00000001", "AB1234567")], match: "phone" },
  { id: "p-00000002", title: "MISS", first_name: "Baby", last_name: "Durrani", date_of_birth: "2026-03-02", phone: "+92 3001234567", documents: [savedDoc("d-00000002", "AB7654321")], match: "phone" },
];
const BOOKING = {
  ...DETAIL, customer_or_agency: "Test Traveler", amount_due: rs(15_316), itinerary_available: true,
  created_at: "2027-03-18T10:00:00Z",
  itinerary: [{ direction: "outbound", origin: "LHE", destination: "KHI", departure_local: "2027-03-19T00:25", arrival_local: "2027-03-19T02:35", duration_minutes: 130,
    stops: 0, stop_cities: [], airline_code: "Z8", airline_name: "South Air International Regional Airways Limited", flight_number: "Z8266", fare_name: "Economy Saver", baggage: "7+20 kg" }],
};
const LIST = {
  contains_sample_data: false, total: 1, limit: 50, offset: 0, filter_options: { agencies: [] },
  cards: { all_bookings: 1, confirmed: 0, on_hold: 1, cancelled: 0, unpaid: 1, expiring_soon: 0, expiring_window_hours: 2, payment_pending: 0 },
  items: [{ booking_id: "TRV-PE49ZP", pnr: "CAEDEC", product: "flight", customer_or_agency: "Test Traveler", statuses: BOOKING.statuses, amount: rs(15_316), created_at: "2027-03-18T10:00:00Z", sample: false }],
};

async function open(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: 844 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      const at = url.pathname;
      if (at === "/v1/live-ticketing/flights/search") return route.fulfill({ json: SEARCH });
      if (at === "/v1/live-ticketing/flights/reprice") return route.fulfill({ json: QUOTE });
      if (at === "/v1/live-ticketing/flights/bookings") return route.fulfill({ status: 201, json: HOLD });
      if (at === "/v1/agencies/me") return route.fulfill({ json: { agency_id: "ag-1", agency_name: "Test Agency", contact_phone: "+92 4235000000", contact_email: "desk@agency.invalid" } });
      if (at === "/v1/agency/bookings") return route.fulfill({ json: LIST });
      if (at === "/v1/agency/bookings/TRV-PE49ZP") return route.fulfill({ json: BOOKING });
      if (at === "/v1/agency/wallet") return route.fulfill({ json: { currency: "PKR", balance_minor: 0, entries: [] } });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "agency-test@travelian.com", groups: ["agency_owner"], name: "Agency Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Nothing inside main is cut off behind a sideways scroll (tab strips and chip rows aside). */
const scrollers = (page: Page) => page.locator("main").evaluate(main => [...main.querySelectorAll<HTMLElement>("div, section")]
  .filter(el => el.clientWidth > 200 && el.scrollWidth > el.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(el).overflowX) && !el.closest("nav") && el.querySelector("table"))
  .map(el => el.textContent?.slice(0, 40)));
const short = (page: Page, selector: string) => page.locator(selector).evaluateAll(all => all.filter(el => el.getClientRects().length && el.getBoundingClientRect().height < 43.5).map(el => el.outerHTML.slice(0, 120)));
const inView = async (page: Page, name: string | RegExp) => {
  const box = (await page.getByRole("button", { name }).first().boundingBox())!;
  return box.x >= 0 && box.x + box.width <= page.viewportSize()!.width;
};

/** The admin's date fields are calendars: the first day that can be picked (in `year`, when given). */
async function pickDate(page: Page, field: ReturnType<Page["getByLabel"]>, year?: string) {
  await calendarButton(field).click();
  if (year) await page.getByRole("dialog").last().getByRole("combobox").last().selectOption(year);
  await page.getByRole("dialog").last().locator('button[name="day"]:not([disabled])').first().click();
}

for (const width of [360, 390, 768, 1024, 1440]) {
  const phone = width < 768;
  test(`agency booking flow at ${width}px: search, hold form, hold result`, async ({ page }) => {
    await open(page, width, "/admin/bookings/new?tab=flights&from=LHE&to=KHI&date=2027-03-19&infants=1");
    await expect(page.getByRole("region", { name: "Results" })).toBeVisible({ timeout: 20_000 });
    await shot(page, `search-${width}`);
    if (phone) {
      await expect(page.locator("main table")).toHaveCount(0);
      for (const name of [/^Book Z8266 EB/, /^Share quote for Z8266 EB/]) expect(await inView(page, name)).toBe(true);
      expect(await short(page, 'section[aria-label="Results"] button')).toEqual([]);
      expect(await overflow(page)).toBe(0);
      // The destination list leaves out the chosen origin.
      await page.getByRole("button", { name: "Clear To" }).click();
      const sheet = page.getByRole("dialog", { name: "Where to?" });
      await expect(sheet.getByRole("option").first()).toBeVisible();
      await expect(sheet.getByRole("option", { name: /LHE/ })).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.goto("/admin/bookings/new?tab=flights&from=LHE&to=KHI&date=2027-03-19&infants=1");
    }
    await page.getByRole("button", { name: "Book Z8266 EB" }).click();
    await expect(page.getByRole("heading", { name: "Book flight", level: 1 })).toBeVisible();
    // travelian #538: one passenger card, the agency's number and email pre-filled.
    const customer = page.getByRole("region", { name: "Adult 1" });
    await expect(page.getByRole("region", { name: "Contact information" }).getByLabel("Mobile Number *")).toHaveValue("+92 4235000000");
    await expect(page.getByRole("checkbox", { name: "Save this customer for next time" })).toHaveCount(0);
    if (phone) {
      expect(await short(page, "form input:not([type=hidden]):not([type=checkbox]):not([aria-hidden=true]), form button[role=combobox], form label:has([role=checkbox])")).toEqual([]);
      const bar = page.getByTestId("hold-bar");
      await expect(bar).toContainText("Rs 15,316");
      await expect(page.getByRole("button", { name: "Hold seats" })).toHaveCount(1);
      await customer.getByLabel("First Name *").focus();
      await expect(bar).toBeHidden();
      await customer.getByLabel("First Name *").blur();
      await expect(bar).toBeVisible();
    }
    await shot(page, `hold-${width}`);
    const adult = page.getByRole("region", { name: "Adult 1" });
    for (const label of ["Date of Expiry *", "Date of Birth *"]) {
      const field = adult.getByLabel(label, { exact: true });
      await field.scrollIntoViewIfNeeded();
      await calendarButton(field).click();
      const calendar = page.getByRole("dialog").last();
      await expect(calendar).toBeVisible();
      await page.waitForTimeout(300);
      if (phone) {
        const box = (await calendar.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(64);
        expect(box.y + box.height).toBeLessThanOrEqual(844);
        if (label === "Date of Birth *") await expect(calendar.getByRole("combobox").last()).toHaveValue("1990");
      }
      await shot(page, `calendar-${label.split(" ")[2]}-${width}`, false);
      await page.keyboard.press("Escape");
    }
  });

  test(`agency booking details and bookings list at ${width}px`, async ({ page }) => {
    await open(page, width, "/admin/bookings/TRV-PE49ZP");
    await expect(page.getByRole("region", { name: "Overview" })).toContainText("Test Traveler", { timeout: 20_000 });
    await shot(page, `detail-overview-${width}`);
    await expect(page.getByRole("link", { name: "Add money in Deposits" })).toHaveAttribute("href", "/admin/finance/deposits");
    if (phone) {
      expect(await overflow(page)).toBe(0);
      await page.getByRole("button", { name: "Download", exact: true }).click();
      await expect(page.getByRole("menuitem", { name: "Download invoice" })).toBeVisible();
      await expect(page.getByRole("menuitemcheckbox", { name: "Include fare" })).toHaveAttribute("aria-checked", "false");
      await expect(page.getByRole("menuitem", { name: "Download PNG" })).toBeVisible();
      await shot(page, `detail-download-${width}`, false);
      await page.keyboard.press("Escape");
    }
    for (const [tab, name] of [["itinerary", "Itinerary"], ["passengers", "Passengers"], ["tickets", "Tickets"]]) {
      await page.goto(`/admin/bookings/TRV-PE49ZP/${tab}`);
      if (tab === "tickets") await expect(page.getByText("after the booking is paid and issued")).toBeVisible();
      else await expect(page.getByRole("region", { name })).toBeVisible();
      if (phone) {
        expect(await scrollers(page)).toEqual([]);
        expect(await overflow(page)).toBe(0);
      }
      await shot(page, `detail-${tab}-${width}`);
    }
    await page.goto("/admin/bookings");
    const chips = page.getByRole("navigation", { name: "Show bookings" });
    await expect(chips).toBeVisible();
    if (phone) {
      // travelian #587: the chips wrap, so none is cut off behind a sideways scroll (this replaces #470's single row).
      expect(await chips.evaluate(nav => nav.scrollWidth - nav.clientWidth)).toBe(0);
      const cut = await chips.getByRole("link").evaluateAll(links => links.filter(link => {
        const box = link.getBoundingClientRect();
        return box.left < 0 || box.right > document.documentElement.clientWidth;
      }).map(link => link.textContent));
      expect(cut).toEqual([]);
      expect(await overflow(page)).toBe(0);
      // Search stays open; the other filters sit behind "Filters".
      await expect(page.getByRole("textbox", { name: "Search" })).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Booking status" })).toBeHidden();
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await expect(page.getByRole("combobox", { name: "Booking status" })).toBeVisible();
      await page.getByRole("button", { name: "Filters", exact: true }).click();
    }
    await shot(page, `list-${width}`);
  });
}

for (const width of [360, 390]) {
  test(`hold result at ${width}px: travelers stacked`, async ({ page }) => {
    await open(page, width, "/admin/bookings/new?tab=flights&from=LHE&to=KHI&date=2027-03-19");
    await page.getByRole("button", { name: "Book Z8266 EB" }).click();
    const customer = page.getByRole("region", { name: "Adult 1" });
    const contact = page.getByRole("region", { name: "Contact information" });
    await customer.getByLabel("First Name *").fill("Muhammad Abdullah");
    await customer.getByLabel("Last Name *").fill("Rehmanullah Khan Durrani");
    await contact.getByLabel("Mobile Number *").fill("+92 300 1234567");
    await contact.getByLabel("Email *").fill("a.very.long.customer.address@example.invalid");
    await customer.getByLabel("Passport Number *").fill("AB1234567");
    const adult = page.getByRole("region", { name: "Adult 1" });
    await pickDate(page, adult.getByLabel("Date of Birth *", { exact: true }), "1990");
    await pickDate(page, adult.getByLabel("Date of Expiry *"), "2031");
    await adult.getByLabel("Gender *").click();
    await page.getByRole("option", { name: "Male", exact: true }).click();
    const request = page.waitForRequest(r => r.url().endsWith("/v1/live-ticketing/flights/bookings") && r.method() === "POST");
    await page.getByRole("button", { name: "Hold seats" }).click();
    // travelian #538: every new customer is saved.
    const body = (await request).postDataJSON();
    expect([body.customer.save_for_next_time, body.passengers[0].save_for_next_time]).toEqual([true, true]);
    await expect(page.getByRole("heading", { name: "Hold result" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Travelers" })).toContainText("AB1234567");
    expect(await scrollers(page)).toEqual([]);
    expect(await overflow(page)).toBe(0);
    await shot(page, `result-${width}`);
  });
}
