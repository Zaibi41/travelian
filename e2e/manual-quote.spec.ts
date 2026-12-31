import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { overflow } from "./support/finance";

// Bookings > Quotations > New quote: the Umrah and Flight forms, preview and saved actions, and the row badges, at 390, 768,
// 1024 and 1440. Intercepted gateway answers only.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const money = (amount_minor: number) => ({ amount_minor, currency: "PKR" });
const LONG = "Muhammad Abdul Rahman Al-Farooqi International Travel and Tours Private Limited";
const PAGE = process.env.DOC_HTML ? readFileSync(process.env.DOC_HTML, "utf8") : `<div class="page" style="height:1123px"><h2>QUOTATION</h2></div>`;
const saved = {
  id: "11111111-1111-1111-1111-111111111111", source: "manual", product: "umrah", status: "draft", expiring: false, customer_name: LONG, quoted_by: LONG,
  trip: { origin: "Lahore", destination: "Umrah", departure_date: "2027-02-06", return_date: "2027-02-20", multi_city: false, cabin: "" },
  travelers: { adults: 1, children: 0, infants: 0 }, flights: [], fare: money(20_000_000), markup: money(1_000_000), total: money(21_000_000),
  package: { name: `15-day Standard ${LONG}` }, valid_until: "2027-01-02T10:00:00Z", revision: 1, created_at: "2027-01-01T10:00:00Z", share_token: "t".repeat(24), can_change: true,
};

async function open(page: Page, width: number, role: string) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/auth/me") return route.fulfill({ json: { role, modules: { bookings: "edit" } } });
    if (url.pathname === "/v1/agencies/me") return route.fulfill({ json: { agency_id: "ag-1", agency_name: LONG, agency_status: "approved", application_status: "approved", revision: 1 } });
    if (url.pathname === "/v1/quotations") return route.fulfill({ json: { total: 1, items: [saved] } });
    if (url.pathname === "/v1/quotations/manual/preview") {
      return route.fulfill({ json: { html: PAGE, price_lines: [], fare: money(20_000_000), markup: money(0), subtotal: money(20_000_000), discount: money(0), total: money(20_000_000), valid_until: "2027-01-02T10:00:00Z" } });
    }
    if (url.pathname === "/v1/quotations/manual") return route.fulfill({ status: 201, json: saved });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(group => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: [group], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })), role);
  await page.goto("/admin/quotations");
}

