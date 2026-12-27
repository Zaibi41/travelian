import { expect, test, type Page, type Request } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { chooseMore } from "./support/more-menu";
import { docsShot } from "./support/docs-shot";
import { expectReadableText } from "./support/type-scale";

// Customers & Travelers: search, detail, add person, duplicate choice, merge, permissions and
// no horizontal page scroll. Local-only session and intercepted gateway answers (made-up,
// full values); nothing reaches a real gateway.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const LONG = { first_name: "Muhammad Abdullah Rehman", last_name: "Rehmanullah Khan Durrani" };
const DOCS = [
  { id: "d-1", id_type: "PSPT", document_country: "PAK", document_number: "AB1234567", document_expiry: "2031-01-01", document_validity: "valid" },
  { id: "d-2", id_type: "NATI", document_country: "PAK", document_number: "3520212345671" },
];
const ONE = { id: "p-00000001", title: "MR", ...LONG, date_of_birth: "1990-01-31", nationality: "PAK", phone: "+92 3001234567",
  email: "abdullah@a-very-long-company-domain-name.example.invalid", documents: DOCS, last_booking_at: "2026-11-09T13:28:58Z", match: "name" };
const TWO = { id: "p-00000002", title: "MR", first_name: "Muhammad", last_name: "Durrani", date_of_birth: "1990-01-31", phone: "+92 3001111111", documents: [], match: "name" };
const DETAIL = { ...ONE, match: undefined, date_of_birth: "1990-01-31", can_manage: true, can_merge: true,
  bookings: [
    { booking_id: "TRV-PE49ZP", created_at: "2026-11-09T13:28:58Z", role: "traveler", pnr: "63B55C", product: "flight", route: "LHE → IST → YYZ → IST → LHE",
      departure_local: "2026-11-19T00:25", statuses: { booking: "ticket_issued", payment: "paid", issuance: "issued" },
      ticket_numbers: ["2142345678901", "2142345678902"], selling_price: { amount_minor: 46_700_000, currency: "PKR" },
      supplier_cost: { amount_minor: 45_770_000, currency: "PKR" }, profit: { amount_minor: 930_000, currency: "PKR" } },
    { booking_id: "TRV-GR0UP1", created_at: "2026-11-10T09:00:00Z", role: "customer", product: "group", route: "LHE → JED",
      departure_local: "2026-12-02T03:10", statuses: { booking: "held", payment: "unpaid", issuance: "not_issued" }, ticket_numbers: [],
      selling_price: { amount_minor: 19_000_000, currency: "PKR" }, cost_unknown: true },
  ] };

interface Options { canManage?: boolean; canMerge?: boolean; forbidden?: boolean }

