import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// travelian#495: reissue, void and penalty charges as their own entries, on a booking (Fare tab) and a Ticket Sale Entry. The
// screen says who pays before saving, in the gateway's words. Made-up data, local-only session.
const rs = (rupees: number) => ({ amount_minor: rupees * 100, currency: "PKR" });
const AGENCY = "Karachi Travels and Tours (Private) Limited, Saddar branch";
const PAYER = { payer: "agency", name: AGENCY, note: `${AGENCY} (agency) pays: the amount is taken from its wallet (balance Rs 25,000).`,
  correction_note: "A minus amount goes back to the wallet, up to what was taken from it." };
const profit = { selling: rs(50_000), fees_charged: rs(0), supplier_charge: rs(46_000), supplier_charge_basis: "recorded", servicing: rs(3_000),
  recharged: rs(3_000), payment_fees: rs(0), refunds: rs(0), profit: rs(7_000), missing: [] };
const DETAIL = {
  source: "gateway_bookings", booking_id: "TRV-PE49ZP", pnr: "CAEDEC", product: "flight", customer_or_agency: "Test Customer With A Rather Long Family Name",
  statuses: { booking: "ticket_issued", payment: "paid", issuance: "issued" }, amount: rs(50_000), created_at: "2026-11-09T13:28:58Z",
  fare: { billable_price: rs(50_000), supplier_cost: rs(43_000), profit },
};
const FINANCE = { reference: "TRV-PE49ZP", charge_payer: PAYER, payment_fees: [], refunds: [], refundable: rs(0), supplier_charges: [
  { id: "c1", amount: rs(43_000), source: "issuance", recorded_at: "2026-11-09T14:00:00Z" },
  { id: "c2", amount: rs(3_000), source: "penalty", charged_to: "agency", charged_to_name: AGENCY, reason: "Airline no-show penalty for a passenger who did not travel on the outbound sector", supplier_reference: "ADM-1234567890", recorded_at: "2026-11-12T09:00:00Z" },
] };

async function open(page: Page, width: number, finance: unknown = FINANCE) {
  const sent: unknown[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/admin/bookings/TRV-PE49ZP") return route.fulfill({ json: DETAIL });
      if (url.pathname === "/v1/admin/finance/bookings/TRV-PE49ZP") return route.fulfill({ json: finance });
      if (url.pathname.endsWith("/supplier-charges")) { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 201, json: finance }); }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/bookings/TRV-PE49ZP/fare");
  return sent;
}

for (const width of [1440, 1024, 768, 390]) {
  test(`charges are listed and recorded at ${width}px`, async ({ page }) => {
    const sent = await open(page, width);
    const card = page.getByRole("region", { name: "Airline charges and fees" });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText("Penalty", { exact: true })).toBeVisible();
    await expect(card.getByText("Rs 43,000")).toHaveCount(0); // the ticket's own charge is not one of these
    await expect(page.getByText("Of which reissue, void and penalty")).toBeVisible();
    await expect(page.getByText("Charged to the agency or customer")).toBeVisible();
    await expect(card.getByText(`Charged to ${AGENCY}`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/servicing-${width}.png`, fullPage: true });
    await card.getByRole("button", { name: "Record charge" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(PAYER.note)).toBeVisible();
    await dialog.getByLabel("Amount (Rs)").fill("-100");
    await expect(dialog.getByText(PAYER.correction_note)).toBeVisible();
    await dialog.getByLabel("Amount (Rs)").fill("");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByText("Choose reissue, void or penalty.")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: "Void" }).click();
    await dialog.getByLabel("Amount (Rs)").fill("1,500");
    await dialog.getByLabel("Reason").fill("Void fee");
    if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/servicing-dialog-${width}.png` });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => sent).toEqual([{ charge_type: "void", amount_minor: 150_000, reason: "Void fee", supplier_reference: null }]);
  });
}

