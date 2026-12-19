// Browser session cache for the current Cognito-authenticated user.

import { configuredHosts, currentPortal } from "@/lib/portal";

const KEY = "travelian.session.v1";

// With the three addresses switched on (lib/portal.ts) one sign-in serves travelian.pk, b2b. and admin.: the session is
// kept in cookies on the shared domain, because localStorage is separate for each address. Otherwise localStorage, as before.
const COOKIE = "travelian_session";
const CHUNK = 3500; // a browser stores about 4 KB per cookie, and the tokens are longer than that
const MAX_CHUNKS = 6;
const MAX_AGE = 30 * 24 * 60 * 60; // the refresh token's life

const sharedDomain = () => (currentPortal() ? configuredHosts().public : "");

function writeCookie(name: string, value: string, maxAge: number) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Domain=${sharedDomain()}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function readStored(): string | null {
  if (!sharedDomain()) return localStorage.getItem(KEY);
  // A sign-in an address saved for itself before the sharing is dropped, never adopted: it could bring back an account
  // that has since signed out.
  localStorage.removeItem(KEY);
  const cookies = new Map(document.cookie.split("; ").map(c => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
  let value = "";
  for (let i = 0; i < MAX_CHUNKS && cookies.get(`${COOKIE}.${i}`); i++) value += cookies.get(`${COOKIE}.${i}`);
  return value ? decodeURIComponent(value) : null;
}

function writeStored(value: string | null) {
  if (!sharedDomain()) {
    if (value === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, value);
    return;
  }
  const encoded = value === null ? "" : encodeURIComponent(value);
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const part = encoded.slice(i * CHUNK, (i + 1) * CHUNK);
    writeCookie(`${COOKIE}.${i}`, part, part ? MAX_AGE : 0);
  }
  // Cookies raise no event: this tells the address's other tabs (their "storage" listeners) to read again.
  localStorage.setItem(`${KEY}.changed`, String(Date.now()));
}

/** Who was signed in the last time this page wrote or first looked. */
let seen: string | undefined;

export interface AuthSession {
  email: string;
  name: string;
  picture?: string;
  createdAt: string;
  provider?: string;
  sub?: string;
  groups?: string[];
  /** Agency details a Travel Partner gave at sign-up (Cognito custom attributes), sent once at first sign-in. */
  agencyApplication?: { agencyName: string; contactPhone: string };
  idToken?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
}

export function getSession(): AuthSession | null {
  try {
    const raw = readStored();
    if (!raw) return null;
    const session = JSON.parse(raw) as AuthSession;
    if (session.email?.endsWith("@travelian-sso.local")) {
      writeStored(null);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function setSession(s: AuthSession) {
  writeStored(JSON.stringify(s));
  seen = s.email;
  window.dispatchEvent(new Event("travelian:session"));
}

export function clearSession() {
  writeStored(null);
  seen = "";
  window.dispatchEvent(new Event("travelian:session"));
}

/** Subscribe to session changes (this tab's session event and other tabs' storage). Returns the unsubscribe function. */
export function onSessionEvent(cb: () => void) {
  const handler = () => cb();
  window.addEventListener("travelian:session", handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener("travelian:session", handler);
    window.removeEventListener("storage", handler);
  };
}

/** Another address signed out or signed in as someone else while this page was in the background: load it afresh, so
 *  nothing of the previous account stays on screen. Returns the unsubscribe function. */
export function watchSharedSession(reload = () => window.location.reload()) {
  if (!sharedDomain()) return () => {};
  seen = getSession()?.email ?? "";
  const check = () => {
    if (document.visibilityState === "hidden" || (getSession()?.email ?? "") === seen) return;
    seen = getSession()?.email ?? "";
    reload();
  };
  window.addEventListener("focus", check);
  window.addEventListener("storage", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    window.removeEventListener("focus", check);
    window.removeEventListener("storage", check);
    document.removeEventListener("visibilitychange", check);
  };
}
