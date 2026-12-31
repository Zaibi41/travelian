import { calendarButton } from "./support/date-field";
import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Search > Group Tickets: a fare whose hold is a real booking at the supplier that can't be cancelled from Travelian
// ("create booking is the hold"). Local-only session and intercepted gateway answers (made-up values).
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const TICKET = { id: "t1", sector: "ISB - JED", departure_date: "2026-11-22", departure_time: "06:40", airline: "A very long airline name used for truncation checks",
  flight_number: "9P700", remaining: 12, baggage: "20", hand_carry: "7", meal: "No", selling_price: rs(168_000), stock: "supplier", can_hold: true };
const in30 = () => new Date(Date.now() + 28 * 60_000 + 14_000).toISOString();
const HELD = {
  booking_id: "TRV-GRP-000123", pnr: "K7P2QX", status: "held", hold_expires_at: in30(), adults: 2,
  flight: { airline: "Fly Jinnah", sector: "ISB - JED", departure_date: "2026-11-22", departure_time: "06:40" }, stock: "supplier",
  price_per_adult: rs(118_500), total: rs(237_000), amount_paid: rs(0), amount_due: rs(237_000), payment_status: "unpaid",
  customer: { name: "Ali Raza", phone: "+92 3001234567", email: "ali.raza@example.invalid" },
  travelers: [
    { position: 0, title: "MR", first_name: "Ali", last_name: "Raza", id_type: "PSPT", document_number: "AB1234567", date_of_birth: "1988-05-04" },
    { position: 1, title: "MRS", first_name: "Sana", last_name: "Raza", id_type: "PSPT", document_number: "AB1234567", date_of_birth: "1990-01-31" },
  ],
  payments: [], can_record_payments: true, can_issue_tickets: true,
};
const ACCOUNTS = { accounts: [{ id: "acct-0001", method: "bank_transfer", label: "Meezan Bank, Travelian current account" }] };

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  const state = { holds: 0, ended: false };
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/group-ticketing/tickets/t1") return route.fulfill({ json: { ...TICKET, hold_confirmation: WORDING } });
    if (url.pathname === "/v1/group-ticketing/holds") { state.holds += 1; return route.fulfill({ status: 201, json: HELD }); }
    if (url.pathname === "/v1/group-ticketing/holds/TRV-GRP-000123") {
      return route.fulfill({ json: state.ended ? { ...HELD, status: "expired", can_release: false, manual_release_notice: NOT_RELEASED } : HELD });
    }
    if (url.pathname === "/v1/admin/payment-accounts") return route.fulfill({ json: ACCOUNTS });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  return state;
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (page: Page, name: string) => page.screenshot({ path: `e2e/__screenshots__/${name}.png`, fullPage: true });

const WORDING = "Holding these seats creates a real booking at the supplier. It cannot be cancelled from Travelian.";
const NOT_RELEASED = "These seats have not been released: Travelian cannot cancel this booking. Contact Travelian to release them.";

for (const width of [1440, 1024, 768, 390]) {
  test(`real-booking hold: the question before holding, and seats not released after it ends at ${width}px`, async ({ page }) => {
    const state = await open(page, width);
    await page.goto("/admin/search/group-ticketing/hold?ticket=t1&from=ISB&to=JED&date=2026-11-22&adults=1");
    const customer = page.getByRole("region", { name: "Customer" });
    await customer.getByLabel("First Name").fill("Ali");
    await customer.getByLabel("Last Name").fill("Raza");
    await customer.getByLabel("Mobile Number").fill("+92 300 1234567");
    await customer.getByLabel("Email").fill("ali.raza@example.invalid");
    await customer.getByLabel("Passport Number").fill("AB1234567");
    const adult = page.getByRole("region", { name: "Adult 1" });
    await adult.getByRole("combobox", { name: /Gender/ }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name: "Male", exact: true }).press("Enter");
    for (const [label, year, month, day] of [["Date of Birth *", "1988", "3", "12"], ["Date of Expiry *", "2031", "0", "15"]]) {
      await calendarButton(adult.getByLabel(label)).click();
      const calendar = page.getByRole("dialog");
      await calendar.getByRole("combobox").nth(1).selectOption(year);
      await calendar.getByRole("combobox").nth(0).selectOption(month);
      await calendar.getByRole("gridcell", { name: day, exact: true }).first().click();
    }
    await page.getByRole("checkbox", { name: /non-refundable and non-changeable, and agrees/ }).check();
    await page.getByRole("button", { name: "Hold seats" }).click();
    const dialog = page.getByRole("dialog", { name: "Hold these seats?" });
    await expect(dialog).toContainText(WORDING);
    const box = await dialog.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0).toBe(true);
    expect(state.holds).toBe(0);
    await shot(page, `admin-group-hold-confirm-${width}`);
    await dialog.getByRole("button", { name: "Hold seats" }).click();
    await expect(page.getByRole("heading", { name: "Group seats held", level: 1 })).toBeVisible();
    expect(state.holds).toBe(1);

    state.ended = true;
    await page.goto("/admin/bookings/group-ticketing/TRV-GRP-000123/payments");
    await expect(page.getByText(NOT_RELEASED)).toBeVisible();
    await expect(page.getByText(/Unpaid holds lapse|hold new seats/)).toHaveCount(0);
    expect(await overflow(page)).toBe(0);
    await shot(page, `admin-group-not-released-${width}`);
  });
}
