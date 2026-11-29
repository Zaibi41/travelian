import { SEO } from "@/components/SEO";
import { PolicyPage } from "@/components/public/PolicyPage";

export default function PrivacyPage() {
  return (
    <div>
      <SEO breadcrumbs={[{ name: "Privacy Policy", path: "/privacy" }]} title="Privacy Policy | Travelian" description="Read how Travelian collects, uses and protects personal information provided during travel searches and bookings." />
      <PolicyPage slug="privacy" title="Privacy Policy" tagline="How we collect, use and protect your personal information" />
    </div>
  );
}
