import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { AlertTriangle, Download, Globe, Info, Loader2, Mail, Phone, Plane } from "lucide-react";
import { PageErrorBoundary } from "@/components/PageErrorBoundary";
import { PublicLayout } from "@/components/public/PublicLayout";
import { AirlineLogo } from "@/components/ui/airline-logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { saveFile } from "@/lib/admin-bookings/api";
import { fetchPublicTrip, fetchPublicTripDocument, TripLinkError, type PublicTrip, type TripFlight } from "@/lib/customer-link";

// The page a booking's customer link opens (/trip#<token>): read-only, no sign-in, nothing on it changes anything.
// An agency's booking carries the agency's name, logo and filled-in contact details and none of Travelian's chrome.
// Until it is loaded its sender is unknown, so no header or footer is drawn.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function day(value?: string | null) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : "";
}
const clock = (value?: string | null) => /T(\d{2}:\d{2})/.exec(value ?? "")?.[1] ?? "";

function Head({ brand }: { brand?: PublicTrip["brand"] }) {
  const name = brand?.name ?? "";
  const title = name ? `Your trip | ${name}` : "Your trip";
  const description = "Your trip details.";
  const agencyIcon = !brand || brand.agency ? brand?.logo || "data:," : null;
  // An agency's tab (and one whose sender isn't known yet) never shows Travelian's icon.
  useEffect(() => {
    if (agencyIcon === null) return;
    const icons = [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')];
    const before = icons.map(link => link.cloneNode() as HTMLLinkElement);
    icons.forEach(link => {
      link.removeAttribute("type");
      link.removeAttribute("sizes");
      link.href = agencyIcon;
    });
    return () => icons.forEach((link, index) => link.replaceWith(before[index]));
  }, [agencyIcon]);
  return (
    <Helmet>
      <title>{title}</title>
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
      <meta name="description" content={description} />
      <meta name="author" content={name} />
      <meta property="og:site_name" content={name} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content="" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content="" />
    </Helmet>
  );
}

const card = "rounded-xl border border-border bg-card p-4 shadow-card sm:p-5";

function Flight({ flight }: { flight: TripFlight }) {
  const label = flight.leg ? `Flight ${flight.leg}` : flight.direction === "return" ? "Return" : "Outbound";
  const details = [flight.duration, flight.stops, flight.cabin, flight.baggage.startsWith("Baggage") ? flight.baggage : `Baggage: ${flight.baggage}`, flight.meal].filter(Boolean);
  const end = (code: string, city: string | null | undefined, when: string | null | undefined, terminal: string | null | undefined, align: string) => (
    <div className={`min-w-0 ${align}`}>
      <p className="text-xl font-bold leading-tight text-foreground">{clock(when) || "—"}</p>
      <p className="truncate text-sm font-semibold text-foreground" title={city ? `${code} · ${city}` : code}>{city ? `${code} · ${city}` : code}</p>
      <p className="text-sm text-muted-foreground">{day(when)}</p>
      {terminal && <p className="text-sm text-muted-foreground">Terminal {terminal}</p>}
    </div>
  );
  return (
    <li className="flex min-w-0 flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <div className="flex min-w-0 items-center gap-3">
        {(flight.airline_code || flight.airline_name) && (
          <AirlineLogo airline={flight.airline_name ?? flight.airline_code ?? ""} flightNumber={flight.flight_number ?? undefined} code={flight.airline_code} className="h-10 w-10 shrink-0 rounded-md" />
        )}
        <p className="min-w-0 break-words text-base font-bold text-foreground">
          {[flight.airline_name, flight.flight_number].filter(Boolean).join(" ") || "Flight"}
        </p>
      </div>
      <div className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-start gap-3">
        {end(flight.origin, flight.origin_city, flight.departure_local, flight.departure_terminal, "")}
        <Plane aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
        {end(flight.destination, flight.destination_city, flight.arrival_local, flight.arrival_terminal, "text-right")}
      </div>
      <p className="min-w-0 break-words text-sm text-muted-foreground">{details.join(" · ")}</p>
    </li>
  );
}

function Hotel({ hotel }: { hotel: NonNullable<PublicTrip["hotel"]> }) {
  const rows: [string, string][] = [
    ["Check-in", day(hotel.check_in)], ["Check-out", day(hotel.check_out)], ["Nights", String(hotel.nights)], ["Rooms", String(hotel.rooms)],
    ["Room", hotel.room ?? ""], ["Board", hotel.board ?? ""],
  ];
  return (
    <section aria-labelledby="trip-hotel" className={card}>
      <h2 id="trip-hotel" className="min-w-0 break-words font-display text-lg font-bold text-foreground">{hotel.name}</h2>
      {(hotel.address || hotel.city) && <p className="min-w-0 break-words text-sm text-muted-foreground">{[hotel.address, hotel.city].filter(Boolean).join(", ")}</p>}
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {rows.filter(([, value]) => value).map(([name, value]) => (
          <div key={name} className="min-w-0"><dt className="text-sm text-muted-foreground">{name}</dt><dd className="break-words text-sm font-semibold text-foreground">{value}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function Contact({ brand }: { brand: PublicTrip["brand"] }) {
  const items = [
    { Icon: Phone, value: brand.phone, href: `tel:${(brand.phone ?? "").replace(/[^+\d]/g, "")}` },
    { Icon: Mail, value: brand.email, href: `mailto:${brand.email}` },
    // Only a web address becomes a link: the website is whatever the agency typed.
    { Icon: Globe, value: brand.website, href: /^https?:\/\//i.test(brand.website ?? "") ? brand.website! : `https://${brand.website}` },
  ].filter(item => item.value);
  if (items.length === 0) return null;
  return (
    <footer aria-label={`Contact ${brand.name}`} className="border-t border-border pt-4">
      <p className="min-w-0 break-words text-sm font-bold text-foreground">{brand.name}</p>
      <ul className="mt-1 flex min-w-0 flex-col sm:flex-row sm:flex-wrap sm:gap-x-6">
        {items.map(({ Icon, value, href }) => (
          <li key={href} className="min-w-0">
            <a href={href} className="flex min-h-11 min-w-0 items-center gap-2 rounded-md text-sm text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...(href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 break-all">{value}</span>
            </a>
          </li>
        ))}
      </ul>
    </footer>
  );
}

function Shell({ children, brand }: { children: React.ReactNode; brand?: PublicTrip["brand"] }) {
  const [logoFailed, setLogoFailed] = useState(false);
  return (
    <div className="min-h-screen bg-muted/20">
      <Head brand={brand} />
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <h1 className="min-w-0 font-display text-2xl font-bold text-foreground">Your trip</h1>
          {brand?.agency && (brand.logo && !logoFailed
            ? <img src={brand.logo} alt={brand.name} className="h-12 w-32 shrink-0 object-contain object-right sm:w-40" onError={() => setLogoFailed(true)} />
            : <span className="min-w-0 truncate text-sm font-semibold text-foreground" title={brand.name}>{brand.name}</span>)}
        </div>
        {children}
      </div>
    </div>
  );
}

export default function TripPage() {
  // The token is the part after "#": the browser never sends it to a web server or in a Referer.
  const token = useLocation().hash.slice(1);
  const [trip, setTrip] = useState<PublicTrip | null>(null);
  const [problem, setProblem] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<"pdf" | "png" | null>(null);
  const [fileProblem, setFileProblem] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setTrip(null);
    setSlow(false);
    setFileProblem("");
    setProblem(token ? null : 404);
    if (!token) return;
    const timer = window.setTimeout(() => setSlow(true), 1_000);
    fetchPublicTrip(token, controller.signal)
      .then(setTrip)
      .catch(error => { if (!controller.signal.aborted) setProblem(error instanceof TripLinkError ? error.status : 0); })
      .finally(() => window.clearTimeout(timer));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [token, attempt]);

  const download = async (format: "pdf" | "png") => {
    setSaving(format);
    setFileProblem("");
    try {
      saveFile(await fetchPublicTripDocument(token, format), `${trip?.document ?? "itinerary"}.${format}`);
    } catch (error) {
      const status = error instanceof TripLinkError ? error.status : 0;
      if (status === 404) { setTrip(null); setProblem(404); }
      else setFileProblem(status === 429 ? "Too many requests. Wait a minute and try again." : "The download didn't work. Try again.");
    } finally {
      setSaving(null);
    }
  };

  // A link that can't be opened has no known sender, so it is drawn without anyone's header.
  if (problem !== null) {
    const retry = problem !== 404;
    return (
      <main id="main-content" className="min-w-0"><Shell>
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-foreground">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <p className="min-w-0 break-words">
            {problem === 404 ? "This page is not available. Ask the person who sent you the link for a new one."
              : problem === 429 ? "Too many requests. Wait a minute and try again."
                : "We couldn't open this page right now. Check your connection and try again."}
          </p>
        </div>
        {retry && <Button className="min-h-11 rounded-xl" onClick={() => setAttempt(value => value + 1)}>Try again</Button>}
      </Shell></main>
    );
  }

  if (!trip) {
    return (
      <main id="main-content" className="min-w-0"><Shell>
        {slow ? (
          <div aria-busy="true" aria-label="Loading your trip" className="space-y-3">
            <Skeleton className="h-16 rounded-xl" /><Skeleton className="h-56 rounded-xl" /><Skeleton className="h-20 rounded-xl" />
          </div>
        ) : <p role="status" className="sr-only">Loading your trip</p>}
      </Shell></main>
    );
  }

  const name = trip.document === "eticket" ? "E-ticket" : "Itinerary";
  const page = (
    <Shell brand={trip.brand}>
      <section aria-label="Booking" className={card}>
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {([["Booking ref", trip.reference], ["Airline PNR", trip.pnr], ["Status", trip.status]] as const).filter(([, value]) => value).map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="flex items-center gap-1.5 break-all text-base font-bold text-foreground">
                {label === "Status" && <Info aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}{value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {trip.hotel && <Hotel hotel={trip.hotel} />}
      {!!trip.flights?.length && (
        <section aria-labelledby="trip-flights" className={card}>
          <h2 id="trip-flights" className="font-display text-lg font-bold text-foreground">Flights</h2>
          <ul className="mt-3 divide-y divide-border">{trip.flights.map((flight, index) => <Flight key={index} flight={flight} />)}</ul>
          <p className="mt-3 text-sm text-muted-foreground">Flight times are local at each airport.</p>
        </section>
      )}
      {!!trip.passengers?.length && (
        <section aria-labelledby="trip-passengers" className={card}>
          <h2 id="trip-passengers" className="font-display text-lg font-bold text-foreground">Passengers</h2>
          <ul className="mt-2 divide-y divide-border">
            {trip.passengers.map((passenger, index) => (
              <li key={index} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
                <span className="min-w-0 break-words font-semibold text-foreground">{passenger.name}</span>
                <span className="text-muted-foreground">{[passenger.type, passenger.ticket_number ? `Ticket ${passenger.ticket_number}` : ""].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {trip.document && (
        <section aria-label={name} className={`flex flex-wrap gap-2 ${card}`}>
          {(["pdf", "png"] as const).map(format => (
            <Button key={format} variant={format === "pdf" ? "default" : "outline"} className="min-h-11 rounded-xl" disabled={saving !== null} onClick={() => void download(format)}>
              {saving === format ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Download aria-hidden="true" className="mr-2 h-4 w-4" />}
              {saving === format ? "Preparing…" : `Download ${name.toLowerCase()} (${format === "pdf" ? "PDF" : "image"})`}
            </Button>
          ))}
          {fileProblem && <p role="alert" className="basis-full text-sm text-destructive">{fileProblem}</p>}
        </section>
      )}
      {trip.brand.agency && <Contact brand={trip.brand} />}
    </Shell>
  );
  return trip.brand.agency
    ? <main id="main-content" className="min-w-0"><PageErrorBoundary>{page}</PageErrorBoundary></main>
    : <PublicLayout>{page}</PublicLayout>;
}
