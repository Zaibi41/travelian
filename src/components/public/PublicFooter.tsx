import { useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { BriefcaseBusiness, Building2, ChevronDown, CircleHelp, Facebook, Globe, Instagram, Mail, MapPin, Music2, Phone, Ticket, Youtube } from "lucide-react";
import { SITE_DISPLAY, SITE_URL, SOCIAL_LINKS, SUPPORT_ADDRESS } from "@/lib/site-config";
import { useProductTabs } from "./product-navigation";
import { useSiteContact, useSiteSwitches } from "@/lib/site-switches";
import { useBookingLink, type BookingLink } from "@/hooks/use-booking-link";

const socialIcons = { facebook: Facebook, instagram: Instagram, youtube: Youtube, tiktok: Music2 };
const navigationGroups = (products: ReturnType<typeof useProductTabs>, booking: BookingLink) => [
  { id: "products", title: "Products", icon: BriefcaseBusiness, links: products.map(product => ({ label: product.label, href: product.href })) },
  { id: "company", title: "Company", icon: Building2, links: [{ label: "About", href: "/about" }, { label: "Contact", href: "/contact" }] },
  { id: "support", title: "Support & Policies", icon: CircleHelp, links: [
    { label: booking.label, href: booking.href },   // #159
    { label: "FAQ", href: "/faq" },
    { label: "Terms & Conditions", href: "/terms" },
    { label: "Privacy Policy", href: "/privacy" },
    { label: "Refund / Cancellation Policy", href: "/refund-policy" },
  ] },
];

// #461: phones fold the link groups; the prerendered page (and everything wider) has them open.
const PHONE = "(max-width: 639px)";
const watchPhone = (changed: () => void) => {
  const list = window.matchMedia?.(PHONE);
  list?.addEventListener("change", changed);
  return () => list?.removeEventListener("change", changed);
};
const isPhone = () => Boolean(window.matchMedia?.(PHONE).matches);

const linkClass = "inline-flex min-h-11 items-center rounded-sm leading-5 transition-colors hover:text-sidebar-accent-foreground hover:underline hover:underline-offset-4 lg:min-h-10";
const contactClass = `${linkClass} min-w-0 gap-2`;
const headingClass = "flex items-center gap-2 text-sm font-semibold text-sidebar-accent-foreground";

type Group = ReturnType<typeof navigationGroups>[number];

function LinkGroup({ group, phone, onHome }: { group: Group; phone: boolean; onHome: () => void }) {
  const [open, setOpen] = useState(false);
  const heading = <><group.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-sidebar-primary" />{group.title}</>;
  return (
    <nav aria-labelledby={`footer-${group.id}`} className={`min-w-0 ${phone ? "border-b border-sidebar-border" : ""}`}>
      {phone ? (
        <h2 id={`footer-${group.id}`} className={headingClass}>
          <button type="button" aria-expanded={open} aria-controls={`footer-${group.id}-links`} onClick={() => setOpen(value => !value)}
            className="flex min-h-11 w-full items-center gap-2 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-sidebar-accent-foreground">
            {heading}<ChevronDown aria-hidden="true" className={`ml-auto h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
          </button>
        </h2>
      ) : (
        <h2 id={`footer-${group.id}`} className={`mb-1 ${headingClass}`}>{heading}</h2>
      )}
      <ul id={`footer-${group.id}-links`} hidden={phone && !open} className="text-sm text-sidebar-foreground">
        {group.links.map(link => <li key={link.label} className="flex"><Link to={link.href} onClick={link.href === "/" ? onHome : undefined} className={`${linkClass} ${phone ? "w-full" : ""}`}>{link.label}</Link></li>)}
      </ul>
    </nav>
  );
}

export function PublicFooter() {
  const products = useProductTabs();
  const booking = useBookingLink();
  const { umrah, branding } = useSiteSwitches();
  const contact = useSiteContact();
  const phone = useSyncExternalStore(watchPhone, isPhone, () => false);
  const scrollToTop = () => {
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }));
  };
  // #461: on phones "Find my booking" has its own row, one tap away, instead of a place inside Support & Policies.
  const groups = navigationGroups(products, booking).map(group =>
    phone ? { ...group, links: group.links.filter(link => link.href !== booking.href) } : group);
  return (
    <footer className="travelian-footer bg-sidebar text-sidebar-foreground">
      <div className="travelian-container py-6 lg:py-7">
        <div className="grid grid-cols-1 gap-y-0 sm:grid-cols-2 sm:gap-5 md:grid-cols-3 lg:grid-cols-[1.25fr_.85fr_.65fr_1.05fr_1.25fr]">
          <div className="min-w-0 max-sm:mb-2">
            <Link to="/" onClick={scrollToTop} aria-label="Travelian home" className="mb-3 inline-flex w-fit items-center rounded-sm">
              <img src={branding?.logo_dark_url ?? "/travelian-logo-wordmark-dark.png"} alt="Travelian" width={576} height={164} loading="lazy" decoding="async" className="h-9 w-auto max-w-[9.5rem] object-contain" />
            </Link>
            <p className="mb-2 text-sm leading-relaxed text-sidebar-muted">{umrah ? "Flights, group tickets, hotels and Umrah all in one Travelian platform." : "Flights, group tickets and hotels all in one Travelian platform."}</p>
            {/* -ml-1.5: the outlined circles line up with the logo and tagline (#462), inside 44px targets. */}
            <div aria-label="Travelian social profiles" className="-ml-1.5 flex gap-1">
              {SOCIAL_LINKS.map(social => {
                const Icon = socialIcons[social.id];
                return <a key={social.id} href={social.href} target="_blank" rel="noreferrer" aria-label={`Travelian on ${social.label}`} className="group flex h-11 w-11 items-center justify-center rounded-full">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full border border-sidebar-foreground/60 text-sidebar-foreground transition-colors group-hover:bg-sidebar-accent group-hover:text-sidebar-accent-foreground"><Icon className="h-4 w-4" aria-hidden="true" /></span>
                </a>;
              })}
            </div>
          </div>

          {groups.map(group => <LinkGroup key={group.id} group={group} phone={phone} onHome={scrollToTop} />)}
          {phone && (
            <div className="border-b border-sidebar-border text-sm">
              <Link to={booking.href} className={`${linkClass} w-full gap-2 font-semibold text-sidebar-accent-foreground`}><Ticket aria-hidden="true" className="h-4 w-4 shrink-0 text-sidebar-primary" />{booking.label}</Link>
            </div>
          )}

          <section aria-labelledby="footer-contact" className="min-w-0 max-sm:mt-3">
            <h2 id="footer-contact" className={`mb-1 ${headingClass}`}><Phone aria-hidden="true" className="h-4 w-4 text-sidebar-primary" />Contact</h2>
            <ul className="text-sm text-sidebar-foreground">
              <li className="flex"><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(SUPPORT_ADDRESS)}`} target="_blank" rel="noreferrer" className={contactClass}><MapPin aria-hidden="true" className="h-4 w-4 shrink-0 text-sidebar-primary" />{SUPPORT_ADDRESS}</a></li>
              <li className="flex"><a href={`tel:${contact.phoneTel}`} className={contactClass}><Phone aria-hidden="true" className="h-4 w-4 shrink-0 text-sidebar-primary" />{contact.phone}</a></li>
              <li className="flex"><a href={`mailto:${contact.email}`} className={`${contactClass} break-all`}><Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-sidebar-primary" />{contact.email}</a></li>
              <li className="flex"><a href={SITE_URL} className={`${contactClass} break-all`}><Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-sidebar-primary" />{SITE_DISPLAY}</a></li>
            </ul>
          </section>
        </div>
        <div data-footer-divider className="mt-4 h-px bg-sidebar-border" />
        <p className="pt-4 text-center text-xs text-sidebar-foreground/80">&copy; {new Date().getFullYear()} Travelian. All rights reserved.</p>
      </div>
    </footer>
  );
}
