import { expect, test, type Page } from "@playwright/test";
import { docsShot } from "./support/docs-shot";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// Website > Pages and Branding, and what the public site does with them. Every gateway and S3 call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const CONTACT = { phone: "+92 300 7654321", whatsapp: "+92 301 1111111", email: "help@travelian.pk" };
interface Setup { width?: number; pages?: Record<string, Record<string, string>>; branding?: object | null; saveStatus?: number; publicDown?: boolean }

async function open(page: Page, path: string, { width = 1440, pages = {}, branding = null, saveStatus = 200, publicDown = false }: Setup = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (url.hostname === "s3.test") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    const at = url.pathname;
    if (request.method() !== "GET" && at.startsWith("/v1/admin/site")) sent.push({ method: request.method(), path: at, body: request.postDataJSON() });
    if (at === "/v1/auth/me") return route.fulfill({ json: { role: "super_admin", modules: {} } });
    if (at === "/v1/public/site-config") return route.fulfill({ json: { umrah_enabled: false, ...(branding ? { branding } : {}) } });
    if (at.startsWith("/v1/public/pages/")) return publicDown ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { content: pages[at.split("/").pop()!] ?? null } });
    if (at === "/v1/admin/uploads") return route.fulfill({ json: { url: "https://s3.test/", fields: { key: "k" }, asset_key: "site/favicon/n.png", public_url: "/favicon-32x32.png", max_bytes: 2097152 } });
    if (at.startsWith("/v1/admin/site-pages/")) {
      const slug = at.split("/")[4];
      if (request.method() === "GET") return route.fulfill({ json: { slug, content: pages[slug] ?? null, updated_at: pages[slug] ? "2026-11-29T10:00:00Z" : null } });
      if (saveStatus !== 200) return route.fulfill({ status: saveStatus, json: { detail: "Someone else changed this page. Reload it before saving." } });
      return route.fulfill({ json: { slug, content: at.endsWith("/reset") ? null : request.postDataJSON().content, updated_at: at.endsWith("/reset") ? null : "2026-11-29T11:00:00Z" } });
    }
    if (at.startsWith("/v1/admin/site-")) return route.fulfill({ json: { logo_url: null, logo_dark_url: null, favicon_url: null, contact: null, ...branding } });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  if (path.startsWith("/admin")) await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  return sent;
}

