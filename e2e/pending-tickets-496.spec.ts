import { expect, test } from "@playwright/test";
import { openAdmin, overflow, rs, shot } from "./support/finance";

// travelian#496: Finance > Pending Tickets. Made-up data.
const row = (over: Record<string, unknown>) => ({
  kind: "booking", reference: "TRV-AAAA1111", customer: "Muhammad Abdul Rehman Siddiqui Al-Qureshi Travels International",
  pnr: "ABC123", route: null, on_hold: true, no_supplier_charge: false, unpaid: true, total: rs(125000), due: rs(125000),
  since: "2026-12-20T09:00:00Z", hold_until: "2026-12-28T09:00:00Z", ...over,
});
const LIST = { total_due: rs(187000), items: [row({}),
  row({ reference: "TRV-BBBB2222", on_hold: false, no_supplier_charge: true, unpaid: false, due: rs(0), hold_until: null }),
  row({ kind: "ticket_sale", reference: "TSE-7", customer: "Ali Khan", on_hold: false, due: rs(62000), total: rs(62000), hold_until: null })] };

for (const width of [1440, 1024, 768, 390]) {
  test(`pending tickets at ${width}px`, async ({ page }) => {
    await openAdmin(page, "/admin/finance/pending-tickets", width, path => path === "/v1/admin/finance/pending-tickets" ? LIST : undefined);
    const main = page.locator("main");
    await expect(main.getByRole("link", { name: "TRV-AAAA1111" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Ticket Sale Entry #7" })).toHaveAttribute("href", "/admin/finance/ticket-sales?entry=7");
    await expect(main.getByText("No supplier charge", { exact: true })).toBeVisible();
    await expect(main.getByText("3 tickets · Total due Rs 187,000")).toBeVisible();
    expect(await overflow(page)).toBe(0);
    await shot(page, `pending-tickets-${width}`);
  });
}

test("an empty list says so", async ({ page }) => {
  await openAdmin(page, "/admin/finance/pending-tickets", 390, () => ({ total_due: rs(0), items: [] }));
  await expect(page.getByText("No pending tickets.")).toBeVisible();
});

test("without the Finance permission the page says so", async ({ page }) => {
  await openAdmin(page, "/admin/finance/pending-tickets", 1440, path => path === "/v1/admin/finance/pending-tickets" ? { status: 403, json: { detail: "Finance access denied." } } : undefined, "staff");
  await expect(page.getByText("Not available for your role")).toBeVisible({ timeout: 20_000 });
});
