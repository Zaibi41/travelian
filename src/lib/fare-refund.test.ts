import { describe, expect, it } from "vitest";
import { refundStatus } from "./fare-refund";

describe("refundStatus (#149)", () => {
  it("is unknown when the fare says nothing or only the fallback", () => {
    expect(refundStatus(undefined)).toBeNull();
    expect(refundStatus(null, "As per airline fare rules")).toBeNull();
    expect(refundStatus(undefined, "", null)).toBeNull();
  });
  it("reads refundable and non-refundable from the flag or the rule text", () => {
    expect(refundStatus(true)).toBe("refundable");
    expect(refundStatus(false, "Refundable")).toBe("non_refundable");
    expect(refundStatus(undefined, "Refundable with fee")).toBe("refundable");
    expect(refundStatus(undefined, "Non-Refundable")).toBe("non_refundable");
    expect(refundStatus(true, "No refund after departure")).toBe("non_refundable");
    expect(refundStatus(undefined, "Not refundable")).toBe("non_refundable");
  });
  it("a stated refund fee means refundable; a rule that names no refund stays unknown", () => {
    expect(refundStatus(undefined, "Before departure refund: USD 225.00: Rs 225; No-show refund: USD 450.00: Rs 450")).toBe("refundable");
    expect(refundStatus(undefined, "Cancellation within 24 hours of departure is allowed for a fee of AED 400.0.: Rs 400")).toBe("refundable");
    expect(refundStatus(undefined, "More than 48 hours before flight departure.: Rs 1,500; Within 03 Hours and after flight departure, or No Show.: Rs 4,500")).toBe("refundable");
    expect(refundStatus(undefined, "NoShow: Rs 0; Anytime: Rs 0")).toBeNull();
    // Turkish, Gulf Air: the supplier's own answer (the gateway's `refundable`) decides.
    expect(refundStatus(true, "NoShow: Rs 0; Anytime: Rs 0")).toBe("refundable");
    expect(refundStatus(false, "Reissue/Refund maximum penalty amount for the ticket before departure: Rs 44,900")).toBe("non_refundable");
    expect(refundStatus(undefined, "Cancellation within 24 hours of departure is not permitted.: Rs 100")).toBeNull();
    expect(refundStatus(undefined, "Reissue/Refund maximum penalty amount for the ticket before departure: Rs 44,900")).toBeNull();
    expect(refundStatus(false, "Before departure refund: USD 50.00: Rs 50")).toBe("non_refundable");
  });
});