test("nothing is offered when the gateway leaves the charges out", async ({ page }) => {
  await open(page, 1440, { reference: "TRV-PE49ZP", payment_fees: [], refunds: [], refundable: rs(0) });
  await expect(page.getByRole("region", { name: "Fare" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Airline charges and fees")).toHaveCount(0);
});

const ENTRY = {
  id: "s21", number: 21, state: "confirmed", ticket_status: "issued", channel: "direct", customer_name: "Muhammad Abdullah Rehmanullah Khan Durrani",
  passengers: [{ name: "Muhammad Abdullah Rehmanullah Khan Durrani", cost: rs(67_000), sale: rs(69_674) }], submitted_at: "2026-12-27T05:00:00Z",
  sale: rs(69_674), received: rs(69_674), due: rs(1_500), servicing_charged: rs(1_500), profit: rs(2_674), history: [], editable: null, can_void: true,
  servicing: {
    can_record: true,
    charge_payer: { payer: "customer", name: "Muhammad Abdullah Rehmanullah Khan Durrani",
      note: "Muhammad Abdullah Rehmanullah Khan Durrani (customer) pays: the amount is added to what they owe (Customer Dues).",
      correction_note: "A minus amount is taken off what they owe, up to what was added." },
    charges: [{ id: "v1", charge_type: "reissue", amount: rs(1_500), charged_to: "customer", reason: "Date change", recorded_at: "2026-12-28T05:00:00Z" }],
  },
};

for (const width of [1440, 768, 390]) {
  test(`a ticket sale entry takes a charge, saying who pays, at ${width}px`, async ({ page }) => {
    const sent: unknown[] = [];
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/*", route => {
      const url = gatewayView(route.request().url());
      if (isGateway(url)) {
        if (url.pathname === "/v1/admin/finance/ticket-sales/entry/21") return route.fulfill({ json: ENTRY });
        if (url.pathname === "/v1/admin/finance/ticket-sales/s21/charges") { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 201, json: ENTRY.servicing }); }
        return route.fulfill({ status: 404, json: { detail: "Not found." } });
      }
      return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    });
    await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
      email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
      accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
    })));
    await page.goto("/admin/finance/ticket-sales/21");
    const card = page.getByRole("region", { name: "Airline charges and fees" });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText(/Charged to the customer/)).toBeVisible();
    await expect(page.getByText("Reissue, void and penalty charges", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/entry-${width}.png`, fullPage: true });
    await card.getByRole("button", { name: "Record charge" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(ENTRY.servicing.charge_payer.note)).toBeVisible();
    await dialog.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: "Penalty" }).click();
    await dialog.getByLabel("Amount (Rs)").fill("2,000");
    await dialog.getByLabel("Reason").fill("No-show");
    if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/entry-dialog-${width}.png` });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => sent).toEqual([{ charge_type: "penalty", amount_minor: 200_000, reason: "No-show", supplier_reference: null }]);
  });
}

test("a charge on an unpaid ticket can be recorded as transferred, and what is owed is shown", async ({ page }) => {
  const sent: unknown[] = [];
  const entry = { ...ENTRY, state: "deleted", servicing: { ...ENTRY.servicing, paid_by_bank: true, owed_to_supplier: rs(1_500) } };
  let shown: unknown = { ...entry, state: "confirmed" };
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/admin/finance/ticket-sales/entry/21") return route.fulfill({ json: shown });
      if (url.pathname === "/v1/admin/finance/ticket-sales/options") return route.fulfill({ json: { suppliers: [], agencies: [], customers: [], accounts: [{ id: "a1", name: "UBL Current", detail: "business" }] } });
      if (url.pathname === "/v1/admin/finance/ticket-sales/s21/charges") {
        sent.push(route.request().postDataJSON());
        shown = { ...entry, can_void: false, servicing: { ...entry.servicing, can_record: false } };
        return route.fulfill({ status: 201, json: entry.servicing });
      }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/finance/ticket-sales/21");
  const card = page.getByRole("region", { name: "Airline charges and fees" });
  await expect(card.getByText(/still to be transferred/)).toBeVisible({ timeout: 30_000 });
  await card.getByRole("button", { name: "Record charge" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Void" }).click();
  await dialog.getByLabel("Amount (Rs)").fill("500");
  await dialog.getByLabel("Reason").fill("Void fee");
  await dialog.getByRole("combobox", { name: "Supplier payment" }).click();
  await page.getByRole("option", { name: "Bank transfer" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Choose the bank account and enter the transaction reference.")).toBeVisible();
  await dialog.getByRole("combobox", { name: "Bank account" }).click();
  await page.getByRole("option", { name: "UBL Current" }).click();
  await dialog.getByLabel("Transaction reference").fill("FT-12");
  if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/entry-bank-390.png` });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => sent).toEqual([{ charge_type: "void", amount_minor: 50_000, reason: "Void fee", supplier_reference: null, paid_account_id: "a1", paid_reference: "FT-12" }]);
  // The voided entry keeps its charges; no new one can be added.
  await expect(card.getByText(/Charged to the customer/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Record charge" })).toHaveCount(0);
});

test("a voided entry takes the fee payment and a minus correction", async ({ page }) => {
  const sent: [string, unknown][] = [];
  const note = "This entry is voided: enter a minus amount to reverse a fee. No new charge can be added.";
  const correction = `A minus amount is taken off what they owe, up to what was added. Rs 1,500 already transferred to the supplier's bank stays on that account.`;
  const entry = { ...ENTRY, state: "deleted", can_void: false, can_record_fee_payment: true,
    servicing: { ...ENTRY.servicing, can_record: false, can_correct: true, paid_by_bank: true,
      charge_payer: { ...ENTRY.servicing.charge_payer, note, correction_note: correction } } };
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname === "/v1/admin/finance/ticket-sales/entry/21") return route.fulfill({ json: entry });
      if (url.pathname === "/v1/admin/finance/ticket-sales/options") return route.fulfill({ json: { suppliers: [], agencies: [], customers: [], accounts: [{ id: "a1", name: "UBL Current", detail: "business" }] } });
      if (url.pathname.endsWith("/fee-payments")) { sent.push(["payment", route.request().postDataJSON()]); return route.fulfill({ status: 204, body: "" }); }
      if (url.pathname.endsWith("/charges")) { sent.push(["charge", route.request().postDataJSON()]); return route.fulfill({ status: 201, json: entry.servicing }); }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/finance/ticket-sales/21");
  await page.getByRole("button", { name: "Record payment" }).click({ timeout: 30_000 });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Amount (Rs)")).toHaveValue(/1,?500/);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Choose the account the money was received into.")).toBeVisible();
  await dialog.getByRole("combobox", { name: "Received into" }).click();
  await page.getByRole("option", { name: "UBL Current" }).click();
  if (process.env.FINANCE_SHOTS_DIR) await page.screenshot({ path: `${process.env.FINANCE_SHOTS_DIR}/fee-payment-390.png` });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("region", { name: "Airline charges and fees" }).getByRole("button", { name: "Record charge" }).click();
  await expect(dialog.getByText(note)).toBeVisible();
  await dialog.getByLabel("Amount (Rs)").fill("-1,500");
  await expect(dialog.getByText(correction)).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Supplier payment" })).toHaveCount(0);
  await dialog.getByRole("combobox", { name: "Type" }).click();
  await page.getByRole("option", { name: "Reissue" }).click();
  await dialog.getByLabel("Reason").fill("Wrong fee");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => sent).toEqual([
    ["payment", { amount_minor: 150_000, account_id: "a1", reference: null }],
    ["charge", { charge_type: "reissue", amount_minor: -150_000, reason: "Wrong fee", supplier_reference: null }],
  ]);
});
