import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminLayout } from "./AdminLayout";
import { setSession } from "@/lib/auth-session";

const role = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => role.value }));
vi.mock("@/contexts/AdminStore", () => ({ useAdmin: () => ({ notifications: [] }) }));
vi.mock("@/lib/admin-notifications", () => ({ useBookingAlerts: () => ({ unseen: 0 }) }));
vi.mock("@/lib/admin-announcements", () => ({ useLiveAnnouncements: () => [] }));
vi.mock("@/components/AdminSidebar", () => ({ AdminSidebar: () => <nav aria-label="Admin menu" /> }));
vi.mock("@/components/admin/AgencyApplicationPopup", () => ({ AgencyApplicationPopup: () => null }));
vi.mock("@/components/security/TotpSetup", () => ({ TotpSetup: () => <p>QR setup</p> }));

const show = (value: Record<string, unknown>) => {
  role.value = { currentRole: "super_admin", currentUser: { name: "N", email: "n@example.invalid" }, modules: {}, accessLoading: false, accountDisabled: false, refreshAccess: vi.fn(), ...value };
  return render(<HelmetProvider><MemoryRouter initialEntries={["/admin"]}><AdminLayout><p>Dashboard content</p></AdminLayout></MemoryRouter></HelmetProvider>);
};

beforeEach(() => {
  localStorage.clear();
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  setSession({ email: "n@example.invalid", name: "N", createdAt: "", accessToken: "x", expiresAt: Date.now() + 60_000 });
});

describe("authenticator in the portal (travelian#383)", () => {
  it.each([["no answer", undefined], ["switched off", null], ["already on", { enrolled: true, required: true, enforced: true }]])("%s: the page as before", (_n, mfa) => {
    show({ mfa });
    expect(screen.getByText("Dashboard content")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Sign-in security" })).toBeNull();
  });

  it("enforced staff without it see only the setup, with a way to sign out", () => {
    show({ mfa: { enrolled: false, required: true, enforced: true } });
    expect(screen.getByText("QR setup")).toBeInTheDocument();
    expect(screen.queryByText("Dashboard content")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Admin menu" })).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });

  it("report only: staff are reminded and nothing is blocked", () => {
    show({ mfa: { enrolled: false, required: true, enforced: false } });
    expect(screen.getByText("Dashboard content")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Set up" }));
    expect(screen.getByText("QR setup")).toBeInTheDocument();
  });

  it("agencies get a dismissible banner that returns after three days", () => {
    const agency = { currentRole: "agency_owner", modules: null, mfa: { enrolled: false, required: false, enforced: false } };
    const first = show(agency);
    expect(screen.getByText("Protect your wallet with Google Authenticator")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss reminder" }));
    expect(screen.queryByRole("region", { name: "Sign-in security" })).toBeNull();
    first.unmount();
    const second = show(agency);
    expect(screen.queryByRole("region", { name: "Sign-in security" })).toBeNull();
    second.unmount();
    localStorage.setItem("travelian.mfa.reminder.n@example.invalid", String(Date.now() - 4 * 86_400_000));
    show(agency);
    expect(screen.getByRole("region", { name: "Sign-in security" })).toBeInTheDocument();
  });
});
