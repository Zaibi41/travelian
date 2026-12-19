import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PortalGate } from "./PortalGate";

const state = vi.hoisted(() => ({
  portal: "b2b" as "b2b" | "admin" | "public",
  role: "customer" as string,
  loading: false,
  known: true,
  session: { email: "a@example.com", name: "A", createdAt: "", accessToken: "t", groups: [] as string[] } as null | Record<string, unknown>,
}));
vi.mock("@/lib/portal", async (orig) => ({ ...(await orig<typeof import("@/lib/portal")>()), currentPortal: () => state.portal, portalUrl: (portal: string, to: { pathname: string }) => `https://${portal}.test${to.pathname}` }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: state.role, accessLoading: state.loading, accessKnown: state.known, accountDisabled: false }) }));
vi.mock("@/lib/auth-session", () => ({ getSession: () => state.session, clearSession: () => clear() }));
vi.mock("@/components/public/PublicLayout", () => ({ PublicLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/pages/NotFound", () => ({ default: () => <p>not found page</p> }));

const replace = vi.fn();
const clear = vi.fn();
function open(path: string) {
  render(<MemoryRouter initialEntries={[path]}><PortalGate><p>app</p></PortalGate></MemoryRouter>);
}

beforeEach(() => {
  replace.mockReset();
  clear.mockReset();
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, replace, protocol: "https:" } });
  state.portal = "b2b"; state.role = "customer"; state.loading = false; state.known = true;
  state.session = { email: "a@example.com", name: "A", createdAt: "", accessToken: "t", groups: [] };
});

describe("PortalGate", () => {
  it("keeps an agency role that exists only in the gateway on the b2b address (the Cognito groups say customer)", () => {
    state.role = "agency_staff"; // the gateway's answer; the token has no group
    open("/admin/bookings");
    expect(screen.getByText("app")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
  it("does not move anyone before the gateway has answered", () => {
    state.loading = true; state.role = "customer";
    open("/admin/bookings");
    expect(screen.getByText("app")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
  it("does not move anyone when the gateway could not be reached (the role is only a guess)", () => {
    state.known = false; state.role = "customer";
    open("/admin/bookings");
    expect(screen.getByText("app")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
  it("sends a gateway-resolved internal role from b2b to admin", () => {
    state.role = "staff";
    open("/admin/bookings");
    expect(replace).toHaveBeenCalledWith("https://admin.test/admin/bookings");
  });
  it("hands a gateway-resolved agency role from the public sign-in landing to b2b", () => {
    state.portal = "public"; state.role = "agency_owner";
    open("/admin");
    expect(replace).toHaveBeenCalledWith("https://b2b.test/admin");
  });
  it("shows not found for other staff pages on the public address", () => {
    state.portal = "public"; state.role = "staff";
    open("/admin/bookings");
    expect(screen.getByText("not found page")).toBeTruthy();
  });
  it("routes a Super Admin previewing an agency role by their own group", () => {
    state.portal = "admin"; state.role = "agency_owner"; state.session = { ...state.session!, groups: ["super_admin"] };
    open("/admin/bookings");
    expect(screen.getByText("app")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
  it("signs a wrong account out of b2b before moving it, so two addresses can never bounce the browser for ever", () => {
    state.role = "super_admin";
    open("/admin");
    expect(replace).toHaveBeenCalledWith("https://admin.test/admin");
    expect(clear).toHaveBeenCalledTimes(1);
  });
  it("keeps the public site's sign-in when it hands a person to their own address", () => {
    state.portal = "public"; state.role = "agency_owner";
    open("/admin");
    expect(replace).toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });
  it("keeps the sign-in of an account that belongs here", () => {
    state.role = "agency_owner";
    open("/admin");
    expect(clear).not.toHaveBeenCalled();
  });
});
