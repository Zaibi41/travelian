import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const gateway = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: gateway.get, gatewayPost: gateway.post }));
const session = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
vi.mock("@/lib/auth-session", async importOriginal => ({ ...(await importOriginal<object>()), getSession: () => session.current }));

import { RoleProvider, useRole } from "./RoleContext";

function Probe() {
  const { currentRole, setCurrentRole } = useRole();
  return <><p data-testid="role">{currentRole}</p><button onClick={() => setCurrentRole("customer")}>sign-in role</button><button onClick={() => setCurrentRole("staff", true)}>manual</button></>;
}

describe("role at sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    session.current = { accessToken: "token", sub: "s1", email: "staff@x.pk", groups: [] };
    gateway.post.mockResolvedValue(undefined);
  });

  it("the gateway's role replaces the sign-in role (a person added by an agency owner has no Cognito group)", async () => {
    gateway.get.mockResolvedValue({ role: "agency_staff", modules: { dashboard: "view" } });
    render(<RoleProvider><Probe /></RoleProvider>);
    act(() => screen.getByText("sign-in role").click());   // what the sign-in page does with the token's groups: customer
    await waitFor(() => expect(screen.getByTestId("role")).toHaveTextContent("agency_staff"));
  });

  it("a manual role switch (Super Admin testing) is still kept", async () => {
    gateway.get.mockResolvedValue({ role: "super_admin", modules: {} });
    render(<RoleProvider><Probe /></RoleProvider>);
    act(() => screen.getByText("manual").click());
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getByTestId("role")).toHaveTextContent("staff");
  });

  it("a new sign-in is 'loading access' from its very first render, so nothing acts on the sign-in role", async () => {
    session.current = null;                                   // signed out: the provider is already mounted
    const seen: boolean[] = [];
    function Loading() { seen.push(useRole().accessLoading); return null; }
    gateway.get.mockResolvedValue({ role: "agency_owner", modules: {} });
    render(<RoleProvider><Probe /><Loading /></RoleProvider>);
    seen.length = 0;
    session.current = { accessToken: "token", sub: "s2", email: "agency@x.pk", groups: [] };   // signing in
    act(() => { window.dispatchEvent(new Event("travelian:session")); });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);                   // never false after the session appeared, until the role arrives
    await waitFor(() => expect(screen.getByTestId("role")).toHaveTextContent("agency_owner"));
  });
});

