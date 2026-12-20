import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SignInPage from "./SignInPage";
import { completeNewPassword, signInWithPassword } from "@/lib/cognito-auth";
import { gatewayGet, gatewayPost } from "@/lib/gateway/client";

// Issue 426: a temporary password from Travelian staff. Made-up values only.
vi.mock("@/lib/cognito-auth", () => ({ signInWithPassword: vi.fn(), completeNewPassword: vi.fn(), completeTotpSignIn: vi.fn() }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ setCurrentRole: vi.fn(), refreshAccess: vi.fn().mockResolvedValue("agency_owner") }) }));
vi.mock("@/lib/partner-application", () => ({ submitPendingPartnerApplication: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayGet: vi.fn(), gatewayPost: vi.fn() }));

const TEMP = "Trv-Example12345";
const session = { email: "owner@example.test", name: "Owner", createdAt: "", groups: ["agency_owner"], accessToken: "t" };
const gateway = (status: { must_change: boolean; expired: boolean }) =>
  vi.mocked(gatewayGet).mockImplementation((async (path: string) => path === "/v1/auth/me/password" ? status : null) as never);
const signIn = (password = TEMP) => {
  render(<HelmetProvider><MemoryRouter initialEntries={["/signin"]}><Routes>
    <Route path="/signin" element={<SignInPage />} /><Route path="/admin" element={<p>Landed on /admin</p>} />
  </Routes></MemoryRouter></HelmetProvider>);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
};
const firstTime = () => {
  vi.mocked(signInWithPassword).mockRejectedValue(Object.assign(new Error("x"), { code: "NEW_PASSWORD_REQUIRED" }));
  vi.mocked(completeNewPassword).mockResolvedValue(session);
};

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

describe("signing in with a temporary password", () => {
  it("first time: Update your password opens, and Update later goes to the portal", async () => {
    firstTime();
    gateway({ must_change: true, expired: false });
    signIn();
    expect(await screen.findByRole("heading", { name: "Update your password" })).toBeInTheDocument();
    expect(completeNewPassword).toHaveBeenCalledWith(TEMP);
    fireEvent.click(screen.getByRole("button", { name: "Update later" }));
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
    expect(gatewayPost).not.toHaveBeenCalled();
  });

  it("asks again at a later sign-in, and Update password goes through the gateway", async () => {
    vi.mocked(signInWithPassword).mockResolvedValue(session);
    gateway({ must_change: true, expired: false });
    vi.mocked(gatewayPost).mockResolvedValue(undefined as never);
    signIn();
    fireEvent.change(await screen.findByLabelText("New password"), { target: { value: "Chosen-Example-9" } });
    fireEvent.change(screen.getByLabelText("New password again"), { target: { value: "Chosen-Example-9" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
    expect(gatewayPost).toHaveBeenCalledWith("/v1/auth/me/password", { current_password: TEMP, new_password: "Chosen-Example-9" });
  });

  it("after expiry there is no sign-in", async () => {
    vi.mocked(signInWithPassword).mockResolvedValue(session);
    gateway({ must_change: true, expired: true });
    signIn();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("temporary password has expired"));
    expect(screen.queryByText("Landed on /admin")).toBeNull();
    expect(localStorage.getItem("travelian.session.v1")).toBeNull();
  });

  it("an emailed Cognito invite keeps the old screen, with no Update later", async () => {
    firstTime();
    signIn("Cognito-Invite-1");
    expect(await screen.findByRole("button", { name: "Set password and sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update later" })).toBeNull();
    expect(completeNewPassword).not.toHaveBeenCalled();
  });
});
