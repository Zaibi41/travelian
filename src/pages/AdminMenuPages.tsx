// The tabbed menu pages of the admin sidebar (menu cleanup, 2026-11-27). Each tab is an existing screen; the open
// tab is `?tab=` in the URL. Tabs a role may not open are left out (src/lib/admin-navigation.tsx, ADMIN_HUB_TABS).
import type { ReactNode } from "react";
import { TabbedAdminPage, type AdminTab } from "@/components/admin/TabbedAdminPage";
import { Notice } from "@/components/admin/ui/feedback";
import { useRole } from "@/contexts/RoleContext";
import { hubTabsForRole } from "@/lib/admin-navigation";
import AdminBookingsPage from "./AdminBookingsPage";
import InternalSearchPage from "./InternalSearchPage";
import AuditLogPage from "./AuditLogPage";
import BlogPage from "./BlogPage";
import CouponsPage from "./CouponsPage";
import FlightOperationsPage from "./FlightOperationsPage";
import FlightPricingPage from "./FlightPricingPage";
import ProviderSystemsPage from "./ProviderSystemsPage";
import RBACPage from "./RBACPage";
import SiteLogoPage from "./SiteLogoPage";
import SitePagesPage from "./SitePagesPage";
import UsersPage from "./UsersPage";

/** A tab whose screen is not built yet: says so in one line (no sample data). */
function NotBuiltYet({ children }: { children: ReactNode }) {
  return <Notice title="Not built yet">{children}</Notice>;
}

function MenuPage({ title, basePath, renderers, actions, paths = {}, activeTab, className }: {
  title: string;
  basePath: string;
  renderers: Record<string, () => ReactNode>;
  actions?: ReactNode;
  /** Tabs that are their own page (tab id -> path). */
  paths?: Record<string, string>;
  activeTab?: string;
  className?: string;
}) {
  const { currentRole } = useRole();
  // All of a page's tabs share its module, so module access is already checked for the whole page (AdminLayout).
  const tabs: AdminTab[] = hubTabsForRole(basePath, currentRole)
    .filter(tab => renderers[tab.id])
    .map(tab => ({ id: tab.id, label: tab.label, render: renderers[tab.id], path: paths[tab.id] }));
  return <TabbedAdminPage title={title} basePath={basePath} tabs={tabs} actions={actions} activeTab={activeTab} className={className} />;
}

/** Bookings: the register (its product sub-tabs stay in the path), New Booking (/admin/bookings/new, the search) and
 *  Operations (was Flight Operations). Bookings is the default tab. */
export function BookingsMenuPage({ tab, newBooking = false }: { tab?: string; newBooking?: boolean }) {
  return (
    <MenuPage
      title="Bookings"
      basePath="/admin/bookings"
      paths={{ new: "/admin/bookings/new" }}
      activeTab={newBooking ? "new" : undefined}
      // New Booking is capped at 1600px and centred (a big monitor doesn't stretch rows); the whole page follows so
      // the title, tabs and each tab share the same edges.
      className="mx-auto w-full max-w-[100rem]"
      renderers={{
        bookings: () => <AdminBookingsPage tab={tab} showTitle={false} />,
        new: () => <InternalSearchPage showTitle={false} />,
        operations: () => <FlightOperationsPage />,
      }}
    />
  );
}

export function PricingMenuPage() {
  return (
    <MenuPage title="Pricing" basePath="/admin/pricing" renderers={{
      rules: () => <FlightPricingPage />,
      promotions: () => <CouponsPage />,
    }} />
  );
}

export function IntegrationsMenuPage() {
  return (
    <MenuPage title="Integrations" basePath="/admin/integrations" renderers={{
      suppliers: () => <ProviderSystemsPage />,
      payments: () => <NotBuiltYet>Online gateways and the bank accounts shown to agencies for wallet top-ups will be listed here.</NotBuiltYet>,
    }} />
  );
}

export function UsersMenuPage() {
  return (
    <MenuPage title="Users" basePath="/admin/users" renderers={{
      users: () => <UsersPage />,
      roles: () => <RBACPage />,
    }} />
  );
}

export function WebsiteMenuPage() {
  return (
    <MenuPage title="Website" basePath="/admin/website" renderers={{
      blog: () => <BlogPage />,
      pages: () => <SitePagesPage />,
      branding: () => <SiteLogoPage />,
    }} />
  );
}

export function LogsMenuPage() {
  return (
    <MenuPage title="Logs" basePath="/admin/system/logs" renderers={{
      audit: () => <AuditLogPage />,
      errors: () => <NotBuiltYet>Search, booking, payment and supplier errors will be listed here with their booking reference.</NotBuiltYet>,
      jobs: () => <NotBuiltYet>Background jobs (supplier balance check, safe-journey reminders, notification sending) will be listed here with their last result.</NotBuiltYet>,
    }} />
  );
}
