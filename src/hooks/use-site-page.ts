import { useEffect, useState } from "react";
import { defaultTexts, type SitePageSlug, type SiteTexts } from "@/lib/site-text";
import { getSitePage } from "@/lib/public-booking";

/** A public page's text: the edited text from the gateway, else the built-in text. Every field always has text. */
export function useSitePage(slug: SitePageSlug, umrah = false): SiteTexts {
  const [edited, setEdited] = useState<SiteTexts | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getSitePage(slug, controller.signal).then(page => setEdited(page?.content ?? null)).catch(() => undefined);
    return () => controller.abort();
  }, [slug]);
  const texts = defaultTexts(slug, umrah);
  for (const key of Object.keys(texts)) if (typeof edited?.[key] === "string" && edited[key].trim()) texts[key] = edited[key];
  return texts;
}
