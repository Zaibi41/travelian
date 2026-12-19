import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const role = vi.hoisted(() => ({ current: "agency_owner" }));
vi.mock("@/contexts/RoleContext", () => ({ useRole: () => ({ currentRole: role.current }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), del: vi.fn(), read: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({
  ...(await importOriginal<object>()), gatewayGetFile: api.get, gatewayPutFile: api.put, gatewayDelete: api.del, gatewayGet: api.read, gatewayPatch: api.patch,
}));

import AgencyProfilePage from "./AgencyProfilePage";
import { GatewayError } from "@/lib/gateway/client";

globalThis.URL.createObjectURL = vi.fn(() => "blob:logo");
globalThis.URL.revokeObjectURL = vi.fn();

const agency = { agency_id: "a1", agency_name: "Test Agency", revision: 3, contact_email: "a@example.pk", contact_phone: "+923001234567", website: null };
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AgencyProfilePage /></QueryClientProvider>);
const noLogo = () => api.get.mockRejectedValue(new GatewayError("not_found", "No logo has been set.", 404));

describe("Agency Profile logo", () => {
  beforeEach(() => { vi.clearAllMocks(); role.current = "agency_owner"; api.read.mockResolvedValue(agency); });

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

describe("Agency Profile contact details", () => {
  beforeEach(() => { vi.clearAllMocks(); role.current = "agency_owner"; api.read.mockResolvedValue(agency); noLogo(); });
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

  it("sends only what the owner changed, with an empty string to clear", async () => {
    api.patch.mockResolvedValue({ ...agency, revision: 4, contact_email: null, website: "https://sky.example.pk" });
    renderPage();
    await screen.findByLabelText("Website");
    type("Email", "");
    type("Website", " https://sky.example.pk ");
    save();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/v1/agencies/me", { expected_revision: 3, contact_email: "", website: "https://sky.example.pk" }));
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveValue(""));
  });

  it("writes a local mobile number with the country code and stops a bad one", async () => {
    api.patch.mockResolvedValue(agency);
    renderPage();
    await screen.findByLabelText("Phone");
    type("Phone", "12");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("with country code");
    expect(api.patch).not.toHaveBeenCalled();
    type("Phone", "0311 111-1111");
    save();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/v1/agencies/me", { expected_revision: 3, contact_phone: "+923111111111" }));
  });

  it("shows the gateway's validation message under its field", async () => {
    const message = "Website must start with http:// or https:// and contain no spaces.";
    api.patch.mockRejectedValue(new GatewayError("unavailable", "Some details need correcting.", 422, undefined, [{ path: ["website"], message }]));
    renderPage();
    await screen.findByLabelText("Website");
    type("Website", "www.example.pk");
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Website")).toHaveAttribute("aria-invalid", "true");
  });

  it("is read-only for agency staff", async () => {
    role.current = "agency_staff";
    renderPage();
    expect(await screen.findByText("a@example.pk")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });
});
