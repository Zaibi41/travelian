import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { SupplierRows } from "@/components/admin/integrations/SupplierRows";
import { TestFlightSwitches } from "@/components/admin/integrations/TestFlightSwitches";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { useSuppliers, type SupplierProduct } from "@/lib/integrations";

// Integrations > Suppliers: the gateway's suppliers, one compact row each. The gateway enforces on/off and the order.
const SECTIONS: { product: SupplierProduct; title: string }[] = [
  { product: "flights", title: "Flights" }, { product: "groups", title: "Group Ticketing" }, { product: "hotels", title: "Hotels" },
];

export default function IntegrationsSuppliersPage() {
  const { data, error, isPending } = useSuppliers();
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <div>
        <PageHeading className="font-display text-page-title font-bold text-foreground">Suppliers</PageHeading>
        <p className="mt-1 text-body text-muted-foreground">When two suppliers have a flight at the same time, the one higher up is listed first. Health is the supplier's last answer in real searches.</p>
      </div>
      <Notice tone="action" title="Secrets stay on the server">Credentials are kept in AWS and on the server. They never appear in the browser.</Notice>
      {isPending && <LoadingCards count={4} label="Loading suppliers" itemClassName="h-14" />}
      {error && <Notice tone="critical" title="Suppliers couldn't be loaded">{error.message}</Notice>}
      {data && SECTIONS.map(({ product, title }) => {
        const suppliers = data.suppliers.filter(supplier => supplier.product === product);
        return suppliers.length > 0 && (
          <section key={product} aria-labelledby={`suppliers-${product}`} className="space-y-3">
            <h3 id={`suppliers-${product}`} className="text-section font-semibold text-foreground">{title}</h3>
            <SupplierRows suppliers={suppliers} ordered={product === "flights"} />
          </section>
        );
      })}
      {data && data.suppliers.some(supplier => supplier.code === "travelian_test") && <TestFlightSwitches />}
      {data && data.suppliers.length === 0 && <EmptyState title="No suppliers are connected." />}
    </div>
  );
}
