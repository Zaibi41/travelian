import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SignInPage from "./SignInPage";
import { completeNewPassword, completeTotpSignIn, signInWithPassword } from "@/lib/cognito-auth";

vi.mock("@/lib/cognito-auth", () => ({ signInWithPassword: vi.fn(), completeNewPassword: vi.fn(), completeTotpSignIn: vi.fn() }));
const renewSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session-renewal", () => ({ renewSession: () => renewSession() }));
const roles = vi.hoisted(() => ({ refreshAccess: vi.fn(), setCurrentRole: vi.fn() }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ setCurrentRole: roles.setCurrentRole, refreshAccess: roles.refreshAccess }) }));
const loadMyApplication = vi.hoisted(() => vi.fn());
vi.mock("@/lib/partner-application", () => ({ submitPendingPartnerApplication: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/gateway/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayGet: () => loadMyApplication() }));

const renderPage = () => render(<HelmetProvider><MemoryRouter><SignInPage /></MemoryRouter></HelmetProvider>);
const fill = () => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test-password" } });
};

beforeEach(() => { roles.refreshAccess.mockReset(); roles.refreshAccess.mockResolvedValue("super_admin"); roles.setCurrentRole.mockReset(); loadMyApplication.mockReset(); loadMyApplication.mockResolvedValue(null); vi.mocked(signInWithPassword).mockReset(); renewSession.mockReset(); localStorage.clear(); });

describe("Sign In presentation", () => {
  it("shows field errors and focuses the first invalid field without authenticating", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(screen.getByLabelText("Email")).toHaveFocus();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "invalid-email" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("preserves credentials and shows server errors as text", async () => {
    vi.mocked(signInWithPassword).mockRejectedValue(new Error("Incorrect email or password."));
    renderPage(); fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Incorrect email or password."));
    expect(signInWithPassword).toHaveBeenCalledWith("member@example.test", "test-password");
    expect(screen.getByLabelText("Email")).toHaveValue("member@example.test");
    expect(screen.getByLabelText("Password")).toHaveValue("test-password");
  });

  it("keeps submitting disabled and prevents duplicate form submissions", async () => {
    let reject: (reason: Error) => void = () => {};
    vi.mocked(signInWithPassword).mockImplementation(() => new Promise((_, rejectPromise) => { reject = rejectPromise; }));
    renderPage(); fill();
    const form = screen.getByRole("button", { name: "Sign In" }).closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form);
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    expect(signInWithPassword).toHaveBeenCalledTimes(1);
    await act(async () => reject(new Error("Please try again.")));
    expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled();
  });

  it("preserves password visibility and the registration link", () => {
    renderPage();
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/register");
  });

  const Landed = () => <p>Landed on {useLocation().pathname}</p>;
  const signInAt = (url: string) => render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/signin" element={<SignInPage />} />
          <Route path="*" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
  const session = { email: "staff@travelian.com", name: "Staff", createdAt: "", groups: ["super_admin"] };

  const signInWithNotice = (notice: unknown) => render(
    <HelmetProvider><MemoryRouter initialEntries={[{ pathname: "/signin", state: { notice } }]}><Routes><Route path="/signin" element={<SignInPage />} /></Routes></MemoryRouter></HelmetProvider>,
  );

  it.each([
    ["customer", "Your account is verified. Please sign in to continue."],
    ["partner", "Your email is verified. Your Travel Partner application has been sent to Travelian. We will review it and email you."],
    ["already-verified", "This account is already verified. Please sign in."],
  ])("shows the %s banner, prefills only the email, focuses the heading and lets it be dismissed", (kind, text) => {
    signInWithNotice({ kind, email: "member@example.test" });
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByText(text).closest("[aria-live=polite]")).not.toBeNull();
    expect(screen.getByLabelText("Email")).toHaveValue("member@example.test");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(signInWithPassword).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss message" }));
    expect(screen.queryByText(text)).toBeNull();
  });

  it("shows no banner on a normal visit", () => {
    renderPage();
    expect(screen.queryByRole("button", { name: "Dismiss message" })).toBeNull();
    expect(screen.getByLabelText("Email")).toHaveValue("");
  });

  it("returns to the remembered admin page after sign-in", async () => {
    vi.mocked(signInWithPassword).mockResolvedValue(session);
    signInAt("/signin?redirect=%2Fadmin%2Fcustomers&reason=expired");
    expect(screen.getByRole("status")).toHaveTextContent("Your session expired. Sign in again.");
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByText("Landed on /admin/customers")).toBeInTheDocument();
  });

  it.each(["https://evil.example/admin", "//evil.example/admin", "javascript:alert(1)", "/signup"])("ignores the redirect %s and goes to the dashboard", async redirect => {
    vi.mocked(signInWithPassword).mockResolvedValue(session);
    signInAt(`/signin?redirect=${encodeURIComponent(redirect)}`);
    expect(screen.queryByRole("status")).toBeNull();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
  });

  describe("already signed in", () => {
    const KEY = "travelian.session.v1";
    const store = (extra: Record<string, unknown>) => localStorage.setItem(KEY, JSON.stringify({ email: "staff@travelian.com", name: "Staff", createdAt: "", accessToken: "a", ...extra }));

    it("a valid session never shows the form and goes to /admin", () => {
      store({ expiresAt: Date.now() + 60_000 });
      signInAt("/signin");
      expect(screen.getByText("Landed on /admin")).toBeInTheDocument();
      expect(screen.queryByLabelText("Email")).toBeNull();
    });

    it("a valid session goes to a safe remembered page; an unsafe one is ignored", () => {
      store({ expiresAt: Date.now() + 60_000 });
      const { unmount } = signInAt("/signin?redirect=%2Fadmin%2Fcustomers");
      expect(screen.getByText("Landed on /admin/customers")).toBeInTheDocument();
      unmount();
      signInAt(`/signin?redirect=${encodeURIComponent("//evil.example/admin")}`);
      expect(screen.getByText("Landed on /admin")).toBeInTheDocument();
    });

    it("expired with a refresh token that works: refresh once, then the admin, no form", async () => {
      store({ expiresAt: Date.now() - 1000, refreshToken: "r" });
      renewSession.mockImplementation(async () => {
        store({ expiresAt: Date.now() + 60_000, refreshToken: "r" });
        return true;
      });
      signInAt("/signin");
      expect(screen.queryByLabelText("Email")).toBeNull();
      expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
      expect(renewSession).toHaveBeenCalledTimes(1);
    });

    it("expired with a refresh that fails: session cleared, form shown, no message unless sent from an expired admin page", async () => {
      store({ expiresAt: Date.now() - 1000, refreshToken: "r" });
      renewSession.mockResolvedValue(false);
      const { unmount } = signInAt("/signin");
      expect(await screen.findByLabelText("Email")).toBeInTheDocument();
      expect(localStorage.getItem(KEY)).toBeNull();
      expect(screen.queryByRole("status")).toBeNull();
      unmount();
      store({ expiresAt: Date.now() - 1000, refreshToken: "r" });
      signInAt("/signin?redirect=%2Fadmin%2Fcustomers&reason=expired");
      expect(await screen.findByLabelText("Email")).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Your session expired. Sign in again.");
    });

    it("no session: the form, as before", () => {
      signInAt("/signin");
      expect(screen.getByLabelText("Email")).toBeInTheDocument();
      expect(renewSession).not.toHaveBeenCalled();
    });
  });
});



