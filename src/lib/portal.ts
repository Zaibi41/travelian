// Which site this page is running on. One build serves three addresses:
//   travelian.pk        the public website, and the customer's own area (/admin/customer)
//   b2b.travelian.pk    agencies (Agency Owner, Agency Staff)
//   admin.travelian.pk  the Travelian team
// The hosts come from .env (VITE_PUBLIC_HOST, VITE_B2B_HOST, VITE_ADMIN_HOST). With none set (local development,
// previews) every page works on every address, as before.
//
// Inside the app the staff pages keep their /admin/... paths. On b2b and admin the address bar shows them without
// "/admin" (admin.travelian.pk/bookings); portal-history.ts translates in both directions, so links, navigate()
// and tests do not change. The gateway still decides what each person may see; this only keeps each audience
// on its own address. Pure functions, unit-tested.

import type { UserRole } from "@/data/models";

export type Portal = "public" | "b2b" | "admin";

export interface PortalHosts {
  public?: string;
  b2b?: string;
  admin?: string;
}

const clean = (host: string | undefined) => host?.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "") || undefined;

export function configuredHosts(env: Record<string, string | undefined> = import.meta.env ?? {}): PortalHosts {
  return { public: clean(env.VITE_PUBLIC_HOST), b2b: clean(env.VITE_B2B_HOST), admin: clean(env.VITE_ADMIN_HOST) };
}

/** The portal for this host name (the port is ignored), or null when hosts are not configured or the host is unknown. */
export function portalForHost(hostname: string, hosts: PortalHosts = configuredHosts()): Portal | null {
  const host = hostname.trim().toLowerCase();
  if (!hosts.public || !hosts.b2b || !hosts.admin) return null;
  if (host === hosts.admin) return "admin";
  if (host === hosts.b2b) return "b2b";
  if (host === hosts.public || host === `www.${hosts.public}`) return "public";
  return null;
}

export function currentPortal(): Portal | null {
  return typeof window === "undefined" ? null : portalForHost(window.location.hostname);
}

const isStaffPortal = (portal: Portal | null): portal is "b2b" | "admin" => portal === "b2b" || portal === "admin";
const isStaffArea = (path: string) => (path === "/admin" || path.startsWith("/admin/")) && path !== "/admin/customer" && !path.startsWith("/admin/customer/");
// Sign-in screens: the same path on every address; one sign-in is shared by the addresses (lib/auth-session.ts).
const isAuthPath = (path: string) => path === "/signin" || path === "/sign-in" || path === "/login" || path === "/reset-password" || path === "/auth" || path.startsWith("/auth/");

// The public website's pages (first segment). b2b and admin serve only sign-in and the dashboard, so these open on the
// public address. /flights-search and /booking are not here: the dashboard has its own pages of those names.
const PUBLIC_PAGES = new Set(["register", "find-booking", "my-bookings", "account", "contact", "about", "faq", "privacy", "terms",
  "refund-policy", "careers", "deals", "destination", "blog", "blog-public", "group-ticketing", "request-booking", "quotation", "trip",
  "payment", "hotels-search", "hotel", "flight", "umrah", "umrah-packages", "umrah-sample"]);

/** App path -> address-bar path. On b2b and admin "/admin" is the root and "/admin/x" is "/x". */
export function toBrowserPath(portal: Portal | null, internal: string): string {
  if (!isStaffPortal(portal)) return internal;
  if (internal === "/admin") return "/";
  // Never "//host" or "/\host": an address like /admin//example.com must not become a link to another site.
  if (internal.startsWith("/admin/")) return `/${internal.slice("/admin".length).replace(/^[/\\]+/, "")}`;
  return internal;
}

/** Address-bar path -> app path (the reverse). An old "/admin/x" link becomes "/admin/admin/x": not found, by design. */
export function toInternalPath(portal: Portal | null, browser: string): string {
  if (!isStaffPortal(portal)) return browser;
  if (isAuthPath(browser)) return browser;
  if (browser === "/") return "/admin";
  return `/admin${browser}`;
}

/** The portal whose address a signed-in person with this role belongs on. */
export function portalForRole(role: UserRole | null | undefined): Portal {
  if (role === "agency_owner" || role === "agency_staff") return "b2b";
  if (role && role !== "customer") return "admin";
  return "public";
}

export type PortalMove = { kind: "stay" } | { kind: "notfound" } | { kind: "host"; portal: Portal; path: string };

/** What to do with this app path on this portal. `role` is the signed-in role, or null when nobody is signed in. */
export function portalMove(portal: Portal, path: string, role: UserRole | null): PortalMove {
  if (portal === "public") {
    // "/admin" is where sign-in lands: staff and agency roles continue on their own address. Other staff pages are not served here.
    if (path === "/admin") {
      const home = portalForRole(role);
      return role && home !== "public" ? { kind: "host", portal: home, path: "/admin" } : { kind: "stay" };
    }
    return isStaffArea(path) ? { kind: "notfound" } : { kind: "stay" };
  }
  // A link to "/register" reads back as "/admin/register" on these addresses.
  const page = path.replace(/^\/admin(?=\/)/, "");
  if (PUBLIC_PAGES.has(page.split("/")[1])) return { kind: "host", portal: "public", path: page };
  if (isAuthPath(path) || !role) return { kind: "stay" };
  const home = portalForRole(role);
  if (home === portal) return { kind: "stay" };
  return { kind: "host", portal: home, path: home === "public" ? "/admin" : path };
}

/** Right after sign-in: the account's own address and the page to open there, or null to stay on this one. Going there
 *  in one step means the wrong address's dashboard is never opened first. */
export function signInMove(portal: Portal, path: string, role: UserRole | null): { portal: Portal; path: string } | null {
  const home = portalForRole(role);
  if (!role || home === portal) return null;
  if (home === "public") return { portal: home, path: "/admin/customer" };
  return { portal: home, path: isStaffArea(path) ? path : "/admin" };
}

/** Full address of an app path on another portal. */
export function portalUrl(portal: Portal, target: { pathname: string; search: string; hash: string }, hosts: PortalHosts = configuredHosts(), protocol = "https:"): string | null {
  const host = hosts[portal];
  if (!host) return null;
  return `${protocol}//${host}${toBrowserPath(portal, target.pathname)}${target.search}${target.hash}`;
}

/** The app path of the page now showing (what router.location.pathname says), for code that reads the address bar directly. */
export function internalPathname(): string {
  if (typeof window === "undefined") return "/";
  return toInternalPath(currentPortal(), window.location.pathname);
}
