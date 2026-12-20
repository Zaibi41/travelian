import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AgenciesPage from "./AgenciesPage";
import { WelcomeEmail } from "@/components/admin/agencies/WelcomeEmail";
import { gatewayGet, gatewayPost } from "@/lib/gateway/client";
import type { Agency } from "@/lib/admin-agencies";

vi.mock("@/lib/gateway/client", () => ({ gatewayGet: vi.fn(), gatewayPost: vi.fn(), gatewayPatch: vi.fn(), gatewayPut: vi.fn() }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: "super_admin", modules: {} }) }));

const agency = { agency_id: "a-1", agency_name: "Sky Travel", agency_status: "active", application_status: "pending_review", revision: 1, submitted_at: "2026-12-20T00:00:00Z" } as Agency;
const access = { providers: [
  { code: "southair", name: "Southair", product: "flights", status: "live", allowed: false },
  { code: "kyte", name: "Kyte", product: "flights", status: "testing", allowed: false },
] };
const wrap = (node: React.ReactNode, path = "/admin/agencies?tab=requests") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}>{node}</MemoryRouter></QueryClientProvider>);

beforeEach(() => { vi.mocked(gatewayGet).mockReset(); vi.mocked(gatewayPost).mockReset().mockResolvedValue({} as never); });

describe("approving an agency (issue 413)", () => {
  it("asks for the agency's providers, Live ones only, and sends them with the approval", async () => {
    vi.mocked(gatewayGet).mockImplementation((async (path: string) => path.endsWith("/access") ? access : [agency]) as never);
    wrap(<AgenciesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve Sky Travel" }));
    const southair = await screen.findByRole("checkbox", { name: "Southair" });
    expect(screen.queryByRole("checkbox", { name: "Kyte" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Checked" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Pick at least one provider the agency may book.")).toBeInTheDocument();
    expect(gatewayPost).not.toHaveBeenCalled();
    fireEvent.click(southair);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(gatewayPost).toHaveBeenCalledWith("/v1/admin/agencies/{agency_id}/approve",
      { expected_revision: 1, reason: "Checked", provider_codes: ["southair"] }, expect.anything()));
  });

  it("shows when the welcome email went out and resends it", async () => {
    vi.mocked(gatewayGet).mockResolvedValue({ sent_at: "2026-12-20T05:00:00Z", sent_to: "owner@example.com", last_error: null } as never);
    vi.mocked(gatewayPost).mockResolvedValue({ sent_at: "2026-12-20T06:00:00Z", sent_to: "owner@example.com", last_error: null } as never);
    wrap(<WelcomeEmail agency={{ ...agency, application_status: "approved" }} canEdit />);
    expect(await screen.findByText(/Welcome email sent .* to owner@example.com/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resend welcome email" }));
    await waitFor(() => expect(gatewayPost).toHaveBeenCalledTimes(1));
  });
});
