import { getSession, setSession, type AuthSession } from "@/lib/auth-session";
import { markActive } from "@/lib/idle-session";
import {
  AuthenticationDetails,
  CognitoUser,
  CognitoUserAttribute,
  CognitoUserPool,
  type CognitoUserSession,
} from "amazon-cognito-identity-js";

const PKCE_VERIFIER_KEY = "travelian.cognito.pkce.verifier";
const PKCE_STATE_KEY = "travelian.cognito.pkce.state";

const cognitoEnv = {
  region: import.meta.env.VITE_COGNITO_REGION || "",
  userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || "",
  clientId: import.meta.env.VITE_COGNITO_CLIENT_ID || "",
  domain: (import.meta.env.VITE_COGNITO_DOMAIN || "").replace(/\/$/, ""),
};

function getCognitoConfig() {
  const missing = Object.entries(cognitoEnv)
    .filter(([, value]) => !value)
    .map(([key]) => `VITE_COGNITO_${key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`);
  if (missing.length) {
    throw new Error(`Cognito is not configured. Missing ${missing.join(", ")}.`);
  }
  return cognitoEnv;
}

function getUserPool() {
  const config = getCognitoConfig();
  return new CognitoUserPool({
    UserPoolId: config.userPoolId,
    ClientId: config.clientId,
  });
}

type TokenResponse = {
  id_token: string;
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
};

type CognitoProfile = {
  picture?: string;
  sub?: string;
  email?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  "cognito:groups"?: string[];
  "cognito:username"?: string;
  "custom:agency_name"?: string;
  "custom:agency_phone"?: string;
};

function base64Url(bytes: ArrayBuffer | Uint8Array) {
  const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  source.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBase64Url(byteLength: number) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256(value: string) {
  const encoded = new TextEncoder().encode(value);
  return crypto.subtle.digest("SHA-256", encoded);
}

function redirectUri() {
  return `${window.location.origin}/auth/callback`;
}

function authUrl(path: "oauth2/authorize" | "signup", extra: Record<string, string> = {}) {
  const config = getCognitoConfig();
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    scope: "openid email profile",
    redirect_uri: redirectUri(),
    ...extra,
  });
  return `${config.domain}/${path}?${params.toString()}`;
}

async function startHostedUi(path: "oauth2/authorize" | "signup") {
  const verifier = randomBase64Url(64);
  const challenge = base64Url(await sha256(verifier));
  const state = randomBase64Url(24);

  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(PKCE_STATE_KEY, state);

  window.location.assign(authUrl(path, {
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  }));
}

export function startCognitoSignIn() {
  return startHostedUi("oauth2/authorize");
}

export function startCognitoSignUp() {
  return startHostedUi("signup");
}

