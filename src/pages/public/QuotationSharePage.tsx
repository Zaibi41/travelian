import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Download, Globe, Loader2, Mail, Phone, Plane } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { SEO } from "@/components/SEO";
import { PageErrorBoundary } from "@/components/PageErrorBoundary";
import { PublicLayout } from "@/components/public/PublicLayout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AirlineLogo } from "@/components/ui/airline-logo";
import { formatMoney } from "@/lib/admin-bookings/format";
import { saveFile } from "@/lib/admin-bookings/api";
import { GROUP_FARE_NOTICE } from "@/lib/group-fare-terms";
import { fetchPublicQuotation, fetchPublicQuotationImage, fetchPublicQuotationPdf, quotationProblemMessage, type PublicQuotation, type QuoteFlight } from "@/lib/public-quotation";

import { ManualNotes, packageHeading, PackageSections, PriceSections } from "./ManualQuoteSections";

// The page a quotation's share link opens: one quotation, read-only, no sign-in. The gateway decides what a customer sees;
// nothing here computes a price or adds supplier details.
// An agency's quotation (the gateway sends agency_contact) carries the agency's name, logo and filled-in contact details and
// none of Travelian's (issue 373). Until the quotation is loaded its sender is unknown, so no header or footer is drawn.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-20" or "2026-12-20T08:30" (local time at the airport, no time zone) as "20 Dec 2026". */
function day(value?: string | null) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : "";
}
function clock(value?: string | null) {
  return /T(\d{2}:\d{2})/.exec(value ?? "")?.[1] ?? "";
}
function duration(minutes?: number | null) {
  return minutes ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m` : "";
}
function people(travelers: PublicQuotation["travelers"]) {
  const part = (count: number, one: string, many: string) => (count ? `${count} ${count === 1 ? one : many}` : "");
  return [part(travelers.adults, "Adult", "Adults"), part(travelers.children, "Child", "Children"), part(travelers.infants, "Infant", "Infants")].filter(Boolean).join(", ");
}
const flightLabel = (flight: QuoteFlight) => (flight.leg ? `Flight ${flight.leg}` : flight.direction === "return" ? "Return" : "Outbound");

function FlightRow({ flight, group }: { flight: QuoteFlight; group: boolean }) {
  const stops = group && flight.stops == null ? null : (flight.stops ?? flight.stop_cities.length);
  const details = [
    duration(flight.duration_minutes),
    stops === null ? "" : stops === 0 ? "Non-stop" : `${stops} ${stops === 1 ? "stop" : "stops"}${flight.stop_cities.length ? ` (${flight.stop_cities.join(", ")})` : ""}`,
    flight.fare_name,
    flight.baggage ? `Baggage ${flight.baggage}` : "",
    flight.meal ? `Meal ${flight.meal}` : "",
  ].filter(Boolean);
  return (
    <li className="flex min-w-0 flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <p className="text-sm font-medium text-muted-foreground">{flightLabel(flight)}</p>
      <div className="flex min-w-0 items-center gap-3">
        {(flight.airline_code || flight.airline_name) && (
          <AirlineLogo airline={flight.airline_name ?? flight.airline_code ?? ""} flightNumber={flight.flight_number ?? undefined} code={flight.airline_code} className="h-10 w-10 shrink-0 rounded-md" />
        )}
        <p className="min-w-0 truncate text-base font-bold text-foreground">
          {[flight.airline_name, flight.flight_number].filter(Boolean).join(" ") || "Flight"}
        </p>
      </div>
      <div className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-3">
        <div className="min-w-0">
          <p className="text-xl font-bold leading-tight text-foreground">{clock(flight.departure_local) || "—"}</p>
          <p className="truncate text-sm font-semibold text-foreground" title={flight.origin}>{flight.origin}</p>
          <p className="text-sm text-muted-foreground">{day(flight.departure_local)}</p>
        </div>
        <Plane aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 text-right">
          <p className="text-xl font-bold leading-tight text-foreground">{clock(flight.arrival_local) || "—"}</p>
          <p className="truncate text-sm font-semibold text-foreground" title={flight.destination}>{flight.destination}</p>
          <p className="text-sm text-muted-foreground">{day(flight.arrival_local)}</p>
        </div>
      </div>
      {details.length > 0 && <p className="min-w-0 break-words text-sm text-muted-foreground">{details.join(" · ")}</p>}
    </li>
  );
}

/** The sending agency's logo, when it has one. The box has a fixed size so the page doesn't shift as the image loads; if the image
 *  can't be loaded the agency's name is shown as text instead. */
function SenderLogo({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex h-12 w-32 shrink-0 items-center justify-end sm:w-40">
      {failed
        ? <span className="min-w-0 truncate text-sm font-semibold text-foreground" title={name}>{name}</span>
        : <img src={url} alt={name} className="max-h-12 max-w-full object-contain" onError={() => setFailed(true)} />}
    </div>
  );
}

/** The tab of an agency's quotation: its own name, and its logo (or no icon at all) instead of the site's icon. */
function AgencyHead({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  const title = name ? `Your fare quotation | ${name}` : "Your fare quotation";
  const description = name ? `A fare quotation shared with you by ${name}.` : "A fare quotation shared with you.";
  useEffect(() => {
    const icons = [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')];
    const before = icons.map(link => link.cloneNode() as HTMLLinkElement);
    icons.forEach(link => {
      link.removeAttribute("type");
      link.removeAttribute("sizes");
      link.href = logoUrl || "data:,";
    });
    return () => icons.forEach((link, index) => link.replaceWith(before[index]));
  }, [logoUrl]);
  return (
    <Helmet>
      <title>{title}</title>
      <meta name="robots" content="noindex, nofollow" />
      <meta name="description" content={description} />
      <meta name="author" content={name} />
      <meta property="og:site_name" content={name} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content={logoUrl || ""} />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={logoUrl || ""} />
    </Helmet>
  );
}

/** Only what the agency has filled in; nothing filled in, nothing shown. */
function AgencyContact({ name, contact }: { name: string; contact: NonNullable<PublicQuotation["agency_contact"]> }) {
  const items = [
    { Icon: Phone, value: contact.phone, href: contact.phone ? `tel:${contact.phone.replace(/[^+\d]/g, "")}` : "" },
    { Icon: Mail, value: contact.email, href: `mailto:${contact.email}` },
    { Icon: Globe, value: contact.website, href: contact.website ?? "" },
  ].filter(item => item.value);
  if (items.length === 0) return null;
  return (
    <footer aria-label={`Contact ${name}`} className="border-t border-border pt-4">
      <p className="min-w-0 break-words text-sm font-bold text-foreground">{name}</p>
      <ul className="mt-1 flex min-w-0 flex-col sm:flex-row sm:flex-wrap sm:gap-x-6">
        {items.map(({ Icon, value, href }) => (
          <li key={href} className="min-w-0">
            <a href={href} className="flex min-h-11 min-w-0 items-center gap-2 rounded-md text-sm text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-all">{value}</span>
            </a>
          </li>
        ))}
      </ul>
    </footer>
  );
}

function Shell({ children, title = "Fare quotation", logo, agency }: {
  children: React.ReactNode; title?: string; logo?: { url: string; name: string }; agency?: string;
}) {
  return (
    <div className="min-h-screen bg-muted/20">
      {agency === undefined
        ? <SEO title="Your fare quotation | Travelian" description="A fare quotation shared with you by Travelian." noIndex />
        : <AgencyHead name={agency} logoUrl={logo?.url} />}
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <h1 className="min-w-0 font-display text-2xl font-bold text-foreground">{title}</h1>
          {logo && <SenderLogo url={logo.url} name={logo.name} />}
        </div>
        {children}
      </div>
    </div>
  );
}

export default function QuotationSharePage() {
  const { token = "" } = useParams();
  const [quotation, setQuotation] = useState<PublicQuotation | null>(null);
  const [problem, setProblem] = useState("");
  const [slow, setSlow] = useState(false);
  const [saving, setSaving] = useState<"image" | "pdf" | null>(null);
  const [fileProblem, setFileProblem] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setQuotation(null);
    setProblem("");
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), 1_000);
    fetchPublicQuotation(token, controller.signal)
      .then(setQuotation)
      .catch(error => { if (!controller.signal.aborted) setProblem(quotationProblemMessage(error)); })
      .finally(() => window.clearTimeout(timer));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [token]);

  const download = async (kind: "image" | "pdf") => {
    setSaving(kind);
    setFileProblem("");
    try {
      const file = await (kind === "image" ? fetchPublicQuotationImage : fetchPublicQuotationPdf)(token);
      const name = quotation?.agency_contact ? "fare-quotation" : "Travelian-fare-quotation";
      saveFile(file, `${name}.${kind === "image" ? "png" : "pdf"}`);
    } catch (error) {
      setFileProblem(quotationProblemMessage(error));
    } finally {
      setSaving(null);
    }
  };

  // A link that can't be opened has no known sender: the site's own page, as for any other address.
  if (problem) {
    return (
      <PublicLayout><Shell>
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-foreground">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <p className="min-w-0 break-words">{problem}</p>
        </div>
      </Shell></PublicLayout>
    );
  }

  if (!quotation) {
    return (
      <Shell agency="">
        {slow ? (
          <div aria-busy="true" aria-label="Loading your quotation" className="space-y-3">
            <Skeleton className="h-16 rounded-xl" /><Skeleton className="h-56 rounded-xl" /><Skeleton className="h-20 rounded-xl" />
          </div>
        ) : <p role="status" className="sr-only">Loading your quotation</p>}
      </Shell>
    );
  }

  // Nothing about validity is shown while the quotation is open (issue 423).
  const status = quotation.accepted
    ? { Icon: CheckCircle2, tone: "border-success/40 bg-success/5", text: "This quotation has been accepted." }
    : quotation.expired
      ? { Icon: AlertTriangle, tone: "border-destructive/40 bg-destructive/5", text: "This quotation has expired. Ask the person who sent it for a new one." }
      : null;

  const agencyContact = quotation.agency_contact;
  const page = (
    <Shell agency={agencyContact ? quotation.quoted_by : undefined} logo={quotation.logo_url ? { url: quotation.logo_url, name: quotation.quoted_by } : undefined}>
      <p className="-mt-3 min-w-0 break-words text-muted-foreground">
        From {quotation.quoted_by}{quotation.customer_name ? ` · For ${quotation.customer_name}` : ""}
      </p>
      {status && (
        <p role="status" className={`flex items-center gap-2 rounded-xl border p-3 text-sm font-medium text-foreground ${status.tone}`}>
          <status.Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 break-words">{status.text}</span>
        </p>
      )}
      <section aria-labelledby="trip" className="rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">
        <h2 id="trip" className="min-w-0 break-words font-display text-lg font-bold text-foreground">
          {quotation.package ? quotation.package.name : `${quotation.trip.origin} → ${quotation.trip.destination}`}
        </h2>
        <p className="mt-1 break-words text-sm text-muted-foreground">
          {quotation.package ? [packageHeading(quotation), people(quotation.travelers)].filter(Boolean).join(" · ")
            : [day(quotation.trip.departure_date), quotation.trip.return_date ? `Return ${day(quotation.trip.return_date)}` : "", quotation.trip.cabin, people(quotation.travelers)].filter(Boolean).join(" · ")}
        </p>
        <ul className="mt-4 divide-y divide-border">
          {quotation.flights.map((flight, index) => <FlightRow key={`${flight.direction}-${flight.leg ?? 0}-${index}`} flight={flight} group={quotation.product === "group"} />)}
        </ul>
      </section>
      {quotation.product === "group" && <p className="min-w-0 break-words text-sm text-muted-foreground">{GROUP_FARE_NOTICE}</p>}
      <PackageSections quotation={quotation} />
      <PriceSections quotation={quotation} />
      <section aria-label="Total" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">
        <div>
          <p className="text-sm text-muted-foreground">Total</p>
          <p className="text-2xl font-bold tabular-nums text-foreground">{formatMoney(quotation.total)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void download("image")} disabled={saving !== null} className="min-h-11 rounded-xl">
            {saving === "image" ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" /> : <Download aria-hidden="true" className="mr-2 h-4 w-4" />}
            {saving === "image" ? "Preparing image…" : "Download image"}
          </Button>
          <Button variant="outline" onClick={() => void download("pdf")} disabled={saving !== null} className="min-h-11 rounded-xl">
            {saving === "pdf" ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" /> : <Download aria-hidden="true" className="mr-2 h-4 w-4" />}
            {saving === "pdf" ? "Preparing PDF…" : "Download PDF"}
          </Button>
        </div>
        {fileProblem && <p role="alert" className="basis-full text-sm text-destructive">{fileProblem}</p>}
      </section>
      <ManualNotes quotation={quotation} />
      {agencyContact && <AgencyContact name={quotation.quoted_by} contact={agencyContact} />}
    </Shell>
  );
  return agencyContact
    ? <main id="main-content" className="min-w-0"><PageErrorBoundary>{page}</PageErrorBoundary></main>
    : <PublicLayout>{page}</PublicLayout>;
}
