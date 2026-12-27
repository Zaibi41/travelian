import { expect, test, type Page } from "@playwright/test";
import { docsShot } from "./support/docs-shot";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// Agencies (B2B) on the gateway: list, Add agency, Pending requests, and one agency's tabs. Every call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const LONG = "Long Name Travel & Tours International (Private) Limited of Lahore and Islamabad";
const agency = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  agency_id: id, agency_name: name, city: "Lahore", parent_agency_id: null, parent_agency_name: null, agency_status: "active",
  application_status: "approved", submitted_at: "2026-11-20T09:00:00Z", revision: 1, contact_name: "Bilal Haider",
  contact_email: "bilal@alhaider.pk", contact_phone: "+923001234567", user_count: 1, sub_agency_count: 0, wallet_balance_minor: 12_345_600, ...extra,
});
const A1 = agency("a1", LONG, { sub_agency_count: 1 });
const A2 = agency("a2", "Sky Travels", { agency_status: "suspended", city: null, wallet_balance_minor: 0 });
const REQUEST = agency("r1", "New Website Agency", { application_status: "pending_review", agency_status: "suspended" });
const SUB = agency("s1", "Al Haider Multan", { parent_agency_id: "a1", parent_agency_name: LONG, city: "Multan" });

const pricingRule = (id: string, extra: Record<string, unknown>) => ({
  id, product: "flights", supplier: null, airline_code: "PF", direction: "discount", kind: "percent", amount_minor: 0, percent_bp: 100, basis: "base",
  starts_on: null, ends_on: null, active: true, created_by: "Sana Khan", created_at: "2026-12-20T09:00:00Z", updated_at: "2026-12-20T09:00:00Z",
  warning: null, floor_hit_at: null, ...extra,
});
const PRICING = {
  rules: [
    pricingRule("p1", {}),
    pricingRule("p2", { product: "hotels", supplier: "hotelbeds", airline_code: null, kind: "fixed", amount_minor: 500_000, percent_bp: null, basis: "total",
      starts_on: "2027-01-01", ends_on: "2027-03-31", created_by: "a.very.long.staff.email.address.for.wrapping@travelian-international.example.com",
      warning: "Travelian adds no margin to these fares, so this discount is limited to Travelian's cost: the agency pays the normal price.",
      floor_hit_at: "2026-12-20T10:00:00Z" }),
  ],
  providers: [
    { code: "southair", name: "Southair", product: "flights", base_fare: false }, { code: "sooperfare", name: "SooperFare", product: "flights", base_fare: true },
    { code: "al_haider", name: "Al Haider", product: "groups", base_fare: false }, { code: "hotelbeds", name: "Hotelbeds", product: "hotels", base_fare: false },
  ],
};

const provider = (code: string, name: string, product: string, status = "live", allowed = false) => ({ code, name, product, status, allowed });
const PROVIDERS = [
  provider("southair", "Southair", "flights"), provider("sooperfare", "SooperFare", "flights", "live", true), provider("kyte", "Kyte", "flights", "testing"),
  provider("al_haider", "Al Haider", "groups", "live", true), provider("ratehawk", "RateHawk", "hotels"),
];

