import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GroupTicketingSearchBar } from "./GroupTicketingSearchBar";

vi.mock("@/lib/group-ticketing", () => ({
  fetchGroupTickets: vi.fn().mockResolvedValue([]),
  extractAvailableSectors: vi.fn().mockReturnValue([]),
}));

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

describe("group ticketing route shortcuts", () => {
  it("prefills suggested routes without claiming inventory or searching automatically", async () => {
    const onSearch = vi.fn();
    render(<GroupTicketingSearchBar onSearch={onSearch} showLabels />);
    expect(await screen.findByText("Suggested routes:")).toBeInTheDocument();
    expect(screen.queryByText(/available\)/)).not.toBeInTheDocument();
    const route = screen.getByRole("button", { name: "LHE → JED" });
    fireEvent.click(route);
    expect(route).toHaveAttribute("aria-pressed", "true");
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(onSearch).toHaveBeenCalledWith({ adults: 1, children: 0, infants: 0, from: "LHE", to: "JED", dateFrom: undefined });
    await waitFor(() => expect(screen.getByText("Suggested routes:")).toBeInTheDocument());
  });

  it("prefers supplied API sectors and preserves their existing search behavior", () => {
    const onSearch = vi.fn();
    render(<GroupTicketingSearchBar onSearch={onSearch} availableSectors={[
      { sector: "DXB-LHE", from: "DXB", to: "LHE", label: "DXB → LHE", count: 3 },
    ]} />);
    expect(screen.getByText("Available Sectors:")).toBeInTheDocument();
    expect(screen.queryByText("Suggested routes:")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "LHE → JED" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /DXB → LHE/ }));
    expect(onSearch).toHaveBeenCalledWith({ adults: 1, children: 0, infants: 0, from: "DXB", to: "LHE", route: "DXB-LHE", dateFrom: undefined }); // the picked sector's route
  });

  it("has a Travelers dropdown (1 adult by default, infants never above adults, 9 in all) that goes with the search (issue 330)", () => {
    const onSearch = vi.fn();
    render(<GroupTicketingSearchBar onSearch={onSearch} availableSectors={[{ sector: "LHE-JED", from: "LHE", to: "JED", label: "LHE → JED", count: 3 }]} />);
    fireEvent.click(screen.getByRole("button", { name: /1 Traveler/ }));
    const dialog = screen.getByRole("dialog", { name: "Travelers" });
    expect(dialog).toHaveTextContent("Adults");
    expect(dialog).toHaveTextContent("12+ years");
    expect(dialog).toHaveTextContent("2–11 years");
    expect(dialog).toHaveTextContent("Under 2 years");
    expect(screen.getByRole("button", { name: "Decrease Adults" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Increase Infants" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Increase Infants" }));
    expect(screen.getByRole("button", { name: "Increase Infants" })).toBeDisabled(); // one infant per adult
    fireEvent.click(screen.getByRole("button", { name: "Increase Children" }));
    for (let i = 0; i < 10; i++) fireEvent.click(screen.getByRole("button", { name: "Increase Adults" }));
    expect(screen.getByRole("status", { name: "Passenger count" })).toHaveTextContent("9/9");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "LHE → JED" }));
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const sent = onSearch.mock.calls.at(-1)![0];
    expect(sent.adults + sent.children + sent.infants).toBe(9);
    expect(sent.infants).toBeLessThanOrEqual(sent.adults);
  });
});