async function open(page: Page, width: number, path: string, { canManage = true, canMerge = true, forbidden = false }: Options = {}) {
  const posts: Request[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (isGateway(url)) {
      if (forbidden) return route.fulfill({ status: 403, json: { detail: "Back office only.", code: "not_allowed" } });
      if (request.method() === "POST") posts.push(request);
      if (url.pathname === "/v1/admin/customers" && request.method() === "GET") {
        return route.fulfill({ json: { results: [ONE, TWO], can_manage: canManage, can_merge: canMerge } });
      }
      if (url.pathname === "/v1/admin/customers" && request.method() === "POST") {
        const body = request.postDataJSON();
        if (!body.duplicate_choice) {
          return route.fulfill({ status: 409, json: { detail: "A saved person looks like the same person.", code: "possible_duplicate", possible_duplicate: TWO, reason: "same_phone" } });
        }
        return route.fulfill({ status: 201, json: { person: { ...DETAIL, id: "p-00000003", first_name: "New", last_name: "Person" }, outcome: "created" } });
      }
      if (url.pathname === "/v1/admin/customers/p-00000001/merge") return route.fulfill({ json: { ...DETAIL, id: "p-00000002" } });
      const detail = url.pathname.match(/^\/v1\/admin\/customers\/(p-\d+)$/);
      if (detail) return route.fulfill({ json: { ...DETAIL, id: detail[1], can_manage: canManage, can_merge: canMerge, ...(detail[1] === "p-00000003" ? { first_name: "New", last_name: "Person" } : {}) } });
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  return posts;
}

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [390, 768, 1024, 1440]) {
  test(`search, travelers and detail fit at ${width}px`, async ({ page }) => {
    await open(page, width, "/admin/customers");
    await page.getByLabel("Search", { exact: true }).fill("durrani");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const table = page.getByRole("region", { name: "Customers" });
    await expect(table).toContainText("+92 3001234567");
    await expect(page).toHaveURL(/q=durrani/);
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `customers at ${width}px`);

    await page.getByRole("link", { name: "Travelers", exact: true }).click();
    await expect(page.getByRole("region", { name: "Travelers" })).toContainText("31 Jan 1990");
    await expect(page.getByRole("region", { name: "Travelers" })).toContainText("Passport AB1234567");
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `travelers at ${width}px`);

    await page.getByRole("link", { name: `${LONG.first_name} ${LONG.last_name}` }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${LONG.first_name} ${LONG.last_name}`);
    await expect(page.getByRole("region", { name: "Documents" })).toContainText("3520212345671");
    const history = page.getByRole("region", { name: "Bookings" });
    await expect(history).toContainText("TRV-PE49ZP");
    await expect(history).toContainText("LHE → IST → YYZ → IST → LHE");
    await expect(history).toContainText("2142345678902");
    await expect(history).toContainText("Profit");
    await docsShot(page, `customer-booking-history-${width}`);
    await expect(page.getByText(/reveal/i)).toHaveCount(0);
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `person detail at ${width}px`);
  });
}

test("add a person, see the possible duplicate, keep separate", async ({ page }) => {
  const posts = await open(page, 1440, "/admin/customers");
  await page.getByRole("button", { name: "Add Customer" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Customer" });
  await dialog.getByLabel("First name").fill("New");
  await dialog.getByLabel("Last name").fill("Person");
  await dialog.getByLabel("Phone", { exact: true }).fill("3001234567");
  await dialog.getByLabel("Email").fill("new.person@example.invalid");  // the default would ask to confirm (issue 424)
  await dialog.getByRole("button", { name: "Save" }).click();
  const notice = dialog.getByRole("region", { name: "Possible duplicate" });
  await expect(notice).toContainText("Possible duplicate: Same phone");
  await expect(notice).toContainText("+92 3001111111");
  await expect(dialog).not.toContainText("possible_duplicate");
  await notice.getByRole("button", { name: "Keep separate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New Person" })).toBeVisible();
  const bodies = posts.filter(r => r.url().endsWith("/v1/admin/customers")).map(r => r.postDataJSON());
  expect(bodies[0].duplicate_choice).toBeUndefined();
  expect(bodies[1].duplicate_choice).toEqual({ choice: "keep_separate", person_id: "p-00000002" });
  expect(bodies[1].phone).toBe("3001234567");
});

test("merge needs a person and a reason, then opens the kept record", async ({ page }) => {
  const posts = await open(page, 1024, "/admin/customers?q=durrani");
  await chooseMore(page, `More actions for ${LONG.first_name} ${LONG.last_name}`, "Merge duplicates");
  const dialog = page.getByRole("dialog", { name: "Merge duplicates" });
  await expect(dialog.getByRole("button", { name: "Merge", exact: true })).toBeDisabled();
  await dialog.getByLabel("Person to keep").first().fill("muhammad");
  await dialog.getByRole("button", { name: "Search" }).click();
  await dialog.getByRole("radio").first().check();                         // the source itself is not offered
  await expect(dialog.getByRole("radio")).toHaveCount(1);
  await dialog.getByLabel("Reason").fill("Same person, two records");
  const box = await dialog.boundingBox();
  expect(box && box.y >= 0 && box.y + box.height <= 900).toBe(true);
  await dialog.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/customers\/people\/p-00000002$/);
  const merge = posts.find(r => r.url().endsWith("/merge"));
  expect(merge?.postDataJSON()).toEqual({ merge_into_person_id: "p-00000002", reason: "Same person, two records" });
});

test("a role without manage_people or merge_people sees no edit or merge buttons", async ({ page }) => {
  await open(page, 1440, "/admin/customers?q=durrani", { canManage: false, canMerge: false });
  await expect(page.getByRole("region", { name: "Customers" })).toContainText("+92 3001234567");
  await expect(page.getByRole("button", { name: /^Edit/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Merge/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Customer" })).toHaveCount(0);
  await page.getByRole("button", { name: "More actions for Muhammad Durrani" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["View bookings"]);
  await page.getByRole("menuitem", { name: "View bookings" }).click();
  await expect(page.getByRole("region", { name: "Documents" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Edit|Merge duplicates|Attach document|Remove)/ })).toHaveCount(0);
});

test("agency roles get a plain notice, not data", async ({ page }) => {
  await open(page, 768, "/admin/customers?q=durrani", { forbidden: true });
  await expect(page.getByText("Not available for your role")).toBeVisible();
  await expect(page.getByText("not_allowed")).toHaveCount(0);
  expect(await overflow(page)).toBe(0);
});

test("opens with the 50 most recent people, before any search", async ({ page }) => {
  const asked: URL[] = [];
  page.on("request", request => {
    const url = gatewayView(request.url());
    if (isGateway(url) && url.pathname === "/v1/admin/customers") asked.push(url);
  });
  await open(page, 1440, "/admin/customers");
  const list = page.getByRole("region", { name: "Customers" });
  await expect(list).toContainText("The 50 most recent people");
  await expect(list.getByRole("row")).toHaveCount(3); // header + the two people the gateway returned
  expect(asked[0].searchParams.get("q")).toBeNull();
  expect(asked[0].searchParams.get("limit")).toBe("50");
});

// Issue 316: the ID card and the passport together; the popup scrolls inside, with Save always in view.
for (const width of [390, 768, 1024, 1440]) {
  test(`Add Customer takes an ID card and a passport, Save stays in view at ${width}px`, async ({ page }) => {
    const posts = await open(page, width, "/admin/customers");
    await page.getByRole("button", { name: "Add Customer" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Customer" });
    await expect(dialog.getByLabel("Document type")).toHaveCount(0);
    await dialog.getByLabel("First name").fill(LONG.first_name.slice(0, 25));
    await dialog.getByLabel("Last name").fill(LONG.last_name.slice(0, 25));
    await dialog.getByLabel("CNIC / B-Form number").fill("3520212345671");
    await expect(dialog.getByLabel("CNIC / B-Form number")).toHaveValue("35202-1234567-1");
    await dialog.getByRole("checkbox", { name: "Lifetime" }).click();
    await dialog.getByLabel("Passport number").fill("ab1234567");
    await expect(dialog.getByLabel("Passport number")).toHaveValue("AB1234567");
    await expect(dialog.getByLabel("Issuing country")).toContainText("Pakistan");
    const save = dialog.getByRole("button", { name: "Save" });
    await expect(save).toBeInViewport();
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/add-customer-${width}.png` });
    await save.click();  // the passport has no expiry yet: the form says so and sends nothing
    await expect(dialog.getByText("Enter the expiry date.", { exact: true })).toBeVisible();
    expect(posts.filter(r => r.url().endsWith("/v1/admin/customers"))).toHaveLength(0);
  });
}

