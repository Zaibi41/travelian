import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// travelian#461 / #462 (footer), #445 (home search form and floating buttons), #444 (headlines).
// Gateway calls are answered here. M461_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M461_SHOTS_DIR;
const shot = async (page: Page, name: string, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

async function open(page: Page, path: string, width: number, height = 844) {
  await page.setViewportSize({ width, height });
  await page.route("**/*", route => {
    if (isGateway(gatewayView(route.request().url()))) return route.fulfill({ status: 404, json: { detail: "Not found." } });
    return isLocal(route.request().url()) ? route.continue() : route.fulfill({ json: { items: [], groups: [], results: [] } });
  });
  await page.goto(path);
  await expect(page.locator("h1").first()).toBeVisible();
}

/** Text, controls and pictures that a floating button on screen sits on. */
const hidden = (page: Page, below: string) => page.evaluate((selector) => {
  const floating = [...document.querySelectorAll<HTMLElement>("[data-floating]")].filter(el => getComputedStyle(el).visibility === "visible" && el.getClientRects().length);
  const cross = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const boxes: [string, DOMRect][] = [];
  for (const root of document.querySelectorAll(selector)) {
    for (const el of root.querySelectorAll<HTMLElement>("a, button, input, img")) boxes.push([el.tagName + " " + el.textContent, el.getBoundingClientRect()]);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!;
      if (!node.textContent!.trim() || !parent.checkVisibility() || parent.closest(".sr-only")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) boxes.push([node.textContent!, rect]);
    }
  }
  const hits = floating.flatMap(f => boxes.filter(([, box]) => cross(f.getBoundingClientRect(), box)).map(([name]) => name));
  if (floating.length === 2 && cross(floating[0].getBoundingClientRect(), floating[1].getBoundingClientRect())) hits.push("buttons overlap");
  return hits;
}, below);

async function scrollThrough(page: Page, selector: string) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let y = 0; y <= height + 200; y += 250) {
    await page.evaluate(top => window.scrollTo(0, top), y);
    await expect.poll(() => hidden(page, selector), { message: `scrolled to ${y}` }).toEqual([]);
  }
}

for (const width of [360, 390, 768]) {
  for (const path of ["/", "/group-ticketing", "/hotels-search", "/find-booking", "/contact"]) {
    test(`${path} at ${width}px: floating buttons never hide content`, async ({ page }) => {
      await open(page, path, width);
      await scrollThrough(page, "main, footer");
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    });
  }
}

for (const width of [1024, 1440, 1920]) {
  test(`footer at ${width}px: nothing in it is hidden, one link style, aligned columns`, async ({ page }) => {
    await open(page, "/", width, 900);
    await scrollThrough(page, "footer");
    const footer = page.getByRole("contentinfo");
    await shot(page, `footer-${width}`);
    const look = await footer.locator("ul a").evaluateAll(links => [...new Set(links.map(a => `${getComputedStyle(a).color} ${getComputedStyle(a).fontWeight}`))]);
    expect(look).toHaveLength(1);
    const top = async (name: string) => (await footer.getByRole("link", { name, exact: true }).boundingBox())!.y;
    const address = (await footer.getByRole("link", { name: /Johar Town/ }).boundingBox())!.y;
    expect(Math.abs(address - await top("Flights"))).toBeLessThan(1);
    expect(await top("Group Tickets") - await top("Flights")).toBe(40);
    const logo = (await footer.getByRole("img", { name: "Travelian" }).boundingBox())!;
    const circle = (await footer.getByRole("link", { name: "Travelian on Facebook" }).locator("span").boundingBox())!;
    expect(Math.abs(circle.x - logo.x)).toBeLessThan(1);
    expect(logo.height).toBe(36);
    await expect(footer.getByRole("link", { name: /Johar Town/ })).toHaveAttribute("href", /google\.com\/maps/);
  });
}

for (const width of [360, 390]) {
  test(`footer at ${width}px: groups fold, by touch and keyboard`, async ({ page }) => {
    await open(page, "/", width);
    const footer = page.getByRole("contentinfo");
    await footer.scrollIntoViewIfNeeded();
    const support = footer.getByRole("button", { name: "Support & Policies" });
    await expect(support).toHaveAttribute("aria-expanded", "false");
    await expect(footer.getByRole("link", { name: "FAQ" })).toBeHidden();
    await expect(footer.getByRole("link", { name: "Find my booking" })).toBeVisible();
    expect((await footer.boundingBox())!.height).toBeLessThan(650);
    await shot(page, `footer-${width}`);
    for (const key of ["Enter", "Space"]) {
      await support.focus();
      await page.keyboard.press(key);
      await expect(support).toHaveAttribute("aria-expanded", key === "Enter" ? "true" : "false");
    }
    await support.click();
    const faq = footer.getByRole("link", { name: "FAQ" });
    await expect(faq).toBeVisible();
    expect((await faq.boundingBox())!.width).toBeGreaterThan(200);
    expect((await faq.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}

for (const path of ["/booking?type=flight&from=LHE&to=DXB&price=1000&currency=PKR&adults=1", "/booking/hotel"]) {
  test(`${path.split("?")[0]} has no footer`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route("**/*", route => isLocal(route.request().url()) ? route.continue() : route.fulfill({ json: {} }));
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.locator("footer.travelian-footer")).toHaveCount(0);
  });
}

for (const path of ["/", "/group-ticketing"]) {
  for (const width of [360, 390, 768, 1024, 1440]) {
    test(`${path} search form at ${width}px: 44px controls, fields line up`, async ({ page }) => {
      await open(page, path, width);
      const card = page.locator(".travelian-search-card");
      await shot(page, `search-${path === "/" ? "home" : "group"}-${width}`);
      const short = await card.locator("button:visible").evaluateAll(buttons => buttons
        .filter(b => b.getBoundingClientRect().height < 44).map(b => b.textContent || b.getAttribute("aria-label")));
      expect(short).toEqual([]);
      if (width < 640) {
        // The bordered box of an airport field is around its input.
        const widths = await Promise.all([card.getByRole("combobox").first().locator(".."), card.getByRole("combobox").nth(1).locator(".."), card.getByRole("button", { name: /^Search/ })]
          .map(async field => Math.round((await field.boundingBox())!.width)));
        expect(new Set(widths).size, widths.join()).toBe(1);
      }
    });
  }
}

const HEADLINES = [
  ["/", "Find the Right Fare, Fly with Confidence", "Find the Right Fare"],
  ["/group-ticketing", "Confirmed Group Seats at Fixed Fares", "Confirmed Seats, Fixed Fares"],
  ["/hotels-search", "Handpicked Hotels at Better Rates", "Handpicked Hotels, Better Rates"],
];
for (const [path, full, short] of HEADLINES) {
  for (const width of [360, 1440]) {
    test(`${path} headline at ${width}px`, async ({ page }) => {
      await open(page, path, width);
      await expect(page.getByRole("heading", { level: 1, name: width < 640 ? short : full, exact: true })).toBeVisible();
      const tab = page.getByRole("group", { name: "Travelian products" }).getByRole("button", { name: "Group Tickets" });
      expect((await tab.boundingBox())!.height).toBeLessThanOrEqual(50); // one line
    });
  }
}
