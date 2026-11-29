import { SEO } from "@/components/SEO";
import { Link } from "react-router-dom";
import { Plane, Hotel, Package, Shield, Headphones, Zap, Search, MousePointerClick, Compass, Tickets } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SearchPageHero, PageSection } from "@/components/public/SearchPageShell";
import { WhatsAppIcon } from "@/components/public/WhatsAppIcon";
import { whatsappUrl } from "@/lib/site-config";
import { useSitePage } from "@/hooks/use-site-page";
import { useSiteContact, useSiteSwitches } from "@/lib/site-switches";

const services = [
  { icon: Plane, title: "Flight Booking", text: "service_flights", to: "/flights-search" },
  { icon: Tickets, title: "Group Ticketing", text: "service_groups", to: "/group-ticketing" },
  { icon: Hotel, title: "Hotel Booking", text: "service_hotels", to: "/hotels-search" },
  { icon: Package, title: "Umrah Packages", text: "service_umrah", to: "/umrah-packages", umrah: true },
];

const why = [
  { icon: Shield, title: "Booking Support", text: "why_booking" },
  { icon: Headphones, title: "Customer Support", text: "why_support" },
  { icon: Zap, title: "Travel Assistance", text: "why_travel" },
];

const steps = [
  { icon: Search, title: "Search", text: "step_search" },
  { icon: MousePointerClick, title: "Select", text: "step_select" },
  { icon: Plane, title: "Book", text: "step_book" },
  { icon: Compass, title: "Travel", text: "step_travel" },
];

export default function AboutPage() {
  useSiteContact(); // keeps the WhatsApp links current
  const { umrah } = useSiteSwitches(); // D39: Umrah wording only when Umrah is switched on
  const texts = useSitePage("about", umrah); // Website > Pages
  return (
    <div>
      <SEO breadcrumbs={[{ name: "About", path: "/about" }]} title={umrah ? "About Travelian | Flights, Hotels & Umrah" : "About Travelian | Flights & Hotels"}
        description={umrah ? "Learn about Travelian and our support for flight bookings, group ticketing, hotels and Umrah travel." : "Learn about Travelian and our support for flight bookings, group ticketing and hotels."} />
      <SearchPageHero title="About Travelian" description={texts.tagline} />

      <PageSection>
          <h2 className="text-xl md:text-2xl font-bold font-display text-foreground mb-4">Who We Are</h2>
          <p className="max-w-3xl whitespace-pre-line text-sm text-muted-foreground leading-7">{texts.who}</p>
      </PageSection>

      <PageSection className="bg-muted/30">
          <div className="text-center mb-6">
            <h2 className="text-xl md:text-2xl font-bold font-display text-foreground">Our Services</h2>
            <p className="text-sm text-muted-foreground mt-2">{texts.services_intro}</p>
          </div>
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${umrah ? "lg:grid-cols-4" : "lg:grid-cols-3"} gap-4`}>
            {services.filter(service => umrah || !("umrah" in service)).map(service => (
              <Link to={service.to} key={service.title}>
                <Card className="h-full rounded-xl border-border/70 shadow-card transition-shadow hover:shadow-md group">
                  <CardContent className="p-5">
                    <div className="h-10 w-10 rounded-lg bg-accent flex items-center justify-center mb-3 ">
                      <service.icon className="h-5 w-5 text-primary" />
                    </div>
                    <h3 className="font-semibold text-foreground">{service.title}</h3>
                    <p className="text-sm text-muted-foreground mt-1">{texts[service.text]}</p>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
      </PageSection>

      <PageSection>
          <div className="text-center mb-6">
            <h2 className="text-xl md:text-2xl font-bold font-display text-foreground">Why Choose Us</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {why.map(item => (
              <Card key={item.title} className="rounded-xl border-border/70 text-center shadow-card">
                <CardContent className="p-5">
                  <div className="h-11 w-11 rounded-xl bg-accent flex items-center justify-center mx-auto mb-3">
                    <item.icon className="h-5 w-5 text-primary" />
                  </div>
                  <h3 className="font-semibold text-foreground text-sm">{item.title}</h3>
                  <p className="text-xs text-muted-foreground mt-1">{texts[item.text]}</p>
                </CardContent>
              </Card>
            ))}
          </div>
      </PageSection>

      <PageSection className="bg-muted/30">
          <div className="text-center mb-6">
            <h2 className="text-xl md:text-2xl font-bold font-display text-foreground">How It Works</h2>
            <p className="text-sm text-muted-foreground mt-2">Search | Select | Book | Travel</p>
          </div>
          <div className="relative grid grid-cols-2 md:grid-cols-4 gap-6">
            {steps.map((step, index) => (
              <div key={step.title} className="text-center relative">
                <div className="h-14 w-14 rounded-lg bg-accent flex items-center justify-center mx-auto mb-3 text-primary">
                  <step.icon className="h-6 w-6" />
                </div>
                <p className="font-semibold text-foreground">{index + 1}. {step.title}</p>
                <p className="text-xs text-muted-foreground mt-1">{texts[step.text]}</p>
              </div>
            ))}
          </div>
      </PageSection>

      <PageSection>
          <div className="text-center">
            <h2 className="text-xl md:text-2xl font-bold font-display text-foreground">Ready to plan your next trip?</h2>
            <p className="text-muted-foreground mt-2">{texts.cta}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
            <Button asChild variant="outline" className="h-12 rounded-xl px-5"><Link to="/contact">Contact Us</Link></Button>
            <Button asChild className="h-12 rounded-xl bg-primary px-5 text-primary-foreground"><Link to="/flights-search">Search Flights</Link></Button>
            <Button asChild variant="outline" className="h-12 rounded-xl px-5 gap-2">
              <a href={whatsappUrl("Hello Travelian, I need help planning my next trip.")} target="_blank" rel="noreferrer"><WhatsAppIcon className="h-4 w-4 text-whatsapp" aria-hidden="true" /> WhatsApp Support</a>
            </Button>
          </div>
      </PageSection>
    </div>
  );
}
