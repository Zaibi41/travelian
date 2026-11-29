// Website switches set on the gateway (D39). Umrah is hidden until the gateway says it is on: while the answer is
// loading, or if it can't be fetched, every Umrah entry point stays hidden. Nothing Umrah is deleted.
// Fetched once per page load and shared by every component (no provider needed).
import { useSyncExternalStore } from "react";
import { getSiteConfig, type SiteBranding } from "@/lib/public-booking";
import { SITE_URL, setWhatsappDigits, SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY, SUPPORT_PHONE_TEL, SUPPORT_WHATSAPP_DIGITS } from "./site-config";

interface Switches { loaded: boolean; umrah: boolean; branding?: SiteBranding | null }

let state: Switches = { loaded: false, umrah: false };
let started = false;
const listeners = new Set<() => void>();

function load() {
  if (started) return;
  started = true;
  getSiteConfig()
    .then(config => {
      state = { loaded: true, umrah: config.umrah_enabled === true, branding: config.branding ?? null };
      setWhatsappDigits(config.branding?.contact?.whatsapp.replace(/\D/g, ""));
    })
    .catch(() => { state = { loaded: true, umrah: false }; })
    .finally(() => listeners.forEach(listener => listener()));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  load();
  return () => { listeners.delete(listener); };
}

export function useSiteSwitches(): Switches {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export interface SiteContact { phone: string; phoneTel: string; whatsappDigits: string; email: string }

/** Contact details shown on the website (Website > Branding), else the built-in ones. */
export function useSiteContact(): SiteContact {
  const contact = useSiteSwitches().branding?.contact;
  if (!contact) return { phone: SUPPORT_PHONE_DISPLAY, phoneTel: SUPPORT_PHONE_TEL, whatsappDigits: SUPPORT_WHATSAPP_DIGITS, email: SUPPORT_EMAIL };
  return { phone: contact.phone, phoneTel: contact.phone.replace(/[^\d+]/g, ""), whatsappDigits: contact.whatsapp.replace(/\D/g, ""), email: contact.email };
}

/** Tests only: set the switches without the gateway. */
export function setSiteSwitchesForTest(next: Partial<Switches>) {
  started = true;
  state = { loaded: true, umrah: false, ...next };
  setWhatsappDigits(next.branding?.contact?.whatsapp.replace(/\D/g, ""));
  listeners.forEach(listener => listener());
}

/** Umrah pages and Umrah booking or request URLs (/umrah-packages, /umrah/…, /umrah-sample, ?type=umrah). */
export function isUmrahPath(href: string): boolean {
  const url = new URL(href, SITE_URL);
  const path = url.pathname.toLowerCase();
  if (/^\/(umrah-packages|umrah|umrah-sample)(\/|$)/.test(path)) return true;
  if (/^\/(booking|request-booking)\/?$/.test(path)) {
    return (url.searchParams.get("type") || url.searchParams.get("category") || "").toLowerCase() === "umrah";
  }
  return false;
}
