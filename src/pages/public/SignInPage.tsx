import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Mail, X } from "lucide-react";
import { toast } from "sonner";
import { completeNewPassword, completeTotpSignIn, signInWithPassword } from "@/lib/cognito-auth";
import { totpError } from "@/lib/totp";
import { TotpCodeField } from "@/components/security/TotpCodeField";
import { canSwitchRoles, roleForSession } from "@/lib/role-mapping";
import { currentPortal, portalUrl, signInMove } from "@/lib/portal";
import { useRole } from "@/contexts/RoleContext";
import { PasswordInput } from "@/components/PasswordInput";
import { AuthAside } from "@/components/public/AuthAside";
import { AuthHelpLinks } from "@/components/public/AuthHelpLinks";
import { EXPIRED_MESSAGE, EXPIRED_REASON, safeReturnPath, signInDecision, type SignInDecision } from "@/lib/auth-guard";
import { clearSession, getSession, type AuthSession } from "@/lib/auth-session";
import { submitPendingPartnerApplication } from "@/lib/partner-application";
import { partnerSignInBlock } from "@/lib/agency-application";
import { renewSession } from "@/lib/session-renewal";
import { SEO } from "@/components/SEO";
import { readSignInNotice, SIGN_IN_NOTICE_TEXT } from "@/lib/sign-in-notice";
import { TEMPORARY_PREFIX, temporaryPasswordStatus, updateTemporaryPassword } from "@/lib/temporary-password";


/** How long sign-in waits for the gateway (the partner application and the role) before it goes on with the token's role. */
const GATEWAY_WAIT_MS = 8000;

/** The answer, or `fallback` once `ms` has passed: a gateway that accepts the connection and then stalls must not keep the button spinning. */
function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>(resolve => {
    const timer = setTimeout(() => resolve(fallback), Math.max(0, ms));
    promise.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(fallback); });
  });
}

