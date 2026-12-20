import { describe, expect, it } from "vitest";
import { mobileInput, mobileProblem } from "./contact-validation";

describe("mobile number (issue 424)", () => {
  it("after +92 takes 10 digits, without letters, the leading 0 or a repeated country code", () => {
    expect(mobileInput("0300-123 4567", "+92")).toBe("3001234567");
    expect(mobileInput("+92 300 1234567", "+92")).toBe("3001234567");
    expect(mobileInput("0092 300 1234567", "+92")).toBe("3001234567");
    expect(mobileInput("300abc123456789", "+92")).toBe("3001234567");
    expect(mobileProblem("300123456", "+92")).toBe("Enter a 10-digit mobile number");
    expect(mobileProblem("3001234567", "+92")).toBe("");
  });

  it("other countries keep their lengths", () => {
    expect(mobileInput("050 123 4567", "+971")).toBe("0501234567");
    expect(mobileProblem("501234567", "+971")).toBe("");
  });
});
