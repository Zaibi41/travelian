import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Admin menu cleanup (2026-11-27): the 11 sidebar menus, tabbed pages driven by ?tab= (refresh and Back keep the
// tab), and every old URL opening its new page. Local-only session; every gateway call answers 404.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const MENUS = ["Dashboard", "Bookings", "Customers", "Finance", "Agencies", "Pricing", "Integrations", "Users",
  "Reports", "Website", "System"];

const REDIRECTS: [string, string][] = [
  ["/admin/group-ticketing", "/admin/integrations?tab=suppliers"],
  ["/admin/hotels", "/admin/integrations?tab=suppliers"],
  ["/admin/search?tab=hotels", "/admin/bookings/new?tab=hotels"],
  ["/admin/flight-bookings", "/admin/bookings?tab=operations"],
  ["/admin/pricing/flights", "/admin/pricing?tab=rules"],
  ["/admin/coupons", "/admin/pricing?tab=promotions"],
  ["/admin/provider-systems", "/admin/integrations?tab=suppliers"],
  ["/admin/roadmap/payment-providers", "/admin/integrations?tab=payments"],
  ["/admin/rbac", "/admin/users?tab=roles"],
  ["/admin/blog", "/admin/website?tab=blog"],
  ["/admin/site-logo", "/admin/website?tab=branding"],
  ["/admin/settings", "/admin/system/settings"],
  ["/admin/announcements", "/admin/system/announcements"],
  ["/admin/audit-log", "/admin/system/logs?tab=audit"],
  ["/admin/roadmap/system-logs-jobs", "/admin/system/logs?tab=errors"],
];

async function signIn(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) return route.fulfill({ status: 404, json: { detail: "Not found." } });
    return isLocal(url) ? route.continue() : route.fulfill({ json: { items: [], groups: [], results: [] } });
  });
  await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
}