export default function SignInPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  // Sent by /register in router state (never the URL); read once, so a later visit starts clean.
  const [notice, setNotice] = useState(() => readSignInNotice(location.state));
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!notice) return;
    headingRef.current?.focus();
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  const { setCurrentRole, refreshAccess } = useRole();
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const [errors, setErrors] = useState({ email: "", password: "" });
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [newPassword, setNewPassword] = useState({ first: "", again: "", error: "" });
  /** Non-null while the authenticator code is asked (after the password). */
  const [totp, setTotp] = useState<{ code: string; error: string } | null>(null);

  /** The password just typed, kept only while "Update your password" may need it (issue 426). */
  const typed = useRef("");
  /** Non-null while a staff-issued temporary password is offered for update. */
  const [update, setUpdate] = useState<{ session: AuthSession; first: string; again: string; error: string } | null>(null);

  const finish = async (session: AuthSession, later = false) => {
    const role = roleForSession(session);
    // One shared deadline for everything asked of the gateway below.
    const deadline = Date.now() + GATEWAY_WAIT_MS;
    const left = () => deadline - Date.now();
    // A temporary password from Travelian staff is offered for update at every sign-in until it is changed.
    const temporary = later ? null : await within(temporaryPasswordStatus(session.accessToken), left(), null);
    if (temporary?.expired) {
      clearSession();
      typed.current = "";
      setLoading(false);
      setChoosing(false);
      setTotp(null);
      setServerError("Your temporary password has expired. Ask Travelian to reset it.");
      return;
    }
    if (temporary?.must_change && typed.current) {
      setLoading(false);
      setChoosing(false);
      setTotp(null);
      setUpdate({ session, first: "", again: "", error: "" });
      return;
    }
    typed.current = "";
    if (role === "customer") {
      // A Travel Partner whose agency is not approved yet cannot sign in: send the request kept at sign-up first, then
      // check it. (An approved Agency Owner has no Cognito group yet; the gateway's role is applied after sign-in.)
      await within(submitPendingPartnerApplication(session), left(), false);
      const blocked = await within(partnerSignInBlock(), left(), null);
      if (blocked) {
        clearSession();
        setLoading(false);
        // Back to the sign-in view (after a first-sign-in password change the password form is showing, and it has no place for this).
        setChoosing(false);
        setTotp(null);
        setNewPassword({ first: "", again: "", error: "" });
        setServerError(blocked);
        return;
      }
    } else {
      void submitPendingPartnerApplication(session);
    }
    // The role comes from the gateway (the token's groups don't know an approved Travel Partner or someone added by an
    // agency owner), so ask for it BEFORE going anywhere: the button keeps spinning, and the person lands once, in the
    // right place. When the gateway can't be read (down, or no answer within the wait), the token's role stands in; the
    // admin still loads the gateway's role afterwards.
    const gatewayRole = await within(refreshAccess(), left(), null);
    if (!gatewayRole && role) setCurrentRole(role);
    toast.success("Welcome back");
    // Only a relative path inside /admin is followed (no other site, //host or javascript:).
    const remembered = safeReturnPath(searchParams.get("redirect"));
    const to = remembered ?? (gatewayRole === "customer" ? "/admin/customer" : "/admin");
    // With the three addresses on, go straight to the account's own one (PortalGate's rule for the role).
    const portal = currentPortal();
    const page = new URL(to, window.location.origin);
    const move = portal ? signInMove(portal, page.pathname, canSwitchRoles(session) ? role : gatewayRole) : null;
    const url = move && portalUrl(move.portal, { pathname: move.path, search: page.search, hash: page.hash }, undefined, window.location.protocol);
    if (url) {
      window.location.replace(url);
      return;
    }
    navigate(to, { replace: true });
  };

  const choosePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newPassword.first.length < 8) return setNewPassword(current => ({ ...current, error: "Choose a password of at least 8 characters." }));
    if (newPassword.first !== newPassword.again) return setNewPassword(current => ({ ...current, error: "The two passwords don't match." }));
    setLoading(true);
    try {
      await finish(await completeNewPassword(newPassword.first));
    } catch (error) {
      setLoading(false);
      setNewPassword(current => ({ ...current, error: error instanceof Error ? error.message : "The password couldn't be set. Try again." }));
    }
  };
  const updatePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!update || submitting.current) return;
    if (update.first.length < 8) return setUpdate({ ...update, error: "Choose a password of at least 8 characters." });
    if (update.first !== update.again) return setUpdate({ ...update, error: "The two passwords don't match." });
    submitting.current = true;
    setLoading(true);
    try {
      await updateTemporaryPassword(typed.current, update.first);
      toast.success("Password updated");
      await finish(update.session, true);
    } catch (error) {
      setLoading(false);
      setUpdate({ ...update, error: error instanceof Error ? error.message : "The password couldn't be set. Try again." });
    } finally {
      submitting.current = false;
    }
  };
  const updateLater = async () => {
    if (!update || submitting.current) return;
    submitting.current = true;
    setLoading(true);
    try {
      await finish(update.session, true);
    } finally {
      submitting.current = false;
    }
  };
  const [serverError, setServerError] = useState("");
  const verifyCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!totp || submitting.current) return;
    if (totp.code.length !== 6) return setTotp({ ...totp, error: "Enter the 6 digits shown in your app." });
    submitting.current = true;
    setLoading(true);
    try {
      await finish(await completeTotpSignIn(totp.code));
    } catch (error) {
      setLoading(false);
      const failed = totpError(error);
      if (failed.restart) {
        setTotp(null);
        setServerError(failed.message);
      } else setTotp({ code: "", error: failed.message });
    } finally {
      submitting.current = false;
    }
  };
  // Decided before the first render, so the form never flashes for someone already signed in.
  const [gate, setGate] = useState<SignInDecision>(() => signInDecision(getSession(), searchParams.get("redirect")));

  useEffect(() => {
    if (gate.kind === "form") {
      const stale = getSession();
      if (stale) clearSession();                    // expired, no refresh token: nothing to keep
      return undefined;
    }
    if (gate.kind !== "refresh") return undefined;
    let live = true;
    void renewSession().then(ok => {
      if (!live) return;
      if (!ok) clearSession();
      setGate(ok ? signInDecision(getSession(), searchParams.get("redirect")) : { kind: "form" });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decided once per visit
  }, [gate.kind]);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const email = String(form.get("email") || "");
    const password = String(form.get("password") || "");
    const emailInput = formElement.elements.namedItem("email") as HTMLInputElement;
    const nextErrors = {
      email: !email ? "Enter your email address." : emailInput.validity.typeMismatch ? "Enter a valid email address." : "",
      password: !password ? "Enter your password." : "",
    };
    setErrors(nextErrors);
    setServerError("");
    if (nextErrors.email || nextErrors.password) {
      (formElement.elements.namedItem(nextErrors.email ? "email" : "password") as HTMLInputElement).focus();
      return;
    }
    try {
      submitting.current = true;
      setLoading(true);
      typed.current = password;
      await finish(await signInWithPassword(email, password));
    } catch (error) {
      setLoading(false);
      if ((error as { code?: string })?.code === "TOTP_REQUIRED") {
        setTotp({ code: "", error: "" });
        setServerError("");
        return;
      }
      if ((error as { code?: string })?.code === "NEW_PASSWORD_REQUIRED") {
        // A temporary password from Travelian staff may be updated later, but Cognito gives no session until a password
        // is set: keep this one for now; the gateway still counts it as temporary and expires it.
        if (password.startsWith(TEMPORARY_PREFIX)) {
          setLoading(true);
          try {
            await finish(await completeNewPassword(password));
          } catch (failure) {
            setLoading(false);
            setServerError(failure instanceof Error ? failure.message : "Sign in failed. Please try again.");
          }
          return;
        }
        // An invited person's first sign-in with the emailed temporary password: they choose their own now.
        setChoosing(true);
        setServerError("");
        return;
      }
      if ((error as { code?: string })?.code === "PasswordResetRequiredException") {
        // Travelian staff reset this password: Cognito emailed a code; the reset page takes it and the new password.
        setResetFor(email.trim().toLowerCase());
        setServerError("");
        return;
      }
      const message = error instanceof Error ? error.message : "Sign in failed. Please try again.";
      setServerError(message);
      toast.error(message);
    } finally {
      submitting.current = false;
    }
  };

  if (gate.kind === "go") return <Navigate to={gate.to} replace />;
  if (gate.kind === "refresh") return <p role="status" className="sr-only">Checking your session…</p>;

  return (
    <div data-auth-page className="flex-1 travelian-hero-background">
      <SEO title="Sign In | Travelian" description="Sign in to your Travelian account to manage flights, group tickets and hotel bookings." noIndex />
      <div className="flex items-start justify-center px-4 py-6 sm:px-6 sm:py-8">
        <Card className="w-full max-w-[880px] shrink-0 overflow-hidden rounded-xl border border-border/60 bg-white shadow-md">
          <CardContent className="grid p-0 lg:grid-cols-[44fr_56fr]">
            <AuthAside variant="minimal" eyebrowSize="text-xs" eyebrow="Member access" title="Welcome back" description="Manage your trips, bookings and account from one place." />
            <div className="px-6 py-8 sm:px-10 sm:py-10">
              <h1 ref={headingRef} tabIndex={-1} className="font-display text-2xl font-semibold tracking-tight text-foreground focus:outline-none">Sign in to Travelian</h1>
              <p className="mt-2 text-sm text-muted-foreground">Access your bookings and account.</p>
              <div aria-live="polite">
                {notice && (
                  <div className="mt-4 flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/5 py-2 pl-3 pr-1 text-sm text-foreground">
                    <p className="min-w-0 flex-1 py-1.5">{SIGN_IN_NOTICE_TEXT[notice.kind]}</p>
                    <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" aria-hidden="true" /></button>
                  </div>
                )}
              </div>
              {searchParams.get("reason") === EXPIRED_REASON && (
                <p role="status" className="mt-4 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm text-foreground">{EXPIRED_MESSAGE}</p>
              )}

              {update ? (
                <form onSubmit={updatePassword} noValidate aria-busy={loading} className="mt-7 flex flex-col gap-4">
                  <h2 className="font-display text-lg font-semibold text-foreground">Update your password</h2>
                  <p role="status" className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm text-foreground">You signed in with a temporary password. Choose your own now, or do it later.</p>
                  <div>
                    <label htmlFor="update-password" className="text-sm font-medium text-foreground">New password</label>
                    <PasswordInput id="update-password" autoComplete="new-password" value={update.first} onChange={event => setUpdate({ ...update, first: event.target.value, error: "" })}
                      aria-describedby="update-password-hint" className="mt-1.5 h-12 rounded-lg bg-white pr-12" />
                    <p id="update-password-hint" className="pt-1 text-xs leading-5 text-muted-foreground">At least 8 characters, with upper- and lowercase letters and a number.</p>
                  </div>
                  <div>
                    <label htmlFor="update-password-again" className="text-sm font-medium text-foreground">New password again</label>
                    <PasswordInput id="update-password-again" autoComplete="new-password" value={update.again} onChange={event => setUpdate({ ...update, again: event.target.value, error: "" })} className="mt-1.5 h-12 rounded-lg bg-white pr-12" />
                  </div>
                  <p role="alert" className="min-h-6 text-sm leading-5 text-destructive">{update.error}</p>
                  <Button type="submit" disabled={loading} className="h-12 w-full rounded-lg text-sm font-semibold">
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{loading ? "Please wait…" : "Update password"}
                  </Button>
                  <Button type="button" variant="outline" disabled={loading} onClick={() => void updateLater()} className="h-12 w-full rounded-lg text-sm font-semibold">Update later</Button>
                </form>
              ) : totp ? (
                <form onSubmit={verifyCode} noValidate aria-busy={loading} className="mt-7 flex flex-col gap-4">
                  <p role="status" className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm text-foreground">Open your authenticator app and enter the code for Travelian.</p>
                  <TotpCodeField id="totp-code" autoFocus value={totp.code} invalid={!!totp.error} onChange={code => setTotp({ code, error: "" })} />
                  <p id="totp-code-error" role="alert" className="min-h-6 text-sm leading-5 text-destructive">{totp.error}</p>
                  <Button type="submit" disabled={loading} className="h-12 w-full rounded-lg text-sm font-semibold">
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{loading ? "Checking…" : "Verify and sign in"}
                  </Button>
                  <p className="text-xs leading-5 text-muted-foreground">Lost your phone? Contact Travelian to have your authenticator reset.</p>
                  <button type="button" disabled={loading} onClick={() => setTotp(null)} className="min-h-11 rounded text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Back to sign in</button>
                </form>
              ) : choosing ? (
                <form onSubmit={choosePassword} noValidate aria-busy={loading} className="mt-7 flex flex-col gap-4">
                  <p role="status" className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm text-foreground">Welcome to Travelian. Choose your own password to finish signing in.</p>
                  <div>
                    <label htmlFor="new-password" className="text-sm font-medium text-foreground">New password</label>
                    <PasswordInput id="new-password" autoComplete="new-password" value={newPassword.first} onChange={event => setNewPassword(current => ({ ...current, first: event.target.value }))}
                      aria-describedby="new-password-hint" className="mt-1.5 h-12 rounded-lg bg-white pr-12" />
                    <p id="new-password-hint" className="pt-1 text-xs leading-5 text-muted-foreground">At least 8 characters, with upper- and lowercase letters, a number and a symbol.</p>
                  </div>
                  <div>
                    <label htmlFor="new-password-again" className="text-sm font-medium text-foreground">New password again</label>
                    <PasswordInput id="new-password-again" autoComplete="new-password" value={newPassword.again} onChange={event => setNewPassword(current => ({ ...current, again: event.target.value }))} className="mt-1.5 h-12 rounded-lg bg-white pr-12" />
                  </div>
                  <p role="alert" className="min-h-6 text-sm leading-5 text-destructive">{newPassword.error}</p>
                  <Button type="submit" disabled={loading} className="h-12 w-full rounded-lg text-sm font-semibold">
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{loading ? "Saving…" : "Set password and sign in"}
                  </Button>
                </form>
              ) : (
              <form onSubmit={signIn} noValidate aria-busy={loading} className="mt-7">
                <div>
                  <Label htmlFor="email" className="text-sm font-medium">Email</Label>
                  <div className="relative mt-2">
                    <Mail aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input id="email" name="email" type="email" autoComplete="email" defaultValue={searchParams.get("email") ?? notice?.email ?? undefined} placeholder="you@example.com" required aria-invalid={!!errors.email} aria-describedby="email-error" onChange={() => { if (errors.email) setErrors(current => ({ ...current, email: "" })); }} className="h-12 rounded-lg bg-white pl-10" />
                  </div>
                  <p id="email-error" aria-live="polite" className="min-h-6 pt-1 text-xs leading-5 text-destructive">{errors.email}</p>
                </div>
                <div className="mt-2">
                  <Label htmlFor="password" className="text-sm font-medium">Password</Label>
                  <div className="mt-2 [&_button]:right-1 [&_button]:top-0.5 [&_button]:h-11 [&_button]:w-11 [&_button]:rounded-md [&_button]:focus-visible:outline-none [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-ring">
                    <PasswordInput id="password" name="password" autoComplete="current-password" placeholder="Password" required aria-invalid={!!errors.password} aria-describedby="password-error" onChange={() => { if (errors.password) setErrors(current => ({ ...current, password: "" })); }} className="h-12 rounded-lg bg-white pr-12" />
                  </div>
                  <p id="password-error" aria-live="polite" className="min-h-6 pt-1 text-xs leading-5 text-destructive">{errors.password}</p>
                </div>
                <div className="flex justify-end">
                  <Link to="/reset-password" className="-my-1.5 inline-flex min-h-11 items-center rounded text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={event => {
                      const typed = (document.getElementById("email") as HTMLInputElement | null)?.value.trim();
                      if (typed) { event.preventDefault(); navigate(`/reset-password?email=${encodeURIComponent(typed)}`); }
                    }}>
                    Forgot password?
                  </Link>
                </div>
                {resetFor && (
                  <p role="alert" className="mb-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm text-foreground">
                    Your password was reset. We emailed you a code.{" "}
                    <Link to={`/reset-password?email=${encodeURIComponent(resetFor)}&step=code`} className="font-semibold text-primary underline">Enter the code and choose a new password</Link>
                  </p>
                )}
                <p role="alert" className="min-h-6 py-1 text-sm leading-5 text-destructive">{serverError}</p>
                <Button type="submit" disabled={loading} className={`h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 ${loading ? "signin-loading-gradient disabled:opacity-100" : ""}`}>
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {loading ? "Signing in…" : "Sign In"}
                </Button>
              </form>
              )}
              <p className="mt-8 text-center text-sm text-muted-foreground">
                New to Travelian? <Link to="/register" className="-my-3 inline-flex min-h-11 items-center rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Create an account</Link>
              </p>
              <AuthHelpLinks findBooking />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
