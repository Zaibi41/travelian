import { expect, test } from "@playwright/test";
import { BEFORE, openAdmin, overflow, shot } from "./support/finance";
import { ALFALAH_PREVIEW, ALFALAH_RESULT, IMPORTS, LINES, MISMATCHES } from "./support/recon-fixture";
import { expectReadableText } from "./support/type-scale";

// travelian#71: Finance > Reconciliation. Made-up data; before = live site (placeholder).
if (process.env.PLAYWRIGHT_CHANNEL) test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });
if (process.env.FINANCE_BASE_URL) test.use({ baseURL: process.env.FINANCE_BASE_URL });

const answer = (path: string) => path === "/v1/admin/finance/reconciliation/mismatches" ? MISMATCHES
  : path === "/v1/admin/finance/reconciliation/alfalah/preview" ? ALFALAH_PREVIEW : path === "/v1/admin/finance/reconciliation/alfalah/match" ? ALFALAH_RESULT
  : path === "/v1/admin/finance/reconciliation/imports" ? IMPORTS : path.endsWith("/lines") ? LINES : undefined;

for (const width of [1440, 768, 390]) {
  test(`reconciliation at ${width}px`, async ({ page }) => {
    await openAdmin(page, BEFORE ? "/admin/roadmap/reconciliation" : "/admin/finance/reconciliation", width, answer);
    if (!BEFORE) await expect(page.getByText("PayFast amount differs")).toBeVisible();
    await shot(page, `reconciliation-${width}`);
    if (BEFORE) return;
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `reconciliation at ${width}px`);
  });
}

test("bank statement lines at 390px", async ({ page }) => {
  test.skip(BEFORE);
  await openAdmin(page, "/admin/finance/reconciliation?tab=bank", 390, answer);
  await page.locator("main").getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("button", { name: "Confirm" })).toBeVisible();
  await shot(page, "reconciliation-bank-lines-390");
});

// travelian#498: made-up file and answers.
for (const width of [1440, 1024, 768, 390]) {
  test(`bank alfalah check at ${width}px`, async ({ page }) => {
    test.skip(BEFORE);
    await openAdmin(page, "/admin/finance/reconciliation?tab=alfalah", width, answer);
    // Five tabs: none is squeezed into its neighbour; the row scrolls instead.
    const squeezed = await page.getByRole("tab").evaluateAll(tabs => tabs.filter(tab => tab.scrollWidth > tab.clientWidth + 1).length);
    expect(squeezed).toBe(0);
    await page.getByRole("button", { name: "Check a file" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Settlement file").setInputFiles({ name: "alfalah-settlement-december-2026-merchant-portal-export.csv", mimeType: "text/csv", buffer: Buffer.from("made,up\n1,2\n") });
    for (const [label, column] of [["Transaction or order reference", "Txn ID"], ["Amount (gross)", "Gross Amount"], ["Transaction date", "Settlement Date"]]) {
      await dialog.getByLabel(label).click();
      await page.getByRole("option", { name: column }).click();
    }
    await shot(page, `alfalah-dialog-${width}`);
    expect(await overflow(page)).toBe(0);
    await dialog.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Recorded but not in file" })).toBeVisible();
    await shot(page, `alfalah-result-${width}`);
    expect(await overflow(page)).toBe(0);
    await expectReadableText(page, `bank alfalah check at ${width}px`);
  });
}
