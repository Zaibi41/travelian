import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const role = vi.hoisted(() => ({ current: "agency_owner" }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({
  ...(await importOriginal<object>()), gatewayGetFile: api.get, gatewayPutFile: api.put, gatewayDelete: api.del,
}));

import AgencyProfilePage from "./AgencyProfilePage";
import { GatewayError } from "@/lib/gateway/client";

globalThis.URL.createObjectURL = vi.fn(() => "blob:logo");
globalThis.URL.revokeObjectURL = vi.fn();

const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AgencyProfilePage /></QueryClientProvider>);
const noLogo = () => api.get.mockRejectedValue(new GatewayError("not_found", "No logo has been set.", 404));

describe("Agency Profile logo", () => {
  beforeEach(() => { vi.clearAllMocks(); role.current = "agency_owner"; });

  it("shows Travelian's logo fallback text and lets the owner upload", async () => {
    noLogo();
    renderPage();
    expect(await screen.findByText(/No logo yet/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Agency Profile" })).toBeInTheDocument();
    api.put.mockResolvedValue(undefined);
    fireEvent.change(screen.getByLabelText("Choose a logo file"), { target: { files: [new File([new Uint8Array(10)], "logo.png", { type: "image/png" })] } });
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/v1/agency/logo", expect.any(File)));
  });

  it("refuses a file that is not PNG or JPEG, or too large, before sending", async () => {
    noLogo();
    renderPage();
    await screen.findByText(/No logo yet/);
    fireEvent.change(screen.getByLabelText("Choose a logo file"), { target: { files: [new File(["x"], "logo.svg", { type: "image/svg+xml" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a PNG or JPEG image.");
    fireEvent.change(screen.getByLabelText("Choose a logo file"), { target: { files: [new File([new Uint8Array(600 * 1024)], "big.png", { type: "image/png" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("larger than 512 KB");
    expect(api.put).not.toHaveBeenCalled();
  });

  it("shows the current logo with Replace and Remove for the owner", async () => {
    api.get.mockResolvedValue(new Blob(["x"], { type: "image/png" }));
    api.del.mockResolvedValue(undefined);
    renderPage();
    expect(await screen.findByRole("img", { name: "Your agency logo" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove logo" }));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith("/v1/agency/logo"));
  });

  it("is read-only for agency staff", async () => {
    role.current = "agency_staff";
    api.get.mockResolvedValue(new Blob(["x"], { type: "image/png" }));
    renderPage();
    expect(await screen.findByRole("img", { name: "Your agency logo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /logo/i })).not.toBeInTheDocument();
    expect(screen.getByText("Only the agency owner can change the logo.")).toBeInTheDocument();
  });
});
