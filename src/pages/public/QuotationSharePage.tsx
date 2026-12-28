import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Download, Loader2 } from "lucide-react";
import { Helmet } from "react-helmet-async";
import { SEO } from "@/components/SEO";
import { PageErrorBoundary } from "@/components/PageErrorBoundary";
import { PublicLayout } from "@/components/public/PublicLayout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentFrame } from "@/components/DocumentFrame";
import { saveFile } from "@/lib/admin-bookings/api";
import { fetchPublicQuotation, fetchPublicQuotationImages, fetchPublicQuotationPage, fetchPublicQuotationPdf, quotationProblemMessage, type PublicQuotation } from "@/lib/public-quotation";

// The page a quotation's share link opens: one quotation, read-only, no sign-in. The gateway decides what a customer sees;
// nothing here computes a price or adds supplier details.
// An agency's quotation (the gateway sends agency_contact) carries the agency's name, logo and filled-in contact details and
// none of Travelian's (issue 373). Until the quotation is loaded its sender is unknown, so no header or footer is drawn.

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

function Shell({ children, logoUrl, agency }: { children: React.ReactNode; logoUrl?: string | null; agency?: string }) {
  return (
    <div className="min-h-screen bg-muted/20">
      {agency === undefined
        ? <SEO title="Your fare quotation | Travelian" description="A fare quotation shared with you by Travelian." noIndex />
        : <AgencyHead name={agency} logoUrl={logoUrl} />}
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-8 sm:px-6">
        <h1 className="min-w-0 font-display text-2xl font-bold text-foreground">Fare quotation</h1>
        {children}
      </div>
    </div>
  );
}

export default function QuotationSharePage() {
  const { token = "" } = useParams();
  const [quotation, setQuotation] = useState<PublicQuotation | null>(null);
  const [html, setHtml] = useState("");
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
    setHtml("");
    Promise.all([fetchPublicQuotation(token, controller.signal), fetchPublicQuotationPage(token, controller.signal)])
      .then(([loaded, page]) => { setQuotation(loaded); setHtml(page); })
      .catch(error => { if (!controller.signal.aborted) setProblem(quotationProblemMessage(error)); })
      .finally(() => window.clearTimeout(timer));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [token]);

  const download = async (kind: "image" | "pdf") => {
    setSaving(kind);
    setFileProblem("");
    try {
      const name = quotation?.agency_contact ? "fare-quotation" : "Travelian-fare-quotation";
      if (kind === "pdf") saveFile(await fetchPublicQuotationPdf(token), `${name}.pdf`);
      else {
        const images = await fetchPublicQuotationImages(token);
        images.forEach((image, index) => saveFile(image, `${name}${images.length > 1 ? `-page-${index + 1}` : ""}.png`));
      }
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

  const agency = quotation.agency_contact ? quotation.quoted_by : undefined;
  const page = (
    <Shell agency={agency} logoUrl={quotation.logo_url}>
      {status && (
        <p role="status" className={`flex items-center gap-2 rounded-xl border p-3 text-sm font-medium text-foreground ${status.tone}`}>
          <status.Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 break-words">{status.text}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void download("image")} disabled={saving !== null} className="min-h-11 rounded-xl">
          {saving === "image" ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" /> : <Download aria-hidden="true" className="mr-2 h-4 w-4" />}
          {saving === "image" ? "Preparing image…" : "Download image"}
        </Button>
        <Button variant="outline" onClick={() => void download("pdf")} disabled={saving !== null} className="min-h-11 rounded-xl">
          {saving === "pdf" ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" /> : <Download aria-hidden="true" className="mr-2 h-4 w-4" />}
          {saving === "pdf" ? "Preparing PDF…" : "Download PDF"}
        </Button>
        {fileProblem && <p role="alert" className="basis-full text-sm text-destructive">{fileProblem}</p>}
      </div>
      <DocumentFrame html={html} title={`Quotation from ${quotation.quoted_by}`} className="rounded-xl border border-border shadow-card" />
    </Shell>
  );
  return agency
    ? <main id="main-content" className="min-w-0"><PageErrorBoundary>{page}</PageErrorBoundary></main>
    : <PublicLayout>{page}</PublicLayout>;
}
