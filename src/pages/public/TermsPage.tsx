import { SEO } from "@/components/SEO";
import { PolicyPage } from "@/components/public/PolicyPage";

export default function TermsPage() {
  return (
    <div>
      <SEO breadcrumbs={[{ name: "Terms & Conditions", path: "/terms" }]} title="Booking Terms & Conditions | Travelian" description="Review Travelian booking terms, cancellation policies, group fare conditions and refund terms before making your travel arrangements." />
      <PolicyPage slug="terms" title="Terms & Conditions" tagline="Booking terms, cancellation, group fare and refund policies" questions="Questions about these terms?" />
    </div>
  );
}
