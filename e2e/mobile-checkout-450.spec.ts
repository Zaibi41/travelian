import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// Checkout on phones and tablets (#450-#453): the flight starts collapsed, the header is compact, neither the floating
// buttons nor the bottom bar cover the form, and the wording and autofill hints match. Gateway calls are answered here.
// M450_SHOTS_DIR saves screenshots.
const SHOTS = process.env.M450_SHOTS_DIR;
const shot = async (page: Page, name: string, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

const SEGMENTS = [
  { flightNumber: "GF767", origin: "LHE", destination: "BAH", departureTime: "2026-12-08 15:10", arrivalTime: "2026-12-08 17:30" },
  { flightNumber: "TK785", origin: "BAH", destination: "IST", departureTime: "2026-12-08 23:30", arrivalTime: "2026-12-09 04:00" },
  { flightNumber: "TK1979", origin: "IST", destination: "LHR", departureTime: "2026-12-09 11:00", arrivalTime: "2026-12-09 14:15" },
];
const query = (stops: number, adults: number) => new URLSearchParams({
  type: "flight", flightId: "f1", airline: "Pakistan International Airlines", flightNo: "PK757", from: "LHE", to: "LHR", date: "Dec 08, 2026",
  cabin: "Economy", trip: "oneway", adults: String(adults), children: "0", infants: "0", price: "78155", currency: "PKR", fare: "Value",
  searchId: "s-1", fareIds: "fare-1", segments: JSON.stringify(SEGMENTS.slice(0, stops + 1)),
}).toString();

async function open(page: Page, width: number, stops: number, adults: number, saved = false) {
  await page.setViewportSize({ width, height: width === 360 ? 740 : width === 390 ? 844 : width === 768 ? 1024 : 800 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (isGateway(url)) {
      if (url.pathname.endsWith("/payment-methods")) return route.fulfill({ json: { card: false, bank_transfer: false, jazzcash: false, flights: false } });
      if (url.pathname.includes("/documents")) return route.fulfill({ json: { documents: [] } });
      if (route.request().method() === "POST") {
        return route.fulfill({ json: { reference: "TRV-TEST01", access_token: "token", booking: { total: { amount_minor: 7815500, currency: "PKR" }, live: false } } });
      }
      return route.fulfill({ status: 404, json: { detail: "Not found." } });
    }
    return isLocal(route.request().url()) ? route.continue() : route.fulfill({ json: { items: [], groups: [], results: [] } });
  });
  const q = query(stops, adults);
  if (saved) {
    const forms = Array.from({ length: adults }, (_, i) => ({
      passengerType: "adult", label: `Adult ${i + 1}`, title: "mr", firstName: `Test${"abcdefgh"[i]}`, lastName: "Traveller", gender: "male",
      dob: "1990-01-01", docNumber: `AB12345${i}`, expiryDate: "2032-01-01", nationality: "Pakistan", issuanceCountry: "Pakistan",
    }));
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`travelian.bookingDraft.${q}`,
      JSON.stringify({ passengerForms: forms, email: "traveller@example.invalid", phoneCode: "+92", phone: "3001234567" })]);
  }
  await page.goto(`/booking?${q}`);
  await expect(page.getByRole("list", { name: "Checkout progress" })).toBeVisible();
}

/** Floating buttons or the bottom bar's buttons that cross a field, button or label of the page, scrolling to the end. */
async function covered(page: Page) {
  const hits = new Set<string>();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 80) {
    await page.evaluate(top => window.scrollTo(0, top), y);
    const found = await page.evaluate(() => {
      const floating = [...document.querySelectorAll<HTMLElement>('a[aria-label="Chat with Travelian on WhatsApp"], button[aria-label="Move to top"]')]
        .filter(el => getComputedStyle(el).position === "fixed" && el.getClientRects().length);
      const content = [...document.querySelectorAll<HTMLElement>("main input, main button, main label, main a, main [role=combobox]")]
        .filter(el => el.getClientRects().length && !floating.includes(el));
      const cross = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return floating.flatMap(f => content.filter(c => cross(f.getBoundingClientRect(), c.getBoundingClientRect())).map(c => c.id || c.textContent || ""));
    });
    found.forEach(hit => hits.add(hit));
  }
  return [...hits];
}

/** Scrolled to the very bottom, the last thing on the page ends above the bottom bar. */
async function endIsClear(page: Page, step: string) {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => Math.ceil(window.scrollY + window.innerHeight) - document.documentElement.scrollHeight)).toBeGreaterThanOrEqual(-1);
  const gap = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="checkout-action-bar"]');
    if (!bar || !bar.getClientRects().length) return 0;
    const last = Math.max(...[...document.querySelectorAll("main input, main button, main p, main a, footer a, footer p")]
      .filter(el => el.getClientRects().length && !bar.contains(el)).map(el => el.getBoundingClientRect().bottom));
    return last - bar.getBoundingClientRect().top;
  });
  expect(gap, `end of ${step}`).toBeLessThanOrEqual(0);
}