test("Terms: the notice can't be removed; saving sends the version; drafts survive switching pages", async ({ page }) => {
  const sent = await open(page, "/admin/website?tab=pages&page=terms", { pages: { terms: { body: "## 1. Old\nText {group-fare-notice}" } } });
  const text = page.getByLabel("Text", { exact: true });
  await text.fill("## 1. New\nNo notice");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Keep {group-fare-notice} in the text once");
  expect(sent).toEqual([]);
  await text.fill("## 1. New\nSee [Refunds](/refund-policy). {group-fare-notice}");
  await expect(page.getByRole("region", { name: "Preview" }).getByRole("link", { name: "Refunds" })).toHaveAttribute("href", "/refund-policy");
  await page.getByRole("button", { name: "Privacy Policy" }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Terms (not saved)" }).click();
  await expect(text).toHaveValue(/^## 1\. New/);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({ method: "PUT", path: "/v1/admin/site-pages/terms", body: { content: { body: "## 1. New\nSee [Refunds](/refund-policy). {group-fare-notice}" }, expected_updated_at: "2026-11-29T10:00:00Z" } });
  await page.getByRole("button", { name: "Reset to default" }).click();
  expect(sent).toHaveLength(1);
  await page.getByRole("dialog").getByRole("button", { name: "Reset to default" }).click();
  await expect(text).toHaveValue(/^## 1\. Booking Terms/);
  expect(sent[1]).toEqual({ method: "POST", path: "/v1/admin/site-pages/terms/reset", body: { expected_updated_at: "2026-11-29T11:00:00Z" } });
});

test("a conflict keeps the typed text and offers Reload", async ({ page }) => {
  await open(page, "/admin/website?tab=pages&page=refund", { saveStatus: 409 });
  await page.getByLabel("Text", { exact: true }).fill("My text");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this page");
  await expect(page.getByLabel("Text", { exact: true })).toHaveValue("My text");
  await page.getByRole("button", { name: "Reload (drops your changes)" }).click();
  await expect(page.getByLabel("Text", { exact: true })).toHaveValue(/^## Refund Policy/);
});

test("public pages show edited text as plain text, and the built-in text when the gateway is down", async ({ page }) => {
  await open(page, "/terms", { pages: { terms: { body: "## 1. Edited\n<img src=x onerror=alert(1)> {email} {group-fare-notice}" } }, branding: { contact: CONTACT } });
  await expect(page.getByRole("heading", { name: "1. Edited" })).toBeVisible();
  const main = page.locator("main");
  await expect(main.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
  await expect(main.getByRole("link", { name: CONTACT.email }).first()).toHaveAttribute("href", `mailto:${CONTACT.email}`);
  await expect(main).not.toContainText("{");
  await open(page, "/refund-policy", { publicDown: true });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Refund Policy");
  await expect(page.locator("main")).toContainText("within 7–14 business days");
  await expect(page.locator("footer").getByRole("link", { name: "Refund / Cancellation Policy" })).toHaveAttribute("href", "/refund-policy");
});

test("Branding: header, footer, WhatsApp button, white logo and favicon follow the saved values", async ({ page }) => {
  await open(page, "/privacy", { branding: { logo_dark_url: "/travelian-official-icon.png", favicon_url: "/favicon-16x16.png", contact: CONTACT } });
  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: CONTACT.phone })).toHaveAttribute("href", "tel:+923007654321");
  await expect(footer.getByRole("link", { name: CONTACT.email })).toBeVisible();
  await expect(footer.getByRole("img", { name: "Travelian" })).toHaveAttribute("src", "/travelian-official-icon.png");
  await expect(page.getByRole("banner").getByRole("link", { name: CONTACT.phone }).first()).toHaveAttribute("href", "tel:+923007654321");
  await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" })).toHaveAttribute("href", /wa\.me\/923011111111/);
  expect(await page.locator('link[rel="icon"]').evaluateAll(links => links.map(link => link.getAttribute("href")))).toEqual(["/favicon-16x16.png", "/favicon-16x16.png"]);
});

test("Branding tab: favicon preview then save; contact is checked; reset asks first", async ({ page }) => {
  const sent = await open(page, "/admin/website?tab=branding", { branding: { logo_url: "/travelian-logo-wordmark.png" } });
  await page.getByLabel("Choose a new favicon").setInputFiles({ name: "f.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(page.getByAltText("New favicon")).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "Save favicon" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "PUT", path: "/v1/admin/site-assets/favicon", body: { asset_key: "site/favicon/n.png" } });
  await page.getByLabel("Phone").fill("12");
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Save contact details" }).click();
  await expect(page.getByText("Enter a full number with country code")).toBeVisible();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await page.getByLabel("Phone").fill(CONTACT.phone);
  await page.getByLabel("WhatsApp").fill(CONTACT.whatsapp);
  await page.getByLabel("Email").fill(CONTACT.email);
  await page.getByRole("button", { name: "Save contact details" }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ method: "PUT", path: "/v1/admin/site-branding/contact", body: CONTACT });
  await page.getByRole("button", { name: "Reset site logo to default" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset to default" }).click();
  await expect.poll(() => sent.at(-1)?.path).toBe("/v1/admin/site-assets/site_logo");
  expect(sent.at(-1)?.method).toBe("DELETE");
});

for (const width of [390, 768, 1024, 1440]) {
  test(`Pages and Branding fit at ${width}px`, async ({ page }) => {
    for (const [name, path, ready] of [["pages", "/admin/website?tab=pages&page=terms", "Preview"], ["about", "/admin/website?tab=pages", "About"], ["branding", "/admin/website?tab=branding", "Contact details"]]) {
      await open(page, path, { width });
      await expect(page.getByRole("heading", { name: ready, exact: true })).toBeVisible();
      await page.waitForTimeout(500);
      await expectReadableText(page, `${name} at ${width}px`);
      await docsShot(page, `${name}-${width}`);
    }
    await open(page, "/refund-policy", { width });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}

test("no public page keeps the built-in phone, WhatsApp or email once others are saved", async ({ page }) => {
  for (const path of ["/", "/about", "/contact", "/faq", "/terms", "/privacy", "/refund-policy", "/flights-search", "/group-ticketing", "/hotels-search"]) {
    await open(page, path, { branding: { contact: CONTACT } });
    await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" })).toHaveAttribute("href", /wa\.me\/923011111111/);
    await page.waitForLoadState("networkidle");
    const support = page.getByRole("button", { name: "How do I reach Travelian support?" });
    if (await support.count()) await support.click();
    const old = await page.evaluate(() => document.documentElement.outerHTML.match(/.{0,60}(4440014|info@travelian\.pk).{0,40}/g) ?? []);
    expect(old, path).toEqual([]);
  }
});

test("an already open page follows the saved details when they arrive late", async ({ page }) => {
  await open(page, "/contact");
  let release = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/v1\/public\/site-config/, async route => { await wait; await route.fulfill({ json: { umrah_enabled: false, branding: { contact: CONTACT } } }); });
  await page.goto("/contact");
  const main = page.getByRole("main");
  await expect(main.locator('a[href*="wa.me/923244440014"]').first()).toBeVisible();
  release();
  await expect(main.locator('a[href*="wa.me/923011111111"]').first()).toBeVisible();
  await expect(main.locator('a[href*="4440014"]')).toHaveCount(0);
  await expect(main.getByRole("link", { name: new RegExp(CONTACT.email) })).toHaveAttribute("href", `mailto:${CONTACT.email}`);
});
