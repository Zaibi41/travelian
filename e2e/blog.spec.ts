import { expect, test, type Page } from "@playwright/test";
import { docsShot } from "./support/docs-shot";
import { gatewayView, isGateway, isLocal } from "./support/gateway";
import { expectReadableText } from "./support/type-scale";

// Website > Blog and the public articles, on the gateway. Every gateway and S3 call is answered here.
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

const LONG = "Umrah from Pakistan in Ramadan: visas, group fares, hotels near the Haram and everything else to plan before you travel";
const post = (id: string, title: string, status: string) => ({
  id, slug: id, title, summary: "A summary.", content: "First paragraph.\n\nSecond paragraph.", cover_key: null, cover_url: null, status, revision: 4,
  published_at: status === "published" ? "2026-11-10T20:00:00Z" : null, created_at: "2026-11-01T08:00:00Z", updated_at: "2026-11-10T20:00:00Z",
});

async function open(page: Page, path: string, { width = 1440, posts = [post("a", LONG, "published"), post("b", "Draft post", "draft")] as object[],
  me = { role: "super_admin", modules: {} } as object, listStatus = 200, saveStatus = 200 } = {}) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/*", route => {
    const request = route.request();
    const url = gatewayView(request.url());
    if (url.hostname === "s3.test") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (request.method() !== "GET" && url.pathname.startsWith("/v1/admin/blog")) sent.push({ method: request.method(), path: url.pathname, body: request.postDataJSON() });
    if (url.pathname === "/v1/auth/me") return route.fulfill({ json: me });
    if (url.pathname === "/v1/public/blog") return route.fulfill({ status: listStatus, json: { items: [{ slug: "a", title: LONG, summary: "A summary.", cover_url: null, published_at: "2026-11-10T20:00:00Z" }] } });
    if (url.pathname === "/v1/public/blog/a") return route.fulfill({ json: { slug: "a", title: "Guide", summary: "A summary.", content: "First paragraph.\n\nSecond paragraph.", cover_url: null, published_at: "2026-11-10T20:00:00Z" } });
    if (url.pathname === "/v1/admin/blog/uploads") return route.fulfill({ json: { url: "https://s3.test/", fields: { key: "k" }, asset_key: "site/blog/new.png", public_url: null, max_bytes: 2097152 } });
    if (url.pathname === "/v1/admin/blog" && request.method() === "GET") return route.fulfill({ status: listStatus, json: listStatus === 200 ? { items: posts } : { detail: "Database not available." } });
    if (url.pathname.startsWith("/v1/admin/blog")) return route.fulfill({ status: saveStatus, json: saveStatus === 200 ? post("a", LONG, "draft") : { detail: "Someone else changed this post. Reload it before saving." } });
    return route.fulfill({ status: 404, json: { detail: "Not found." } });
  });
  if (path.startsWith("/admin")) await page.addInitScript(() => localStorage.setItem("travelian.session.v1", JSON.stringify({
    email: "layout-test@travelian.com", groups: ["super_admin"], name: "Layout Test", createdAt: new Date().toISOString(),
    accessToken: "local-test-only", idToken: "local-test-only", expiresAt: Date.now() + 3_600_000,
  })));
  await page.goto(path);
  return sent;
}

test("new post: required fields, cover upload, then saved without a slug", async ({ page }) => {
  const sent = await open(page, "/admin/website?tab=blog", { posts: [] });
  await expect(page.getByText("No posts yet. Click New Post.")).toBeVisible();
  await page.getByRole("button", { name: "New Post" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Slug")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Fill in: Title, Short summary, Content.");
  await dialog.getByLabel("Title").fill("Guide");
  await dialog.getByLabel("Short summary").fill("Short");
  await dialog.getByLabel("Content").fill("Body");
  await dialog.getByLabel("Cover image").setInputFiles({ name: "c.gif", mimeType: "image/gif", buffer: Buffer.from("x") });
  await expect(dialog.getByRole("alert")).toContainText("choose a PNG, JPEG or WebP image");
  await dialog.getByLabel("Cover image").setInputFiles({ name: "c.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(dialog.getByRole("button", { name: "Remove image" })).toBeVisible();
  await page.mouse.click(5, 5); // clicking outside keeps the post being written
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  expect(sent.at(-1)).toEqual({ method: "POST", path: "/v1/admin/blog", body: { title: "Guide", summary: "Short", content: "Body", status: "draft", cover_key: "site/blog/new.png" } });
});

test("edit sends the revision; a conflict keeps the text; unpublish asks first; no Delete", async ({ page }) => {
  const sent = await open(page, "/admin/website?tab=blog", { saveStatus: 409 });
  await expect(page.getByTestId("blog-row").first()).toContainText("11 Nov 2026"); // Pakistan time
  await expect(page.getByRole("button", { name: /Delete/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Edit Umrah/ }).click();
  await page.getByLabel("Content").fill("Changed text");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this post");
  await expect(page.getByLabel("Content")).toHaveValue("Changed text");
  expect(sent.at(-1)).toMatchObject({ method: "PUT", path: "/v1/admin/blog/a", body: { expected_revision: 4, content: "Changed text" } });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: /^Unpublish/ })).toHaveCount(1);
  await page.getByRole("button", { name: /^Unpublish Umrah/ }).click();
  expect(sent).toHaveLength(1);
  await page.getByRole("dialog").getByRole("button", { name: "Unpublish" }).click();
  await expect.poll(() => sent.at(-1)?.path).toBe("/v1/admin/blog/a/unpublish");
});

test("view-only: no New Post, Edit or Unpublish", async ({ page }) => {
  await open(page, "/admin/website?tab=blog", { me: { role: "admin", modules: { website: "view" } } });
  await expect(page.getByTestId("blog-row")).toHaveCount(2);
  await expect(page.getByRole("button", { name: /New Post|Edit|Unpublish/ })).toHaveCount(0);
});

test("a load failure is shown with Try again", async ({ page }) => {
  await open(page, "/admin/website?tab=blog", { listStatus: 503 });
  await expect(page.getByText("Posts couldn't be loaded")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("public list and article come from the gateway; paragraphs are kept", async ({ page }) => {
  await open(page, "/blog");
  await page.getByRole("link", { name: LONG }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Guide");
  const body = page.getByText("First paragraph.");
  await expect(body).toHaveCSS("white-space", "pre-line");
  await expect(page.getByText(/Key takeaways|plan with confidence/)).toHaveCount(0); // only what was written
  await open(page, "/blog/missing");
  await expect(page.getByRole("heading", { name: "Article not found" })).toBeVisible();
});

for (const width of [390, 768, 1024, 1440]) {
  test(`blog fits at ${width}px`, async ({ page }) => {
    await open(page, "/admin/website?tab=blog", { width });
    await expect(page.getByTestId("blog-row")).toHaveCount(2);
    await expectReadableText(page, `blog at ${width}px`);
    await docsShot(page, `blog-${width}`);
    await page.getByRole("button", { name: /^Edit Umrah/ }).click();
    await page.waitForTimeout(400);
    const box = (await page.getByRole("dialog").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    await docsShot(page, `blog-form-${width}`);
  });
}
