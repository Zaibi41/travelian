// Centralised customer-facing contact info for Travelian.
// The built-in details (Website > Branding can replace them); consumed by the public navbar, footer, floating WhatsApp button and inline CTAs.

export const SUPPORT_PHONE_DISPLAY = "+92 324 4440014";
export const SUPPORT_PHONE_TEL = "+923244440014";
export const SUPPORT_WHATSAPP_DIGITS = "923244440014";
export const SUPPORT_EMAIL = "info@travelian.pk";

// The WhatsApp number in use: Website > Branding's once the gateway answers (src/lib/site-switches.ts), the built-in one
// until then. A component that shows a WhatsApp link also calls useSiteContact(), so the link updates when it arrives.
let whatsappDigits = SUPPORT_WHATSAPP_DIGITS;
export function setWhatsappDigits(digits?: string | null) {
  whatsappDigits = digits || SUPPORT_WHATSAPP_DIGITS;
}

export function whatsappUrl(message?: string) {
  const base = `https://wa.me/${whatsappDigits}`;
  if (!message) return base;
  return `${base}?text=${encodeURIComponent(message)}`;
}

export function whatsappUrlFor(phoneDigits: string, message?: string) {
  const digits = (phoneDigits || "").replace(/\D/g, "");
  const target = digits || SUPPORT_WHATSAPP_DIGITS;
  const base = `https://wa.me/${target}`;
  if (!message) return base;
  return `${base}?text=${encodeURIComponent(message)}`;
}

export const SUPPORT_ADDRESS = "589-J2, Johar Town, Lahore";
// The public site's address: VITE_SITE_URL, else the production site (also used by scripts/generate-sitemap.ts,
// where import.meta.env doesn't exist, hence the optional access).
export const SITE_URL = (import.meta.env?.VITE_SITE_URL?.trim() || "https://travelian.pk").replace(/\/+$/, "");
export const SITE_DISPLAY = "www.travelian.pk";
export const SOCIAL_LINKS = [
  { id: "facebook", label: "Facebook", href: "https://www.facebook.com/Travelian.pk/" },
  { id: "instagram", label: "Instagram", href: "https://www.instagram.com/travelian.pk/" },
  { id: "youtube", label: "YouTube", href: "https://www.youtube.com/@Travelianpk" },
  { id: "tiktok", label: "TikTok", href: "https://www.tiktok.com/@travelian.pk" },
] as const;
