/** What went wrong with an authenticator code, and what to do (travelian#383). Cognito does the checking, expiry and lockout. */
export function totpError(error: unknown): { message: string; restart: boolean } {
  const code = (error as { code?: string })?.code ?? "";
  const text = error instanceof Error ? error.message : "";
  const say = (message: string, restart = false) => ({ message, restart });
  if (/attempts exceeded/i.test(text) || ["LimitExceededException", "TooManyRequestsException", "TooManyFailedAttemptsException"].includes(code)) {
    return say("Too many wrong tries. Wait a few minutes, then try again.", true);
  }
  if (code === "ExpiredCodeException" || /already been used/i.test(text)) {
    return say("That code has expired or was already used. Wait for the next code in your app and enter it.");
  }
  if (code === "CodeMismatchException" || code === "EnableSoftwareTokenMFAException") {
    return say("That code isn't right. Enter the 6 digits your app shows now, and check your phone sets its time automatically.");
  }
  if (/scope/i.test(text)) return say("Sign out, then sign in again with your email and password to set this up.");
  if (code === "SoftwareTokenMFANotFoundException") return say("Authenticator sign-in isn't ready on the server yet. Try again later.");
  if (code === "NotAuthorizedException") return say("This step timed out. Sign in again with your email and password.", true);
  return say(text || "The code couldn't be checked. Check your connection and try again.");
}

/** The address an authenticator app reads from the QR code. */
export const otpauthUri = (email: string, secret: string) =>
  `otpauth://totp/Travelian:${encodeURIComponent(email)}?secret=${secret}&issuer=Travelian`;
