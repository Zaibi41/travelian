import { beforeEach, describe, expect, it, vi } from "vitest";
import { GatewayError, gatewayPost } from "@/lib/gateway/client";
import { tokensWithoutSigningIn } from "@/lib/cognito-auth";
import { isPartnerPhoneValid, partnerPhoneForGateway, rememberPartnerApplication, sendVerifiedPartnerApplication, submitPendingPartnerApplication } from "./partner-application";

vi.mock("@/lib/gateway/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/gateway/client")>()), gatewayPost: vi.fn() }));

vi.mock("@/lib/cognito-auth", () => ({ tokensWithoutSigningIn: vi.fn() }));

const member = { email: "member@example.test", name: "Test Member" };
const application = { agencyName: "Test Agency", contactName: "Test Member", contactPhone: "+92 300 0000000" };

beforeEach(() => { localStorage.clear(); vi.mocked(gatewayPost).mockReset(); });

describe("partner agency application", () => {
  it("sends nothing when no application was kept", async () => {
    expect(await submitPendingPartnerApplication({ email: "a@example.test", name: "A" })).toBe(false);
    expect(gatewayPost).not.toHaveBeenCalled();
  });

  it("sends the kept application once, matching the email in any case", async () => {
    rememberPartnerApplication("Member@Example.test", application);
    vi.mocked(gatewayPost).mockResolvedValue({} as never);
    expect(await submitPendingPartnerApplication(member)).toBe(true);
    expect(gatewayPost).toHaveBeenCalledWith("/v1/agencies/applications", { agency_name: "Test Agency", contact_email: "member@example.test", contact_name: "Test Member", contact_phone: "+923000000000" });
    expect(await submitPendingPartnerApplication(member)).toBe(false);
    expect(gatewayPost).toHaveBeenCalledTimes(1);
  });

  it("sends the details carried in the sign-in token when this browser kept nothing", async () => {
    vi.mocked(gatewayPost).mockResolvedValue({} as never);
    expect(await submitPendingPartnerApplication({ ...member, agencyApplication: { agencyName: "Token Agency", contactPhone: "+92 311 1111111" } })).toBe(true);
    expect(gatewayPost).toHaveBeenCalledWith("/v1/agencies/applications", { agency_name: "Token Agency", contact_email: "member@example.test", contact_name: "Test Member", contact_phone: "+923111111111" });
  });

  it("keeps it for the next sign-in when the gateway is unavailable", async () => {
    rememberPartnerApplication("member@example.test", application);
    vi.mocked(gatewayPost).mockRejectedValueOnce(new GatewayError("unavailable", "down", 503));
    expect(await submitPendingPartnerApplication(member)).toBe(false);
    vi.mocked(gatewayPost).mockResolvedValueOnce({} as never);
    expect(await submitPendingPartnerApplication(member)).toBe(true);
  });

  it("drops it when an application already exists", async () => {
    rememberPartnerApplication("member@example.test", application);
    vi.mocked(gatewayPost).mockRejectedValueOnce(new GatewayError("forbidden", "exists", 409));
    expect(await submitPendingPartnerApplication(member)).toBe(false);
    expect(await submitPendingPartnerApplication(member)).toBe(false);
    expect(gatewayPost).toHaveBeenCalledTimes(1);
  });
});

describe("sending right after the email is verified (issue 410)", () => {
  const send = () => sendVerifiedPartnerApplication("member@example.test", "pw", application);
  beforeEach(() => { vi.mocked(tokensWithoutSigningIn).mockReset().mockResolvedValue({ accessToken: "access", idToken: "id" }); });

  it("posts with the new account's own token and keeps nothing for later", async () => {
    rememberPartnerApplication("member@example.test", application);
    vi.mocked(gatewayPost).mockResolvedValue({} as never);
    expect(await send()).toBe(true);
    expect(gatewayPost).toHaveBeenCalledWith("/v1/agencies/applications", expect.objectContaining({ contact_email: "member@example.test" }), expect.objectContaining({ accessToken: "access" }));
    expect(gatewayPost).toHaveBeenCalledWith("/v1/auth/me/profile", { id_token: "id" }, { accessToken: "access" });
    expect(await submitPendingPartnerApplication(member)).toBe(false);
  });

  it("counts an application the gateway already has as sent", async () => {
    vi.mocked(gatewayPost).mockRejectedValueOnce(new GatewayError("unavailable", "exists", 409)).mockResolvedValue({} as never);
    expect(await send()).toBe(true);
  });

  it("keeps the details when the gateway or Cognito fails", async () => {
    rememberPartnerApplication("member@example.test", application);
    vi.mocked(gatewayPost).mockRejectedValueOnce(new GatewayError("unavailable", "down", 503));
    expect(await send()).toBe(false);
    vi.mocked(tokensWithoutSigningIn).mockRejectedValueOnce(new Error("offline"));
    expect(await send()).toBe(false);
    vi.mocked(gatewayPost).mockResolvedValue({} as never);
    expect(await submitPendingPartnerApplication(member)).toBe(true);
  });
});

describe("partner phone", () => {
  it("is sent as a plus and digits only", () => {
    expect(partnerPhoneForGateway(" +92 (300) 000-0000 ")).toBe("+923000000000");
  });
  it("turns a local or 00 number kept by an earlier sign-up into +92 / +", () => {
    expect(partnerPhoneForGateway("0300 0000000")).toBe("+923000000000");
    expect(partnerPhoneForGateway("0092 300 0000000")).toBe("+923000000000");
  });
  it("is valid only with a country code once converted", () => {
    expect(isPartnerPhoneValid("+92 300 0000000")).toBe(true);
    expect(isPartnerPhoneValid("0300 0000000")).toBe(true);
    expect(isPartnerPhoneValid("300 0000000")).toBe(false);
  });
  it("sends a kept local number as +92 and never sends one it cannot fix", async () => {
    vi.mocked(gatewayPost).mockResolvedValue({} as never);
    rememberPartnerApplication("member@example.test", { ...application, contactPhone: "0300 0000000" });
    expect(await submitPendingPartnerApplication(member)).toBe(true);
    expect(gatewayPost).toHaveBeenCalledWith("/v1/agencies/applications", expect.objectContaining({ contact_phone: "+923000000000" }));
    vi.mocked(gatewayPost).mockClear();
    rememberPartnerApplication("member@example.test", { ...application, contactPhone: "300 0000000" });
    expect(await submitPendingPartnerApplication(member)).toBe(false);
    expect(gatewayPost).not.toHaveBeenCalled();
  });
});
