// Module access per role (Users > Roles). The gateway stores each role's level per admin menu module and enforces it
// on its admin endpoints; /v1/auth/me sends the signed-in user's levels. Here they only decide which menus and pages
// to show (hiding is never the protection). Super Admin always has every module; customers have none of these.

export const ADMIN_MODULES = [
  { id: "dashboard", label: "Dashboard" },
  { id: "bookings", label: "Bookings" },
  { id: "customers", label: "Customers" },
  { id: "finance", label: "Finance" },
  { id: "b2b", label: "Agencies" },
  { id: "pricing", label: "Pricing" },
  { id: "integrations", label: "Integrations" },
  { id: "users", label: "Users" },
  { id: "reports", label: "Reports" },
  { id: "website", label: "Website" },
  { id: "system", label: "System" },
] as const;

export type AdminModule = (typeof ADMIN_MODULES)[number]["id"];
export type ModuleLevel = "view" | "edit";
/** Module -> level from the gateway; a missing module means no access. `null` = not known (not loaded or role switched). */
export type ModuleLevels = Partial<Record<string, ModuleLevel>> | null;

/** Admin page path prefix -> module. Longest match wins; pages not listed (Notifications, the customer portal, …) aren't module pages. */
const PATH_MODULES: [string, AdminModule][] = [
  ["/admin/bookings", "bookings"],
  ["/admin/quotations", "bookings"],
  ["/admin/flight-bookings", "bookings"],
  ["/admin/search", "bookings"],
  ["/admin/flights-search", "bookings"],
  ["/admin/flight-search", "bookings"],
  ["/admin/booking", "bookings"],
  ["/admin/requests", "bookings"],
  ["/admin/customers", "customers"],
  ["/admin/finance", "finance"],
  ["/admin/wallet", "finance"],
  ["/admin/payments", "finance"],
  ["/admin/agencies", "b2b"],
  ["/admin/pricing", "pricing"],
  ["/admin/integrations", "integrations"],
  ["/admin/users", "users"],
  ["/admin/reports", "reports"],
  ["/admin/website", "website"],
  ["/admin/system", "system"],
];

export function moduleForPath(pathname: string): AdminModule | null {
  const path = pathname.split("?")[0].replace(/\/+$/, "") || "/admin";
  if (path === "/admin") return "dashboard";
  let best: [string, AdminModule] | null = null;
  for (const entry of PATH_MODULES) {
    if ((path === entry[0] || path.startsWith(`${entry[0]}/`)) && (!best || entry[0].length > best[0].length)) best = entry;
  }
  return best ? best[1] : null;
}

/** False only when the levels are known and the path's module has no level. */
export function moduleAllows(levels: ModuleLevels, pathname: string): boolean {
  if (!levels) return true;
  const module = moduleForPath(pathname);
  return !module || !!levels[module];
}

export function canEditModule(levels: ModuleLevels, module: AdminModule): boolean {
  return !levels || levels[module] === "edit";
}
