import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: api.get, gatewayPut: api.put }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TestFlightSwitches } from "./TestFlightSwitches";

const renderCard = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TestFlightSwitches /></QueryClientProvider>);

describe("Testing switches", () => {
  let switches: unknown;
  beforeEach(() => {
    vi.clearAllMocks();
    // One mock for both reads: the test fare switch has its own address.
    api.get.mockImplementation((path: string) => path.endsWith("group-test-fares") ? Promise.resolve({ show: false }) : Promise.resolve(switches));
  });

  it("shows the gateway's three switches with the website off", async () => {
    switches = { admin_panel: true, agencies: true, website: false, price_minor: 2000 };
    renderCard();
    expect(await screen.findByRole("switch", { name: "Test flight on Admin panel" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Test flight on Agency accounts" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Test flight on Public website" })).not.toBeChecked();
    expect(api.get).toHaveBeenCalledWith("/v1/admin/suppliers/test-flight", undefined, expect.anything());
  });

  it("turns one switch off by itself", async () => {
    switches = { admin_panel: true, agencies: true, website: false, price_minor: 2000 };
    api.put.mockResolvedValue({ admin_panel: true, agencies: false, website: false, price_minor: 2000 });
    renderCard();
    fireEvent.click(await screen.findByRole("switch", { name: "Test flight on Agency accounts" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/v1/admin/suppliers/test-flight", { agencies: false }, expect.anything()));
  });

  it("asks before the public website is turned on, because real customers could book it", async () => {
    switches = { admin_panel: true, agencies: true, website: false, price_minor: 2000 };
    api.put.mockResolvedValue({ admin_panel: true, agencies: true, website: true, price_minor: 2000 });
    renderCard();
    fireEvent.click(await screen.findByRole("switch", { name: "Test flight on Public website" }));
    expect(await screen.findByText(/Real customers will see a Rs 20 test flight/)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/v1/admin/suppliers/test-flight", { website: true }, expect.anything()));
  });

  it("says when the switches can't be loaded", async () => {
    api.get.mockRejectedValue(new Error("The test flight switches can't be reached right now. Try again in a minute."));
    renderCard();
    expect(await screen.findByText("The switches couldn't be loaded", undefined, { timeout: 4000 })).toBeInTheDocument();
  });

  it("shows test fares off, and turns them on through their own address", async () => {
    switches = { admin_panel: true, agencies: true, website: false, price_minor: 2000 };
    api.put.mockResolvedValue({ show: true });
    renderCard();
    const show = await screen.findByRole("switch", { name: "Show test fares" });
    expect(show).not.toBeChecked();
    fireEvent.click(show);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/v1/admin/suppliers/group-test-fares", { show: true }, expect.anything()));
    await waitFor(() => expect(show).toBeChecked());
  });
});
