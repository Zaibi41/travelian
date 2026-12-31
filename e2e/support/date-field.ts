import type { Locator } from "@playwright/test";

/** The calendar icon of a date field, found from its text input (#596: the calendar opens only from the icon). */
export const calendarButton = (field: Locator) => field.locator("xpath=..").getByRole("button", { name: "Open calendar" });
