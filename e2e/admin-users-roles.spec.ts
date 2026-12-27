import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { docsShot } from "./support/docs-shot";
import { expectReadableText } from "./support/type-scale";

// Users > Users and Users > Roles on the gateway (menu cleanup, Users & Roles). Every gateway call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const MODULES = ["dashboard", "bookings", "customers", "finance", "b2b", "pricing", "integrations", "users", "reports", "website", "system"];
const LABELS = ["Dashboard", "Bookings", "Customers", "Finance", "Agencies", "Pricing", "Integrations", "Users", "Reports", "Website", "System"];
const user = (id: string, role: string, extra: Record<string, unknown> = {}) => ({
  user_id: id, cognito_issuer: "x", cognito_sub: id, role_id: 1, role, active: true, revision: 1, created_at: "2026-11-01T00:00:00Z",
  agency_id: null, agency_name: null, email: null, display_name: null, ...extra,
});
const STAFF = [
  user("u1", "super_admin", { display_name: "Owner Person", email: "owner@travelian.pk" }),
  user("u2", "staff", { display_name: "Sana Khan With A Rather Long Name For Testing Overflow", email: "sana.khan.long.address@travelian.pk" }),
  user("u3", "staff"),
];
const AGENCY = [user("u4", "agency_owner", { display_name: "Bilal", email: "bilal@agency.pk", agency_name: "Al Haider Travel & Tours International (Private) Limited" })];
const access = (role: string, label: string, levels: Record<string, string>, locked = false) => ({
  role, label, locked, updated_at: null,
  modules: MODULES.map((module, i) => ({ module, label: LABELS[i], level: locked ? "edit" : levels[module] ?? "none" })),
});
const ROLES = [
  access("super_admin", "Super Admin", {}, true),
  access("admin", "Admin", { dashboard: "edit", bookings: "edit", users: "edit" }),
  access("staff", "Travelian Staff", { dashboard: "view", bookings: "edit", customers: "edit", finance: "edit", reports: "view" }),
  access("agency_owner", "Agency Owner", { bookings: "edit" }),
  access("agency_staff", "Agency Staff", { bookings: "edit" }),
];

async function open(page: Page, path: string, width = 1440, me: Record<string, unknown> = { role: "super_admin", modules: {} }) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const method = route.request().method();
    const body = route.request().postDataJSON?.() ?? null;
    if (method !== "GET") sent.push({ method, path: url.pathname, body });
    if (url.pathname === "/v1/auth/me") return route.fulfill({ json: { subject: "s", issuer: "i", client_id: "c", user_id: "u1", role_id: 3, ...me } });
    if (url.pathname === "/v1/auth/me/profile") return route.fulfill({ status: 204 });
    if (url.pathname === "/v1/admin/users") {
      const audience = url.searchParams.get("audience");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const list = audience === "agency" ? AGENCY : audience === "all" ? [...STAFF, ...AGENCY] : STAFF;
      return route.fulfill({ json: list.filter(u => !q || `${u.display_name} ${u.email}`.toLowerCase().includes(q)) });
    }
    if (url.pathname.endsWith("/reset-password")) return route.fulfill({ status: 503, json: { detail: "Password reset isn't set up on the server yet." } });
    if (url.pathname.startsWith("/v1/admin/users/") && method === "PATCH") return route.fulfill({ json: { ...STAFF[1], role: "admin", revision: 2 } });
    if (url.pathname === "/v1/admin/roles/access") return route.fulfill({ json: ROLES });
    if (url.pathname === "/v1/admin/roles/staff/access") return route.fulfill({ json: ROLES[2] });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only-id-token-value-0123456789", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  return sent;
}

test("Users lists staff by default with names; Agency users and All filter; search stays in the URL", async ({ page }) => {
  await open(page, "/admin/users");
  const rows = page.getByTestId("user-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Owner Person");
  await expect(rows.nth(2)).toContainText("Name not saved yet");
  await expect(page.getByText("No users yet")).toHaveCount(0);
  await page.getByRole("button", { name: "Agency users" }).click();
  await expect(page).toHaveURL(/audience=agency/);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Al Haider Travel");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(rows).toHaveCount(4);
  await page.getByRole("searchbox", { name: "Search users" }).fill("sana");
  await page.getByRole("searchbox", { name: "Search users" }).press("Enter");
  await expect(page).toHaveURL(/q=sana/);
  await expect(rows).toHaveCount(1);
  // The row keeps Edit; the rest is in the More menu, Delete last.
  await page.getByRole("button", { name: /^More actions for Sana/ }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Reset password", "Resend sign-in details", "Disable", "Delete"]);
});

test("Edit changes the role with a reason; Reset password shows the gateway's reason when it can't", async ({ page }) => {
  const sent = await open(page, "/admin/users");
  await page.getByRole("button", { name: /^Edit Sana Khan/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: "Admin", exact: true }).click();
  await dialog.getByRole("button", { name: "Save role" }).click();
  await expect(dialog.getByText("Write a reason. It is saved in the audit log.")).toBeVisible();
  await dialog.getByRole("textbox", { name: "Reason" }).fill("Promoted to team lead");
  await dialog.getByRole("button", { name: "Save role" }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent.find(call => call.method === "PATCH")).toEqual({
    method: "PATCH", path: "/v1/admin/users/u2/role", body: { role_id: 5, expected_revision: 1, reason: "Promoted to team lead" },
  });
  await page.getByRole("button", { name: /^More actions for Sana/ }).click();
  await page.getByRole("menuitem", { name: "Reset password" }).click();
  // Admin and Staff users get a temporary password from a Super Admin (issue 426): no reason box, a Reset password button.
  await page.getByRole("dialog").getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("dialog").getByText("Password reset isn't set up on the server yet.")).toBeVisible();
});

