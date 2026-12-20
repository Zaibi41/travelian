// A Travel Partner sign-up registers an agency (a pending application the Travelian team reviews). The gateway
// needs the person's own token for that, so it is sent as soon as the email code is accepted, with a token that
// is never stored (issue 410). The details typed on the sign-up form are also kept in this browser until the
// gateway has them, so the first sign-in sends them if that try failed. The gateway decides everything else.

import { gatewayPost, GatewayError } from "@/lib/gateway/client";
import type { AuthSession } from "@/lib/auth-session";
import { tokensWithoutSigningIn } from "@/lib/cognito-auth";

const STORAGE_KEY = "travelian.partner.application.v1";

export interface PendingPartnerApplication {
  agencyName: string;
  contactName: string;
  contactPhone: string;
}

type Stored = Record<string, PendingPartnerApplication>;

const keyFor = (email: string) => email.trim().toLowerCase();

/** The gateway takes a phone as "+" and digits only (e.g. +923001234567). People type spaces, dashes and brackets, and
 *  earlier sign-ups kept a local number ("0300 0000000", "0092 300 ..."): a leading 00 becomes "+", and a single leading 0
 *  is a Pakistani local number, so it becomes +92. */
export function partnerPhoneForGateway(value: string): string {
  const text = value.trim();
  const digits = text.replace(/\D/g, "");
  if (text.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith("0")) return `+92${digits.slice(1)}`;
  return digits;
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

/** How long the verify step waits for Cognito and the gateway before saying it couldn't send. */
export const SEND_TIMEOUT_MS = 20_000;

function forget(email: string) {
  const { [keyFor(email)]: _done, ...rest } = read();
  write(rest);
}

async function post(email: string, application: PendingPartnerApplication, accessToken?: string, signal?: AbortSignal): Promise<"created" | "exists"> {
  let outcome: "created" | "exists" = "created";
  try {
    const body = {
      agency_name: application.agencyName,
      contact_email: email.trim(),
      contact_name: application.contactName,
      contact_phone: partnerPhoneForGateway(application.contactPhone),
    };
    await (accessToken ? gatewayPost("/v1/agencies/applications", body, { accessToken, signal }) : gatewayPost("/v1/agencies/applications", body));
  } catch (error) {
    // 409: the gateway already has it (e.g. a retry after an answer that was lost).
    if (!(error instanceof GatewayError && error.status === 409)) throw error;
    outcome = "exists";
  }
  forget(email);
  return outcome;
}

/** Right after the email code is accepted. True only when the gateway has the application; on failure the details
 *  stay in this browser for another try or the first sign-in. Never throws. */
export async function sendVerifiedPartnerApplication(email: string, password: string, application: PendingPartnerApplication): Promise<boolean> {
  const signal = AbortSignal.timeout(SEND_TIMEOUT_MS);
  const send = async () => {
    const { accessToken, idToken } = await tokensWithoutSigningIn(email, password);
    await post(email, application, accessToken, signal);
    // The account's verified email and name, which the approval email is sent to. Also sent at every sign-in.
    void gatewayPost("/v1/auth/me/profile", { id_token: idToken }, { accessToken }).catch(() => undefined);
    return true;
  };
  const timedOut = new Promise<boolean>(resolve => signal.addEventListener("abort", () => resolve(false)));
  return Promise.race([send().catch(() => false), timedOut]);
}

/** Sends the agency application once: the details in the sign-in token (any browser) or, failing that, the ones kept
 *  in this browser at sign-up. Kept for the next sign-in when it fails (offline, gateway down); the gateway answers
 *  409 once an application exists, which ends it. Never throws. */
export async function submitPendingPartnerApplication(session: Pick<AuthSession, "email" | "name" | "agencyApplication">): Promise<boolean> {
  const email = session.email;
  const stored = read()[keyFor(email)];
  const pending = session.agencyApplication
    ? { agencyName: session.agencyApplication.agencyName, contactName: session.name || email, contactPhone: session.agencyApplication.contactPhone }
    : stored;
  if (!pending) return false;
  // A number the gateway would refuse (no country code) is never sent: it would fail again on every sign-in.
  if (!isPartnerPhoneValid(pending.contactPhone)) return false;
  try {
    return await post(email, pending) === "created";
  } catch {
    return false;
  }
}