test("Edit Customer shows both saved documents", async ({ page }) => {
  await open(page, 1440, "/admin/customers/people/p-00000001");
  await page.getByRole("button", { name: /^Edit/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("CNIC / B-Form number")).toHaveValue("35202-1234567-1");
  await expect(dialog.getByRole("checkbox", { name: "Lifetime" })).toBeChecked();
  await expect(dialog.getByLabel("Passport number")).toHaveValue("AB1234567");
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/edit-customer-1440.png` });
});

// Issue 333: "Passport has only one name" on Add Customer: one name is enough; the optional fields show; Save stays in view.
for (const width of [390, 768, 1024, 1440]) {
  test(`Add Customer with Passport has only one name, Save stays in view at ${width}px`, async ({ page }) => {
    const posts = await open(page, width, "/admin/customers");
    await page.getByRole("button", { name: "Add Customer" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Customer" });
    await expect(dialog.getByLabel("Father's or husband's name (optional)")).toHaveCount(0);
    await dialog.getByLabel("First name").fill("Aqsa");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();  // both names are still needed
    await dialog.getByRole("checkbox", { name: "Passport has only one name" }).click();
    await expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled();
    await dialog.getByLabel("Father's or husband's name (optional)").fill("Muhammad Abdullah Rehman Rehmanullah Khan Durrani");
    await dialog.getByLabel("Other names shown in the passport (optional)").fill("Aqsa Bibi");
    await dialog.getByLabel("Name note (optional)").fill("The passport shows one name only");
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/single-name-${width}.png` });
    await expect(dialog.getByRole("button", { name: "Save" })).toBeInViewport();
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByRole("button", { name: "Save with default details" }).click();  // issue 424
    await expect.poll(() => posts.filter(r => r.url().endsWith("/v1/admin/customers")).length).toBe(1);
    expect(posts.find(r => r.url().endsWith("/v1/admin/customers"))!.postDataJSON()).toMatchObject({ first_name: "Aqsa", last_name: "", passport_single_name: true });
  });
}

