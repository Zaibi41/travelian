// A Travel Partner sign-up registers an agency (a pending application the Travelian team reviews). The
// gateway needs the person's own token for that, so the details typed on the sign-up form are kept in this
// browser and sent on the first sign-in after the email is verified. The gateway decides everything else.

import { gatewayPost, GatewayError } from "@/lib/gateway/client";

const STORAGE_KEY = "travelian.partner.application.v1";

export interface PendingPartnerApplication {
  agencyName: string;
  contactName: string;
  contactPhone: string;
}

type Stored = Record<string, PendingPartnerApplication>;

const keyFor = (email: string) => email.trim().toLowerCase();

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

/** Sends the agency application kept for this email, once. Kept for the next sign-in when it fails (offline,
 *  gateway down); dropped when the gateway says an application already exists. Never throws. */
export async function submitPendingPartnerApplication(email: string): Promise<boolean> {
  const key = keyFor(email);
  const stored = read();
  const pending = stored[key];
  if (!pending) return false;
  const finish = () => { const { [key]: _done, ...rest } = read(); write(rest); };
  try {
    await gatewayPost("/v1/agencies/applications", {
      agency_name: pending.agencyName,
      contact_email: email.trim(),
      contact_name: pending.contactName,
      contact_phone: pending.contactPhone,
    });
    finish();
    return true;
  } catch (error) {
    if (error instanceof GatewayError && error.status === 409) finish();
    return false;
  }
}