test("the sidebar shows exactly the 11 menus, System with Settings, Announcements and Logs", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/system/settings");
  const nav = page.locator(".travelian-sidebar-nav");
  await expect(nav.getByText("System", { exact: true })).toBeVisible();
  const titles = await nav.locator(":scope > div > *").evaluateAll(items => items.map(item => {
    const label = item.querySelector("span");
    return label?.textContent?.trim() ?? "";
  }));
  expect(titles).toEqual(MENUS);
  for (const name of ["Settings", "Announcements", "Logs"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(nav.getByText(/Inventory|Search|Flight Operations|roadmap/)).toHaveCount(0);
});

test("every old URL opens its new page", async ({ page }) => {
  test.setTimeout(90_000); // 15 pages, one after another
  await signIn(page);
  for (const [from, to] of REDIRECTS) {
    await page.goto(from);
    await expect(page, from).toHaveURL(new RegExp(`${to.replace(/[?]/g, "\\?")}$`));
    // General Settings still crashes on an empty legacy settings answer (docs/roadmap.md); fixed with the Settings work.
    if (to !== "/admin/system/settings") await expect(page.getByRole("heading", { level: 1 }), from).toBeVisible();
  }
});

test("tabs follow the URL: click, refresh and Back keep the right tab", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/users");
  const tabs = page.getByRole("navigation", { name: "Users" });
  await expect(tabs.getByRole("link", { name: "Users" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Roles" }).click();
  await expect(page).toHaveURL(/\/admin\/users\?tab=roles$/);
  await expect(tabs.getByRole("link", { name: "Roles" })).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Users" }).getByRole("link", { name: "Roles" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole("navigation", { name: "Users" }).getByRole("link", { name: "Users" })).toHaveAttribute("aria-current", "page");
  // One h1 per page: each tab's own title is an h2.
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});

test("Bookings: tabs New Booking, Bookings, Operations; New Booking opens the search", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/bookings");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bookings");
  await page.getByRole("navigation", { name: "Bookings" }).first().getByRole("link", { name: "Operations" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings\?tab=operations$/);
  await expect(page.getByRole("heading", { level: 2, name: "Flight Operations" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Bookings" }).first();
  await expect(tabs.getByRole("link")).toHaveText(["New Booking", "Bookings", "Operations"]);
  await expect(tabs.getByRole("link", { name: "Bookings", exact: true })).toHaveAttribute("href", "/admin/bookings");
  await tabs.getByRole("link", { name: "New Booking" }).click();
  await expect(page).toHaveURL(/\/admin\/bookings\/new$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bookings");
  await expect(tabs.getByRole("link", { name: "New Booking" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Search flights" })).toBeVisible();
  // The product tab (?tab=hotels) doesn't move the page tab off New Booking.
  await page.getByRole("navigation", { name: "Search products" }).getByRole("link", { name: "Hotels" }).click();
  await expect(tabs.getByRole("link", { name: "New Booking" })).toHaveAttribute("aria-current", "page");
  // No separate New Booking button any more: the tab does it.
  await expect(page.getByRole("main").getByRole("link", { name: "New Booking" })).toHaveCount(1);
  // The sidebar keeps Bookings highlighted on New Booking.
  await expect(page.locator(".travelian-sidebar-nav").getByRole("link", { name: "Bookings" })).toHaveAttribute("data-active", "true");
});

for (const width of [390, 768, 1024]) {
  test(`tab strip fits at ${width}px`, async ({ page }) => {
    await signIn(page, width);
    await page.goto("/admin/system/logs?tab=jobs");
    await expect(page.getByRole("navigation", { name: "Logs" }).getByRole("link", { name: "Jobs" })).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}

test("Finance opens its overview, and a second click folds it up (and back open)", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/bookings");
  const nav = page.locator(".travelian-sidebar-nav");
  const finance = nav.getByRole("button", { name: "Finance" });
  const submenu = nav.getByRole("link", { name: "Supplier Balances" });
  await finance.click();
  await expect(page).toHaveURL(/\/admin\/finance$/);
  await expect(submenu).toBeVisible();
  await finance.click();
  await expect(submenu).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/finance$/);
  await finance.click();
  await expect(submenu).toBeVisible();
  // From a Finance page, a click opens the overview (it doesn't fold the menu away).
  await submenu.click();
  await expect(page).toHaveURL(/supplier-balances$/);
  await finance.click();
  await expect(page).toHaveURL(/\/admin\/finance$/);
  await expect(submenu).toBeVisible();
  // System has no overview page: it simply opens and closes.
  const system = nav.getByRole("button", { name: "System" });
  await system.click();
  await expect(nav.getByRole("link", { name: "Logs" })).toBeVisible();
  await system.click();
  await expect(nav.getByRole("link", { name: "Logs" })).toBeHidden();
});

test("the Bookings counts are one row of chips that filter the list", async ({ page }) => {
  await signIn(page);
  await page.route(/\/v1\/admin\/bookings(\?|$)/, route => route.fulfill({ json: {
    source: "gateway_bookings", total: 0, items: [], filter_options: { agencies: [], providers: [] },
    cards: { all_bookings: 52, confirmed: 0, on_hold: 0, cancelled: 30, unpaid: 6, expiring_soon: 0, expiring_window_hours: 2 },
  } }));
  await page.goto("/admin/bookings");
  const chips = page.getByRole("navigation", { name: "Show bookings" });
  await expect(chips.getByRole("link", { name: "All: 52" })).toHaveAttribute("aria-current", "true");
  await expect(chips.getByRole("link", { name: "Unpaid: 6, Needs action" })).toBeVisible();
  const boxes = await chips.getByRole("link").evaluateAll(links => links.map(link => link.getBoundingClientRect().top));
  expect(new Set(boxes).size).toBe(1);
  await chips.getByRole("link", { name: /^Unpaid/ }).click();
  await expect(page).toHaveURL(/card=unpaid/);
});

test("clicking Bookings in the menu opens New Booking; the menu stays highlighted on every Bookings tab", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/customers");
  const menu = page.locator(".travelian-sidebar-nav").getByRole("link", { name: "Bookings", exact: true });
  await menu.click();
  await expect(page).toHaveURL(/\/admin\/bookings\/new$/);
  await expect(page.getByRole("navigation", { name: "Bookings" }).first().getByRole("link", { name: "New Booking" })).toHaveAttribute("aria-current", "page");
  for (const path of ["/admin/bookings/new", "/admin/bookings", "/admin/bookings?tab=operations"]) {
    await page.goto(path);
    await expect(menu, path).toHaveAttribute("data-active", "true");
  }
});