// Issue 424: +92 and the default contact details; on a desktop or tablet the whole form shows without scrolling.
for (const [width, height] of [[390, 844], [768, 1024], [1024, 768], [1366, 768], [1440, 900]]) {
  test(`Add Customer contact details, compact at ${width}x${height}`, async ({ page }) => {
    const posts = await open(page, width, "/admin/customers");
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Add Customer" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Customer" });
    const code = dialog.getByLabel("Country code");
    await expect(code).toContainText("+92");
    await expect(dialog.getByLabel("Phone", { exact: true })).toHaveValue("3244440014");
    await expect(dialog.getByLabel("Email")).toHaveValue("travelian4@gmail.com");
    const body = dialog.locator("form > div").first();
    const hidden = () => body.evaluate(node => node.scrollHeight - node.clientHeight);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/add-customer-424-${width}.png` });
    if (width >= 768) expect(await hidden()).toBeLessThanOrEqual(0);
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Save" })).toBeInViewport();
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);

    // The website's country code list opens over the popup, scrolls and can be chosen from.
    await code.click();
    const search = page.getByPlaceholder("Search country...");
    await expect(search).toBeFocused();
    const list = search.locator("xpath=ancestor::div[2]/following-sibling::div");
    await list.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => list.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await search.fill("UAE");
    await page.getByRole("button", { name: /UAE/ }).click();
    await expect(code).toContainText("+971");
    await code.click();
    await search.fill("Pakistan");
    await page.getByRole("button", { name: /Pakistan/ }).click();

    await dialog.getByLabel("First name").fill("New");
    await dialog.getByLabel("Last name").fill("Person");
    await dialog.getByLabel("Phone", { exact: true }).fill("30012");
    await dialog.getByLabel("Email").fill("name@");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByText("Enter a 10-digit mobile number")).toBeVisible();
    await expect(dialog.getByText("Enter a valid email address, e.g. name@example.com")).toBeVisible();
    if (width >= 1024) expect(await hidden()).toBeLessThanOrEqual(0);

    await dialog.getByLabel("Phone", { exact: true }).fill("3244440014");
    await dialog.getByLabel("Email").fill("travelian4@gmail.com");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("region", { name: "Default contact details" })).toContainText("still the default");
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/default-confirm-424-${width}.png` });
    expect(posts.filter(r => r.url().endsWith("/v1/admin/customers"))).toHaveLength(0);
  });
}
