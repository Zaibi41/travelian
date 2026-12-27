import { PublicNavbar } from "./PublicNavbar";
import { Navigate, useLocation } from "react-router-dom";
import { isPublicPathVisible } from "@/lib/public-services";
import { PublicFooter } from "./PublicFooter";
import { WhatsAppIcon } from "./WhatsAppIcon";
import { MoveToTopButton } from "@/components/MoveToTopButton";
import { useEffect } from "react";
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
  if (!isPublicPathVisible(pathname + search)) return <Navigate to="/" replace />;
  // D39: with Umrah switched off, its URLs show the normal "page not found" state, never a working page.
  const hidden = isUmrahPath(pathname + search) && !umrah;
  const page = hidden ? (loaded ? <NotFound /> : null) : children;
  const resultsPage = pathname === "/flights-search" || pathname === "/group-ticketing/results";
  const checkout = pathname === "/booking";
  // Group and hotel search (#457-#459): their content is full width, so below lg the floating buttons sit on a
  // bottom strip of their own, with room under the footer, never on text, prices or buttons.
  const docked = !resultsPage && (pathname === "/hotels-search" || pathname === "/group-ticketing" || pathname.startsWith("/group-ticketing/"));
  return (
    <div className={showFooter ? `relative min-h-screen overflow-x-hidden flex flex-col${docked ? " max-lg:pb-[4.25rem]" : ""}` : "relative h-dvh overflow-hidden flex flex-col"}>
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
        {/* Floating buttons never sit on result cards or checkout fields (travelian #446, #452): below lg the results
            keep them over the filter column, on the left; phones have no scroll-to-top there; checkout shows neither below xl. */}
        {docked && <div aria-hidden="true" data-testid="floating-dock" className="fixed inset-x-0 bottom-0 z-40 h-[4.25rem] border-t bg-card lg:hidden" />}
        <MoveToTopButton className={resultsPage ? "max-md:hidden max-lg:left-6 max-lg:right-auto" : checkout ? "max-xl:hidden" : docked ? "max-lg:bottom-3 max-lg:left-4 max-lg:right-auto" : undefined} />
        <a
          href={whatsappUrlFor(contact.whatsappDigits, "Assalam o Alaikum Travelian, I need help with a booking.")}
          target="_blank"
          rel="noreferrer"
          aria-label="Chat with Travelian on WhatsApp"
          // Checkout has its own WhatsApp Help button in its action row; below xl the floating one would cover the form.
          // Results on phones: the button is in the filter bar instead, once that bar is there.
          className={`group fixed bottom-5 right-5 z-50 ${checkout ? "hidden xl:flex" : "flex"} ${resultsPage ? "max-lg:left-5 max-lg:right-auto max-md:[body:has([data-phone-whatsapp])_&]:hidden" : ""} ${docked ? "max-lg:bottom-1.5 max-lg:right-4" : ""} items-center rounded-full bg-primary/95 p-1.5 text-primary-foreground shadow-xl ring-1 ring-white/15 backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:bg-primary hover:shadow-2xl sm:hover:pr-5 sm:focus-visible:pr-5`}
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
      {showFooter && <PublicFooter />}
    </div>
  );
}