for (const [width, stops, adults] of [[360, 0, 1], [390, 1, 2], [768, 2, 4]] as const) {
  test(`${width}px, ${stops} stop(s), ${adults} traveler(s): collapsed flight, compact header, nothing covers the form`, async ({ page }) => {
    await open(page, width, stops, adults);
    const flight = page.getByRole("region", { name: "Flight", exact: true });
    const summary = page.getByRole("region", { name: "Flight summary" });
    await expect(summary).toContainText("LHE → LHR");
    await expect(summary).toContainText("Pakistan International Airlines");
    await expect(summary).toContainText("Dec 08, 2026");
    await expect(summary).toContainText((78155 * adults).toLocaleString("en-US"));
    await expect(flight).toBeHidden();
    await shot(page, `checkout-${width}`);
    expect((await page.locator("#passenger-0-title").boundingBox())!.y).toBeLessThan(page.viewportSize()!.height - 90);
    if (width < 768) expect((await page.getByRole("banner", { name: "Travelian header" }).boundingBox())!.height).toBe(49);

    const details = page.getByRole("button", { name: "Details" });
    await expect(details).toHaveAttribute("aria-expanded", "false");
    expect((await details.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(flight).toBeVisible();
    await shot(page, `checkout-open-${width}`, true);
    await page.keyboard.press("Space");
    await expect(flight).toBeHidden();

    expect(await covered(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
}

for (const [width, adults] of [[360, 1], [390, 2], [768, 4], [1024, 1]] as const) {
  test(`${width}px: all four steps end clear of the bottom bar, with no floating buttons`, async ({ page }) => {
    await open(page, width, 1, adults, true);
    const next = async (name: RegExp) => {
      await page.getByRole("button", { name }).filter({ visible: true }).first().click();
    };
    const noFloating = async () => {
      await page.evaluate(() => window.scrollTo(0, 900));
      await expect(page.getByRole("button", { name: "Move to top" })).toBeHidden();
      await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" })).toBeHidden();
    };
    await noFloating();
    await endIsClear(page, "Travelers");
    await next(/^Continue to review/);
    await expect(page.getByRole("heading", { name: "Review your booking" })).toBeVisible();
    await noFloating();
    await endIsClear(page, "Review");
    await page.getByRole("checkbox", { name: /match the passport/ }).click();
    await next(/^Continue to payment/);
    await expect(page.getByRole("heading", { name: "Payment Method" })).toBeVisible();
    await noFloating();
    await endIsClear(page, "Payment");
    await next(/^Reserve \/ Request Booking/);
    await expect(page.getByRole("heading", { name: "Booking Request Received" })).toBeVisible();
    await noFloating();
    await endIsClear(page, "Confirmation");
    await shot(page, `checkout-confirmation-${width}`, true);
  });
}

for (const width of [360, 390, 768]) {
  test(`${width}px: the form's wording and autofill hints`, async ({ page }) => {
    await open(page, width, 0, 1);
    await expect(page.locator("#contact-phone")).toHaveAttribute("autocomplete", "tel-national");
    await expect(page.locator("#contact-email")).toHaveAttribute("autocomplete", "email");
    // Traveler names may belong to other people: the browser doesn't fill them.
    await expect(page.locator("#passenger-0-firstName")).toHaveAttribute("autocomplete", "off");
    await expect(page.locator("#passenger-0-lastName")).toHaveAttribute("autocomplete", "off");
    await expect(page.getByText("Enter names exactly as shown on the passport.")).toBeVisible();

    await page.getByRole("button", { name: /^Continue to review/ }).filter({ visible: true }).first().click();
    await expect(page.getByText("Surname is required")).toBeVisible();
    await expect(page.getByText("Last name is required")).toHaveCount(0);
    await expect(page.locator("#passenger-0-firstName")).toBeFocused(); // the first missing field
    await expect(page.locator("#passenger-0-firstName")).toBeInViewport();
    await shot(page, `checkout-errors-${width}`);

    await page.locator("#passenger-0-firstName").blur();
    await page.getByRole("radio", { name: "CNIC / B-form" }).click();
    await expect(page.getByText("Enter names exactly as shown on the CNIC / B-form.")).toBeVisible();
  });
}

test("1440px: the flight is shown in full, with the floating WhatsApp button, as before", async ({ page }) => {
  await open(page, 1440, 2, 1);
  await expect(page.getByRole("region", { name: "Flight", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Details" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Chat with Travelian on WhatsApp" })).toBeVisible();
  expect((await page.getByRole("banner", { name: "Travelian header" }).boundingBox())!.height).toBe(57);
  await shot(page, "checkout-1440");
});
