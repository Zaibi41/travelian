// @vitest-environment-options {"url":"https://admin.travelian.test/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state: { portal: string | null } = { portal: "admin" };
vi.mock("@/lib/portal", () => ({
  currentPortal: () => state.portal,
  configuredHosts: () => ({ public: "travelian.test", b2b: "b2b.travelian.test", admin: "admin.travelian.test" }),
}));

const { clearSession, getSession, setSession, watchSharedSession } = await import("@/lib/auth-session");

const person = (email: string) => ({ email, name: "N", createdAt: "", idToken: "i".repeat(1500), accessToken: "a".repeat(1500), refreshToken: "r".repeat(2000) });
const stored = () => document.cookie.split("; ").filter(c => c.startsWith("travelian_session."));

beforeEach(() => { state.portal = "admin"; localStorage.clear(); clearSession(); });
afterEach(() => { state.portal = "admin"; clearSession(); });

describe("one sign-in for the three addresses", () => {
  it("keeps a session longer than one cookie in shared cookies, not in this address's storage", () => {
    setSession(person("a@example.com"));
    expect(stored().length).toBeGreaterThan(1);
    expect(getSession()).toEqual(person("a@example.com"));
    expect(localStorage.getItem("travelian.session.v1")).toBeNull();
  });
  it("signing out removes every part, and a shorter session leaves nothing of the longer one behind", () => {
    setSession(person("a@example.com"));
    setSession({ email: "b@example.com", name: "B", createdAt: "" });
    expect(stored()).toHaveLength(1);
    expect(getSession()?.email).toBe("b@example.com");
    clearSession();
    expect(stored()).toHaveLength(0);
    expect(getSession()).toBeNull();
  });
  it("never adopts a sign-in an address saved for itself earlier", () => {
    localStorage.setItem("travelian.session.v1", JSON.stringify(person("old@example.com")));
    expect(getSession()).toBeNull();
    expect(localStorage.getItem("travelian.session.v1")).toBeNull();
  });
  it("reloads a page whose account was changed from another address, and only then", () => {
    setSession(person("a@example.com"));
    const reload = vi.fn();
    const stop = watchSharedSession(reload);
    window.dispatchEvent(new Event("focus"));
    expect(reload).not.toHaveBeenCalled();
    for (const c of stored()) document.cookie = `${c.split("=")[0]}=; Domain=travelian.test; Path=/; Max-Age=0`; // signed out elsewhere
    window.dispatchEvent(new Event("focus"));
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
  });
  it("uses this address's storage, as before, when the addresses are not switched on", () => {
    state.portal = null;
    setSession(person("a@example.com"));
    expect(stored()).toHaveLength(0);
    expect(localStorage.getItem("travelian.session.v1")).not.toBeNull();
  });
});
