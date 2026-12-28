import { expect, test, type Page } from "@playwright/test";
import { isGateway, gatewayView, isLocal } from "./support/gateway";

// #464/#465: Sign In, Create account and Reset password: one card position, the page itself scrolls, 44px controls.
const PAGES = ["/signin", "/register", "/reset-password"];

async function open(page: Page, path: string, width: number, height = 844) {
  await page.setViewportSize({ width, height });
  await page.route("**/*", route => (isLocal(route.request().url()) && !isGateway(gatewayView(route.request().url())) ? route.continue() : route.fulfill({ json: {} })));
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const card = (page: Page) => page.locator("main [data-auth-page] > div > div");

for (const width of [390, 768, 1440]) {
  test(`the three account pages share one card position and width at ${width}px`, async ({ page }) => {
    const boxes = [];
    for (const path of PAGES) {
      await open(page, path, width);
      const box = (await card(page).boundingBox())!;
      boxes.push([Math.round(box.x), Math.round(box.y), Math.round(box.width)]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(boxes[1]).toEqual(boxes[0]);
    expect(boxes[2]).toEqual(boxes[0]);
  });
}

test("on a short phone the page scrolls, with nothing scrolling inside it", async ({ page }) => {
  for (const path of PAGES) {
    await open(page, path, 390, 568);
    const nested = await page.evaluate(() => [...document.querySelectorAll("main, main *")]
      .filter(el => el.scrollHeight > el.clientHeight + 1 && ["auto", "scroll", "hidden"].includes(getComputedStyle(el).overflowY) && el.clientHeight > 100).length);
    expect(nested, path).toBe(0);
    const contact = page.locator("main").getByRole("link", { name: "Contact us" });
    await contact.scrollIntoViewIfNeeded();
    await expect(contact).toBeInViewport();
  }
});

test("links and choices are at least 44px", async ({ page }) => {
  const tall = async (...targets: ReturnType<Page["locator"]>[]) => {
    for (const target of targets) expect((await target.boundingBox())!.height, String(target)).toBeGreaterThanOrEqual(44);
  };
  await open(page, "/signin", 390);
  const main = page.locator("main");
  await tall(main.getByRole("link", { name: "Forgot password?" }), main.getByRole("link", { name: "Create an account" }),
    main.getByRole("link", { name: "Find my booking" }), main.getByRole("link", { name: "Contact us" }));
  await open(page, "/register", 390);
  await tall(main.locator("label:has(input[type=radio])").first(), main.locator("label:has(input[type=radio])").last(), main.locator("label[for=terms]"),
    main.getByRole("link", { name: "Terms" }), main.getByRole("link", { name: "Privacy Policy" }), main.getByRole("link", { name: "Sign in" }));
  await open(page, "/reset-password", 390);
  await tall(main.getByRole("link", { name: "Back to sign in" }), main.getByRole("link", { name: "Contact us" }));
});

test("Terms opens in a new tab and keeps what was typed; no blank error space", async ({ page }) => {
  await open(page, "/register", 390);
  await page.getByLabel("Full Name").fill("Ayesha Khan");
  await expect(page.getByText("At least 8 characters, with upper- and lowercase letters and a number.")).toBeVisible();
  for (const name of ["Terms", "Privacy Policy"]) {
    const popup = page.waitForEvent("popup");
    await page.locator("main").getByRole("link", { name }).click();
    await (await popup).close();
  }
  await expect(page.getByLabel("Full Name")).toHaveValue("Ayesha Khan");
  const links = (await page.locator("main").getByRole("link", { name: "Privacy Policy" }).boundingBox())!;
  const button = (await page.getByRole("button", { name: "Create Account" }).boundingBox())!;
  expect(button.y - (links.y + links.height)).toBeLessThanOrEqual(16);
});

for (const old of ["/sign-in", "/login"]) {
  test(`${old} goes to /signin and keeps its query`, async ({ page }) => {
    await open(page, `${old}?email=a%40b.pk`, 390);
    await expect(page).toHaveURL(/\/signin\?email=a%40b\.pk$/);
  });
}

test("account types are Traveler and Agency partner, fitting at 360px", async ({ page }) => {
  await open(page, "/register", 360);
  for (const name of ["Traveler", "Agency partner"]) {
    const label = page.locator("label").filter({ has: page.getByRole("radio", { name }) });
    await expect(label).toBeVisible();
    expect(await label.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect((await label.boundingBox())!.height).toBeLessThanOrEqual(48);
  }
});

test("the 404 buttons stack on a phone", async ({ page }) => {
  await open(page, "/no-such-page", 390);
  const widths = [];
  for (const name of ["Go to home page", /Group Ticket/, "Contact us"]) {
    widths.push(Math.round((await page.locator("main").getByRole("link", { name }).boundingBox())!.width));
  }
  expect(new Set(widths).size).toBe(1);
});
