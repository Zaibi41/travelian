import { Link } from "react-router-dom";
import { PageHeader } from "@/components/public/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { useSitePage } from "@/hooks/use-site-page";
import { GROUP_FARE_NOTICE } from "@/lib/group-fare-terms";
import { SUPPORT_ADDRESS } from "@/lib/site-config";
import { parseParts, parsePolicy, type SitePageSlug } from "@/lib/site-text";
import { useSiteContact } from "@/lib/site-switches";

const LINK = "font-medium text-primary hover:underline";

function Email() {
  const { email } = useSiteContact();
  return <a href={`mailto:${email}`} className={LINK}>{email}</a>;
}

function PhoneLink() {
  const { phone, phoneTel } = useSiteContact();
  return <a href={`tel:${phoneTel}`} className={LINK}>{phone}</a>;
}

/** Anchors of renamed headings, so links to the old name still land on the section. */
const OLD_ANCHORS: Record<string, string> = { "group-tickets-terms": "group-ticketing-terms" };

/** Policy text as sections (also the preview in Website > Pages). Plain text only: nothing typed becomes HTML. */
export function PolicyText({ body }: { body: string }) {
  return (
    <>
      {parsePolicy(body).map((section, index) => (
        <section key={index} id={section.id} className="space-y-1.5 break-words">
          {section.id && OLD_ANCHORS[section.id] && <span id={OLD_ANCHORS[section.id]} className="block h-0" />}
          {section.heading && <h2 className="font-display text-lg font-bold text-foreground">{section.heading}</h2>}
          {section.paragraphs.map((paragraph, at) => (
            <p key={at} className="whitespace-pre-line">
              {parseParts(paragraph).map((part, i) => part.kind === "text" ? <span key={i}>{part.text}</span>
                : part.kind === "link" ? <Link key={i} to={part.to} className={LINK}>{part.text}</Link>
                  : part.kind === "email" ? <Email key={i} /> : part.kind === "phone" ? <PhoneLink key={i} />
                    : <span key={i}>{GROUP_FARE_NOTICE}</span>)}
            </p>
          ))}
        </section>
      ))}
    </>
  );
}

export function PolicyPage({ slug, title, tagline, questions }: { slug: SitePageSlug; title: string; tagline: string; questions?: string }) {
  const { body } = useSitePage(slug);
  return (
    <>
      <PageHeader title={title} tagline={tagline} />
      <div className="travelian-container py-10">
        <Card className="mx-auto max-w-3xl rounded-2xl border-border/70 shadow-card">
          <CardContent className="space-y-6 p-6 text-sm leading-6 text-muted-foreground sm:p-8">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Effective: {new Date().getFullYear()} · Travelian ({SUPPORT_ADDRESS})
            </p>
            <PolicyText body={body} />
            {questions && (
              <div className="border-t border-border/70 pt-4 text-xs text-muted-foreground">
                {questions} Email <Email /> or call <PhoneLink />.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
