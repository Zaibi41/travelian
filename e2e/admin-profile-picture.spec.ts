import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Edit profile: change your own picture (8 Dec 2026). The gateway signs an S3 upload, the browser uploads it, and the
// picture address is saved on the user's own Cognito account, like the name. Intercepted answers only.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const KEY = "travelian.session.v1";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PUBLIC = "https://assets.example/site/profile/new.png";

async function mock(page: Page, { s3Status = 204 } = {}) {
  const cognito: string[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (url.hostname.startsWith("cognito-idp.")) {
      cognito.push(request.postData() ?? "");
      return route.fulfill({ contentType: "application/x-amz-json-1.1", body: "{}" });
    }
    if (url.hostname === "s3.example") return route.fulfill({ status: s3Status, body: s3Status === 204 ? "" : "<Error><Code>AccessDenied</Code></Error>" });
    if (url.hostname === "assets.example") return route.fulfill({ contentType: "image/png", body: PNG });
    if (isGateway(url)) {
      if (url.pathname === "/v1/admin/me/picture-upload") {
        return route.fulfill({ json: { url: "https://s3.example/", fields: { key: "site/profile/new.png" }, asset_key: "site/profile/new.png", public_url: PUBLIC, max_bytes: 2097152 } });
      }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
  });
  await page.addInitScript(key => {
    if (!sessionStorage.getItem("e2e-seeded")) {
      sessionStorage.setItem("e2e-seeded", "1");
      localStorage.setItem(key, JSON.stringify({
        email: "staff@travelian.com", name: "Profile Test", groups: ["super_admin"], provider: "Cognito", createdAt: new Date().toISOString(),
        accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
      }));
    }
  }, KEY);
  return cognito;
}

async function openEdit(page: Page) {
  await page.goto("/admin");
  await page.getByRole("button", { name: /Open account menu/ }).click();
  await page.getByRole("menuitem", { name: "Edit profile" }).click();
  await expect(page.getByRole("dialog", { name: "Edit profile" })).toBeVisible();
}

for (const width of [1440, 768, 390]) {
  test(`change the profile picture at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const cognito = await mock(page);
    await openEdit(page);
    const dialog = page.getByRole("dialog", { name: "Edit profile" });
    await expect(dialog.getByRole("button", { name: "Change picture" })).toBeVisible();
    await dialog.getByLabel("Profile picture").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    await expect(dialog.getByText("me.png")).toBeVisible();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Profile updated")).toBeVisible();
    expect(cognito.some(body => body.includes('"picture"') && body.includes(PUBLIC))).toBe(true);
    const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "{}").picture, KEY);
    expect(stored).toBe(PUBLIC);
    await expect(page.locator(`img[src="${PUBLIC}"]`).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("wrong type, too large and a refused upload are explained and nothing is saved", async ({ page }) => {
  const cognito = await mock(page, { s3Status: 403 });
  await openEdit(page);
  const dialog = page.getByRole("dialog", { name: "Edit profile" });
  const input = dialog.getByLabel("Profile picture");
  await input.setInputFiles({ name: "x.gif", mimeType: "image/gif", buffer: PNG });
  await expect(dialog.getByRole("alert")).toHaveText("Choose a PNG, JPEG or WebP image.");
  await input.setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
  await expect(dialog.getByRole("alert")).toHaveText("That picture is larger than 2 MB. Choose a smaller one.");
  await input.setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Image upload failed");
  expect(cognito).toHaveLength(0);
});
