import { describe, expect, it } from "vitest";
import { portalForHost, portalMove, portalUrl, toBrowserPath, toInternalPath, type PortalHosts } from "./portal";
import { createPortalHistory } from "./portal-history";

const hosts: PortalHosts = { public: "travelian.pk", b2b: "b2b.travelian.pk", admin: "admin.travelian.pk" };

describe("portalForHost", () => {
  it("knows the three addresses and www", () => {
    expect(portalForHost("travelian.pk", hosts)).toBe("public");
    expect(portalForHost("www.travelian.pk", hosts)).toBe("public");
    expect(portalForHost("b2b.travelian.pk", hosts)).toBe("b2b");
    expect(portalForHost("ADMIN.travelian.pk", hosts)).toBe("admin");
  });
  it("does nothing on unknown hosts or without configuration", () => {
    expect(portalForHost("localhost", hosts)).toBeNull();
    expect(portalForHost("travelian.pk", {})).toBeNull();
  });
});

describe("clean paths", () => {
  it("drops /admin on b2b and admin, and nowhere else", () => {
    expect(toBrowserPath("admin", "/admin")).toBe("/");
    expect(toBrowserPath("admin", "/admin/bookings")).toBe("/bookings");
    expect(toBrowserPath("b2b", "/admin/finance/ticket-sales")).toBe("/finance/ticket-sales");
    expect(toBrowserPath("admin", "/signin")).toBe("/signin");
    expect(toBrowserPath("public", "/admin/customer")).toBe("/admin/customer");
    expect(toBrowserPath(null, "/admin/bookings")).toBe("/admin/bookings");
  });
  it("never turns an app path into a link to another site", () => {
    expect(toBrowserPath("admin", "/admin//example.com")).toBe("/example.com");
    expect(toBrowserPath("admin", "/admin/\\example.com")).toBe("/example.com");
    expect(toBrowserPath("b2b", "/admin///x")).toBe("/x");
  });
  it("maps back, and an old /admin link ends up not found", () => {
    expect(toInternalPath("admin", "/")).toBe("/admin");
    expect(toInternalPath("admin", "/bookings")).toBe("/admin/bookings");
    expect(toInternalPath("b2b", "/signin")).toBe("/signin");
    expect(toInternalPath("b2b", "/auth/callback")).toBe("/auth/callback");
    expect(toInternalPath("admin", "/admin/bookings")).toBe("/admin/admin/bookings");
    expect(toInternalPath("public", "/faq")).toBe("/faq");
  });
});

describe("portalMove", () => {
  it("serves public pages and the customer area on the public address", () => {
    expect(portalMove("public", "/flights-search", null)).toEqual({ kind: "stay" });
    expect(portalMove("public", "/admin/customer", "customer")).toEqual({ kind: "stay" });
    expect(portalMove("public", "/admin/customer/x", "customer")).toEqual({ kind: "stay" });
  });
  it("does not serve other staff pages on the public address", () => {
    expect(portalMove("public", "/admin/bookings", "staff")).toEqual({ kind: "notfound" });
    expect(portalMove("public", "/admin/finance", null)).toEqual({ kind: "notfound" });
  });
  it("hands sign-in's /admin to the role's own address", () => {
    expect(portalMove("public", "/admin", "staff")).toEqual({ kind: "host", portal: "admin", path: "/admin" });
    expect(portalMove("public", "/admin", "agency_owner")).toEqual({ kind: "host", portal: "b2b", path: "/admin" });
    expect(portalMove("public", "/admin", "customer")).toEqual({ kind: "stay" });
    expect(portalMove("public", "/admin", null)).toEqual({ kind: "stay" });
  });
  it("moves a role signed in on the wrong subdomain", () => {
    expect(portalMove("admin", "/admin/bookings", "agency_staff")).toEqual({ kind: "host", portal: "b2b", path: "/admin/bookings" });
    expect(portalMove("b2b", "/admin/wallet", "super_admin")).toEqual({ kind: "host", portal: "admin", path: "/admin/wallet" });
    expect(portalMove("admin", "/admin/bookings", "customer")).toEqual({ kind: "host", portal: "public", path: "/admin" });
    expect(portalMove("admin", "/admin/bookings", "staff")).toEqual({ kind: "stay" });
    expect(portalMove("b2b", "/admin", null)).toEqual({ kind: "stay" });
    expect(portalMove("admin", "/signin", "customer")).toEqual({ kind: "stay" });
  });
});

describe("portalUrl", () => {
  it("builds the clean address on the target", () => {
    expect(portalUrl("b2b", { pathname: "/admin/bookings", search: "?tab=x", hash: "#a" }, hosts)).toBe("https://b2b.travelian.pk/bookings?tab=x#a");
    expect(portalUrl("admin", { pathname: "/admin", search: "", hash: "" }, hosts)).toBe("https://admin.travelian.pk/");
    expect(portalUrl("public", { pathname: "/admin", search: "", hash: "" }, hosts)).toBe("https://travelian.pk/admin");
    expect(portalUrl("admin", { pathname: "/admin", search: "", hash: "" }, {})).toBeNull();
  });
});

describe("portal history", () => {
  it("shows clean addresses while the app sees /admin paths", () => {
    window.history.replaceState(null, "", "/bookings?tab=a");
    const history = createPortalHistory("admin");
    expect(history.location.pathname).toBe("/admin/bookings");
    expect(history.location.search).toBe("?tab=a");
    expect(history.createHref("/admin/finance")).toBe("/finance");
    history.push("/admin/customers?x=1");
    expect(window.location.pathname + window.location.search).toBe("/customers?x=1");
    expect(history.location.pathname).toBe("/admin/customers");
    history.push("/admin");
    expect(window.location.pathname).toBe("/");
    expect(history.location.pathname).toBe("/admin");
    window.history.replaceState(null, "", "/");
  });
});
