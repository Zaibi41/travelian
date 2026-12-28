import { describe, expect, it } from "vitest";
import { canAccessAdminPath, getInternalSidebarForRole, getNavigationForRole } from "./admin-navigation";
import { moduleAllows, moduleForPath } from "./admin-modules";

describe("module access (Users > Roles)", () => {
  it("maps admin pages to their module", () => {
    expect(moduleForPath("/admin")).toBe("dashboard");
    expect(moduleForPath("/admin/bookings/new?tab=flights")).toBe("bookings");
    expect(moduleForPath("/admin/search/flights/hold")).toBe("bookings");
    expect(moduleForPath("/admin/booking")).toBe("bookings");
    expect(moduleForPath("/admin/finance/ticket-sales")).toBe("finance");
    expect(moduleForPath("/admin/wallet")).toBe("finance");
    expect(moduleForPath("/admin/agencies")).toBe("b2b");
    expect(moduleForPath("/admin/system/logs")).toBe("system");
    expect(moduleForPath("/admin/notifications")).toBeNull();
  });

  it("unknown levels never hide anything; known levels hide modules without a level", () => {
    expect(moduleAllows(null, "/admin/users")).toBe(true);
    expect(moduleAllows({ bookings: "view" }, "/admin/users")).toBe(false);
    expect(moduleAllows({ bookings: "view" }, "/admin/bookings")).toBe(true);
    expect(moduleAllows({}, "/admin/notifications")).toBe(true);
  });

  it("hides menus and pages a role's modules don't include, but never for Super Admin", () => {
    const staff = { dashboard: "view", bookings: "edit" } as const;
    expect(getInternalSidebarForRole("staff", staff).map(menu => menu.title)).toEqual(["Dashboard", "Bookings", "Quotations"]);
    expect(canAccessAdminPath("staff", "/admin/customers", staff)).toBe(false);
    expect(canAccessAdminPath("staff", "/admin/customers")).toBe(true);
    expect(canAccessAdminPath("staff", "/admin/bookings/new", staff)).toBe(true);
    expect(getInternalSidebarForRole("super_admin", {}).length).toBe(12);
    expect(canAccessAdminPath("super_admin", "/admin/users", {})).toBe(true);
  });

  it("module access only takes access away: it never opens a page the role can't open", () => {
    expect(canAccessAdminPath("staff", "/admin/integrations", { integrations: "edit" })).toBe(false);
  });

  it("applies to agency roles' menus too", () => {
    const owner = getNavigationForRole("agency_owner", { dashboard: "view", bookings: "edit" }).map(section => section.category);
    expect(owner).toContain("Search");
    expect(owner).not.toContain("Reports");
  });
});
