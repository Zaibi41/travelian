// The tabbed menu pages of the admin sidebar (menu cleanup, 2026-11-27). Each tab is an existing screen; the open
// tab is `?tab=` in the URL. Tabs a role may not open are left out (src/lib/admin-navigation.tsx, ADMIN_HUB_TABS).
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { PNR_CONVERTER_PATH } from "@/lib/pnr-converter";
import { TabbedAdminPage, type AdminTab } from "@/components/admin/TabbedAdminPage";
import { Notice } from "@/components/ui/feedback";
import { useRole } from "@/contexts/RoleContext";
import { hubTabsForRole } from "@/lib/admin-navigation";
import AdminBookingsPage from "./AdminBookingsPage";
import InternalSearchPage from "./InternalSearchPage";
import AuditLogPage from "./AuditLogPage";
import BlogPage from "./BlogPage";
import CouponsPage from "./CouponsPage";
import FareSimulatorPage from "./FareSimulatorPage";
import FlightPricingPage from "./FlightPricingPage";
import IntegrationsSuppliersPage from "./IntegrationsSuppliersPage";
import IntegrationsPaymentsPage from "./IntegrationsPaymentsPage";
import SystemErrorsPage from "./SystemErrorsPage";
import SystemJobsPage from "./SystemJobsPage";
import RBACPage from "./RBACPage";
import SiteLogoPage from "./SiteLogoPage";
import SitePagesPage from "./SitePagesPage";
import UsersPage from "./UsersPage";

/** A tab whose screen is not built yet: says so in one line (no sample data). */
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
 *  no Operations tab (Flight Operations removed, issue 253). */
export function BookingsMenuPage({ tab, newBooking = false }: { tab?: string; newBooking?: boolean }) {
  return (
    <MenuPage
      title="Bookings"
      basePath="/admin/bookings"
      paths={{ new: "/admin/bookings/new" }}
      activeTab={newBooking ? "new" : undefined}
      actions={(
        <div className="flex flex-wrap gap-2">
          {!newBooking && <Button asChild size="control" variant="outline" className="max-md:min-h-11"><Link to="/admin/bookings/hotel-voucher">Hotel voucher</Link></Button>}
          <Button asChild size="control" variant="outline" className="max-md:min-h-11"><Link to={PNR_CONVERTER_PATH}>PNR to itinerary</Link></Button>
        </div>
      )}
      // New Booking is capped at 1600px and centred (a big monitor doesn't stretch rows); the whole page follows so
      // the title, tabs and each tab share the same edges.
      className="mx-auto w-full max-w-[100rem]"
      renderers={{
        bookings: () => <AdminBookingsPage tab={tab} showTitle={false} />,
        new: () => <InternalSearchPage showTitle={false} />,
      }}
    />
  );
}

export function PricingMenuPage() {
  return (
    <MenuPage title="Pricing" basePath="/admin/pricing" renderers={{
      rules: () => <FlightPricingPage />,
      promotions: () => <CouponsPage />,
      simulator: () => <FareSimulatorPage />,
    }} />
  );
}

export function IntegrationsMenuPage() {
  return (
    <MenuPage title="Integrations" basePath="/admin/integrations" renderers={{
      suppliers: () => <IntegrationsSuppliersPage />,
      payments: () => <IntegrationsPaymentsPage />,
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
      errors: () => <SystemErrorsPage />,
      jobs: () => <SystemJobsPage />,
    }} />
  );
}
