import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RecentFlightSearches } from "./RecentFlightSearches";
import { describeFlightSearch, readRecentFlightSearches, rememberFlightSearch } from "@/lib/admin-search/recent-flight-searches";
import type { FlightSearch } from "@/lib/admin-search/flights";

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const oneWay = (over: Partial<FlightSearch> = {}): FlightSearch => ({ trip: "oneway", from: "LHE", to: "MCT", date: future(10), adults: 3, children: 0, infants: 0, cabin: "economy", ...over });

beforeEach(() => window.localStorage.clear());

describe("recent flight searches", () => {
  it("keeps the newest first, drops a repeat and keeps at most 8", () => {
    for (const to of ["MCT", "DXB", "JED", "LHR", "ATH", "SKT", "ISB", "KHI", "DOH"]) rememberFlightSearch(oneWay({ to }));
    rememberFlightSearch(oneWay({ to: "JED" }));
    const list = readRecentFlightSearches();
    expect(list).toHaveLength(8);
    expect(list.map(item => item.to).slice(0, 2)).toEqual(["JED", "DOH"]);
    expect(list.filter(item => item.to === "JED")).toHaveLength(1);
  });

  it("does not list a search whose date has passed, or one that is incomplete", () => {
    rememberFlightSearch(oneWay({ date: "2020-01-01" }));
    rememberFlightSearch(oneWay({ to: undefined }));
    expect(readRecentFlightSearches()).toEqual([]);
  });

  it("describes one-way, round-trip and multi-city", () => {
    expect(describeFlightSearch(oneWay({ adults: 1 })).details).toEqual(["One-way", "1 Traveler", "Economy"]);
    expect(describeFlightSearch(oneWay({ trip: "roundtrip", returnDate: future(20), cabin: "business" })).route).toBe("LHE ⇄ MCT");
    const multi = oneWay({ trip: "multicity", legs: [{ from: "LHE", to: "DXB", date: future(5) }, { from: "DXB", to: "LHR", date: future(9) }] });
    expect(describeFlightSearch(multi).route).toBe("LHE → DXB → LHR");
  });

  it("shows a tile per search and runs the chosen one again; nothing is shown without searches", () => {
    const pick = vi.fn();
    const { container, rerender } = render(<RecentFlightSearches searches={[]} onPick={pick} />);
    expect(container).toBeEmptyDOMElement();
    const search = oneWay();
    rerender(<RecentFlightSearches searches={[search, oneWay({ to: "DXB", adults: 1 })]} onPick={pick} />);
    expect(screen.getByRole("heading", { name: "Your recent searches" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /LHE → MCT.*3 Travelers/ }));
    expect(pick).toHaveBeenCalledWith(search);
  });
});
