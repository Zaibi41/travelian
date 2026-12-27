import { expect, type Page } from "@playwright/test";

/** Opens a row's "⋯" menu (the first visible one) and picks an item. */
export async function chooseMore(page: Page, row: string | RegExp, item: string) {
  await expect(page.getByRole("menu")).toHaveCount(0); // a menu still fading out swallows the next click
  await page.getByRole("button", { name: row }).filter({ visible: true }).first().click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}
