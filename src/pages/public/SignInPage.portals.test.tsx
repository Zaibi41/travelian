import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SignInPage from "./SignInPage";

const state = vi.hoisted(() => ({ portal: "public", role: "super_admin" }));
vi.mock("@/lib/portal", async importOriginal => {
  const real = await importOriginal<typeof import("@/lib/portal")>();
  const hosts = { public: "travelian.test", b2b: "b2b.travelian.test", admin: "admin.travelian.test" };
  return { ...real, currentPortal: () => state.portal, configuredHosts: () => hosts,
    portalUrl: (portal: "public" | "b2b" | "admin", page: { pathname: string; search: string; hash: string }) => real.portalUrl(portal, page, hosts) };
});
vi.mock("@/lib/cognito-auth", () => ({ signInWithPassword: vi.fn().mockResolvedValue({ email: "m@example.test", name: "M", createdAt: "", groups: [] }), completeNewPassword: vi.fn() }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ setCurrentRole: vi.fn(), refreshAccess: async () => state.role }) }));
vi.mock("@/lib/partner-application", () => ({ submitPendingPartnerApplication: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/agency-application", () => ({ partnerSignInBlock: async () => null }));

const replace = vi.fn();
beforeEach(() => {
  replace.mockReset();
  localStorage.clear();
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, origin: "https://travelian.test", protocol: "https:", replace } });
});

const signIn = () => {
  render(
    <HelmetProvider><MemoryRouter initialEntries={["/signin"]}><Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/admin" element={<p>dashboard here</p>} />
    </Routes></MemoryRouter></HelmetProvider>,
  );
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "m@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
};

describe("sign-in with the three addresses on", () => {
  it.each([
    ["public", "super_admin", "https://admin.travelian.test/"],
    ["admin", "agency_owner", "https://b2b.travelian.test/"],
    ["b2b", "super_admin", "https://admin.travelian.test/"],
  ])("from %s, a %s goes straight to their own address without opening this one's dashboard", async (portal, role, url) => {
    state.portal = portal; state.role = role;
    signIn();
    await waitFor(() => expect(replace).toHaveBeenCalledWith(url));
    expect(screen.queryByText("dashboard here")).not.toBeInTheDocument();
  });

  it("opens the dashboard in place when this is already the right address", async () => {
    state.portal = "admin"; state.role = "super_admin";
    signIn();
    await waitFor(() => expect(screen.getByText("dashboard here")).toBeInTheDocument());
    expect(replace).not.toHaveBeenCalled();
  });
});