describe("an invited person's first sign-in", () => {
  it("asks for their own password, checks it, then finishes signing in", async () => {
    vi.mocked(signInWithPassword).mockRejectedValueOnce(Object.assign(new Error("Choose your own password to finish signing in."), { code: "NEW_PASSWORD_REQUIRED" }));
    vi.mocked(completeNewPassword).mockRejectedValueOnce(new Error("Choose a stronger password: at least 8 characters, with upper- and lowercase letters, a number and a symbol."));
    vi.mocked(completeNewPassword).mockResolvedValueOnce({ email: "invited@travelian.pk", name: "Invited", createdAt: "", groups: [] });
    renderPage();
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "invited@travelian.pk" } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: "Temp-Password-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByText("Welcome to Travelian. Choose your own password to finish signing in.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Set password and sign in" }));
    expect(await screen.findByText("Choose a password of at least 8 characters.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "weakpassword" } });
    fireEvent.change(screen.getByLabelText("New password again"), { target: { value: "weakpassword" } });
    fireEvent.click(screen.getByRole("button", { name: "Set password and sign in" }));
    expect(await screen.findByText(/Choose a stronger password/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "Strong-Pass-1" } });
    fireEvent.change(screen.getByLabelText("New password again"), { target: { value: "Strong-Pass-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Set password and sign in" }));
    await waitFor(() => expect(completeNewPassword).toHaveBeenLastCalledWith("Strong-Pass-1"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Set password and sign in" })).not.toBeInTheDocument());
  });
});

describe("Travel Partner who is not approved yet", () => {
  const customer = { email: "member@example.test", name: "Member", createdAt: "", groups: [] as string[] };
  const signInAs = (session: typeof customer) => {
    vi.mocked(signInWithPassword).mockResolvedValue(session);
    render(<HelmetProvider><MemoryRouter initialEntries={["/signin"]}><Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/admin" element={<p>Landed on /admin</p>} />
    </Routes></MemoryRouter></HelmetProvider>);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
  };

  it.each([
    ["pending_review", /under review/],
    ["more_information_required", /needs more information/],
    ["rejected", /was not approved/],
  ])("%s: no sign-in, the reason is shown", async (status, message) => {
    loadMyApplication.mockResolvedValue({ application_status: status });
    signInAs(customer);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(message));
    expect(screen.queryByText("Landed on /admin")).toBeNull();
    expect(localStorage.getItem("travelian.session.v1")).toBeNull();
  });

  it("after choosing a first password, the reason is shown on the sign-in view", async () => {
    loadMyApplication.mockResolvedValue({ application_status: "pending_review" });
    vi.mocked(signInWithPassword).mockRejectedValueOnce(Object.assign(new Error("Choose your own password to finish signing in."), { code: "NEW_PASSWORD_REQUIRED" }));
    vi.mocked(completeNewPassword).mockResolvedValue(customer);
    render(<HelmetProvider><MemoryRouter initialEntries={["/signin"]}><Routes><Route path="/signin" element={<SignInPage />} /><Route path="/admin" element={<p>Landed on /admin</p>} /></Routes></MemoryRouter></HelmetProvider>);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByText(/Choose your own password to finish signing in\./)).toBeInTheDocument();
    const passwords = screen.getAllByLabelText(/password/i);
    fireEvent.change(passwords[0], { target: { value: "Str0ng!password" } });
    fireEvent.change(passwords[1], { target: { value: "Str0ng!password" } });
    fireEvent.submit(passwords[0].closest("form")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/under review/));
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByText("Landed on /admin")).toBeNull();
  });

  it("an approved Agency Owner signs in", async () => {
    loadMyApplication.mockResolvedValue({ application_status: "approved" });
    signInAs(customer);
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
  });

  it("a customer who never applied signs in", async () => {
    signInAs(customer);
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
  });

  it("when the status can't be read, sign-in carries on", async () => {
    loadMyApplication.mockRejectedValue(new Error("down"));
    signInAs(customer);
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
  });
});

