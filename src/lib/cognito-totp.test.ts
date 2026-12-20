// @vitest-environment-options {"url":"https://admin.travelian.test/"}
// travelian#383: authenticator sign-in and setup, with Cognito mocked. No network, no real account.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const portal = vi.hoisted(() => ({ current: null as string | null }));
vi.mock("@/lib/portal", () => ({
  currentPortal: () => portal.current,
  configuredHosts: () => ({ public: "travelian.test", b2b: "b2b.travelian.test", admin: "admin.travelian.test" }),
}));
type Callbacks = Record<string, (value?: unknown) => void>;
const cognito = vi.hoisted(() => ({ authenticate: vi.fn(), sendMfa: vi.fn() }));
vi.mock("amazon-cognito-identity-js", () => ({
  CognitoUserPool: class {}, CognitoUserAttribute: class {}, AuthenticationDetails: class {},
  CognitoUser: class {
    authenticateUser(_details: unknown, callbacks: Callbacks) { cognito.authenticate(callbacks); }
    sendMFACode(code: string, callbacks: Callbacks, type: string) { cognito.sendMfa(code, callbacks, type); }
  },
}));

const jwt = (claims: object) => `x.${btoa(JSON.stringify(claims))}.y`;
const cognitoSession = {
  getAccessToken: () => ({ getJwtToken: () => "access", getExpiration: () => Math.floor(Date.now() / 1000) + 3600 }),
  getIdToken: () => ({ getJwtToken: () => jwt({ email: "staff@example.invalid", name: "Staff", sub: "s1" }) }),
  getRefreshToken: () => ({ getToken: () => "refresh" }),
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_COGNITO_REGION", "us-east-1");
  vi.stubEnv("VITE_COGNITO_USER_POOL_ID", "us-east-1_test");
  vi.stubEnv("VITE_COGNITO_CLIENT_ID", "test-client");
  vi.stubEnv("VITE_COGNITO_DOMAIN", "https://auth.example.invalid");
  cognito.authenticate.mockReset(); cognito.sendMfa.mockReset();
  portal.current = null;
  localStorage.clear();
});
afterEach(async () => {
  (await import("./auth-session")).clearSession();
  vi.unstubAllEnvs(); vi.unstubAllGlobals();
});

describe.each([["this address's storage", null], ["the shared cookies", "admin"]])("sign-in kept in %s", (_name, current) => {
  beforeEach(() => { portal.current = current; });

  it("without an authenticator signs in exactly as before", async () => {
    cognito.authenticate.mockImplementation((c: Callbacks) => c.onSuccess(cognitoSession));
    const { signInWithPassword } = await import("./cognito-auth");
    const session = await signInWithPassword("Staff@Example.invalid ", "test-password");
    const { getSession } = await import("./auth-session");
    expect(getSession()).toEqual(session);
    expect(session).toMatchObject({ email: "staff@example.invalid", accessToken: "access", refreshToken: "refresh", provider: "Cognito" });
    expect(document.cookie.includes("travelian_session.0=")).toBe(current !== null);
    expect(cognito.sendMfa).not.toHaveBeenCalled();
  });

  it("with one, stores nothing until the right code; a wrong code can be retried", async () => {
    cognito.authenticate.mockImplementation((c: Callbacks) => c.totpRequired("SOFTWARE_TOKEN_MFA"));
    const { signInWithPassword, completeTotpSignIn } = await import("./cognito-auth");
    const { getSession } = await import("./auth-session");
    await expect(signInWithPassword("staff@example.invalid", "test-password")).rejects.toMatchObject({ code: "TOTP_REQUIRED" });
    expect(getSession()).toBeNull();
    cognito.sendMfa.mockImplementationOnce((_code, c: Callbacks) => c.onFailure(Object.assign(new Error("Code mismatch"), { code: "CodeMismatchException" })));
    await expect(completeTotpSignIn("000000")).rejects.toMatchObject({ code: "CodeMismatchException" });
    expect(getSession()).toBeNull();
    cognito.sendMfa.mockImplementationOnce((_code, c: Callbacks) => c.onSuccess(cognitoSession));
    await completeTotpSignIn(" 123456 ");
    expect(cognito.sendMfa).toHaveBeenLastCalledWith("123456", expect.anything(), "SOFTWARE_TOKEN_MFA");
    expect(getSession()?.accessToken).toBe("access");
  });
});

describe("setup", () => {
  const signedIn = async () => {
    const { setSession } = await import("./auth-session");
    setSession({ email: "a@example.invalid", name: "A", provider: "Cognito", accessToken: "test-token", createdAt: "", expiresAt: Date.now() + 60_000 });
  };
  const answers = (...bodies: object[]) => {
    const request = vi.fn();
    bodies.forEach(body => request.mockResolvedValueOnce({ ok: !("__type" in body), json: async () => body }));
    vi.stubGlobal("fetch", request);
    return () => request.mock.calls.map(call => [call[1].headers["X-Amz-Target"].split(".")[1], JSON.parse(call[1].body)]);
  };

  it("associates, verifies one code, then turns it on as the preferred factor", async () => {
    await signedIn();
    const calls = answers({ SecretCode: "ABCD1234" }, { Status: "SUCCESS" }, {});
    const { startTotpSetup, finishTotpSetup } = await import("./cognito-auth");
    expect(await startTotpSetup()).toEqual({ secret: "ABCD1234", email: "a@example.invalid" });
    await finishTotpSetup("123456");
    expect(calls().map(call => call[0])).toEqual(["AssociateSoftwareToken", "VerifySoftwareToken", "SetUserMFAPreference"]);
    expect(calls()[2][1]).toEqual({ AccessToken: "test-token", SoftwareTokenMfaSettings: { Enabled: true, PreferredMfa: true } });
  });

  it("a wrong code turns nothing on", async () => {
    await signedIn();
    const calls = answers({ __type: "com.amazonaws#EnableSoftwareTokenMFAException", message: "Code mismatch" });
    const { finishTotpSetup } = await import("./cognito-auth");
    await expect(finishTotpSetup("000000")).rejects.toMatchObject({ code: "EnableSoftwareTokenMFAException" });
    expect(calls()).toHaveLength(1);
  });
});

describe("messages", () => {
  it.each([
    ["CodeMismatchException", "Code mismatch", /isn't right/, false],
    ["ExpiredCodeException", "Your software token has already been used once.", /expired or was already used/, false],
    ["NotAuthorizedException", "Invalid session for the user, session is expired.", /timed out/, true],
    ["NotAuthorizedException", "Password attempts exceeded", /Too many wrong tries/, true],
    ["LimitExceededException", "Attempt limit exceeded", /Too many wrong tries/, true],
  ])("%s: %s", async (code, message, expected, restart) => {
    const { totpError } = await import("./totp");
    const said = totpError(Object.assign(new Error(message), { code }));
    expect(said.message).toMatch(expected);
    expect(said.restart).toBe(restart);
  });
});
