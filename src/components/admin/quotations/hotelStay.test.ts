import { describe, expect, it } from "vitest";
import { blankStay, hotelStay } from "./manualQuoteForm";

const stay = { ...blankStay(), name: " Synthetic Hotel ", check_in: "2027-03-12", check_out: "2027-03-16", count: "2", price: "18,000" };

describe("a priced hotel stay", () => {
  it("is sent as typed, with the rate in paisa and blank optional fields left out", () => {
    const errors: Record<string, string> = {};
    expect(JSON.parse(JSON.stringify(hotelStay(stay, "extra-0", errors)))).toEqual({
      kind: "hotel", hotel: "Synthetic Hotel", check_in: "2027-03-12", check_out: "2027-03-16", rooms: 2, rate_minor: 1_800_000,
    });
    expect(errors).toEqual({});
  });

  it("says what is wrong", () => {
    const errors: Record<string, string> = {};
    hotelStay({ ...stay, name: "", check_out: "2027-03-12", count: "0", price: "" }, "extra-0", errors);
    expect(Object.keys(errors).sort()).toEqual(["extra-0-check_out", "extra-0-count", "extra-0-name", "extra-0-price"]);
  });
});
