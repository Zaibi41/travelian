// A Travel Partner sign-up registers an agency (a pending application the Travelian team reviews). The
// gateway needs the person's own token for that, so the details typed on the sign-up form are kept in this
// browser and sent on the first sign-in after the email is verified. The gateway decides everything else.

import { gatewayPost, GatewayError } from "@/lib/gateway/client";
import type { AuthSession } from "@/lib/auth-session";

const STORAGE_KEY = "travelian.partner.application.v1";

export interface PendingPartnerApplication {
  agencyName: string;
  contactName: string;
  contactPhone: string;
}

type Stored = Record<string, PendingPartnerApplication>;

const keyFor = (email: string) => email.trim().toLowerCase();

/** The gateway takes a phone as "+" and digits only (e.g. +923001234567); people type spaces, dashes and brackets. */
export function partnerPhoneForGateway(value: string): string {
  const text = value.trim();
  return (text.startsWith("+") ? "+" : "") + text.replace(/\D/g, "");
}

export const isPartnerPhoneValid = (value: string) => /^\+[1-9][0-9]{1,14}$/.test(partnerPhoneForGateway(value));

function read(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) as Stored : {};
  } catch {
    return {};
  }
}

function write(value: Stored) {
  try {
    if (Object.keys(value).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Sign-up still works if storage is unavailable.
  }
}

export function rememberPartnerApplication(email: string, application: PendingPartnerApplication) {
  const key = keyFor(email);
  if (key) write({ ...read(), [key]: application });
}

/** Sends the agency application once: the details in the sign-in token (any browser) or, failing that, the ones kept
 *  in this browser at sign-up. Kept for the next sign-in when it fails (offline, gateway down); the gateway answers
 *  409 once an application exists, which ends it. Never throws. */
export async function submitPendingPartnerApplication(session: Pick<AuthSession, "email" | "name" | "agencyApplication">): Promise<boolean> {
  const email = session.email;
  const key = keyFor(email);
  const stored = read()[key];
  const pending = session.agencyApplication
    ? { agencyName: session.agencyApplication.agencyName, contactName: session.name || email, contactPhone: session.agencyApplication.contactPhone }
    : stored;
  if (!pending) return false;
  const finish = () => { const { [key]: _done, ...rest } = read(); write(rest); };
  try {
    await gatewayPost("/v1/agencies/applications", {
      agency_name: pending.agencyName,
      contact_email: email.trim(),
      contact_name: pending.contactName,
      contact_phone: partnerPhoneForGateway(pending.contactPhone),
    });
    finish();
    return true;
  } catch (error) {
    if (error instanceof GatewayError && error.status === 409) finish();
    return false;
  }
}
