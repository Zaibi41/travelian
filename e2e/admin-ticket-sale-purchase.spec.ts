import { expect, test, type Locator, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Ticket Sale Entry (issue 298): Purchased from, how the supplier was paid, group ticket fields, several passengers,
// the final PNR dialog; Unpaid to supplier on Supplier Balances; the Dashboard tracker's Supplier column and 48-hour
// highlight. Local-only session and made-up gateway answers, with long names.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const LONG_GROUP = "Ameer e Millat Travel and Tours Group Tickets Division (Lahore head office)";
const LONG_NAME = "Muhammad Azam Khan Niazi Abdul Rehman";
const OPTIONS = { is_finance: true, accounts: [{ id: "a1", name: "UBL Business", detail: "business" }, { id: "a2", name: "Meezan Business Current Account", detail: "business" }],
  partners: [{ id: "p1", name: "Karachi Travels and Tours (Private) Limited, Saddar branch" }],
  suppliers: [{ id: "airsial", name: "AirSial", source_type: "own_airline_id" }, { id: "nct", name: "NCT", source_type: "b2b_partner" },
    { id: "skypass", name: "SkyPass", source_type: "group_supplier" }, { id: "ameer", name: LONG_GROUP, source_type: "group_supplier" }] };
const passengers = [{ position: 1, name: LONG_NAME, ticket_number: null, cost: rs(60_000), sale: rs(65_000) },
  { position: 2, name: "Ayesha Azam", ticket_number: null, cost: rs(60_000), sale: rs(65_000) }];
const GROUP = { id: "g1", number: 12, channel: "b2b", agency_name: OPTIONS.partners[0].name, passenger_name: LONG_NAME, customer_person_id: "c1", travel_date: "2026-12-20",
  route: "LHE-JED", pnr: "GRP123", supplier_id: "ameer", supplier_name: LONG_GROUP, supplier_type: "group_supplier", supplier_payment: "unpaid",
  airline: "Saudia", flight_number: "SV739", departure_at: "2026-12-20T09:30:00Z", cost: rs(120_000), sale: rs(130_000), received: rs(50_000), due: rs(80_000),
  profit: rs(10_000), ticket_status: "awaiting_final_pnr", state: "confirmed", submitted_by_role: "super_admin", submitted_at: "2026-12-12T08:00:00Z", passengers };
const ISSUED = { ...GROUP, id: "g2", number: 11, supplier_id: "skypass", supplier_name: "SkyPass", supplier_payment: "balance", ticket_status: "issued", final_pnr: "X7K9PQ",
  has_ticket_pdf: true, passengers: passengers.map((p, i) => ({ ...p, ticket_number: `214000000000${i}` })) };
const PREVIEW = { cost: rs(120_000), sale: rs(130_000), profit: rs(10_000), due: rs(80_000), problems: [], confirmed_on_save: true, effects: [
  `Record a sale of Rs 130,000 for ${LONG_NAME} (2 passengers), sold through ${OPTIONS.partners[0].name}.`,
  `Add Rs 120,000 to what Travelian owes ${LONG_GROUP} (Unpaid to supplier) until it is marked paid.`,
  "Show on the Dashboard under group bookings awaiting final PNR until the final PNR is recorded.", "Profit: Rs 10,000."] };
const PAYABLES = { total: rs(120_000), items: [{ sale_id: "g1", number: 12, supplier_id: "ameer", supplier_name: LONG_GROUP, passenger_name: LONG_NAME,
  route: "LHE-JED", pnr: "GRP123", amount: rs(120_000), since: "2026-12-12T08:00:00Z" }] };

async function session(page: Page, width: number, json: Record<string, unknown>) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      const body = json[url.pathname];
      return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
}

