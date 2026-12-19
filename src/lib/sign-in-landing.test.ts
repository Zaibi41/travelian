import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/portal", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/portal")>()), currentPortal: () => "admin" }));

const { signInMove } = await import("@/lib/portal");
const { safeReturnPath, signInUrl } = await import("@/lib/auth-guard");

describe("landing after sign-in", () => {
  it("goes straight to the account's own address", () => {
    expect(signInMove("public", "/admin", "super_admin")).toEqual({ portal: "admin", path: "/admin" });
    expect(signInMove("admin", "/admin", "agency_owner")).toEqual({ portal: "b2b", path: "/admin" });
    expect(signInMove("b2b", "/admin/bookings", "super_admin")).toEqual({ portal: "admin", path: "/admin/bookings" });
    expect(signInMove("b2b", "/admin", "customer")).toEqual({ portal: "public", path: "/admin/customer" });
    expect(signInMove("public", "/admin/customer", "agency_staff")).toEqual({ portal: "b2b", path: "/admin" });
  });
  it("stays when already on the right address, or when the role is unknown", () => {
    expect(signInMove("admin", "/admin", "super_admin")).toBeNull();
    expect(signInMove("public", "/admin/customer", "customer")).toBeNull();
    expect(signInMove("admin", "/admin", null)).toBeNull();
  });
});

describe("the sign-in address on b2b and admin", () => {
  it("never shows /admin", () => {
    expect(signInUrl("/admin")).toBe("/signin");
    expect(signInUrl("/admin", true)).toBe("/signin?reason=expired");
    expect(signInUrl("/admin/bookings?q=1")).toBe("/signin?redirect=%2Fbookings%3Fq%3D1");
  });
  it("reads the short form back, and still refuses other sites and the sign-in page itself", () => {
    expect(safeReturnPath("/bookings?q=1")).toBe("/admin/bookings?q=1");
    expect(safeReturnPath("/admin/bookings")).toBe("/admin/bookings");
    expect(safeReturnPath("//evil.example")).toBeNull();
    expect(safeReturnPath("https://evil.example/x")).toBeNull();
    expect(safeReturnPath("/signin")).toBeNull();
  });
});