describe("where sign-in lands, by the gateway's role", () => {
  const session = { email: "member@example.test", name: "Member", createdAt: "", groups: [] as string[] };
  const signInTo = () => {
    vi.mocked(signInWithPassword).mockResolvedValue(session);
    render(<HelmetProvider><MemoryRouter initialEntries={["/signin"]}><Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/admin" element={<p>Landed on /admin</p>} />
      <Route path="/admin/customer" element={<p>Landed on /admin/customer</p>} />
    </Routes></MemoryRouter></HelmetProvider>);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
  };

  it("an approved Agency Owner goes straight to /admin, never through the customer area", async () => {
    roles.refreshAccess.mockResolvedValue("agency_owner");
    signInTo();
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
    expect(screen.queryByText("Landed on /admin/customer")).toBeNull();
    expect(roles.setCurrentRole).not.toHaveBeenCalled();   // the gateway's role stands; the token's groups don't override it
  });

  it("a customer goes straight to /admin/customer", async () => {
    roles.refreshAccess.mockResolvedValue("customer");
    signInTo();
    expect(await screen.findByText("Landed on /admin/customer")).toBeInTheDocument();
  });

  it("the role is asked for before the page changes", async () => {
    let answer: (role: string) => void = () => undefined;
    roles.refreshAccess.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    signInTo();
    await waitFor(() => expect(roles.refreshAccess).toHaveBeenCalled());
    expect(screen.queryByText(/Landed on/)).toBeNull();     // still on the sign-in page while the role is pending
    answer("agency_staff");
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
  });

  it("a gateway that never answers does not keep sign-in waiting: after the wait the token's role stands in", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      roles.refreshAccess.mockImplementation(() => new Promise(() => undefined));
      loadMyApplication.mockImplementation(() => new Promise(() => undefined));
      signInTo();
      await waitFor(() => expect(roles.refreshAccess).not.toHaveBeenCalled());   // still waiting on the partner check first
      expect(screen.queryByText(/Landed on/)).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(8_500); });
      expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
      expect(roles.setCurrentRole).toHaveBeenCalledWith("customer");
    } finally {
      vi.useRealTimers();
    }
  });

  it("when the gateway can't be read, the token's role stands in and the person still gets in", async () => {
    roles.refreshAccess.mockResolvedValue(null);
    signInTo();
    expect(await screen.findByText("Landed on /admin")).toBeInTheDocument();
    expect(roles.setCurrentRole).toHaveBeenCalledWith("customer");
  });
});

describe("Sign In with an authenticator app (travelian#383)", () => {
  const asked = () => vi.mocked(signInWithPassword).mockRejectedValue(Object.assign(new Error("Enter the code from your authenticator app."), { code: "TOTP_REQUIRED" }));
  const enter = async (code: string) => {
    fireEvent.change(await screen.findByLabelText("6-digit code"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and sign in" }));
  };

  it("asks for the code after the password, explains a wrong one, then signs in", async () => {
    asked();
    vi.mocked(completeTotpSignIn).mockReset()
      .mockRejectedValueOnce(Object.assign(new Error("Code mismatch"), { code: "CodeMismatchException" }))
      .mockResolvedValueOnce({ email: "member@example.test", name: "M", createdAt: "", groups: ["super_admin"] });
    renderPage(); fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await enter("000000");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That code isn't right."));
    await enter("123456");
    await waitFor(() => expect(roles.refreshAccess).toHaveBeenCalled());
    expect(completeTotpSignIn).toHaveBeenLastCalledWith("123456");
  });

  it("goes back to the password step when the code step has timed out", async () => {
    asked();
    vi.mocked(completeTotpSignIn).mockReset().mockRejectedValue(Object.assign(new Error("Invalid session for the user."), { code: "NotAuthorizedException" }));
    renderPage(); fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await enter("123456");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("This step timed out."));
    expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled();
  });
});