const step = (form: Locator, name: string) => form.getByRole("tab", { name }).click();
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (width: number, name: string, fullPage = true) =>
  process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/tse-298-${width}-${name}.png`, animations: "disabled" as const, fullPage } : {};

for (const width of [1440, 1024, 768, 390]) {
  test(`Ticket Sale Entry purchased from, group ticket and passengers fit at ${width}px`, async ({ page }) => {
    await session(page, width, {
      "/v1/admin/finance/ticket-sales/options": OPTIONS, "/v1/admin/finance/ticket-sales": { can_confirm: true, can_edit: true, items: [GROUP, ISSUED] },
      "/v1/admin/finance/ticket-sales/preview": PREVIEW,
    });
    await page.goto("/admin/finance/ticket-sales");
    await expect(page.getByRole("heading", { level: 1, name: "Ticket Sale Entry" })).toBeVisible();
    const form = page.getByRole("form", { name: "Ticket Sale Entry" });
    await step(form, "4 · Purchase & sale");
    await form.getByLabel("Purchased from").click();
    await page.getByRole("option", { name: LONG_GROUP }).click();
    await form.getByLabel("How you paid the supplier").click();
    await page.getByRole("option", { name: "Bank transfer" }).click();
    await expect(form.getByLabel("Transaction reference")).toBeVisible();
    await form.getByLabel("How you paid the supplier").click();
    await page.getByRole("option", { name: "Not paid yet" }).click();
    await step(form, "2 · Trip");
    await form.getByLabel("Group booking reference or temporary PNR").fill("GRP123");
    await form.getByLabel("Airline").fill("Saudia");
    await form.getByLabel("Flight number").fill("SV739");
    await form.getByLabel("Departure date and time").fill("20-12-2026");
    await form.getByLabel("Departure time").fill("14:30");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.screenshot(shot(width, "trip-group"));
    await step(form, "3 · Passengers");
    await form.getByRole("combobox", { name: "Passenger" }).fill(LONG_NAME);
    await form.getByRole("button", { name: "Add passenger" }).click();
    await form.getByRole("group", { name: "Passenger 2" }).getByRole("combobox", { name: "Passenger" }).fill("Ayesha Azam");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.screenshot(shot(width, "passengers"));
    await step(form, "4 · Purchase & sale");
    for (const n of [1, 2]) {
      const amounts = form.getByRole("group", { name: `Amounts for passenger ${n}` });
      await amounts.getByLabel("Cost (Rs)").fill("60000");
      await amounts.getByLabel("Sale price (Rs)").fill("65000");
    }
    await expect(page.getByRole("region", { name: "This sale" }).getByText("Total sale")).toBeVisible();
    await expect(form.getByText(/what Travelian owes .* \(Unpaid to supplier\)/)).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.screenshot(shot(width, "form"));

    await page.getByRole("tab", { name: "All sales" }).click();
    const list = page.getByRole("region", { name: "Ticket sales" });
    await expect(list.getByText("Awaiting final PNR")).toBeVisible();
    await expect(list.getByText("Not paid yet")).toBeVisible();
    await page.getByRole("button", { name: "Record final PNR for entry #12" }).click();
    const dialog = page.getByRole("dialog", { name: "Final PNR for entry #12" });
    await expect(dialog.getByRole("button", { name: "Save final PNR" })).toBeInViewport();
    await expect(dialog.getByLabel(`Ticket number: ${LONG_NAME}`)).toBeVisible();
    await page.waitForTimeout(300);
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    await page.screenshot(shot(width, "final-pnr", false));
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Send entry #11 to passenger on WhatsApp" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open the ticket PDF for entry #11" })).toBeVisible();
  });

  test(`Unpaid to supplier and the Dashboard tracker fit at ${width}px`, async ({ page }) => {
    await session(page, width, {
      "/v1/admin/finance/suppliers": { suppliers: [] }, "/v1/admin/finance/supplier-payables": PAYABLES, "/v1/admin/finance/ticket-sales/options": OPTIONS,
      "/v1/admin/flight-operations/group-bookings-awaiting-final-pnr": { window_hours: 48, total: 2, departs_soon: 1, items: [
        { booking_id: "TSE-12", kind: "ticket_sale", ticket_sale_number: 12, departure_at: new Date(Date.now() + 20 * 3_600_000).toISOString(), departs_soon: true,
          route: "LHE-JED", airline_name: "Saudia", flight_number: "SV739", customer_or_agency: `${LONG_NAME} (${OPTIONS.partners[0].name})`, supplier_name: LONG_GROUP },
        { booking_id: "TRV-GRP-000124", departure_at: new Date(Date.now() + 9 * 86_400_000).toISOString(), departs_soon: false, route: "ISB → DMM",
          airline_name: "AirSial", flight_number: "PF742", customer_or_agency: "Sana Raza", supplier_name: "Al Haider" },
      ] },
    });
    await page.goto("/admin/finance/supplier-balances");
    const panel = page.getByRole("region", { name: "Unpaid to supplier" });
    await expect(panel.getByText("Rs 120,000 owed")).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.screenshot(shot(width, "unpaid"));
    await panel.getByRole("button", { name: /^Mark entry #12 paid/ }).click();
    const dialog = page.getByRole("dialog", { name: "Mark entry #12 paid" });
    await dialog.getByLabel("Bank account").click();
    await expect(page.getByRole("option", { name: "Meezan Business Current Account" })).toBeInViewport();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await page.goto("/admin");
    const card = page.getByRole("region", { name: "Group bookings awaiting final PNR" });
    await expect(card.getByRole("link", { name: "TSE-12" })).toHaveAttribute("href", "/admin/finance/ticket-sales?entry=12");
    await expect(card.getByRole("columnheader", { name: "Supplier" })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot(process.env.SHOT_DIR ? { path: `${process.env.SHOT_DIR}/tse-298-${width}-dashboard.png`, animations: "disabled" } : {});
  });
}
