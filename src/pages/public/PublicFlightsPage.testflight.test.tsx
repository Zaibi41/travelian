import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HelmetProvider } from "react-helmet-async";
import { LocaleProvider } from "@/contexts/LocaleContext";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const flight = (id: string, extra: object = {}) => ({
  flightId: id, provider: "travelian-flight", airline: "AirSial", flightNumber: "PF901", origin: "KHI", destination: "LHE",
  departureTime: "10:00", arrivalTime: "11:45", price: 20, currency: "PKR", status: "scheduled", class: "economy", stops: 0, ...extra,
});

let resolveSearch: (value: unknown) => void = () => undefined;
let pending: Promise<unknown> = Promise.resolve();
vi.mock("@/lib/travelian-api", () => ({
  searchFlights: vi.fn(() => pending),
  fetchFlightFares: vi.fn(async () => []),
  hydrateSooperFareOptions: vi.fn(async () => []),
}));
vi.mock("@/lib/group-ticketing", () => ({ fetchGroupTickets: vi.fn(async () => []), filterGroupTickets: () => [] }));

import PublicFlightsPage from "./PublicFlightsPage";

function renderPublic() {
  return render(
    <HelmetProvider><LocaleProvider>
      <MemoryRouter initialEntries={["/flights?from=KHI&to=LHE&depart=2030-11-20&adults=1"]}>
        <PublicFlightsPage />
      </MemoryRouter>
    </LocaleProvider></HelmetProvider>,
  );
}

describe("the public results page with a Travelian test flight", () => {
  beforeAll(async () => { await import("@/data/airports"); }, 30_000);
  beforeEach(() => { pending = new Promise((resolve) => { resolveSearch = resolve; }); });

  it("labels it Test flight in words and keeps the page out of search engines", async () => {
    renderPublic();
    await act(async () => resolveSearch({ expiresInSeconds: 600, flights: [flight("t1", { testFlight: true }), flight("r1", { airline: "PIA", flightNumber: "PK302", price: 22050 })] }));
    expect(await screen.findAllByText("Test flight", undefined, { timeout: 4000 })).toHaveLength(1); // the test flight only
    await waitFor(() => expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow"));
  });

  it("is indexable as before when no result is a test flight", async () => {
    renderPublic();
    await act(async () => resolveSearch({ expiresInSeconds: 600, flights: [flight("r1", { airline: "PIA", flightNumber: "PK302", price: 22050 })] }));
    await screen.findAllByText(/PIA/, undefined, { timeout: 4000 });
    expect(screen.queryByText("Test flight")).not.toBeInTheDocument();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("index, follow");
  });
});
