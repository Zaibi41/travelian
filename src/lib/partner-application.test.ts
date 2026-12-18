import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError, gatewayPost } from "@/lib/gateway/client";
import { rememberPartnerApplication, submitPendingPartnerApplication } from "./partner-application";

vi.mock("@/lib/gateway/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayPost: vi.fn() }));

const application = { agencyName: "Test Agency", contactName: "Test Member", contactPhone: "+92 300 0000000" };

beforeEach(() => { localStorage.clear(); vi.mocked(gatewayPost).mockReset(); });

describe("partner agency application", () => {
  it("sends nothing when no application was kept", async () => {
    expect(await submitPendingPartnerApplication("a@example.test")).toBe(false);
    expect(gatewayPost).not.toHaveBeenCalled();
  });

  it("sends the kept application once, matching the email in any case", async () => {
    rememberPartnerApplication("Member@Example.test", application);
    vi.mocked(gatewayPost).mockResolvedValue({} as never);
    expect(await submitPendingPartnerApplication("member@example.test")).toBe(true);
    expect(gatewayPost).toHaveBeenCalledWith("/v1/agencies/applications", { agency_name: "Test Agency", contact_email: "member@example.test", contact_name: "Test Member", contact_phone: "+92 300 0000000" });
    expect(await submitPendingPartnerApplication("member@example.test")).toBe(false);
    expect(gatewayPost).toHaveBeenCalledTimes(1);
  });

  it("keeps it for the next sign-in when the gateway is unavailable", async () => {
    rememberPartnerApplication("member@example.test", application);
    vi.mocked(gatewayPost).mockRejectedValueOnce(new GatewayError("unavailable", "down", 503));
    expect(await submitPendingPartnerApplication("member@example.test")).toBe(false);
    vi.mocked(gatewayPost).mockResolvedValueOnce({} as never);
    expect(await submitPendingPartnerApplication("member@example.test")).toBe(true);
  });

  it("drops it when an application already exists", async () => {
    rememberPartnerApplication("member@example.test", application);
    vi.mocked(gatewayPost).mockRejectedValueOnce(new GatewayError("forbidden", "exists", 409));
    expect(await submitPendingPartnerApplication("member@example.test")).toBe(false);
    expect(await submitPendingPartnerApplication("member@example.test")).toBe(false);
    expect(gatewayPost).toHaveBeenCalledTimes(1);
  });
});
