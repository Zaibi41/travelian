import { calendarButton } from "./support/date-field";
import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// travelian #538: Book flight has one passenger form (Adult 1 is the customer) and one Contact information block,
// pre-filled from the account. Intercepted gateway answers only; made-up values. M538_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M538_SHOTS_DIR;
const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const FARE = { id: "x1", name: "EB", baggage: "No checked baggage", selling_price: rs(13_597), supplier: "southair", supplier_cost: rs(13_330) };
const SEARCH = {
  search_id: "s-e2e", expires_at: new Date(Date.now() + 15 * 60_000).toISOString(), expires_in_seconds: 900, status: "complete",
  providers: [{ name: "southair", status: "responded" }],
  journeys: [{ direction: "outbound", origin: "LHE", destination: "KHI", flights: [{ id: "f1", airline_code: "Z8", airline_name: "South Air International Regional Airways Limited",
    flight_number: "Z8266", departure_local: "2027-03-19T00:25", arrival_local: "2027-03-19T02:35", duration_minutes: 130, stops: 0, stop_cities: [], fares: [FARE] }] }],
};
const QUOTE = {
  quote_id: "q-e2e", expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), selling_total: rs(15_316), new_total: rs(15_316), old_total: null,
  passengers: [{ type: "ADT", count: 1, selling_each: rs(13_597) }], price_changed: false, booking_enabled: true, new_price_per_adult: rs(13_597),
  old_price_per_adult: rs(13_597), price_difference_per_adult: rs(0),
};
const HOLD = { booking_id: "TRV-PE49ZP", pnr: "CAEDEC", time_limit: new Date(Date.now() + 23 * 3600_000).toISOString(), selling_total: rs(15_316), warnings: [] };
const ACCOUNT = {
  super_admin: { phone: "+92 324 4440014", email: "info@travelian.pk" },
  agency_owner: { phone: "+92 4235000000", email: "bookings@a-very-long-agency-domain-name.invalid" },
};
type Role = keyof typeof ACCOUNT;
const CUSTOMER = { id: "p-00000001", title: "MR", first_name: "Muhammad Abdullah", last_name: "Rehmanullah Khan Durrani", date_of_birth: "1990-01-31", nationality: "PAK",
  phone: "+92 3001234567", email: "abdullah@example.invalid", match: "name",
  documents: [{ id: "d-00000001", id_type: "NATI", document_country: "PAK", document_number: "3520112345671", document_validity: "no_expiry" }] };

async function open(page: Page, role: Role, width: number, counts = "") {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      const at = url.pathname;
      if (at === "/v1/live-ticketing/flights/search") return route.fulfill({ json: SEARCH });
      if (at === "/v1/live-ticketing/flights/reprice") return route.fulfill({ json: QUOTE });
      if (at === "/v1/live-ticketing/flights/bookings") return route.fulfill({ status: 201, json: HOLD });
      if (at === "/v1/agencies/me") return route.fulfill({ json: { agency_id: "ag-1", agency_name: "Test Agency", contact_phone: ACCOUNT.agency_owner.phone, contact_email: ACCOUNT.agency_owner.email } });
      if (at === "/v1/admin/customers/search") return route.fulfill({ json: { results: [CUSTOMER], can_manage: true, can_merge: false } });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(group => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: [group], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })), role);
  await page.goto(`/admin/bookings/new?tab=flights&from=LHE&to=KHI&date=2027-03-19${counts}`);
  await page.getByRole("button", { name: "Book Z8266 EB" }).click({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Book flight", level: 1 })).toBeVisible();
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const role of ["super_admin", "agency_owner"] as const) {
  for (const width of [390, 768, 1024, 1440]) {
    test(`${role} at ${width}px: one passenger card and contact information, one adult and a family`, async ({ page }) => {
      for (const [name, counts, cards] of [["one", "", ["Adult 1"]], ["family", "&children=1&infants=1", ["Adult 1", "Child 1", "Infant 1"]]] as const) {
        await page.unrouteAll();
        await open(page, role, width, counts);
        for (const card of cards) await expect(page.getByRole("region", { name: card })).toBeVisible();
        await expect(page.getByRole("region", { name: "Customer" })).toHaveCount(0);
        const contact = page.getByRole("region", { name: "Contact information" });
        await expect(contact.getByLabel("Mobile Number *")).toHaveValue(ACCOUNT[role].phone);
        await expect(contact.getByLabel("Email *")).toHaveValue(ACCOUNT[role].email);
        await expect(page.getByLabel("Mobile Number *")).toHaveCount(1);
        for (const card of cards.slice(1)) {
          await expect(page.getByRole("region", { name: card }).getByRole("button", { name: `Saved Travelers, ${card}` })).toBeVisible();
        }
        expect(await overflow(page)).toBe(0);
        await expectReadableText(page, `${role} ${name} at ${width}px`);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/${role}-${name}-${width}.png`, fullPage: true });
      }
    });
  }

  for (const [width, document] of [[390, "CNIC"], [1440, "Passport"]] as const) {
    test(`${role} at ${width}px: ${document}, an existing customer, a typed number and email go with the hold`, async ({ page }) => {
      await open(page, role, width);
      const adult = page.getByRole("region", { name: "Adult 1" });
      const contact = page.getByRole("region", { name: "Contact information" });
      await adult.getByRole("combobox", { name: "Search existing customer" }).fill("abdul");
      await page.getByRole("option", { name: /^Muhammad Abdullah/ }).click();
      await expect(contact.getByLabel("Mobile Number *")).toHaveValue(CUSTOMER.phone);
      await contact.getByRole("button", { name: "Use my account details" }).click();
      await expect(contact.getByLabel("Mobile Number *")).toHaveValue(ACCOUNT[role].phone);
      await contact.getByLabel("Mobile Number *").fill("+92 300 7654321");
      await contact.getByLabel("Email *").fill("traveller@example.invalid");
      if (document === "Passport") {
        await adult.getByRole("combobox", { name: "Document for Adult 1" }).click();
        await page.getByRole("option", { name: "Passport", exact: true }).click();
        await adult.getByLabel("Passport Number *").fill("AB1234567");
        const expiry = adult.getByLabel("Date of Expiry *");
        await calendarButton(expiry).click();
        await page.getByRole("dialog").last().locator('button[name="day"]:not([disabled])').last().click();
      }
      // Agency phones: the bar with Hold seats steps aside while a text field has focus (issue 470).
      await page.evaluate(() => (window.document.activeElement as HTMLElement | null)?.blur());
      const sent = page.waitForRequest(r => r.url().endsWith("/v1/live-ticketing/flights/bookings") && r.method() === "POST");
      await page.getByRole("button", { name: "Hold seats" }).click();
      const body = (await sent).postDataJSON();
      expect(body.customer).toMatchObject({ customer_id: CUSTOMER.id, phone: "+92 300 7654321", email: "traveller@example.invalid", save_for_next_time: true,
        id_type: document === "CNIC" ? "NATI" : "PSPT", document_number: document === "CNIC" ? "3520112345671" : "AB1234567" });
      expect(body.passengers).toHaveLength(1);
    });
  }
}
