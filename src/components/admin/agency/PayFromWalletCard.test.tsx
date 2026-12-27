import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/gateway/client", async importOriginal => ({ ...(await importOriginal<object>()), gatewayGet: api.get, gatewayPost: api.post }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

import { PayFromWalletCard } from "./PayFromWalletCard";
import { GatewayError } from "@/lib/gateway/client";

const due = { amount_minor: 100_000, currency: "PKR" };
const renderCard = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PayFromWalletCard bookingId="TRV-1" due={due} /></QueryClientProvider></MemoryRouter>);

describe("Pay from wallet", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks to confirm, then pays through the gateway", async () => {
    api.get.mockResolvedValue({ currency: "PKR", balance_minor: 500_000, entries: [] });
    api.post.mockResolvedValue({ amount_minor: 100_000, balance_minor: 400_000, payment_status: "paid" });
    renderCard();
    const button = await screen.findByRole("button", { name: "Pay Rs 1,000 from wallet" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByText(/taken from your wallet for booking TRV-1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pay now" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/v1/agency/bookings/{booking_id}/pay-from-wallet", undefined, { pathParams: { booking_id: "TRV-1" } }));
  });

  it("cannot be pressed when the wallet is short, and says what to do", async () => {
    api.get.mockResolvedValue({ currency: "PKR", balance_minor: 50_000, entries: [] });
    renderCard();
    expect(await screen.findByRole("link", { name: "Add money in Deposits" })).toHaveAttribute("href", "/admin/finance/deposits");
    expect(screen.getByRole("button", { name: "Pay Rs 1,000 from wallet" })).toBeDisabled();
  });

  it("shows the gateway's reason when it refuses", async () => {
    api.get.mockResolvedValue({ currency: "PKR", balance_minor: 500_000, entries: [] });
    api.post.mockRejectedValue(new GatewayError("unavailable", "The hold has expired. Search again and hold new seats.", 409, "hold_expired"));
    renderCard();
    const button = await screen.findByRole("button", { name: "Pay Rs 1,000 from wallet" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole("button", { name: "Pay now" }));
    expect(await screen.findByText("The hold has expired. Search again and hold new seats.")).toBeInTheDocument();
  });
});
