import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const application = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agency-application", () => ({ loadMyApplication: () => application(), submitApplication: vi.fn() }));
vi.mock("@/lib/auth-session", () => ({ getSession: () => ({ email: "agency@example.test" }) }));
vi.mock("@/lib/role-mapping", () => ({ registeredAsPartner: () => true }));
const refreshAccess = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ refreshAccess }) }));

import TravelPartnerApplication from "./TravelPartnerApplication";

const show = () => render(<MemoryRouter initialEntries={["/admin/customer"]}><Routes>
  <Route path="/admin/customer" element={<TravelPartnerApplication />} />
  <Route path="/admin" element={<p>Agency workspace</p>} />
</Routes></MemoryRouter>);
const result = (application_status: string) => ({ agency_id: "a1", agency_name: "BJP", application_status, agency_status: "active", submitted_at: "2026-12-18T10:00:00Z", revision: 1 });

beforeEach(() => { vi.useRealTimers(); application.mockReset(); refreshAccess.mockReset(); });
afterEach(() => vi.useRealTimers());

describe("Travel Partner application card", () => {
  it("approved while signed in: takes the new role and opens the agency workspace", async () => {
    application.mockResolvedValue(result("approved"));
    refreshAccess.mockResolvedValue("agency_owner");
    show();
    expect(await screen.findByText("Agency workspace")).toBeInTheDocument();
    expect(refreshAccess).toHaveBeenCalledTimes(1);
  });

  it("approved but the role is still customer: stays, asks once, never loops", async () => {
    application.mockResolvedValue(result("approved"));
    refreshAccess.mockResolvedValue("customer");
    show();
    expect(await screen.findByText(/Approved\. Opening your agency workspace/)).toBeInTheDocument();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    expect(refreshAccess).toHaveBeenCalledTimes(1);
  });

  it("under review: looks again after a minute and notices the approval", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    application.mockResolvedValueOnce(result("pending_review")).mockResolvedValue(result("approved"));
    refreshAccess.mockResolvedValue("agency_owner");
    show();
    expect(await screen.findByText(/Under review/)).toBeInTheDocument();
    expect(refreshAccess).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    await waitFor(() => expect(screen.getByText("Agency workspace")).toBeInTheDocument());
  });
});
