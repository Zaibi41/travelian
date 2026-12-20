import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgencyForm } from "@/components/admin/agencies/AgencyForm";
import { OwnerActions, OwnerSignInPanel } from "@/components/admin/agencies/OwnerSignIn";
import { gatewayGet, gatewayPost } from "@/lib/gateway/client";
import type { Agency, AgencyOwnerLogin } from "@/lib/admin-agencies";

// Issue 426: the owner sign-in staff create. Made-up values only.
vi.mock("@/lib/gateway/client", () => ({ gatewayGet: vi.fn(), gatewayPost: vi.fn(), gatewayPatch: vi.fn(), gatewayPut: vi.fn() }));
const role = vi.hoisted(() => ({ current: "admin" }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current, modules: {} }) }));

const agency = { agency_id: "a-1", agency_name: "Sky Travel", agency_status: "active", application_status: "approved", contact_name: "Ali", contact_email: "ali@example.com" } as Agency;
const issued = { user_id: "u-1", username: "ali@example.com", temporary_password: "Trv-Example12345", expires_at: "2026-12-28T09:00:00Z",
  sign_in_url: "https://b2b.example.test/signin", email_sent: true, email_error: null };
const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
const fillAgency = () => {
  for (const [label, value] of [["Agency name", "Sky Travel"], ["Contact person", "Ali"], ["Contact email", "ali@example.com"], ["Contact phone", "0300 1234567"]]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Add agency" }));
};

beforeEach(() => { role.current = "admin"; vi.mocked(gatewayGet).mockReset(); vi.mocked(gatewayPost).mockReset(); });

describe("agency owner sign-in", () => {
  it("Add agency creates the sign-in and shows the temporary password, then Done closes", async () => {
    vi.mocked(gatewayPost).mockImplementation((async (path: string) => path === "/v1/admin/agencies" ? agency : issued) as never);
    const onClose = vi.fn();
    wrap(<AgencyForm onClose={onClose} />);
    fillAgency();
    expect(await screen.findByText("Trv-Example12345")).toBeInTheDocument();
    expect(screen.getByText("https://b2b.example.test/signin")).toBeInTheDocument();
    expect(gatewayPost).toHaveBeenLastCalledWith("/v1/admin/agencies/{agency_id}/owner-logins", { include_password_in_email: false }, expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("says the agency has no sign-in when creating it fails", async () => {
    vi.mocked(gatewayPost).mockImplementation((async (path: string) => {
      if (path === "/v1/admin/agencies") return agency;
      throw new Error("ali@example.com already has a Travelian account.");
    }) as never);
    wrap(<AgencyForm onClose={vi.fn()} />);
    fillAgency();
    expect(await screen.findByRole("alert")).toHaveTextContent("already has a Travelian account");
    expect(screen.getByText("The agency is added, but it has no sign-in yet.")).toBeInTheDocument();
  });

  it("offers no sign-in to someone who may not make one", async () => {
    role.current = "staff";
    vi.mocked(gatewayPost).mockResolvedValue(agency as never);
    const onClose = vi.fn();
    wrap(<AgencyForm onClose={onClose} />);
    expect(screen.queryByLabelText("Create sign-in for the contact person")).toBeNull();
    fillAgency();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(gatewayPost).toHaveBeenCalledTimes(1);
  });

  it("an agency without a sign-in can be given one from its page", async () => {
    vi.mocked(gatewayGet).mockResolvedValue([] as never);
    vi.mocked(gatewayPost).mockResolvedValue(issued as never);
    wrap(<OwnerSignInPanel agency={agency} canManage />);
    fireEvent.click(await screen.findByRole("button", { name: "Create sign-in" }));
    fireEvent.click(screen.getByLabelText("Include the temporary password in the email"));
    fireEvent.click(screen.getByRole("button", { name: "Create sign-in" }));
    expect(await screen.findByText("Trv-Example12345")).toBeInTheDocument();
    expect(gatewayPost).toHaveBeenCalledWith("/v1/admin/agencies/{agency_id}/owner-logins", { include_password_in_email: true }, expect.anything());
  });

  it("Reset password confirms first and shows the new one once", async () => {
    vi.mocked(gatewayPost).mockResolvedValue(issued as never);
    wrap(<OwnerActions agency={agency} owner={{ user_id: "u-1", email: "ali@example.com", display_name: "Ali", active: true } as AgencyOwnerLogin} />);
    fireEvent.click(screen.getByRole("button", { name: "Reset password for Ali" }));
    expect(gatewayPost).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("Trv-Example12345")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Trv-Example12345")).toBeNull();
  });
});
