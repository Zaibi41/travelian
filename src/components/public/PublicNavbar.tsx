import { loadSiteLogo } from "@/lib/public-booking";
import { PRODUCT_TABS, useProductTabs } from "./product-navigation";
import { useSearchHeaderState } from "@/hooks/use-scroll-reveal";
import { cn } from "@/lib/utils";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, ChevronRight, Globe, Menu, Phone, X, Info, Ticket } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CURRENCIES, LANGUAGES, useLocale } from "@/contexts/LocaleContext";
import { SITE_URL, whatsappUrlFor } from "@/lib/site-config";
import { currentPortal } from "@/lib/portal";
import { useSiteContact } from "@/lib/site-switches";
import { useBookingLink } from "@/hooks/use-booking-link";

const quickLinks = [
  { label: "About Us", href: "/about", icon: Info, match: ["/about"] },
];

// On the agency and staff addresses "/" is their own sign-in or dashboard, so the logo opens the website (issue 411).
function HomeLogo({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  const props = { onClick, className: "flex min-h-11 w-fit shrink-0 items-center justify-self-start", "aria-label": "Travelian home" };
  const portal = currentPortal();
  return portal === "b2b" || portal === "admin"
    ? <a href={`${SITE_URL}/`} {...props}>{children}</a>
    : <Link to="/" {...props}>{children}</Link>;
}

// One control for currency and language (was two side-by-side dropdowns).
function LocaleControls({ compact = false }: { compact?: boolean }) {
  const { currency, setCurrency, language, setLanguage } = useLocale();
  const triggerClass = cn("flex h-11 items-center gap-1.5 rounded-full border border-border/70 px-3 text-sm font-medium text-muted-foreground transition-colors duration-200 hover:bg-muted/60 hover:text-foreground active:bg-muted", compact && "lg:h-10");
  const menuClass = "z-[1120] max-h-[min(28rem,70dvh)] w-56 overflow-y-auto rounded-xl bg-popover p-1 shadow-sm";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`${currency}, ${language.toUpperCase()} — Select currency and language`} className={triggerClass}>
          <Globe className="h-4 w-4" aria-hidden="true" /> {currency} · {language.toUpperCase()}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} collisionPadding={12} className={menuClass}>
        <DropdownMenuLabel className="text-xs">Currency</DropdownMenuLabel>
        {CURRENCIES.map((item) => (
          <DropdownMenuItem key={item.code} onClick={() => setCurrency(item.code)} className="gap-2 text-sm">
            <span className="w-9 font-medium">{item.code}</span>
            <span className="text-muted-foreground">{item.label}</span>
            {currency === item.code && <span className="ml-auto text-primary">✓</span>}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs">Language</DropdownMenuLabel>
        {LANGUAGES.map((item) => (
          <DropdownMenuItem key={item.code} onClick={() => setLanguage(item.code)} className="gap-2 text-sm">
            <span>{item.label}</span>
            <span className="text-muted-foreground">{item.native}</span>
            {language === item.code && <span className="ml-auto text-primary">✓</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PublicNavbar() {
  const serviceLinks = useProductTabs(); // Umrah only when switched on (D39)
  // #159: "Find my booking" (guests) / "My Bookings" (signed in), in the header and the mobile menu's Quick Links.
  const bookingLink = useBookingLink();
  // Website & CMS > Site logo (S3, D38); the built-in logo until one is uploaded or if it can't be loaded.
  const contact = useSiteContact();
  // Website & CMS > Site logo (S3, D38); the built-in logo until one is uploaded or if it can't be loaded.
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  useEffect(() => { void loadSiteLogo().then(setLogoUrl); }, []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const observedHeaderState = useSearchHeaderState({ pageKey: pathname, headerRef });
  // Search results (Flights, and Group Ticketing's, which use the same page): the header stays put.
  const resultsPage = pathname === "/flights-search" || pathname === "/group-ticketing/results";
  const headerState = resultsPage ? "sticky" : observedHeaderState;
  // #451: a shorter header on phone checkout (the menu button stays 44px).
  const slim = pathname === "/booking";
  const compact = headerState !== "top";
  const hidden = headerState === "search";

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (hidden) setMobileOpen(false);
  }, [hidden]);

  // #195: the mobile menu fills the screen below the header, so the page behind it must not scroll.
  useEffect(() => {
    if (!mobileOpen) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = overflow; };
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      // Let the existing dropdown handle Escape before closing the mobile menu.
      if (event.key === "Escape" && !document.querySelector('[role="menu"]')) {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!navRef.current?.contains(target) && !target.closest('[role="menu"]')) setMobileOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) setMobileOpen(false); };
    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", closeOnOutsideClick);
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      desktop.removeEventListener("change", closeOnDesktop);
    };
  }, [mobileOpen]);

  const renderLinks = (links: Array<Pick<(typeof PRODUCT_TABS)[number], "label" | "href" | "icon" | "match">>, mobile = false) => links
    .map((link) => {
      const active = link.match.some((path) => path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`));
      if (mobile) {
        return (
          <Link key={link.href} to={link.href} onClick={() => setMobileOpen(false)} aria-current={active ? "page" : undefined}
            className={cn("group flex min-h-12 items-center gap-3 rounded-2xl px-2 py-1.5 text-[15px] font-medium transition-colors duration-200", active ? "bg-accent text-primary" : "text-foreground hover:bg-muted/60 active:bg-muted")}>
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", active ? "bg-primary text-primary-foreground" : "bg-muted text-primary")}>
              <link.icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 truncate">{link.label}</span>
            <ChevronRight className={cn("h-4 w-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
          </Link>
        );
      }
      // Premium refresh: links sit in a soft pill track; the current page is a raised white pill.
      const className = cn("relative inline-flex h-11 items-center whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors duration-200 motion-reduce:transition-none",
        "after:absolute after:inset-x-3.5 after:bottom-0.5 after:h-0.5 after:rounded-full after:transition-colors after:duration-200",
        active ? "text-primary after:bg-teal" : "text-muted-foreground after:bg-transparent hover:bg-muted/60 hover:text-foreground active:bg-muted");
      return <Link key={link.href} to={link.href} onClick={() => setMobileOpen(false)} aria-current={active ? "page" : undefined} className={className}><span>{link.label}</span></Link>;
    });

  const phoneLink = (
    <a href={`tel:${contact.phoneTel}`} className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3 text-sm font-medium text-muted-foreground transition-colors duration-200 hover:bg-muted/60 hover:text-foreground lg:min-h-0 lg:h-10">
      <Phone className="h-4 w-4 text-primary" aria-hidden="true" /> {contact.phone}
    </a>
  );
  // Results pages (header always scrolled, service links in the middle): the number would run into Hotels on every
  // desktop width (the container stops at 1280px), so it shows as a phone icon; the number is its name and tooltip.
  const phoneIconLink = (
    <a href={`tel:${contact.phoneTel}`} aria-label={`Call ${contact.phone}`} title={contact.phone}
      className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors duration-200 hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted">
      <Phone className="h-4 w-4 text-primary" aria-hidden="true" />
    </a>
  );
  const signInActive = pathname === "/signin";
  const signInLink = (
    <Link to="/signin" onClick={() => setMobileOpen(false)} aria-current={signInActive ? "page" : undefined} className="ml-1 inline-flex h-11 items-center justify-center whitespace-nowrap rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.25)] transition-[background-color,box-shadow] duration-200 hover:bg-primary/90 hover:shadow-[0_4px_12px_hsl(var(--primary)/0.25)] active:bg-primary/80 motion-reduce:transition-none lg:h-10">
      Sign In
    </Link>
  );

  const bookingActive = pathname === bookingLink.href;
  const findBookingLink = (
    // While the service links sit in the header's middle (scrolled), narrow desktops show the ticket icon only, so the
    // links never overlap; the name stays as the accessible name and tooltip.
    <Link to={bookingLink.href} onClick={() => setMobileOpen(false)} aria-current={bookingActive ? "page" : undefined} title={bookingLink.label}
      aria-label={bookingLink.label}
      className={cn("inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-medium transition-colors duration-200 lg:h-10", compact && "lg:w-10 lg:px-0 xl:w-auto xl:px-3.5", bookingActive ? "bg-accent text-primary" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground active:bg-muted")}>
      {compact && <Ticket className="h-4 w-4 xl:hidden" aria-hidden="true" />}
      <span className={compact ? "hidden xl:inline" : undefined}>{bookingLink.label}</span>
    </Link>
  );

  return (
    <header ref={headerRef} aria-label="Travelian header" className={cn("relative h-[57px] shrink-0", slim && "max-md:h-[49px]")}>
      <div ref={element => { navRef.current = element; if (element) element.inert = hidden; }} aria-hidden={hidden} data-header-state={headerState} className={cn("travelian-navbar inset-x-0 top-0 z-[1000] border-b border-border/60 bg-card text-foreground transition-[transform,opacity,visibility] duration-200 motion-reduce:transition-none", headerState === "sticky" ? "fixed shadow-[0_6px_24px_-12px_hsl(var(--foreground)/0.18)]" : "absolute", hidden ? "invisible pointer-events-none -translate-y-full opacity-0" : "visible translate-y-0 opacity-100")}>
        <div className="travelian-container relative">
          <nav aria-label="Main navigation">
            <div className={cn("flex items-center gap-4 transition-[height] duration-200 motion-reduce:transition-none lg:grid lg:grid-cols-[1fr_auto_1fr]", "h-14", slim && "max-md:h-12")}>
              <HomeLogo onClick={() => setMobileOpen(false)}>
                <img src={logoUrl ?? "/travelian-logo-navbar.png"} alt="Travelian" width={720} height={206} {...{ fetchpriority: "high" }} className="h-8 w-auto max-w-[10rem] object-contain sm:h-9 sm:max-w-[12rem]" />
              </HomeLogo>
              <div className="hidden h-full items-center justify-center lg:flex">{headerState === "sticky" && <div className="flex items-center gap-1">{renderLinks(serviceLinks)}</div>}</div>
              <div aria-hidden="true" className="hidden lg:block" />
              <button ref={menuButtonRef} type="button" className="ml-auto flex h-11 w-11 items-center justify-center rounded-full border border-border/70 text-foreground transition-colors duration-200 hover:bg-muted/60 active:bg-muted lg:hidden" aria-label={mobileOpen ? "Close menu" : "Open menu"} aria-expanded={mobileOpen} aria-controls="mobile-navigation" onClick={() => setMobileOpen(open => !open)}>
                {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
            {mobileOpen && (
              // #195: a full-height panel under the header (not a short dropdown with the page showing below it).
              <div id="mobile-navigation" className={cn("-mx-5 flex h-[calc(100dvh-3.5rem)] flex-col border-t border-border bg-card sm:-mx-6 lg:hidden", slim && "max-md:h-[calc(100dvh-3rem)]")}>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                  <section aria-label="Services">
                    <h2 className="px-2 pb-2 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Services</h2>
                    <div className="grid gap-1">{renderLinks(serviceLinks, true)}</div>
                  </section>
                  <section aria-label="Quick Links" className="mt-5">
                    <h2 className="px-2 pb-2 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Quick Links</h2>
                    <div className="grid gap-1">{renderLinks([{ label: bookingLink.label, href: bookingLink.href, icon: Ticket, match: [bookingLink.href] }, ...quickLinks], true)}</div>
                  </section>
                </div>
                <div className="shrink-0 border-t border-border bg-muted/30 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-6">
                  <div className="grid grid-cols-2 gap-3">
                    <a href={whatsappUrlFor(contact.whatsappDigits, "Assalam o Alaikum Travelian, I would like to request a booking.")} target="_blank" rel="noreferrer" onClick={() => setMobileOpen(false)}
                      className="inline-flex h-11 min-w-0 items-center justify-center truncate rounded-full border border-primary/30 bg-card px-3 text-sm font-medium text-primary transition-colors duration-200 hover:bg-accent">
                      Request a Booking
                    </a>
                    <Link to="/signin" onClick={() => setMobileOpen(false)} aria-current={signInActive ? "page" : undefined}
                      className="inline-flex h-11 min-w-0 items-center justify-center truncate rounded-full bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors duration-200 hover:bg-primary/90">
                      Sign In
                    </Link>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    {phoneLink}
                    <div className="flex shrink-0 items-center gap-1"><LocaleControls key={hidden ? "hidden" : "visible"} /></div>
                  </div>
                </div>
              </div>
            )}
          </nav>
          <div aria-label="Account and preferences" className="absolute right-5 top-1/2 hidden h-10 -translate-y-1/2 items-center gap-1 sm:right-6 lg:right-8 lg:flex">
            <div className={compact ? resultsPage ? "hidden xl:block" : "hidden" : "block"}>{compact ? phoneIconLink : phoneLink}</div>
            <LocaleControls key={hidden ? "hidden" : "visible"} compact />
            {findBookingLink}
            {signInLink}
          </div>
        </div>
      </div>
    </header>
  );
}