async function open(page: Page, path: string, { width = 1440, walletStatus = 200, addUserStatus = 200, me = { role: "super_admin", modules: {} as Record<string, string> } } = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const at = url.pathname;
    if (request.method() !== "GET") sent.push({ method: request.method(), path: at, body: request.postDataJSON() });
    if (at === "/v1/auth/me") return route.fulfill({ json: me });
    if (at === "/v1/admin/agencies/a1/access") return route.fulfill({ json: { providers: PROVIDERS } });
    if (at.startsWith("/v1/admin/agencies/a1/pricing-rules")) {
      if (request.method() === "GET") return route.fulfill({ json: PRICING });
      if (request.method() === "DELETE") return route.fulfill({ json: { id: "p1", deleted: true } });
      return route.fulfill({ status: request.method() === "POST" ? 201 : 200, json: pricingRule("p3", {}) });
    }
    if (at === "/v1/admin/agencies/r1/access") return route.fulfill({ json: { providers: PROVIDERS.map(p => ({ ...p, allowed: false })) } });
    if (at === "/v1/admin/agencies/a1/welcome-email") return route.fulfill({ json: { sent_at: "2026-12-20T09:00:00Z", sent_to: "bilal@alhaider.pk", last_error: null } });
    if (at === "/v1/admin/agencies/a1/access/southair") return route.fulfill({ json: { providers: PROVIDERS.map(p => p.code === "southair" ? { ...p, allowed: request.postDataJSON().allowed } : p) } });
    if (at === "/v1/admin/agencies/list") {
      const view = url.searchParams.get("view"), parent = url.searchParams.get("parent_agency_id");
      return route.fulfill({ json: view === "requests" ? [REQUEST] : parent ? [SUB] : [A1, A2] });
    }
    if (at.endsWith("/owner-logins")) {
      if (request.method() === "GET") return route.fulfill({ json: [{ user_id: "u1", email: "bilal@alhaider.pk", display_name: "Bilal Haider", active: true,
        signed_in: false, temporary_password: "open", temporary_password_expires_at: "2026-12-28T09:00:00Z" }] });
      return route.fulfill({ status: 201, json: { user_id: "u9", username: "sana@greenline.pk", temporary_password: "Trv-Example12345",
        expires_at: "2026-12-28T09:00:00Z", sign_in_url: "https://b2b.travelian.pk/signin", email_sent: true, email_error: null } });
    }
    if (at === "/v1/admin/agencies" && request.method() === "POST") return route.fulfill({ status: 201, json: agency("n1", request.postDataJSON().agency_name) });
    if (at === "/v1/admin/bookings") {
      sent.push({ method: "GET", path: `${at}?agency=${url.searchParams.get("agency")}`, body: null });
      return route.fulfill({ json: { source: "gateway_bookings", total: 1, filter_options: { agencies: [], providers: [] },
        cards: { all_bookings: 1, confirmed: 1, on_hold: 0, cancelled: 0, unpaid: 0, expiring_soon: 0, expiring_window_hours: 2 },
        items: [{ booking_id: "TRV-AGY001", pnr: "QWE123", product: "flight", sample: false, amount: { amount_minor: 4_500_000, currency: "PKR" }, airline_name: "PIA", airline_code: "PK",
          flight_number: "PK300", customer_or_agency: "Ali Raza", created_at: "2026-12-10T08:00:00Z",
          statuses: { booking: "confirmed", payment: "paid", issuance: "issued" } }] } });
    }
    if (at === "/v1/admin/agencies/a1/profile") return route.fulfill({ json: A1 });
    if (at === "/v1/admin/agencies/a1/users") {
      if (request.method() === "POST" && addUserStatus !== 200) return route.fulfill({ status: addUserStatus, json: { detail: "No Travelian account uses this email yet. Ask the person to register on the website and sign in once, then add them here." } });
      return route.fulfill({ json: [{ user_id: "u1", display_name: "Bilal Haider", email: "bilal@alhaider.pk", role: "agency_owner", active: true, added_at: "2026-11-20T09:00:00Z" }] });
    }
    if (at === "/v1/admin/finance/agency-wallets/a1") {
      if (walletStatus !== 200) return route.fulfill({ status: walletStatus, json: { detail: "Finance access denied." } });
      const money = (minor: number) => ({ amount_minor: minor, currency: "PKR" });
      return route.fulfill({ json: { wallet: { agency_id: "a1", agency_name: LONG, agency_status: "active", balance: money(12_345_600), deposits: money(12_345_600), last_deposit_at: "2026-11-25T09:00:00Z" },
        entries: [{ kind: "deposit", amount: money(12_345_600), balance_after: money(12_345_600), at: "2026-11-25T09:00:00Z", reference: "IBFT-1", account: "HBL" }] } });
    }
    if (at.startsWith("/v1/admin/agencies/")) return route.fulfill({ json: { ...A1, revision: 2 } });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  return sent;
}

test("the list shows name, city, wallet balance and Active/Blocked; Add agency sends the form; it stays after a refresh", async ({ page }) => {
  const sent = await open(page, "/admin/agencies");
  const rows = page.getByTestId("agency-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Rs 123,456");
  await expect(rows.nth(1)).toContainText("Blocked");
  await page.getByRole("button", { name: "Add agency" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: "Add agency" }).click();
  await expect(form.getByText("Enter the agency's name.")).toBeVisible();
  await form.getByLabel("Agency name").fill("Green Line Travels");
  await form.getByLabel("City (optional)").fill("Karachi");
  await form.getByLabel("Contact person", { exact: true }).fill("Sana Khan");
  await form.getByLabel("Contact email").fill("sana@greenline.pk");
  await form.getByLabel("Contact phone").fill("0300 1234567");
  await form.getByRole("button", { name: "Add agency" }).click();
  // The owner's sign-in is made next; its temporary password is shown once (issue 426).
  await expect(form.getByText("Trv-Example12345")).toBeVisible();
  await form.getByRole("button", { name: "Done" }).click();
  await expect(form).toHaveCount(0);
  expect(sent.at(-1)).toEqual({ method: "POST", path: "/v1/admin/agencies/n1/owner-logins", body: { include_password_in_email: false } });
  expect(sent.at(-2)).toEqual({ method: "POST", path: "/v1/admin/agencies", body: {
    agency_name: "Green Line Travels", city: "Karachi", contact_name: "Sana Khan", contact_email: "sana@greenline.pk", contact_phone: "+923001234567", parent_agency_id: null } });
  await page.reload();
  await expect(page.getByTestId("agency-row")).toHaveCount(2); // the list always comes from the gateway
});