test("Roles lists roles, not users; heading names the role; Super Admin is locked; saving sends every module", async ({ page }) => {
  const sent = await open(page, "/admin/users?tab=roles");
  const list = page.getByRole("region", { name: "Roles" });
  await expect(list.getByRole("button")).toHaveText(["Super AdminFull access", "Admin", "Travelian Staff", "Agency Owner", "Agency Staff"]);
  await expect(page.getByRole("heading", { name: "Module Access - Admin" })).toBeVisible();
  await list.getByRole("button", { name: /^Super Admin/ }).click();
  await expect(page.getByRole("heading", { name: "Module Access - Super Admin" })).toBeVisible();
  await expect(page.getByText("Super Admin has full access to every module. It can't be changed.")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Edit" }).first()).toBeDisabled();
  await list.getByRole("button", { name: "Travelian Staff", exact: true }).click();
  await expect(page).toHaveURL(/role=staff/);
  const rows = page.getByRole("radiogroup");
  await expect(rows).toHaveCount(11);
  await expect(page.getByRole("radiogroup", { name: "Reports" }).getByRole("radio", { name: "View" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radiogroup", { name: "Reports" }).getByRole("radio", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Travelian Staff permissions saved. The change is in the audit log.")).toBeVisible();
  const put = sent.find(call => call.method === "PUT")!;
  expect(put.path).toBe("/v1/admin/roles/staff/access");
  expect(Object.keys((put.body as { modules: object }).modules)).toEqual(MODULES);
  expect((put.body as { modules: Record<string, string> }).modules.reports).toBe("edit");
  // Outdated modules are gone.
  await expect(page.getByText(/Umrah Packages|Travel Tickets|Flights \(inventory\)/)).toHaveCount(0);
});

test("the gateway's role and modules decide the menus: Staff without Customers sees no Customers menu or page", async ({ page }) => {
  await open(page, "/admin/customers", 1440, { role: "staff", role_id: 4, modules: { dashboard: "view", bookings: "edit" } });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Access Denied");
  const nav = page.locator(".travelian-sidebar-nav");
  await expect(nav.getByRole("link", { name: "Bookings" })).toBeVisible();
  await expect(nav.getByText("Customers", { exact: true })).toHaveCount(0);
});

test("the profile is sent once after sign-in, with the ID token", async ({ page }) => {
  const sent = await open(page, "/admin/users");
  await expect(page.getByTestId("user-row").first()).toBeVisible();
  expect(sent.filter(call => call.path === "/v1/auth/me/profile")).toEqual([
    { method: "POST", path: "/v1/auth/me/profile", body: { id_token: "local-test-only-id-token-value-0123456789" } },
  ]);
});

for (const width of [390, 768, 1024, 1440]) {
  test(`Users and Roles fit at ${width}px with long names`, async ({ page }) => {
    await open(page, "/admin/users?audience=all", width);
    await expect(page.getByTestId("user-row")).toHaveCount(4);
    await docsShot(page, `users-${width}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await expectReadableText(page, `users at ${width}px`);
    await page.goto("/admin/users?tab=roles&role=staff");
    await expect(page.getByRole("heading", { name: "Module Access - Travelian Staff" })).toBeVisible();
    await docsShot(page, `roles-${width}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}

test("renewing the sign-in token keeps the open page and what was typed", async ({ page }) => {
  await open(page, "/admin/users?tab=roles&role=staff");
  const reason = page.getByRole("textbox", { name: "Reason (optional)" });
  await reason.fill("half-typed reason");
  const answered = page.waitForResponse(response => response.url().endsWith("/v1/auth/me"));
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem("travelian.session.v1")!);
    localStorage.setItem("travelian.session.v1", JSON.stringify({ ...session, accessToken: "renewed-token" }));
    window.dispatchEvent(new Event("travelian:session"));
  });
  await answered;
  await expect(reason).toHaveValue("half-typed reason");
});

test("a disabled person sees only 'account disabled' and Sign out, never another role's menu", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname === "/v1/auth/me") return route.fulfill({ status: 403, json: { detail: "User account is inactive." } });
    return route.fulfill({ status: 403, json: { detail: "User account is inactive." } });
  });
  // Signed in with no Cognito group: before the fix the admin fell back to the customer menu.
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "disabled@travelian.pk", groups: [], name: "Disabled Staff", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only-id-token-value-0123456789", expiresAt: Date.now() + 3_600_000,
  })));
  for (const path of ["/admin", "/admin/bookings", "/admin/customer"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your account is disabled");
    await expect(page.locator(".travelian-sidebar-nav")).toHaveCount(0);
    await expect(page.getByText(/My Trips|Help Center|My Bookings/)).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin|cognito|amazoncognito/);
});

