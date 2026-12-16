import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const role = vi.hoisted(() => ({ current: "agency_owner" }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: api.get, gatewayPost: api.post, gatewayPatch: api.patch }));

import AgencyStaffPage from "./AgencyStaffPage";
import { GatewayError } from "@/lib/gateway/client";

const rows = [
  { user_id: "o1", display_name: "Owner One", email: "o@x.pk", role: "agency_owner", active: true, added_at: "2026-12-01T10:00:00Z" },
  { user_id: "s1", display_name: "Staff One", email: "s@x.pk", role: "agency_staff", active: true, added_at: "2026-12-02T10:00:00Z" },
];
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AgencyStaffPage /></QueryClientProvider>);

describe("Agency staff page", () => {
  beforeEach(() => { vi.clearAllMocks(); role.current = "agency_owner"; api.get.mockResolvedValue(rows); });

  it("lists the people; owners have no actions", async () => {
    renderPage();
    expect(await screen.findByText("Staff One")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Switch off" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Reset password" })).toHaveLength(1);
  });

  it("adds staff with only a name and an email", async () => {
    api.post.mockResolvedValue(rows);
    renderPage();
    await screen.findByText("Staff One");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "New Person" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@x.pk" } });
    fireEvent.click(screen.getByRole("button", { name: "Add staff" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/v1/agency/staff", { name: "New Person", email: "new@x.pk" }));
  });

  it("switches a staff member off and shows the gateway's reason when it refuses", async () => {
    api.patch.mockRejectedValue(new GatewayError("unavailable", "Staff member not found.", 404));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/v1/agency/staff/{user_id}/status", { active: false }, { pathParams: { user_id: "s1" } }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Staff member not found.");
  });

  it("is for the owner only", () => {
    role.current = "agency_staff";
    renderPage();
    expect(screen.getByText("Only the agency owner can manage staff.")).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });
});