async function cognitoRequest<T>(target: string, body: Record<string, unknown>): Promise<T> {
  const { region } = getCognitoConfig();
  const response = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": `AWSCognitoIdentityProviderService.${target}`,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.message || data.__type || "The request could not be completed.";
    throw Object.assign(new Error(String(message).replace(/^.*#/, "")), { code: String(data.__type ?? "").replace(/^.*#/, "") });
  }
  return data as T;
}

function decodeJwtPayload(token: string): CognitoProfile {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("Cognito did not return a valid ID token.");
  const padded = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
  return JSON.parse(atob(padded));
}

function sessionFromTokens(tokens: TokenResponse): AuthSession {
  if (!tokens.id_token || !tokens.access_token) {
    throw new Error("Cognito did not return a complete sign-in token response.");
  }

  const profile = decodeJwtPayload(tokens.id_token);
  const email = profile.email || profile["cognito:username"];
  if (!email) throw new Error("The sign-in response did not include an email address.");

  const name = profile.name || [profile.given_name, profile.family_name].filter(Boolean).join(" ") || email.split("@")[0];
  const session: AuthSession = {
    email,
    name,
    picture: profile.picture,
    sub: profile.sub,
    provider: "Cognito",
    createdAt: new Date().toISOString(),
    groups: profile["cognito:groups"] || [],
    agencyApplication: profile["custom:agency_name"] && profile["custom:agency_phone"]
      ? { agencyName: profile["custom:agency_name"], contactPhone: profile["custom:agency_phone"] }
      : undefined,
    idToken: tokens.id_token,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  };
  setSession(session);
  return session;
}

/** An invited person's first sign-in: Cognito asks them to replace the emailed temporary password (see completeNewPassword). */
let pendingNewPassword: CognitoUser | null = null;

/** Set while Cognito waits for the authenticator code of a password sign-in (see completeTotpSignIn). */
let pendingTotp: CognitoUser | null = null;

function sessionFromCognito(session: CognitoUserSession): AuthSession {
  markActive();
  const accessToken = session.getAccessToken();
  const expiresIn = Math.max(1, accessToken.getExpiration() - Math.floor(Date.now() / 1000));
  return sessionFromTokens({
    id_token: session.getIdToken().getJwtToken(),
    access_token: accessToken.getJwtToken(),
    refresh_token: session.getRefreshToken().getToken(),
    expires_in: expiresIn,
    token_type: "Bearer",
  });
}

export async function signInWithPassword(email: string, password: string): Promise<AuthSession> {
  const username = email.trim().toLowerCase();
  const cognitoUser = new CognitoUser({ Username: username, Pool: getUserPool() });
  const authenticationDetails = new AuthenticationDetails({
    Username: username,
    Password: password,
  });

  return new Promise((resolve, reject) => {
    cognitoUser.authenticateUser(authenticationDetails, {
      onSuccess: (session: CognitoUserSession) => resolve(sessionFromCognito(session)),
      onFailure: (error) => {
        // Keep Cognito's code (e.g. PasswordResetRequiredException after staff reset the password) for the sign-in page.
        reject(Object.assign(new Error(error?.message || "Sign in failed. Please check your email and password."), { code: error?.code }));
      },
      newPasswordRequired: () => {
        pendingNewPassword = cognitoUser;
        reject(Object.assign(new Error("Choose your own password to finish signing in."), { code: "NEW_PASSWORD_REQUIRED" }));
      },
      mfaRequired: () => {
        reject(new Error("MFA is required for this account. Please contact Travelian support."));
      },
      totpRequired: () => {
        pendingTotp = cognitoUser;
        reject(Object.assign(new Error("Enter the code from your authenticator app."), { code: "TOTP_REQUIRED" }));
      },
    });
  });
}

/** Tokens for a just-verified account WITHOUT signing this browser in: nothing is stored (not even by Cognito's library),
 *  so a session already open on travelian.pk, b2b or admin is left alone. Used to send a Travel Partner's application. */
export async function tokensWithoutSigningIn(email: string, password: string): Promise<{ accessToken: string; idToken: string }> {
  const username = email.trim().toLowerCase();
  const { userPoolId, clientId } = getCognitoConfig();
  const memory = new Map<string, string>();
  const Storage = {
    setItem: (key: string, value: string) => { memory.set(key, value); return value; },
    getItem: (key: string) => memory.get(key) ?? null,
    removeItem: (key: string) => { memory.delete(key); },
    clear: () => memory.clear(),
  };
  const user = new CognitoUser({ Username: username, Pool: new CognitoUserPool({ UserPoolId: userPoolId, ClientId: clientId, Storage }), Storage });
  return new Promise((resolve, reject) => {
    user.authenticateUser(new AuthenticationDetails({ Username: username, Password: password }), {
      onSuccess: (session: CognitoUserSession) => resolve({ accessToken: session.getAccessToken().getJwtToken(), idToken: session.getIdToken().getJwtToken() }),
      onFailure: (error) => reject(new Error(error?.message || "Sign in failed.")),
      newPasswordRequired: () => reject(new Error("A new password is required.")),
      mfaRequired: () => reject(new Error("MFA is required.")),
      totpRequired: () => reject(new Error("MFA is required.")),
    });
  });
}

/** The second step of signing in for an account with an authenticator app. Cognito checks the code and limits tries. */
export async function completeTotpSignIn(code: string): Promise<AuthSession> {
  const cognitoUser = pendingTotp;
  if (!cognitoUser) throw Object.assign(new Error("Sign in again with your email and password."), { code: "NotAuthorizedException" });
  return new Promise((resolve, reject) => {
    cognitoUser.sendMFACode(code.trim(), {
      onSuccess: (session: CognitoUserSession) => {
        pendingTotp = null;
        resolve(sessionFromCognito(session));
      },
      onFailure: (error) => reject(Object.assign(new Error(error?.message || "The code couldn't be checked. Try again."), { code: error?.code })),
    }, "SOFTWARE_TOKEN_MFA");
  });
}

/** Starts authenticator setup for the signed-in user: the secret their app needs (shown once, never stored by us). */
export async function startTotpSetup(): Promise<{ secret: string; email: string }> {
  const session = requireAccountSession();
  const data = await cognitoRequest<{ SecretCode?: string }>("AssociateSoftwareToken", { AccessToken: session.accessToken });
  if (!data.SecretCode) throw new Error("The setup key couldn't be created. Try again.");
  return { secret: data.SecretCode, email: session.email };
}

/** Confirms one code from the app and turns it on: from the next sign-in the code is asked every time. */
export async function finishTotpSetup(code: string) {
  const session = requireAccountSession();
  const data = await cognitoRequest<{ Status?: string }>("VerifySoftwareToken", {
    AccessToken: session.accessToken, UserCode: code.trim(), FriendlyDeviceName: "Authenticator app",
  });
  if (data.Status !== "SUCCESS") throw Object.assign(new Error("The code didn't match."), { code: "CodeMismatchException" });
  await cognitoRequest("SetUserMFAPreference", {
    AccessToken: session.accessToken,
    SoftwareTokenMfaSettings: { Enabled: true, PreferredMfa: true },
  });
}

/** Finishes an invited person's first sign-in with the password they chose. */
export async function completeNewPassword(newPassword: string): Promise<AuthSession> {
  const cognitoUser = pendingNewPassword;
  if (!cognitoUser) throw new Error("Sign in again with the temporary password from your email.");
  return new Promise((resolve, reject) => {
    cognitoUser.completeNewPasswordChallenge(newPassword, {}, {
      onSuccess: (session: CognitoUserSession) => {
        pendingNewPassword = null;
        resolve(sessionFromCognito(session));
      },
      onFailure: (error) => {
        const policy = error?.code === "InvalidPasswordException";
        reject(new Error(policy ? "Choose a stronger password: at least 8 characters, with upper- and lowercase letters, a number and a symbol."
          : error?.message || "The password couldn't be set. Try again."));
      },
    });
  });
}

/** A Travel Partner's agency details travel with the account as Cognito custom attributes (custom:agency_name,
 *  custom:agency_phone), so the application can be sent from any browser at first sign-in. Only sent when the pool
 *  has them (VITE_COGNITO_PARTNER_ATTRIBUTES=true); a pool without them rejects the sign-up. */
export const partnerAttributesEnabled = () => import.meta.env.VITE_COGNITO_PARTNER_ATTRIBUTES === "true";

export async function signUpWithPassword(email: string, password: string, name: string, partner?: { agencyName: string; contactPhone: string }) {
  const username = email.trim().toLowerCase();
  const attributes = [
    new CognitoUserAttribute({ Name: "email", Value: username }),
    new CognitoUserAttribute({ Name: "name", Value: name.trim() || username.split("@")[0] }),
  ];
  if (partner && partnerAttributesEnabled()) {
    attributes.push(
      new CognitoUserAttribute({ Name: "custom:agency_name", Value: partner.agencyName }),
      new CognitoUserAttribute({ Name: "custom:agency_phone", Value: partner.contactPhone }),
    );
  }

  return new Promise<{ UserSub: string; UserConfirmed: boolean }>((resolve, reject) => {
    getUserPool().signUp(username, password, attributes, [], (error, result) => {
      if (error || !result) {
        reject(new Error(error?.message || "Signup failed. Please try again."));
        return;
      }
      resolve({
        UserSub: result.userSub,
        UserConfirmed: result.userConfirmed,
      });
    });
  });
}

export async function confirmSignUp(email: string, code: string) {
  const cognitoUser = new CognitoUser({
    Username: email.trim().toLowerCase(),
    Pool: getUserPool(),
  });

  return new Promise<Record<string, never>>((resolve, reject) => {
    cognitoUser.confirmRegistration(code.trim(), true, (error) => {
      if (error) {
        reject(Object.assign(new Error(error.message || "Confirmation failed. Please check the code."), { code: error.name }));
        return;
      }
      resolve({});
    });
  });
}

async function exchangeCode(code: string): Promise<TokenResponse> {
  const config = getCognitoConfig();
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  if (!verifier) throw new Error("The sign-in session expired. Please try again.");

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.clientId,
    code,
    redirect_uri: redirectUri(),
    code_verifier: verifier,
  });

  const response = await fetch(`${config.domain}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!response.ok) {
    throw new Error("Cognito could not complete the sign-in request.");
  }

  return response.json();
}

export async function completeCognitoRedirect(urlSearch: string): Promise<AuthSession> {
  const params = new URLSearchParams(urlSearch);
  const error = params.get("error_description") || params.get("error");
  if (error) throw new Error(error);

  const code = params.get("code");
  const state = params.get("state");
  const expectedState = sessionStorage.getItem(PKCE_STATE_KEY);
  if (!code) throw new Error("Cognito did not return an authorization code.");
  if (!state || state !== expectedState) throw new Error("The sign-in state was invalid. Please try again.");

  const tokens = await exchangeCode(code);

  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);
  markActive();
  return sessionFromTokens(tokens);
}

export function cognitoLogoutUrl() {
  const config = getCognitoConfig();
  const logoutUri = `${window.location.origin}/`;
  const params = new URLSearchParams({
    client_id: config.clientId,
    logout_uri: logoutUri,
  });
  return `${config.domain}/logout?${params.toString()}`;
}

export const cognitoConfig = cognitoEnv;

/** Cognito's standard refresh: new ID and access tokens from the stored refresh token. Null when
 *  there is no Cognito refresh token or Cognito returns no tokens (the caller then signs out). */
export async function refreshCognitoSession(): Promise<AuthSession | null> {
  const session = getSession();
  if (!session || session.provider !== "Cognito" || !session.refreshToken) return null;
  const { clientId } = getCognitoConfig();
  const data = await cognitoRequest<{ AuthenticationResult?: { IdToken?: string; AccessToken?: string; ExpiresIn?: number } }>("InitiateAuth", {
    AuthFlow: "REFRESH_TOKEN_AUTH",
    ClientId: clientId,
    AuthParameters: { REFRESH_TOKEN: session.refreshToken },
  });
  const result = data.AuthenticationResult;
  if (!result?.IdToken || !result.AccessToken) return null;
  return sessionFromTokens({
    id_token: result.IdToken, access_token: result.AccessToken, refresh_token: session.refreshToken,
    expires_in: result.ExpiresIn ?? 3600, token_type: "Bearer",
  });
}

function requireAccountSession() {
  const session = getSession();
  if (!session || session.provider !== "Cognito" || !session.accessToken || (session.expiresAt && session.expiresAt <= Date.now())) {
    throw new Error("Please sign in again to update your account.");
  }
  return session;
}

export async function updateAccountName(value: string) {
  const name = value.trim();
  if (!name || name.length > 100) throw new Error("Enter a name between 1 and 100 characters.");
  const session = requireAccountSession();
  await cognitoRequest("UpdateUserAttributes", {
    AccessToken: session.accessToken,
    UserAttributes: [{ Name: "name", Value: name }],
  });
  const current = getSession();
  if (current?.email === session.email && current?.accessToken === session.accessToken) setSession({ ...current, name });
}

/** Saves a new profile picture address (uploaded through the gateway) on the user's own sign-in account. */
export async function updateAccountPicture(url: string) {
  const session = requireAccountSession();
  await cognitoRequest("UpdateUserAttributes", {
    AccessToken: session.accessToken,
    UserAttributes: [{ Name: "picture", Value: url }],
  });
  const current = getSession();
  if (current?.email === session.email && current?.accessToken === session.accessToken) setSession({ ...current, picture: url });
}

export async function changeAccountPassword(currentPassword: string, newPassword: string) {
  const session = requireAccountSession();
  if (!currentPassword || !newPassword) throw new Error("Enter your current and new passwords.");
  await cognitoRequest("ChangePassword", {
    AccessToken: session.accessToken,
    PreviousPassword: currentPassword,
    ProposedPassword: newPassword,
  });
}
