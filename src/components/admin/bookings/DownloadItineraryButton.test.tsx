import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadItinerary } from "@/lib/admin-bookings/api";
import { DownloadItineraryButton } from "./DownloadItineraryButton";

vi.mock("@/lib/admin-bookings/api", () => ({ downloadItinerary: vi.fn().mockResolvedValue(undefined) }));

const show = (scope?: "admin" | "agency") => render(
  <QueryClientProvider client={new QueryClient()}>
    <DownloadItineraryButton bookingId="TRV-1" scope={scope} />
  </QueryClientProvider>,
);

describe("DownloadItineraryButton", () => {
  afterEach(() => vi.clearAllMocks());

  it("an agency starts without fare (the approved agency print, #422) and can still tick it", async () => {
    show("agency");
    const box = screen.getByRole("checkbox", { name: "Include fare" });
    expect(box).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Download PNG" }));
    await waitFor(() => expect(downloadItinerary).toHaveBeenLastCalledWith("TRV-1", undefined, "png", false, "agency"));
    fireEvent.click(box);
    fireEvent.click(await screen.findByRole("button", { name: "Download itinerary (PDF)" }));
    await waitFor(() => expect(downloadItinerary).toHaveBeenLastCalledWith("TRV-1", undefined, "pdf", true, "agency"));
  });

  it("staff keep the fare on by default", () => {
    show();
    expect(screen.getByRole("checkbox", { name: "Include fare" })).toBeChecked();
  });
});
