import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RegisterPage from "./RegisterPage";
import { confirmSignUp, signUpWithPassword } from "@/lib/cognito-auth";
import { rememberAccountRole } from "@/lib/role-mapping";
import { rememberPartnerApplication, sendVerifiedPartnerApplication } from "@/lib/partner-application";

vi.mock("@/lib/cognito-auth", () => ({ signUpWithPassword: vi.fn(), confirmSignUp: vi.fn() }));
vi.mock("@/lib/role-mapping", () => ({ rememberAccountRole: vi.fn() }));
vi.mock("@/lib/partner-application", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/partner-application")>()), rememberPartnerApplication: vi.fn(), sendVerifiedPartnerApplication: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); vi.mocked(signUpWithPassword).mockReset(); vi.mocked(sendVerifiedPartnerApplication).mockReset().mockResolvedValue(true); });
const renderPage = () => render(<HelmetProvider><MemoryRouter><RegisterPage /></MemoryRouter></HelmetProvider>);
const fill = () => {
  for (const [label, value] of [["Full Name", "Test Member"], ["Email", "member@example.test"], ["Mobile Number", "+92 300 0000000"], ["Password", "test-password"], ["Confirm Password", "test-password"]]) {
    fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
  }
  fireEvent.click(screen.getByRole("checkbox"));
};
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

describe("registration presentation", () => {
  it("shows inline errors and focuses the first invalid field", () => {
    renderPage(); submit();
    expect(screen.getByLabelText("Full Name")).toHaveFocus();
    expect(screen.getByLabelText("Mobile Number")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-invalid", "true");
    expect(signUpWithPassword).not.toHaveBeenCalled();
  });

  it("preserves entered values for invalid email and mismatched passwords", () => {
    renderPage(); fill();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "invalid-email" } });
    fireEvent.change(screen.getByLabelText("Confirm Password"), { target: { value: "different" } });
    submit();
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveValue("test-password");
    expect(signUpWithPassword).not.toHaveBeenCalled();
  });

  it.each([["Customer", "customer"], ["Travel Partner", "agency_owner"]])("preserves %s role mapping and registration payload", async (label, role) => {
    vi.mocked(signUpWithPassword).mockResolvedValue({ UserSub: "test", UserConfirmed: true });
    renderPage(); fill();
    fireEvent.click(screen.getByRole("radio", { name: label }));
    if (label === "Travel Partner") fireEvent.change(screen.getByLabelText("Agency Name"), { target: { value: "Test Agency" } });
    expect(screen.getAllByRole("radio", { checked: true })).toHaveLength(1);
    if (label === "Travel Partner") expect(screen.getByText(/Travel Partner accounts are reviewed/)).toBeInTheDocument();
    else expect(screen.queryByText(/Travel Partner accounts are reviewed/)).not.toBeInTheDocument();
    submit();
    await waitFor(() => expect(rememberAccountRole).toHaveBeenCalledWith("member@example.test", role));
    if (label === "Travel Partner") expect(signUpWithPassword).toHaveBeenCalledWith("member@example.test", "test-password", "Test Member", { agencyName: "Test Agency", contactPhone: "+92 300 0000000" });
    else expect(signUpWithPassword).toHaveBeenCalledWith("member@example.test", "test-password", "Test Member");
  });

  it("asks for the agency name only for a Travel Partner, and keeps the application for the first sign-in", async () => {
    vi.mocked(signUpWithPassword).mockResolvedValue({ UserSub: "test", UserConfirmed: true });
    renderPage(); fill();
    expect(screen.queryByLabelText("Agency Name")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Travel Partner" }));
    submit();
    expect(screen.getByText("Enter your agency name.")).toBeInTheDocument();
    expect(signUpWithPassword).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Agency Name"), { target: { value: "  Test Agency " } });
    submit();
    await waitFor(() => expect(signUpWithPassword).toHaveBeenCalledWith("member@example.test", "test-password", "Test Member", { agencyName: "Test Agency", contactPhone: "+92 300 0000000" }));
    await waitFor(() => expect(rememberPartnerApplication).toHaveBeenCalledWith("member@example.test", { agencyName: "Test Agency", contactName: "Test Member", contactPhone: "+92 300 0000000" }));
  });

  it("asks a Travel Partner for the mobile number with its country code", async () => {
    renderPage(); fill();
    fireEvent.change(screen.getByLabelText("Mobile Number"), { target: { value: "300 0000000" } });
    fireEvent.click(screen.getByRole("radio", { name: "Travel Partner" }));
    fireEvent.change(screen.getByLabelText("Agency Name"), { target: { value: "Test Agency" } });
    submit();
    expect(screen.getByText(/with the country code/)).toBeInTheDocument();
    expect(signUpWithPassword).not.toHaveBeenCalled();
  });

  it("does not keep an agency application for a Customer", async () => {
    vi.mocked(signUpWithPassword).mockResolvedValue({ UserSub: "test", UserConfirmed: true });
    renderPage(); fill(); submit();
    await waitFor(() => expect(rememberAccountRole).toHaveBeenCalled());
    expect(rememberPartnerApplication).not.toHaveBeenCalled();
  });

  it("preserves email verification transition and confirmation call", async () => {
    vi.mocked(signUpWithPassword).mockResolvedValue({ UserSub: "test", UserConfirmed: false });
    vi.mocked(confirmSignUp).mockResolvedValue({});
    renderPage(); fill(); submit();
    const code = await screen.findByLabelText("Verification code");
    fireEvent.change(code, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify Account" }));
    await waitFor(() => expect(confirmSignUp).toHaveBeenCalledWith("member@example.test", "123456"));
    expect(await screen.findByRole("button", { name: "Sign in now" })).toBeInTheDocument();
  });

  const SignInProbe = () => { const location = useLocation(); return <p>At {location.pathname}{location.search} {JSON.stringify(location.state)}</p>; };
  const renderRoutes = () => render(<HelmetProvider><MemoryRouter initialEntries={["/before", "/register"]}><Routes><Route path="/register" element={<RegisterPage />} /><Route path="*" element={<SignInProbe />} /></Routes></MemoryRouter></HelmetProvider>);
  const verify = async (label: "Customer" | "Travel Partner", code = "123456") => {
    vi.mocked(signUpWithPassword).mockResolvedValue({ UserSub: "test", UserConfirmed: false });
    renderRoutes(); fill();
    if (label === "Travel Partner") { fireEvent.click(screen.getByRole("radio", { name: label })); fireEvent.change(screen.getByLabelText("Agency Name"), { target: { value: "Test Agency" } }); }
    submit();
    fireEvent.change(await screen.findByLabelText("Verification code"), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "Verify Account" }));
  };

  it.each([["Customer", "customer"], ["Travel Partner", "partner"]] as const)("after verifying a %s, announces success and goes to /signin by itself, with no email or token in the URL", async (label, kind) => {
    vi.mocked(confirmSignUp).mockResolvedValue({});
    await verify(label);
    const status = await screen.findByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: "Sign in now" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Verification code")).not.toBeInTheDocument();
    const landed = await screen.findByText(/^At \/signin/, undefined, { timeout: 4000 });
    expect(landed.textContent).toBe(`At /signin ${JSON.stringify({ notice: { kind, email: "member@example.test" } })}`);
    expect(landed.textContent).not.toContain("test-password");
    expect(landed.textContent).not.toContain("?");
  });

  it("sends the Travel Partner application as soon as the code is accepted, and only says sent when it was", async () => {
    vi.mocked(confirmSignUp).mockResolvedValue({});
    await verify("Travel Partner");
    expect(await screen.findByText(/application has been sent to Travelian/)).toBeInTheDocument();
    expect(sendVerifiedPartnerApplication).toHaveBeenCalledWith("member@example.test", "test-password", { agencyName: "Test Agency", contactName: "Test Member", contactPhone: "+92 300 0000000" });
  });

  it("says so when the application could not be sent, stays on the page and sends it again on request", async () => {
    vi.mocked(confirmSignUp).mockResolvedValue({});
    vi.mocked(sendVerifiedPartnerApplication).mockResolvedValueOnce(false);
    await verify("Travel Partner");
    expect(await screen.findByText(/couldn't send your Travel Partner application/)).toBeInTheDocument();
    expect(screen.queryByText(/has been sent/)).not.toBeInTheDocument();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 2300)); });
    expect(screen.queryByText(/^At \/signin/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send application again" }));
    expect(await screen.findByText(/application has been sent to Travelian/)).toBeInTheDocument();
    expect(sendVerifiedPartnerApplication).toHaveBeenCalledTimes(2);
  });

  it("sends no application for a Customer", async () => {
    vi.mocked(confirmSignUp).mockResolvedValue({});
    await verify("Customer");
    await screen.findByRole("status");
    expect(sendVerifiedPartnerApplication).not.toHaveBeenCalled();
  });

  it("goes to /signin at once from Sign in now, replacing the page so Back does not return to it", async () => {
    vi.mocked(confirmSignUp).mockResolvedValue({});
    await verify("Customer");
    fireEvent.click(await screen.findByRole("button", { name: "Sign in now" }));
    expect(await screen.findByText(/^At \/signin/)).toBeInTheDocument();
    expect(window.history.length).toBeGreaterThan(0);
  });

  it("sends an account that is already verified to /signin with the already-verified notice", async () => {
    vi.mocked(confirmSignUp).mockRejectedValue(new Error("User cannot be confirmed. Current status is CONFIRMED"));
    await verify("Customer");
    const landed = await screen.findByText(/^At \/signin/);
    expect(landed.textContent).toContain("already-verified");
  });

  it("keeps the verification form and the error for a wrong code", async () => {
    vi.mocked(confirmSignUp).mockRejectedValue(new Error("Invalid verification code provided, please try again."));
    await verify("Customer", "000000");
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid verification code");
    expect(screen.getByLabelText("Verification code")).toBeInTheDocument();
  });

  it("prevents duplicates and displays backend failure without clearing values", async () => {
    let reject: (error: Error) => void = () => {};
    vi.mocked(signUpWithPassword).mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
    renderPage(); fill();
    const form = screen.getByRole("button", { name: "Create Account" }).closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form);
    expect(signUpWithPassword).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Creating account…" })).toBeDisabled();
    await act(async () => reject(new Error("An account with this email already exists.")));
    expect(screen.getByRole("alert")).toHaveTextContent("An account with this email already exists.");
    expect(screen.getByLabelText("Password")).toHaveValue("test-password");
  });
});
