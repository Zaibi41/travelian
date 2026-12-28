import { PublicNavbar } from "./PublicNavbar";
import { Navigate, useLocation } from "react-router-dom";
import { isPublicPathVisible } from "@/lib/public-services";
import { PublicFooter } from "./PublicFooter";
import { WhatsAppIcon } from "./WhatsAppIcon";
import { MoveToTopButton } from "@/components/MoveToTopButton";
import { useEffect } from "react";
import { useFloatingClearance } from "@/hooks/use-floating-clearance";
import { whatsappUrlFor } from "@/lib/site-config";
import { PageErrorBoundary } from "@/components/PageErrorBoundary";
import { isUmrahPath, useSiteContact, useSiteSwitches } from "@/lib/site-switches";
import NotFound from "@/pages/NotFound";
import { Helmet } from "react-helmet-async";
import { isPrivatePath } from "@/lib/private-paths";

export function PublicLayout({ children, showFooter = true }: { children: React.ReactNode; showFooter?: boolean }) {
  const { pathname, search } = useLocation();
  const { loaded, umrah, branding } = useSiteSwitches();
  const contact = useSiteContact();
  const favicon = branding?.favicon_url;
  useEffect(() => {
    // Website > Branding: the uploaded favicon replaces the built-in icons in index.html.
    if (!favicon) return;
    document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]').forEach(link => {
      link.removeAttribute("type");
      link.removeAttribute("sizes");
      link.href = favicon;
    });
  }, [favicon]);
  // #461: no footer on the checkout steps (flight and hotel).
  const checkout = /^\/booking(\/hotel)?\/?$/.test(pathname);
  // Results place the floating buttons themselves (#446, #459); elsewhere, below desktop, they step aside from content.
  const placedByResults = pathname === "/flights-search" || pathname === "/group-ticketing/results" || (pathname === "/hotels-search" && search.includes("location="));
  useFloatingClearance(!placedByResults);
  if (!isPublicPathVisible(pathname + search)) return <Navigate to="/" replace />;
  // D39: with Umrah switched off, its URLs show the normal "page not found" state, never a working page.
  const hidden = isUmrahPath(pathname + search) && !umrah;
  const page = hidden ? (loaded ? <NotFound /> : null) : children;
  const resultsPage = pathname === "/flights-search" || pathname === "/group-ticketing/results" || pathname === "/hotels-search";
  const flightCheckout = pathname === "/booking";
  return (
    <div className={showFooter ? "relative min-h-screen overflow-x-hidden flex flex-col" : "relative h-dvh overflow-hidden flex flex-col"}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[1200] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      >
        Skip to main content
      </a>
      {/* Fallback for private pages without their own SEO tag (e.g. the sign-in callback). */}
      {isPrivatePath(pathname) && <Helmet><meta name="robots" content="noindex, nofollow" /></Helmet>}
      <PublicNavbar />
      <main id="main-content" tabIndex={-1} className={showFooter ? "min-w-0 flex-1 overflow-x-hidden focus:outline-none" : "flex-1 min-h-0 overflow-hidden focus:outline-none"}><PageErrorBoundary key={pathname}>{page}</PageErrorBoundary></main>
      {showFooter && (
        <>
        {/* #446: on results the floating buttons never sit on a card: phones have WhatsApp in the filter bar (and no
            scroll-to-top), tablets have both on the left, over the filter column. */}
        {/* #452: on checkout the floating buttons would cover form fields and buttons below xl, so neither shows there. */}
        <MoveToTopButton className={flightCheckout ? "max-xl:hidden" : resultsPage ? "max-md:hidden max-lg:left-6 max-lg:right-auto" : undefined} />
        <a
          data-floating
          href={whatsappUrlFor(contact.whatsappDigits, "Assalam o Alaikum Travelian, I need help with a booking.")}
          target="_blank"
          rel="noreferrer"
          aria-label="Chat with Travelian on WhatsApp"
          // Checkout has its own WhatsApp Help button in its action row.
          className={`group fixed bottom-5 right-5 z-50 ${flightCheckout ? "hidden xl:flex" : "flex"} ${resultsPage ? "max-lg:left-5 max-lg:right-auto max-md:[body:has([data-phone-whatsapp])_&]:hidden" : ""} items-center rounded-full bg-primary/95 p-1.5 text-primary-foreground shadow-xl ring-1 ring-white/15 backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary hover:shadow-2xl sm:hover:pr-5 sm:focus-visible:pr-5`}
        >
          <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-whatsapp text-whatsapp-foreground shadow-md transition-transform duration-300 group-hover:scale-105">
            <span className="absolute inset-0 rounded-full bg-whatsapp/50 animate-ping opacity-40" aria-hidden="true" />
            <WhatsAppIcon className="relative h-6 w-6" />
          </span>
          <span className="hidden sm:flex max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-300 group-hover:ml-3 group-hover:max-w-44 group-hover:opacity-100 group-focus-visible:ml-3 group-focus-visible:max-w-44 group-focus-visible:opacity-100 flex-col leading-tight">
            <span className="text-sm font-bold">Chat with Travelian</span>
            <span className="text-xs font-medium text-gold-on-dark">Online support</span>
          </span>
        </a>

        </>
      )}
      {showFooter && !checkout && <PublicFooter />}
    </div>
  );
}


