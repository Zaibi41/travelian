import { expect, test, type Page } from "@playwright/test";
import { gatewayView, isGateway, isLocal } from "./support/gateway";

// #463: one card layout, readable status, prices and dates, the time left on a held booking, 44px actions and a
// confirmation before removing. The gateway is answered here.
const AIRLINE = "Fly Jinnah / Air Arabia Pakistan International Partnership";
const PASSENGER = "Kamran Ghulam Mustafa Chaudhry Ahmed";
const rs = (amount: number) => ({ amount_minor: amount * 100, currency: "PKR" });
const flight = (date: string) => ({ airline: AIRLINE, flightNumber: "9P-500 / G9-321", from: "KHI", to: "GWD", fromCode: "KHI", toCode: "GWD", date });
const record = (id: string, over: Record<string, unknown>) => ({
  id, pnr: "", type: "flight", status: "held", createdAt: "2026-12-21T12:00:00Z", flight: flight("2027-12-29"),
  travelers: [{ title: "Mr", firstName: PASSENGER, lastName: "Khan", docType: "cnic", docNumber: "" }], contact: { phone: "+923001234567" },
  addons: [], paymentMethod: "card", pricing: { base: 25303, addons: 0, taxes: 0, total: 25303, currency: "PKR" }, ...over,
});
const BOOKINGS = [
  record("TRV-F-HELD", { gateway: { reference: "TRV-F-HELD", token: "t".repeat(20), live: true } }),
  record("TRV-REQ-GONE", { status: "cancelled", flight: flight("Dec 29, 2027"), createdAt: "2026-12-20T12:00:00Z" }),
];

async function open(page: Page, width: number, bookings: unknown[] = BOOKINGS) {
  await page.setViewportSize({ width, height: 844 });
  await page.route("**/*", route => {
    const url = gatewayView(route.request().url());
    if (!isGateway(url)) return isLocal(url) ? route.continue() : route.fulfill({ json: {} });
    if (url.pathname.endsWith("/bookings/TRV-F-HELD")) {
      return route.fulfill({ json: { reference: "TRV-F-HELD", status: "held", payment_status: "unpaid", live: true, can_pay: true, total: rs(25303), paid: rs(0),
        hold_expires_at: new Date(Date.now() + 3 * 3_600_000).toISOString() } });
    }
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(list => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("travelian.bookings.v1", JSON.stringify(list)); sessionStorage.setItem("seeded", "1"); } }, bookings);
  await page.goto("/my-bookings");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My Bookings");
}

const tab = (page: Page, name: string) => page.getByRole("group", { name: "Filter bookings" }).getByRole("button", { name: new RegExp(`^${name}`) });

for (const width of [390, 768, 1440]) {
  test(`booking cards are consistent and readable at ${width}px`, async ({ page }) => {
    await open(page, width);
    // Upcoming has none of the two, so the page opens on Held.
    await expect(tab(page, "Held")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("On hold", { exact: true })).toBeVisible();
    await expect(page.getByText("21 Dec 2026")).toBeVisible();
    await expect(page.getByText("29 Dec 2027")).toBeVisible();
    await expect(page.getByText(/left to pay \(hold ends /)).toBeVisible();
    // Price stays top right of the route on every card.
    const topRight = async () => {
      await expect(page.getByText("PKR 25,303", { exact: true })).toHaveCount(1);
      const title = (await page.getByRole("heading", { level: 3 }).boundingBox())!;
      const box = (await page.getByText("PKR 25,303").boundingBox())!;
      expect(box.x).toBeGreaterThan(title.x + title.width - 1);
      expect(Math.abs(box.y - title.y)).toBeLessThan(16);
    };
    await topRight();
    for (const name of ["Upcoming", "Held", "Past"]) expect((await tab(page, name).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tab(page, "Upcoming").click();
    await expect(page).toHaveURL(/\?show=upcoming$/);
    await expect(page.getByText("No upcoming bookings.")).toBeVisible();
    await tab(page, "Past").click();
    await topRight();
    await page.reload();
    await expect(tab(page, "Past")).toHaveAttribute("aria-pressed", "true");
    for (const control of await page.locator("main").getByRole("link", { name: /Find a booking|New Search/ }).or(page.locator("main").getByRole("button", { name: /Remove|Summary|Upload|E-Ticket/ })).all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expect(page.locator("main").getByRole("link", { name: "Find my booking" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("Remove asks first, and keeps the booking unless confirmed", async ({ page }) => {
  await open(page, 390);
  await tab(page, "Past").click();
  await page.getByRole("button", { name: "Remove" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("KHI → GWD (TRV-REQ-GONE) will be removed");
  await expect(dialog).toContainText("This cannot be undone.");
  await dialog.getByRole("button", { name: "Keep booking" }).click();
  await expect(page.getByRole("heading", { level: 3 })).toHaveCount(1);
  await page.getByRole("button", { name: "Remove" }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("heading", { level: 3 })).toHaveCount(0);
  await expect(tab(page, "Past")).toContainText("(0)");
});

test("no bookings: the empty state has a way on", async ({ page }) => {
  await open(page, 390, []);
  await expect(page.getByRole("heading", { name: "No bookings yet" })).toBeVisible();
  expect((await page.getByRole("link", { name: "Search Flights" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("Find my booking: the placeholder fits the field on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/*", route => (isLocal(route.request().url()) && !isGateway(gatewayView(route.request().url())) ? route.continue() : route.fulfill({ json: {} })));
  await page.goto("/find-booking");
  const input = page.getByLabel("Email or phone");
  await expect(input).toHaveAttribute("placeholder", "Email or 0300 1234567");
});