test("a gateway that can't be reached still keeps the sign-in role (not treated as disabled)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    return route.fulfill({ status: 503, json: { detail: "Database not available." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/bookings");
  await expect(page.locator(".travelian-sidebar-nav").getByRole("link", { name: "Bookings" })).toBeVisible();
  await expect(page.getByText("Your account is disabled")).toHaveCount(0);
});

test("another refusal from the gateway isn't read as a disabled account", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    return route.fulfill({ status: 403, json: { detail: "Back-office access denied." } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto("/admin/bookings");
  await expect(page.locator(".travelian-sidebar-nav").getByRole("link", { name: "Bookings" })).toBeVisible();
  await expect(page.getByText("Your account is disabled")).toHaveCount(0);
});

test("Add user invites a new person with a role; the reason is required", async ({ page }) => {
  await open(page, "/admin/users");
  await page.route(/\/v1\/admin\/staff-logins$/, route => route.fulfill({ status: 201, json: {
    user_id: "u9", username: "hanzala@travelian.pk", temporary_password: "Trv-Example12345", expires_at: "2026-12-28T09:00:00Z",
    sign_in_url: "https://admin.example.test/signin", email_sent: true, email_error: null, existing_account: false } }));
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email", { exact: true }).fill("hanzala@travelian.pk");
  await dialog.getByLabel("Full name").fill("Hanzala Ahmed");
  await dialog.getByRole("button", { name: "Add user" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Write a reason. It is saved in the audit log.");
  await dialog.getByLabel("Reason").fill("Joined the ops team");
  const request = page.waitForRequest(/\/v1\/admin\/staff-logins$/);
  await dialog.getByRole("button", { name: "Add user" }).click();
  expect((await request).postDataJSON()).toEqual({ email: "hanzala@travelian.pk", name: "Hanzala Ahmed", phone: null, role: "staff", include_password_in_email: false, reason: "Joined the ops team" });
  // The temporary password is shown once, with the sign-in link and username.
  await expect(dialog.getByText("Trv-Example12345")).toBeVisible();
  await expect(dialog.getByText("https://admin.example.test/signin")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
});

test("an agency role asks for the agency", async ({ page }) => {
  await open(page, "/admin/users");
  await page.route(/\/v1\/admin\/agencies\/list/, route => route.fulfill({ json: [{ agency_id: "a1", agency_name: "Al Haider Travel" }] }));
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: "Agency Owner" }).click();
  await expect(dialog.getByRole("combobox", { name: "Agency" })).toBeVisible();
  await dialog.getByLabel("Email", { exact: true }).fill("owner@alhaider.pk");
  await dialog.getByLabel("Full name").fill("Bilal");
  await dialog.getByLabel("Reason").fill("Agency owner");
  await dialog.getByRole("button", { name: "Add user" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose the agency.");
});

for (const width of [390, 768, 1440]) {
  test(`Super Admin deletes a user; a refusal stays in the dialog at ${width}px`, async ({ page }) => {
    await open(page, "/admin/users?audience=all", width);
    await page.route(/\/v1\/admin\/users\/u2\/delete$/, route => route.fulfill({ status: 409, json: { detail: "This user has bookings, money or other work recorded, so they can't be deleted. Disable them instead." } }));
    await expect(page.getByTestId("user-row")).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/users-delete-list-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: /^More actions for / }).first().click();
    await expect(page.getByRole("menu")).toBeInViewport();
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/users-menu-${width}.png` });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason").fill("Test account");
    const request = page.waitForRequest(/\/delete$/);
    await page.route(/\/v1\/admin\/users\/[^/]+\/delete$/, route => route.fulfill({ status: 409, json: { detail: "This user has work recorded. Disable them instead." } }));
    await dialog.getByRole("button", { name: "Delete user" }).click();
    expect((await request).postDataJSON()).toEqual({ reason: "Test account" });
    await expect(dialog).toContainText("Disable them instead");
    await page.screenshot({ path: `${process.env.SHOT_DIR ?? "test-results"}/users-delete-dialog-${width}.png` });
  });
}