test("Pending requests: approve asks for the providers and a reason", async ({ page }) => {
  const sent = await open(page, "/admin/agencies?tab=requests");
  await expect(page.getByTestId("agency-request")).toContainText("New Website Agency");
  await page.getByRole("button", { name: "Approve New Website Agency" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Documents checked");
  await page.getByRole("dialog").getByRole("checkbox", { name: "Southair" }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/v1/admin/agencies/r1/approve", body: { expected_revision: 1, reason: "Documents checked", provider_codes: ["southair"] } });
});

for (const width of [390, 768, 1440]) {
  test(`Approve dialog and welcome email note fit at ${width}px`, async ({ page }) => {
    await open(page, "/admin/agencies?tab=requests", { width });
    await page.getByRole("button", { name: "Approve New Website Agency" }).click();
    await expect(page.getByRole("dialog").getByRole("checkbox", { name: "RateHawk" })).toBeVisible();
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/approve-${width}.png` });
    await page.goto("/admin/agencies/a1");
    await expect(page.getByRole("button", { name: "Resend welcome email" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/welcome-${width}.png`, fullPage: true });
  });
}

test("one agency: Profile, Users (add explains a refusal), Sub-agencies, Wallet, Bookings", async ({ page }) => {
  const sent = await open(page, "/admin/agencies/a1", { addUserStatus: 409 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(LONG);
  const tabs = page.getByRole("navigation", { name: "Agency" });
  await expect(tabs.getByRole("link")).toHaveText(["Profile", "Users", "Sub-agencies", "Wallet", "Bookings", "Access", "Ledger", "Pricing"]);
  await page.getByRole("button", { name: "Block" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Unpaid dues");
  await page.getByRole("dialog").getByRole("button", { name: "Block" }).click();
  await expect.poll(() => sent.at(-1)?.path).toBe("/v1/admin/agencies/a1/suspend");
  await tabs.getByRole("link", { name: "Users" }).click();
  await expect(page).toHaveURL(/tab=users/);
  await expect(page.getByTestId("agency-user")).toContainText("Agency Owner");
  await page.route(/\/v1\/admin\/users\/invite$/, route => route.fulfill({ status: 409, json: { detail: "This email already has a Travelian account. Ask the person to sign in once, then add them again." } }));
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Agency" })).toHaveCount(0); // the agency is this one
  await dialog.getByLabel("Email").fill("new@alhaider.pk");
  await dialog.getByLabel("Full name").fill("New Person");
  await dialog.getByLabel("Reason").fill("New staff member");
  const request = page.waitForRequest(/\/v1\/admin\/users\/invite$/);
  await dialog.getByRole("button", { name: "Add user" }).click();
  expect((await request).postDataJSON()).toMatchObject({ role: "agency_staff", agency_id: "a1" });
  await expect(dialog.getByRole("alert")).toContainText("Ask the person to sign in once");
  await page.keyboard.press("Escape");
  await tabs.getByRole("link", { name: "Sub-agencies" }).click();
  await expect(page.getByTestId("agency-row")).toContainText("Al Haider Multan");
  await tabs.getByRole("link", { name: "Wallet" }).click();
  await expect(page.getByRole("region", { name: "Wallet history" })).toContainText("Top-up");
  await tabs.getByRole("link", { name: "Bookings" }).click();
  // The agency's bookings are listed here (no button, no filter to set).
  await expect(page.getByRole("link", { name: "Open its bookings" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Bookings" })).toContainText("QWE123");
  expect(sent.some(entry => entry.path === "/v1/admin/bookings?agency=a1")).toBe(true);
});

for (const width of [390, 768, 1440]) {
  test(`owner sign-in: Add agency dialog, password shown once, Users tab actions fit at ${width}px`, async ({ page }) => {
    const shots = process.env.SHOT_DIR ?? "test-results";
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await open(page, "/admin/agencies", { width });
    await page.getByRole("button", { name: "Add agency" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("Agency name").fill(LONG);
    await form.getByLabel("Contact person", { exact: true }).fill("Sana Khan");
    await form.getByLabel("Contact email").fill("a.very.long.agency.owner.email.address@travel-and-tours-international.example.com");
    await form.getByLabel("Contact phone").fill("0300 1234567");
    await page.screenshot({ path: `${shots}/426-add-${width}.png` });
    await form.getByRole("button", { name: "Add agency" }).click();
    await expect(form.getByText("Trv-Example12345")).toBeVisible();
    await page.screenshot({ path: `${shots}/426-password-${width}.png` });
    await fits();
    await page.goto("/admin/agencies/a1");
    await expect(page.getByText("Not signed in yet")).toBeVisible();
    await page.screenshot({ path: `${shots}/426-profile-${width}.png`, fullPage: true });
    await fits();
    await page.goto("/admin/agencies/a1?tab=users");
    await expect(page.getByRole("button", { name: "Resend sign-in details to Bilal Haider" })).toBeVisible();
    await page.screenshot({ path: `${shots}/426-users-${width}.png`, fullPage: true });
    await fits();
    await page.getByRole("button", { name: "Reset password for Bilal Haider" }).click();
    await expect(page.getByRole("dialog")).toContainText("Their current password stops working.");
  });
}

test("Wallet without Finance access says so instead of failing", async ({ page }) => {
  await open(page, "/admin/agencies/a1?tab=wallet", { walletStatus: 403 });
  await expect(page.getByText("History needs Finance access")).toBeVisible();
  await expect(page.getByText("Rs 123,456")).toBeVisible();
});

for (const width of [390, 768, 1024, 1440]) {
  test(`Agencies fit at ${width}px with long names`, async ({ page }) => {
    await open(page, "/admin/agencies", { width });
    await expect(page.getByTestId("agency-row")).toHaveCount(2);
    await expectReadableText(page, `agencies at ${width}px`);
    await docsShot(page, `agencies-${width}`);
    await page.goto("/admin/agencies/a1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(LONG);
    await expectReadableText(page, `agency at ${width}px`);
    await docsShot(page, `agency-${width}`);
  });
}

test("Super Admin edits the agency profile: Edit profile, Save changes, Cancel", async ({ page }) => {
  const sent = await open(page, "/admin/agencies/a1");
  await expect(page.getByRole("button", { name: "Save city" })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.getByLabel("Agency name").fill("Green Line Travels");
  await page.getByLabel("Phone").fill("0333 1112222");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Edit profile" })).toBeVisible();
  expect(sent.filter(call => call.method === "PATCH")).toHaveLength(0);
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.getByLabel("Email", { exact: true }).fill("not-an-email");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("sana@greenline.pk");
  await page.getByLabel("Agency name").fill("Green Line Travels");
  await page.getByLabel("Phone").fill("0333 1112222");
  await page.getByLabel("Contact person", { exact: true }).fill("Sana Khan");
  await page.getByLabel("City").fill("Karachi");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => sent.find(call => call.method === "PATCH")?.body).toEqual({
    agency_name: "Green Line Travels", contact_name: "Sana Khan", contact_email: "sana@greenline.pk", contact_phone: "+923331112222",
    city: "Karachi", expected_revision: 1 });
});

test("Access: switches per product; a Testing provider can't be turned on; turning off asks first", async ({ page }) => {
  const sent = await open(page, "/admin/agencies/a1?tab=access");
  for (const title of ["Flights", "Group Ticketing", "Hotels"]) await expect(page.getByRole("region", { name: title })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Kyte on or off" })).toBeDisabled();
  const southair = page.getByRole("switch", { name: "Southair on or off" });
  await southair.click();
  await expect(southair).toBeChecked();
  expect(sent.at(-1)).toEqual({ method: "PUT", path: "/v1/admin/agencies/a1/access/southair", body: { allowed: true } });
  await southair.click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Turn off" }).click();
  await expect(southair).not.toBeChecked();
  expect(sent.at(-1)).toEqual({ method: "PUT", path: "/v1/admin/agencies/a1/access/southair", body: { allowed: false } });
});

test("Access is view only for a role that may only view Agencies", async ({ page }) => {
  await open(page, "/admin/agencies/a1?tab=access", { me: { role: "admin", modules: { b2b: "view" } } });
  await expect(page.getByRole("switch", { name: "Southair on or off" })).toBeDisabled();
  await expect(page.getByRole("switch", { name: "SooperFare on or off" })).toBeDisabled();
});

for (const width of [390, 768, 1440]) {
  test(`Access fits at ${width}px`, async ({ page }) => {
    await open(page, "/admin/agencies/a1?tab=access", { width });
    await expect(page.getByRole("switch", { name: "RateHawk on or off" })).toBeVisible();
    await expectReadableText(page, `agency access at ${width}px`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/access-${width}.png`, fullPage: true });
  });
}

test("Pricing: an agency's rules are listed, added, edited and deleted", async ({ page }) => {
  const sent = await open(page, "/admin/agencies/a1?tab=pricing");
  const rules = page.getByTestId("agency-rule");
  await expect(rules.first()).toContainText("Flights · Any provider · AirSial (PF)");
  await expect(rules.first()).toContainText("Discount 1% of the base fare");
  await expect(rules.first()).toContainText("Added by Sana Khan on 20 Dec 2026");
  await expect(rules.nth(1)).toContainText("Discount Rs 5,000 per stay");
  await expect(rules.nth(1)).toContainText("1 Jan 2027 to 31 Mar 2027");
  await expect(rules.nth(1)).toContainText("A price was limited to Travelian's cost on 20 Dec 2026");
  const form = page.getByRole("region", { name: "New rule" });
  await form.getByRole("button", { name: "Save rule" }).click();
  await expect(form.getByText("Choose a provider, an airline, or both.")).toBeVisible();
  await form.getByRole("combobox", { name: "Airline" }).click();
  await page.getByPlaceholder("Search airline or code").fill("AirSial");
  await page.getByRole("option", { name: /AirSial/ }).click();
  await form.getByRole("combobox", { name: "Applies to" }).click();
  await page.getByRole("option", { name: "Base fare" }).click();
  await expect(form.getByText("Only SooperFare sends a base fare.")).toBeVisible();
  await form.getByLabel("Percentage").fill("1");
  await form.getByRole("button", { name: "Save rule" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "POST", path: "/v1/admin/agencies/a1/pricing-rules", body: {
    product: "flights", supplier: null, airline_code: "PF", direction: "discount", kind: "percent", amount_minor: 0, percent_bp: 100,
    basis: "base", starts_on: null, ends_on: null, active: true } });
  await rules.nth(1).getByRole("button", { name: /^Edit rule/ }).click();
  await page.getByRole("button", { name: "Update rule" }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ method: "PUT", path: "/v1/admin/agencies/a1/pricing-rules/p2",
    body: { product: "hotels", supplier: "hotelbeds", airline_code: null, amount_minor: 500_000, percent_bp: null, starts_on: "2027-01-01" } });
  await rules.first().getByRole("button", { name: /^Delete rule/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "DELETE", path: "/v1/admin/agencies/a1/pricing-rules/p1", body: null });
});

test("Pricing is view only for a role that may only view Agencies", async ({ page }) => {
  await open(page, "/admin/agencies/a1?tab=pricing", { me: { role: "admin", modules: { b2b: "view" } } });
  await expect(page.getByTestId("agency-rule")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Save rule" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Edit|Delete) rule/ })).toHaveCount(0);
});

for (const width of [390, 768, 1024, 1440]) {
  test(`Pricing fits at ${width}px`, async ({ page }) => {
    await open(page, "/admin/agencies/a1?tab=pricing", { width });
    await expect(page.getByTestId("agency-rule")).toHaveCount(2);
    await expectReadableText(page, `agency pricing at ${width}px`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/pricing-${width}.png`, fullPage: true });
  });
}

for (const width of [390, 768, 1440]) {
  test(`Super Admin deletes an agency with a reason at ${width}px`, async ({ page }) => {
    const sent = await open(page, "/admin/agencies/a1", { width });
    await page.getByRole("button", { name: "Delete agency" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Delete agency" }).click();
    await expect(dialog.getByText("Write a reason.", { exact: false })).toBeVisible();
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/delete-agency-${width}.png` });
    await dialog.getByLabel("Reason").fill("Test agency");
    await dialog.getByRole("button", { name: "Delete agency" }).click();
    await expect(page).toHaveURL(/\/admin\/agencies$/);
    expect(sent.at(-1)).toEqual({ method: "POST", path: "/v1/admin/agencies/a1/delete", body: { reason: "Test agency" } });
  });
}

test("an Admin has no Delete agency button", async ({ page }) => {
  await open(page, "/admin/agencies/a1", { me: { role: "admin", modules: { b2b: "edit" } } });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(LONG);
  await expect(page.getByRole("button", { name: "Delete agency" })).toHaveCount(0);
});
