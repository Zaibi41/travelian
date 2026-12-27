import { describe, expect, it } from "vitest";
import { searchStatement, type SearchableRow } from "./statement-search";

const row = (at: string, reference: string, extra: Partial<SearchableRow> = {}): SearchableRow =>
  ({ at, kind: "booking", reference, debit_minor: 1, credit_minor: 0, balance_minor: 1, ...extra });
const ROWS = [
  row("2026-12-01T20:00:00Z", "TRV-1", { pnrs: ["ABC123"], passengers: ["Ayesha Khan"], ticket_numbers: ["214-1234567890"] }),
  row("2026-12-05T10:00:00Z", "TRV-2"),
];
const found = (query: string, from = "", to = "") => searchStatement(ROWS, query, from, to).map(line => line.reference);

describe("searchStatement", () => {
  it("finds by PNR, passenger name, ticket number and reference", () => {
    for (const query of ["abc123", "ayesha khan", "2141234567890", "214-12345", "trv-1"]) expect(found(query), query).toEqual(["TRV-1"]);
    expect(found("nobody")).toEqual([]);
    expect(found("  ")).toEqual(["TRV-1", "TRV-2"]);
  });
  it("counts days in Pakistan time, both ends included", () => {
    expect(found("", "2026-12-02", "2026-12-02")).toEqual(["TRV-1"]); // 20:00 UTC is 2 Dec in Karachi
    expect(found("", "2026-12-03")).toEqual(["TRV-2"]);
    expect(found("", "", "2026-12-01")).toEqual([]);
  });
});
