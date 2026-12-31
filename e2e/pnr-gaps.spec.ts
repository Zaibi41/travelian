import { expect, test, type Page, type Request } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { overflow } from "./support/finance";
import { CONVERSION } from "./support/pnr-fixture";

// PNR gaps: the ticketing time limit (read, reminder, list on the customer board) and the invoice from a PNR.
// Every gateway call is answered here; names and amounts are invented.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const LONG = "Muhammad Abdullah Rehmanullah Khan Durrani and Family Travel Group";
const limited = (n: number, ticket_by: string, extra = {}) => ({ id: `c-${n}`, customer_name: n === 1 ? LONG : `Test Customer ${n}`, pnr: "SAMPLE",
  stage: "enquiry", ticket_by, ticket_remind_hours: 24, updated_at: "2026-12-20T10:00:00Z", ...extra });
const LIMITS = [limited(1, "2099-01-10T13:00:00Z"), limited(2, "2026-01-02T05:00:00Z"), ...[3, 4, 5, 6].map(n => limited(n, `2099-02-0${n}T05:00:00Z`)),
  limited(7, "2099-01-01T05:00:00Z", { stage: "won" })];

async function open(page: Page, width: number, path: string, cards: object[] = LIMITS) {
  const sent: Request[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const at = url.pathname;
    const get = request.method() === "GET";
    if (!get && /agent-tools|customer-board/.test(at)) sent.push(request);
    if (at === "/v1/auth/me") return route.fulfill({ json: { role: "agency_owner", modules: { dashboard: "view", bookings: "edit", customers: "edit" } } });
    if (at.endsWith("/pnr/convert")) return route.fulfill({ json: { ...CONVERSION, ticketing_limit: { date: "2099-01-10", time: "18:00" } } });
    if (at.endsWith("/pnr/invoice-number")) return route.fulfill({ json: { invoice_number: "INV-000007" } });
    if (at.endsWith("/pnr/invoice")) return route.fulfill({ body: "%PDF-1.4", contentType: "application/pdf" });
    if (at === "/v1/customer-board") return get ? route.fulfill({ json: { cards, today: "2026-12-28" } }) : route.fulfill({ status: 201, json: LIMITS[0] });
    if (at.startsWith("/v1/customer-board/")) return route.fulfill({ json: LIMITS[0] });
    if (at === "/v1/quotations") return route.fulfill({ json: { total: 0, items: [] } });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["agency_owner"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  return sent;
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
};
// Polled: a dialog is still zooming in when its buttons first show, so an early measurement reads short.
const tall = (page: Page, name: string) => expect.poll(async () => (await page.getByRole("button", { name, exact: true }).boundingBox())!.height, { message: name }).toBeGreaterThanOrEqual(44);

for (const width of [390, 768, 1024, 1440]) {
  test(`time limit, reminder and invoice at ${width}px`, async ({ page }) => {
    const sent = await open(page, width, "/admin/quotations/pnr-converter");
    await page.getByRole("button", { name: "Sample" }).click();
    await page.getByRole("button", { name: "Convert" }).click();
    const limit = page.getByRole("region", { name: "Ticketing time limit" });
    await expect(limit).toContainText("10 Jan 2099, 18:00 Pakistan time");
    await expect(limit).toContainText("no time zone, so Pakistan time is assumed");
    expect(await overflow(page)).toBe(0);
    await shot(page, `pnr-limit-${width}`);

    await limit.getByRole("button", { name: "Set reminder" }).click();
    const reminder = page.getByRole("dialog", { name: "Set reminder" });
    await expect(reminder.getByLabel("Customer name")).toHaveValue(CONVERSION.passengers[0].name);
    await shot(page, `pnr-reminder-${width}`);
    if (width === 390) for (const name of ["Save", "Cancel"]) await tall(page, name);
    await reminder.getByRole("button", { name: "Save" }).click();
    await expect(limit).toContainText("Reminder set.");
    expect(sent.at(-1)!.postDataJSON()).toMatchObject({ pnr: "SAMPLE", ticket_by: "2099-01-10T18:00:00+05:00", ticket_remind_hours: 24 });

    await page.getByRole("button", { name: "Invoice", exact: true }).click();
    const invoice = page.getByRole("dialog", { name: "Invoice" });
    await invoice.getByRole("button", { name: "Download PDF" }).click();
    await expect(invoice.getByText("Enter what this amount is for.")).toBeVisible();
    await expect(invoice.getByText("Enter an amount, for example 25000.")).toBeVisible();
    await invoice.getByLabel("Item 1", { exact: true }).fill("Air tickets for the whole family, Karachi to London and back, including taxes");
    await invoice.getByLabel("Rate (Rs)", { exact: true }).fill("250,000");
    await invoice.getByRole("button", { name: "Add item" }).click();
    await invoice.getByLabel("Item 2", { exact: true }).fill("Service charge");
    await invoice.getByLabel("Rate (Rs)", { exact: true }).nth(1).fill("1500.50");
    await invoice.getByLabel("Qty").nth(1).fill("2");
    await invoice.getByLabel("Discount (Rs, optional)").fill("500");
    await invoice.getByLabel("Amount due (Rs, optional)").fill("0");
    await invoice.getByRole("button", { name: "Add hotel" }).click();
    const stay = invoice.getByRole("group", { name: "Hotel 1" });
    await stay.getByLabel("Hotel name").fill("Synthetic Hotel");
    await stay.getByLabel("Check-in").fill("10-01-2099");
    await stay.getByLabel("Check-out").fill("14-01-2099");
    await stay.getByLabel("Rate per night (Rs)").fill("18000");
    await stay.scrollIntoViewIfNeeded();
    await shot(page, `pnr-invoice-${width}`);
    expect(await overflow(page)).toBe(0);
    expect(await invoice.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
    if (width === 390) for (const name of ["Add item", "Download PDF", "Remove item 1"]) await tall(page, name);
    const download = page.waitForEvent("download");
    await invoice.getByRole("button", { name: "Download PDF" }).click();
    expect((await download).suggestedFilename()).toBe("INV-000007.pdf");
    expect(sent.at(-1)!.postDataJSON()).toMatchObject({ invoice_number: "INV-000007", discount_minor: 50_000, amount_due_minor: 0,
      lines: [{ quantity: 1, amount_minor: 25_000_000 }, { quantity: 2, amount_minor: 150_050 }],
      hotels: [{ kind: "hotel", hotel: "Synthetic Hotel", check_in: "2099-01-10", check_out: "2099-01-14", rooms: 1, rate_minor: 1_800_000 }] });
    await expect(invoice.getByLabel("Invoice number")).toHaveValue("INV-000007");
  });

  test(`time limits on the customer board at ${width}px`, async ({ page }) => {
    const sent = await open(page, width, "/admin/customers/board");
    const list = page.getByRole("region", { name: "Ticketing time limits" });
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await expect(list.getByRole("listitem").first()).toContainText("Passed");
    await expect(list).toContainText("10 Jan 2099, 18:00");
    await expect(list).not.toContainText("Test Customer 7");
    expect(await overflow(page)).toBe(0);
    await shot(page, `board-limits-${width}`);
    await list.getByRole("button", { name: "Show all (6)" }).click();
    await expect(list.getByRole("listitem")).toHaveCount(6);
    await list.getByRole("button", { name: `Edit reminder for ${LONG}` }).click();
    const dialog = page.getByRole("dialog", { name: "Edit reminder" });
    await expect(dialog.getByLabel("Time (Pakistan time)")).toHaveValue("18:00");
    await shot(page, `board-limit-edit-${width}`);
    expect(await overflow(page)).toBe(0);
    await dialog.getByRole("button", { name: "Remove reminder" }).click();
    expect(sent).toHaveLength(0);
    await dialog.getByRole("button", { name: "Confirm removal" }).click();
    await expect(dialog).toBeHidden();
    expect(sent.at(-1)!.postDataJSON()).toEqual({ ticket_by: null });
  });
}

test("no time limit, no list", async ({ page }) => {
  await open(page, 390, "/admin/customers/board", []);
  await expect(page.getByText("No enquiries yet.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Ticketing time limits" })).toHaveCount(0);
});
