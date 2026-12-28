import { describe, expect, it, vi } from "vitest";
import { submitDeposit, uploadDepositReceipt, type DepositRequest } from "./deposits";

// Issue 442: an agency is never told to "check that the gateway is running".
vi.mock("@/lib/gateway/client", async importOriginal => {
  const real = await importOriginal<typeof import("@/lib/gateway/client")>();
  const unreachable = () => Promise.reject(new real.GatewayError("unavailable", "The admin service can't be reached."));
  return { ...real, gatewayPost: vi.fn(unreachable) };
});

describe("a deposit that can't reach the gateway", () => {
  it("says what to do when the save gets no answer", async () => {
    await expect(submitDeposit({} as DepositRequest)).rejects.toThrow("We couldn't confirm that the deposit was sent. Check My deposits");
  });

  it("says nothing was saved when the receipt upload can't start", async () => {
    await expect(uploadDepositReceipt(new File(["x"], "slip.png", { type: "image/png" }))).rejects.toThrow("The deposit couldn't be sent. Nothing was saved.");
  });
});
