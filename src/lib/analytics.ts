// Google Analytics 4 (#20). Loads only when VITE_GA_MEASUREMENT_ID is set (a public "G-…" id in .env.production), and
// only counts public pages: never the admin, checkout, account, sign-in or other private pages (src/lib/private-paths.ts).
// Page views are sent on each route change (the SPA doesn't reload). No personal data is sent: path and title only.
import { isPrivatePath } from "@/lib/private-paths";
import { currentPortal, toInternalPath } from "@/lib/portal";

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag }
}

const ID = String(import.meta.env.VITE_GA_MEASUREMENT_ID || "").trim();

export const analyticsId = (): string | null => (/^G-[A-Z0-9]{4,20}$/.test(ID) ? ID : null);

let loaded = false;
/** Once a private page has been open in this tab, GA stays off until the page is reloaded: GA's own automatic events
 * (page changes from browser history, engagement) could otherwise carry that page's address as the URL or referrer. */
let blocked = false;

const disable = (id: string, off: boolean) => { (window as unknown as Record<string, unknown>)[`ga-disable-${id}`] = off; };

function block(id: string) {
  blocked = true;
  disable(id, true);
}

/** GA's "page changes based on browser history events" fires on pushState / popstate with the real address, before the
 * router renders. Wrapped before gtag.js loads (so GA wraps these), the switch is set for the next page first. */
function guardHistory(id: string) {
  const check = (url?: string | URL | null) => {
    const path = url == null ? window.location.pathname : new URL(String(url), window.location.href).pathname;
    // On b2b and admin the address bar has no "/admin"; check the app path (lib/portal.ts).
    if (isPrivatePath(normalisePath(toInternalPath(currentPortal(), path)))) block(id);
  };
  for (const method of ["pushState", "replaceState"] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (data: unknown, unused: string, url?: string | URL | null) => {
      check(url);
      return original(data, unused, url);
    };
  }
  window.addEventListener("popstate", () => check(), true);
}

/** The prerender step (scripts/prerender.mjs) and Playwright run in an automated browser: no visits counted, and no GA
 * script written into the prerendered pages. */
const automated = () => typeof navigator !== "undefined" && navigator.webdriver === true;

function load(id: string) {
  if (loaded || typeof document === "undefined" || automated()) return;
  loaded = true;
  guardHistory(id);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer!.push(arguments); }; // eslint-disable-line prefer-rest-params
  window.gtag("js", new Date());
  // Page views are sent by hand on route changes; IP anonymised; no ad personalisation signals.
  window.gtag("config", id, { send_page_view: false, page_location: window.location.origin + "/", anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
}

/** Lower-cased, percent-decoded, duplicate and trailing slashes removed: routes match case-insensitively, so the
 * private-page check must too ("/Admin" is the admin). */
export function normalisePath(pathname: string): string {
  let path = pathname;
  try { path = decodeURIComponent(pathname); } catch { /* keep as is */ }
  path = ("/" + path.toLowerCase()).replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** Only these search parameters are ever sent (search pages); anything else in the query (tokens, references, email) is dropped. */
const SAFE_PARAMS = new Set(["from", "to", "depart", "return", "trip", "cabin", "adults", "children", "infants", "currency",
  "city", "destination", "checkin", "checkout", "rooms", "guests"]);

export function safeSearch(search: string): string {
  const kept = new URLSearchParams();
  new URLSearchParams(search).forEach((value, key) => { if (SAFE_PARAMS.has(key.toLowerCase())) kept.append(key, value); });
  const query = kept.toString();
  return query ? `?${query}` : "";
}

/** Count a page view for a public page. Private pages are never sent: they don't load the script on their own, and once it
 * is loaded GA is switched off (ga-disable-<id>) while one is open, so no automatic event can carry its address. */
export function trackPageView(pathname: string, search = "") {
  const id = analyticsId();
  if (!id) return;
  const path = normalisePath(pathname);
  if (isPrivatePath(path)) {
    if (loaded) block(id); // not loaded yet: nothing of GA's is running to see this page
    return;
  }
  if (blocked) return;
  disable(id, false);
  load(id);
  const page = path + safeSearch(search);
  const location = window.location.origin + page;
  window.gtag?.("set", { page_location: location, page_path: page });
  window.gtag?.("event", "page_view", { page_path: page, page_location: location, page_title: document.title });
}
