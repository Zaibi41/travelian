/** What /register tells /signin when it sends someone there (kept in router state, never in the URL). */
export type SignInNotice = { kind: "customer" | "partner" | "partner-unsent" | "already-verified"; email?: string };

export const SIGN_IN_NOTICE_TEXT: Record<SignInNotice["kind"], string> = {
  customer: "Your account is verified. Please sign in to continue.",
  partner: "Your email is verified. Your Travel Partner application has been sent to Travelian. We will review it and email you.",
  "partner-unsent": "Your email is verified, but your Travel Partner application has not reached Travelian yet. Sign in to send it.",
  "already-verified": "This account is already verified. Please sign in.",
};

/** Reads the notice from router state; anything else is ignored. */
export function readSignInNotice(state: unknown): SignInNotice | null {
  const notice = (state as { notice?: SignInNotice } | null)?.notice;
  if (!notice || !(notice.kind in SIGN_IN_NOTICE_TEXT)) return null;
  return { kind: notice.kind, email: typeof notice.email === "string" ? notice.email : undefined };
}

/** Cognito's answer when the code is sent for an account that is already confirmed. */
export function isAlreadyVerifiedError(error: unknown): boolean {
  return /current status is CONFIRMED/i.test(error instanceof Error ? error.message : "");
}
