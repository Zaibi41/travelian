import { SearchPageHero } from "@/components/public/SearchPageShell";
import { SearchTabs } from "@/components/public/SearchTabs";
import { SEO } from "@/components/SEO";
import { ProductValuePills } from "@/components/public/ProductTrust";
import { HomeWhyBook } from "@/components/public/HomeWhyBook";
import { HomeSupplierNetwork } from "@/components/public/HomeSupplierNetwork";
import { HomeTopRoutes } from "@/components/public/HomeTopRoutes";
import { HomeHowItWorks } from "@/components/public/HomeHowItWorks";
import { HomePopularLinks } from "@/components/public/HomePopularLinks";
import { HomeFaq } from "@/components/public/HomeFaq";
import { HomeSupportCta } from "@/components/public/HomeSupportCta";
import { useSiteContact, useSiteSwitches } from "@/lib/site-switches";
import { SITE_URL, SOCIAL_LINKS } from "@/lib/site-config";

export default function HomePage() {
  const contact = useSiteContact();
  const { umrah } = useSiteSwitches(); // D39: Umrah wording only when Umrah is switched on
  return (
    <div>
      <SEO
        title={umrah ? "Travelian | Flights, Group Tickets, Hotels & Umrah" : "Travelian | Flights, Group Tickets & Hotels"}
        description={umrah ? "Search flights and group tickets, hotels and Umrah packages with Travelian." : "Search flights, group tickets and hotels with Travelian."}
        jsonLd={[
          {
            "@context": "https://schema.org",
            "@type": ["TravelAgency", "Organization"],
            name: "Travelian",
            url: SITE_URL,
            logo: `${SITE_URL}/travelian-logo-wordmark.png`,
            image: `${SITE_URL}/og-image.png`,
            email: contact.email,
            telephone: contact.phoneTel,
            address: {
              "@type": "PostalAddress",
              streetAddress: "589-J2, Johar Town",
              addressLocality: "Lahore",
              addressRegion: "Punjab",
              addressCountry: "PK",
            },
            sameAs: SOCIAL_LINKS.map((link) => link.href),
            contactPoint: {
              "@type": "ContactPoint",
              telephone: contact.phoneTel,
              contactType: "customer support",
              areaServed: "PK",
              availableLanguage: ["English", "Urdu", "Arabic"],
            },
          },
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: "Travelian",
            url: SITE_URL,
            potentialAction: {
              "@type": "SearchAction",
              target: `${SITE_URL}/flights-search?from={search_term_string}`,
              "query-input": "required name=search_term_string",
            },
          },
        ]}
      />
      <SearchPageHero title={<><span className="text-xl sm:hidden">Book travel with Travelian</span><span className="hidden sm:inline sm:text-2xl md:text-[1.75rem]">{umrah ? "Book Flights, Group Tickets, Hotels & Umrah" : "Book Flights, Group Tickets & Hotels"}</span></>} support={<ProductValuePills product="flights" />}>
        <div className="home-search"><SearchTabs /></div>
      </SearchPageHero>


      <HomeTopRoutes />
      <HomeWhyBook />
      <HomeHowItWorks />
      <HomeSupplierNetwork />
      <HomePopularLinks />
      <HomeFaq />
      <HomeSupportCta />
    </div>
  );
}



