// The editable public pages (Website > Pages): built-in text, and the plain-text format of the policy pages.
// The gateway stores edited text only; with none (or if it can't be reached) the website shows the text below.
//
// Policy text: "## Heading" starts a section, a blank line starts a paragraph, [words](/page) links to a page of this
// site, {email} and {phone} show the current contact details, {group-fare-notice} the fixed notice bookings use.

export type SitePageSlug = "about" | "terms" | "privacy" | "refund";
export type SiteTexts = Record<string, string>;

export const GROUP_NOTICE_TOKEN = "{group-fare-notice}";

export const SITE_PAGES: { slug: SitePageSlug; label: string; path: string }[] = [
  { slug: "about", label: "About", path: "/about" },
  { slug: "terms", label: "Terms", path: "/terms" },
  { slug: "privacy", label: "Privacy Policy", path: "/privacy" },
  { slug: "refund", label: "Refund Policy", path: "/refund-policy" },
];

const TERMS = `## 1. Booking Terms
All bookings are subject to live seat or room availability and written confirmation. Quoted fares and taxes may change until payment is received and tickets or vouchers are issued.

## 2. Cancellation Policy
Cancellation and date-change rules vary by airline, hotel, or service provider. Specific fare conditions are shown before confirmation and documented on your booking details.

## 3. Refund Policy
Refunds follow our [Refund Policy](/refund-policy).

## 4. Group Ticketing Terms
{group-fare-notice} Unpaid holds automatically lapse at the supplier's stated expiry time.

## 5. Liability
Travelian acts as an intermediary between travelers and airlines, hotels, or ground suppliers. We assist with rebooking and support where possible, but are not liable for schedule changes, delays, or cancellations by third-party carriers.`;

const PRIVACY = `## 1. Information We Collect
We collect personal information you provide when searching or booking travel, including traveler names, contact details (phone and email), passport or CNIC details required for ticketing, and payment reference details.

## 2. How We Use Your Information
We use your information to check availability, hold and issue flight or hotel bookings, send booking confirmations and itineraries, provide customer support, and meet airline and regulatory requirements.

## 3. Sharing with Travel Suppliers
To complete your booking, we share only the required passenger and booking details with the relevant airline, group supplier, hotel, or payment partner. We do not sell your personal information to third parties.

## 4. Data Security & Retention
Data is transmitted over encrypted HTTPS connections and stored with access controls limited to authorized Travelian staff. Booking records are retained as needed for ticketing support, accounting, and legal compliance.

## 5. Contact & Privacy Requests
To request an update or removal of your personal details, email {email} or call {phone}.`;

const REFUND = `## Refund Policy
Approved refunds are processed to the original payment method or bank account within 7–14 business days after airline or supplier settlement, minus any applicable airline penalties.

## Cancellation Policy
Cancellation and date-change rules are in our [Terms & Conditions](/terms).`;

/** About keeps its layout; each field is one text in it. `umrah` is the built-in text while Umrah is switched on (D39). */
export const ABOUT_FIELDS: { key: string; label: string; text: string; umrah?: string }[] = [
  { key: "tagline", label: "Line under the title", text: "Building a modern travel platform for flights, hotels and group travel.", umrah: "Building a modern travel platform for flights, hotels, Umrah and group travel." },
  { key: "who", label: "Who We Are",
    text: "Travelian provides travel management services for flights, group tickets and hotels. Our team helps travelers and agencies find available options and continue through the appropriate booking process.",
    umrah: "Travelian provides travel management services for flights, hotels and Umrah packages. Our team helps travelers and agencies find available options and continue through the appropriate booking process." },
  { key: "services_intro", label: "Our Services", text: "Everything you need to plan, book and travel." },
  { key: "service_flights", label: "Flight Booking", text: "Search available domestic and international flight fares." },
  { key: "service_groups", label: "Group Ticketing", text: "Explore available group flight inventory and travel dates." },
  { key: "service_hotels", label: "Hotel Booking", text: "Search available hotel rates for your destination." },
  { key: "service_umrah", label: "Umrah Packages (shown only while Umrah is on)", text: "Browse published Umrah packages with package details." },
  { key: "why_booking", label: "Booking Support", text: "Assistance from search through ticketing." },
  { key: "why_support", label: "Customer Support", text: "Help with travel service inquiries." },
  { key: "why_travel", label: "Travel Assistance", text: "Support for flights, hotels and group travel.", umrah: "Support for flights, hotels and Umrah packages." },
  { key: "step_search", label: "1. Search", text: "Find flights, hotels and packages." },
  { key: "step_select", label: "2. Select", text: "Choose the option that fits your journey." },
  { key: "step_book", label: "3. Book", text: "Continue with the available booking flow." },
  { key: "step_travel", label: "4. Travel", text: "Keep your itinerary ready for your trip." },
  { key: "cta", label: "Ready to plan your next trip?", text: "Talk to our experts or start searching now." },
];

export function defaultTexts(slug: SitePageSlug, umrah = false): SiteTexts {
  if (slug === "about") return Object.fromEntries(ABOUT_FIELDS.map(field => [field.key, (umrah && field.umrah) || field.text]));
  return { body: { terms: TERMS, privacy: PRIVACY, refund: REFUND }[slug] };
}

export interface PolicySection { heading: string | null; id?: string; paragraphs: string[] }

export function parsePolicy(body: string): PolicySection[] {
  const sections: PolicySection[] = [];
  let lines: string[] = [];
  const flush = () => {
    const paragraphs = lines.join("\n").split(/\n\s*\n/).map(text => text.trim()).filter(Boolean);
    lines = [];
    if (!paragraphs.length) return;
    if (!sections.length) sections.push({ heading: null, paragraphs: [] });
    sections[sections.length - 1].paragraphs.push(...paragraphs);
  };
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const heading = /^##\s+(.+)$/.exec(line.trim())?.[1].trim();
    if (!heading) { lines.push(line); continue; }
    flush();
    sections.push({ heading, paragraphs: [],
      id: heading.toLowerCase().replace(/^[\d.\s]+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || undefined });
  }
  flush();
  return sections;
}

export type PolicyPart = { kind: "text"; text: string } | { kind: "link"; text: string; to: string } | { kind: "email" } | { kind: "phone" } | { kind: "notice" };

/** Links go to this site's own pages only ("/…", never "//…" or another address); anything else stays as typed. */
export function parseParts(paragraph: string): PolicyPart[] {
  const parts: PolicyPart[] = [];
  const token = /\[([^\]\n]+)\]\((\/(?![/\\])[A-Za-z0-9/_#?=&.-]*)\)|\{(email|phone|group-fare-notice)\}/g;
  let last = 0;
  for (const match of paragraph.matchAll(token)) {
    if (match.index! > last) parts.push({ kind: "text", text: paragraph.slice(last, match.index) });
    if (match[1]) parts.push({ kind: "link", text: match[1], to: match[2] });
    else parts.push({ kind: match[3] === "group-fare-notice" ? "notice" : (match[3] as "email" | "phone") });
    last = match.index! + match[0].length;
  }
  if (last < paragraph.length) parts.push({ kind: "text", text: paragraph.slice(last) });
  return parts;
}