const shot = async (page: Page, name: string) => { if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` }); };

for (const width of [1440, 1024, 768, 390]) {
  test(`New quote: Umrah from form to saved actions at ${width}px`, async ({ page }) => {
    await open(page, width, "super_admin");
    const list = page.getByRole("region", { name: "Quotations" });
    await expect(list.getByText("Manual", { exact: true })).toBeVisible();
    await expect(list.getByText("Umrah", { exact: true })).toBeVisible();
    expect(await overflow(page)).toBe(0);
    await shot(page, `list-${width}`);
    await page.getByRole("button", { name: "New quote" }).click();
    const dialog = page.getByRole("dialog", { name: "New quote" });
    await expect(dialog.getByRole("tab", { name: "Umrah" })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
    await shot(page, `form-${width}`);
    const fill = (label: string, value: string) => dialog.getByLabel(label, { exact: true }).fill(value);
    await fill("Package name and length", "15-day Standard");
    await fill("Departure city (optional)", "Lahore");
    await fill("Departure date (optional)", "06-02-2027");
    await fill("Return date (optional)", "20-02-2027");
    for (const city of ["Makkah", "Madinah"]) {
      await fill(`${city} hotel name`, LONG);
      await fill(`${city} check-in (optional)`, "06-02-2027");
      await fill(`${city} check-out (optional)`, "10-02-2027");
      await fill(`${city} meals (optional)`, "Breakfast");
    }
    await fill("Metres to the Haram (optional)", "450");
    await fill("Metres to Masjid an-Nabawi (optional)", "200");
    await dialog.getByRole("checkbox", { name: "Visa" }).check();
    await fill("Sharing cost per person (Rs)", "200000");
    await fill("Sharing travelers", "1");
    await dialog.getByRole("button", { name: "Add visa" }).click();
    await expect(dialog.getByRole("group", { name: "Visa line 1" })).toBeVisible();
    await dialog.getByRole("button", { name: "Remove Visa line 1" }).click();
    await dialog.getByRole("button", { name: "Add hotel" }).click();
    const stay = dialog.getByRole("group", { name: "Hotel line 1" });
    await expect(stay.getByLabel("Rate per night (Rs)")).toBeVisible();
    await stay.scrollIntoViewIfNeeded();
    await shot(page, `hotel-line-${width}`);
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
    await dialog.getByRole("button", { name: "Remove Hotel line 1" }).click();
    const image = dialog.getByTitle("The quotation the customer will get");
    await expect(image).toBeVisible();
    await image.scrollIntoViewIfNeeded();
    await shot(page, `preview-${width}`);
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
    await dialog.getByRole("button", { name: "Save quote" }).click();
    const done = page.getByRole("dialog", { name: "Quotation saved" });
    for (const name of ["Share on WhatsApp", "Copy image", "Copy message", "Download image", "Download PDF"]) {
      await expect(done.getByRole("button", { name })).toBeInViewport();
    }
    await shot(page, `saved-${width}`);
  });

  test(`New quote: the flight tab on the agency portal at ${width}px`, async ({ page }) => {
    await open(page, width, "agency_owner");
    await page.getByRole("button", { name: "New quote" }).click();
    const dialog = page.getByRole("dialog", { name: "New quote" });
    await dialog.getByRole("tab", { name: "Flight" }).click();
    await expect(dialog.getByRole("group", { name: "Flight 1" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Fill from PNR" })).toBeDisabled();
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
    await dialog.getByRole("group", { name: "Flight 1" }).scrollIntoViewIfNeeded();
    await shot(page, `flight-${width}`);
    await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
  });
}

const hotelView = { name: LONG, check_in: "2027-02-06", check_out: "2027-02-14", nights: 8, distance_m: 1450, meals: "Breakfast and dinner" };
const shared = {
  quoted_by: "Travelian", customer_name: LONG, product: "umrah", flights: [], travelers: { adults: 2, children: 1, infants: 0 },
  trip: { origin: "Lahore", destination: "Umrah", departure_date: "2027-02-06", return_date: "2027-02-20", multi_city: false, cabin: "" },
  package: { name: `15-day Standard ${LONG}`, departure_city: "Lahore", departure_date: "2027-02-06", return_date: "2027-02-20", makkah: hotelView, madinah: hotelView,
    inclusions: { visa: true, transport: true, ziyarat: true, ticket: false }, transport_note: "Private car, airport to hotel and between cities" },
  price_lines: [{ kind: "sharing", label: "Sharing", count: 2, price: money(20_000_000) }, { kind: "child", label: "Child", count: 1, price: money(15_000_000) }],
  extra_lines: [{ kind: "visa", country: "Saudi Arabia", visa_type: "Umrah", entries: "Single", processing_time: "5 working days", passengers: 3, fee_minor: 2_500_000, amount: money(7_500_000) }],
  subtotal: money(62_500_000), discount: money(500_000), total: money(62_000_000), received: money(10_000_000), balance: money(52_000_000),
  customer_phone: "+923001234567", notes: "Passport must be valid for 6 months.", valid_until: "2099-01-01T10:00:00Z", expired: false, accepted: false,
};

for (const width of [1440, 768, 390, 360]) {
  test(`the public page shows the gateway document at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/*", route => {
      const url = gatewayView(route.request().url());
      if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
      if (url.pathname.endsWith("/document")) return route.fulfill({ contentType: "text/html", body: PAGE });
      return url.pathname.startsWith("/v1/public/quotations/") ? route.fulfill({ json: shared }) : route.fulfill({ json: {} });
    });
    await page.goto(`/quotation/${"t".repeat(24)}`);
    await expect(page.getByTitle("Quotation from Travelian")).toBeVisible();
    await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible();
    expect(await overflow(page)).toBe(0);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/public-${width}.png`, fullPage: true });
  });
}
