// Idle sign-out (travelian#383), off unless the gateway sends idle_timeout_minutes. The last activity is shared by the
// portal's tabs, and by the three addresses when they are switched on, so working in one keeps the others signed in.

import { useEffect, useRef } from "react";
import { configuredHosts, currentPortal } from "@/lib/portal";

const KEY = "travelian.activity.v1";
const COOKIE = "travelian_active";
const WRITE_EVERY_MS = 15_000;
const EVENTS = ["pointerdown", "pointermove", "keydown", "scroll"] as const;

const sharedDomain = () => (currentPortal() ? configuredHosts().public : "");

export function markActive(now = Date.now()) {
  try {
    const domain = sharedDomain();
    if (domain) document.cookie = `${COOKIE}=${now}; Domain=${domain}; Path=/; Max-Age=2592000; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
    else localStorage.setItem(KEY, String(now));
  } catch {
    // Storage can be unavailable: idle sign-out then counts from this page only.
  }
}

export function lastActive(): number | null {
  try {
    const raw = sharedDomain()
      ? document.cookie.split("; ").find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
      : localStorage.getItem(KEY);
    return Number(raw) || null;
  } catch {
    return null;
  }
}

/** Calls onIdle after `minutes` without a tap, key or scroll. 0 or undefined: does nothing. */
export function useIdleSignOut(minutes: number | null | undefined, onIdle: () => void) {
  const idle = useRef(onIdle);
  idle.current = onIdle;
  useEffect(() => {
    if (!minutes) return undefined;
    const limit = minutes * 60_000;
    let done = false;
    let written = 0;
    const expired = () => {
      const last = lastActive() ?? written;
      if (done || !last || Date.now() - last < limit) return done;
      done = true;
      idle.current();
      return true;
    };
    const active = () => {
      // Checked first: a tap on a laptop that slept past the limit must not revive the session.
      if (expired() || Date.now() - written < WRITE_EVERY_MS) return;
      written = Date.now();
      markActive(written);
    };
    active();
    const timer = window.setInterval(expired, WRITE_EVERY_MS);
    EVENTS.forEach(name => window.addEventListener(name, active, { capture: true, passive: true }));
    return () => {
      window.clearInterval(timer);
      EVENTS.forEach(name => window.removeEventListener(name, active, { capture: true }));
    };
  }, [minutes]);
}
