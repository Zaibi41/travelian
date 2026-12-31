import { calendarButton } from "./support/date-field";
import { expect, test, type Page, type Request } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Agent tools (issue 474): the customer board, the hotel voucher and the Fare Simulator. Local-only session and
// intercepted gateway answers (made-up values); nothing reaches a real gateway.
const LONG = "Muhammad Abdullah Rehmanullah Khan Durrani and Family Travel Group";
const CARDS = [
  { id: "c-1", customer_name: LONG, phone: "0300 1234567", email: "abdullah@a-very-long-company-domain-name.example.invalid", stage: "enquiry",
    follow_up_on: "2026-12-20", note: "Umrah in February for eight people, wants a direct flight and hotels close to the Haram.", updated_at: "2026-12-20T10:00:00Z" },
  { id: "c-2", customer_name: "Test Customer", stage: "quoted", follow_up_on: "2026-12-28", updated_at: "2026-12-27T10:00:00Z",
    quotation: { id: "q-1", origin: "LHE", destination: "DXB", total: { amount_minor: 8_500_000, currency: "PKR" }, status: "sent" } },
];
const AGENCY = { agency_id: "ag-1", agency_name: "Synthetic Travel and Tours of Greater Lahore (Private) Limited", agency_status: "active",
  application_status: "approved", contact_email: "desk@example.invalid", contact_phone: "0300 0000000", website: "https://example.invalid" };
const RULE = { id: "r-1", supplier: "southair", amount_minor: -10_000, active: false, product: "flights", channel: "both", updated_at: "2026-12-01T00:00:00Z" };
const RESULT = { currency: "PKR", adults: 1, supplier_fare_minor: 2_500_000, markup_minor: -10_000, agency_adjustment_minor: 0, platform_fee_minor: 0,
  selling_minor: 2_490_000, total_cost_minor: 2_500_000, total_minor: 2_490_000, margin_minor: -10_000, rule_id: "r-1" };

async function open(page: Page, width: number, path: string, { role = "super_admin", empty = false } = {}) {
  const sent: Request[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const get = request.method() === "GET";
    if (!get) sent.push(request);
    if (url.pathname === "/v1/customer-board") {
      return get ? route.fulfill({ json: { cards: empty ? [] : CARDS, today: "2026-12-28" } }) : route.fulfill({ status: 201, json: CARDS[1] });
    }
    if (url.pathname.startsWith("/v1/customer-board/")) return request.method() === "DELETE" ? route.fulfill({ status: 204 }) : route.fulfill({ json: CARDS[1] });
    if (url.pathname === "/v1/quotations") return route.fulfill({ json: { total: 0, items: [] } });
    if (url.pathname === "/v1/agencies/me") return route.fulfill({ json: AGENCY });
    if (url.pathname === "/v1/admin/flight-pricing/suppliers") {
      return route.fulfill({ json: { suppliers: [{ code: "southair", name: "Southair", status: "live", product: "flights" }] } });
    }
    if (url.pathname === "/v1/admin/flight-pricing/rules") return route.fulfill({ json: { rules: [RULE] } });
    if (url.pathname === "/v1/admin/flight-pricing/simulate") return route.fulfill({ json: RESULT });
    if (url.pathname === "/v1/admin/agencies/list") return route.fulfill({ json: [AGENCY] });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(group => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: [group], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })), role);
  await page.goto(path);
  return sent;
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

for (const width of [390, 768, 1024, 1440]) {
  test(`customer board fits at ${width}px`, async ({ page }) => {
    await open(page, width, "/admin/customers/board", { role: "agency_owner" });
    await expect(page.getByRole("region", { name: "Enquiry" })).toContainText("Overdue");
    await expect(page.getByRole("region", { name: "Quoted" })).toContainText("Due today");
    await expect(page.getByRole("link", { name: `WhatsApp ${LONG}` })).toHaveAttribute("href", "https://wa.me/923001234567");
    expect(await overflow(page)).toBe(0);
    await shot(page, `board-${width}`);
    await page.getByRole("button", { name: "Add enquiry" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await shot(page, `board-add-${width}`);
    expect(await overflow(page)).toBe(0);
  });

  test(`hotel voucher previews, fits and downloads at ${width}px`, async ({ page }) => {
    test.slow(); // drawing the PDF takes a while on a busy machine
    await open(page, width, "/admin/quotations/hotel-voucher", { role: "agency_owner" });
    const sheet = page.getByTestId("voucher-sheet");
    await expect(sheet).toContainText("Synthetic Travel and Tours");
    await page.getByRole("button", { name: "Download PDF" }).click();
    await expect(page.getByText("Enter the hotel's name.")).toBeVisible();
    await page.getByLabel("Hotel name").fill("Pearl Continental Hotel and Convention Centre, Upper Mall Lahore Cantonment");
    await page.getByLabel("Guest names, one per line").fill("Test Guest\nSecond Test Guest");
    for (const [field, day] of [["Check-in", "10/01/2027"], ["Check-out", "13/01/2027"]]) {
      await calendarButton(page.getByLabel(field, { exact: true })).click();
      const calendar = page.getByRole("dialog");
      await calendar.getByRole("combobox").nth(1).selectOption("2027").catch(async () => calendar.locator("select").nth(1).selectOption("2027"));
      await calendar.locator("select").first().selectOption("0");
      await calendar.getByRole("gridcell", { name: day.slice(0, 2), exact: true }).click();
      // The picker fades out: wait for it, or the next one opens beside it and every day appears twice.
      await expect(calendar).toHaveCount(0);
    }
    await expect(sheet).toContainText("Nights");
    await expect(sheet).toContainText("10 Jan 2027");
    expect(await overflow(page)).toBe(0);
    await shot(page, `voucher-${width}`);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PDF" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("hotel-voucher.pdf");
    if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/voucher-${width}.pdf`);
  });

  test(`fare simulator calculates and fits at ${width}px`, async ({ page }) => {
    const sent = await open(page, width, "/admin/pricing?tab=simulator");
    await page.getByLabel("Total fare per adult (Rs)").fill("25000");
    await page.getByRole("button", { name: "Calculate" }).click();
    await expect(page.getByRole("region", { name: "Result" })).toContainText("Rs 24,900");
    expect(sent.find(r => r.url().includes("/simulate"))!.postDataJSON()).toMatchObject({ supplier: "southair", fare_minor: 2_500_000, adults: 1 });
    expect(await overflow(page)).toBe(0);
    await shot(page, `simulator-${width}`);
  });
}

test("an empty board, and the ways in", async ({ page }) => {
  await open(page, 390, "/admin/customers/board", { empty: true });
  await expect(page.getByText("No enquiries yet.")).toBeVisible();
  await shot(page, "board-empty-390");
});

test("a card is moved and deleted", async ({ page }) => {
  const sent = await open(page, 1440, "/admin/customers/board");
  const card = page.getByRole("article", { name: "Test Customer" });
  await card.getByLabel("Stage").click();
  await page.getByRole("option", { name: "Won" }).click();
  await expect.poll(() => sent.map(r => r.method())).toContain("PATCH");
  await card.getByRole("button", { name: "Delete Test Customer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => sent.map(r => r.method())).toContain("DELETE");
});
