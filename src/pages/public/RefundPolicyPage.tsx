import { SEO } from "@/components/SEO";
import { PolicyPage } from "@/components/public/PolicyPage";

export default function RefundPolicyPage() {
  return (
    <div>
      <SEO breadcrumbs={[{ name: "Refund Policy", path: "/refund-policy" }]} title="Refund Policy | Travelian" description="How Travelian processes approved refunds for flights, group tickets and hotels, and how long they take." />
      <PolicyPage slug="refund" title="Refund Policy" tagline="How approved refunds are paid" questions="Questions about a refund?" />
    </div>
  );
}
