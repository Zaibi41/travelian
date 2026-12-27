import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { confirmSignUp, signUpWithPassword } from "@/lib/cognito-auth";
import { PasswordInput } from "@/components/PasswordInput";
import { AuthAside } from "@/components/public/AuthAside";
import { AuthHelpLinks } from "@/components/public/AuthHelpLinks";

import { rememberAccountRole } from "@/lib/role-mapping";
import { isPartnerPhoneValid, rememberPartnerApplication, sendVerifiedPartnerApplication } from "@/lib/partner-application";
import type { UserRole } from "@/data/models";
import { SEO } from "@/components/SEO";
import { isAlreadyVerifiedError, SIGN_IN_NOTICE_TEXT, type SignInNotice } from "@/lib/sign-in-notice";

/** How long the success message stays before the page moves to sign-in. */
const REDIRECT_MS = 2000;

function roleForAccountType(accountType: string): UserRole {
  return accountType === "partner" ? "agency_owner" : "customer";
}

export default function RegisterPage() {
  const [loading, setLoading] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");
  const [accountType, setAccountType] = useState("customer");
  const chosenType = accountType;   // register() has its own accountType (read from the form, which the code step does not contain)
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const submitting = useRef(false);
  const navigate = useNavigate();
  const [done, setDone] = useState<SignInNotice | null>(null);

  // A Travel Partner's details for sending the application once the email is verified; memory only, never stored.
  const partner = useRef<Parameters<typeof sendVerifiedPartnerApplication> | null>(null);
  const [sending, setSending] = useState(false);

  const goToSignIn = (notice: SignInNotice) => navigate("/signin", { replace: true, state: { notice } });

  /** True when there is nothing left to send. */
  const sendApplication = async () => {
    if (!partner.current) return true;
    const sent = await sendVerifiedPartnerApplication(...partner.current);
    if (sent) partner.current = null;
    return sent;
  };
  const finish = async (email: string, isPartner: boolean) => {
    const sent = await sendApplication();
    setDone({ kind: !isPartner ? "customer" : sent ? "partner" : "partner-unsent", email });
  };
  const retry = async () => {
    if (!done?.email || sending) return;
    setSending(true);
    if (await sendApplication()) setDone({ kind: "partner", email: done.email });
    setSending(false);
  };

  useEffect(() => {
    // Nothing moves on by itself while the application is unsent: the person needs to read that and try again.
    if (!done || done.kind === "partner-unsent") return undefined;
    const timer = setTimeout(() => goToSignIn(done), REDIRECT_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one redirect per success
  }, [done]);

  const clearError = (field: string) => {
    setErrors(current => ({ ...current, [field]: "" }));
  };

  const register = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const fullName = String(form.get("fullName") || "");
    const email = String(form.get("email") || "");
    const mobile = String(form.get("mobile") || "");
    const password = String(form.get("password") || "");
    const confirmPassword = String(form.get("confirmPassword") || "");
    const accountType = String(form.get("accountType") || "customer");
    const agencyName = String(form.get("agencyName") || "").trim();
    const termsAccepted = form.get("terms") === "on";
    const code = String(form.get("code") || "");
    setServerError("");
    if (!pendingEmail) {
      const nextErrors: Record<string, string> = {
        fullName: !fullName ? "Enter your full name." : "",
        email: !email ? "Enter your email address." : (formElement.elements.namedItem("email") as HTMLInputElement).validity.typeMismatch ? "Enter a valid email address." : "",
        mobile: !mobile.trim() ? "Enter your mobile number." : accountType === "partner" && !isPartnerPhoneValid(mobile) ? "Enter your mobile number with the country code, like +92 300 0000000." : "",
        agencyName: accountType === "partner" && !agencyName ? "Enter your agency name." : "",
        password: !password ? "Enter your password." : "",
        confirmPassword: password !== confirmPassword ? "Passwords do not match." : "",
        terms: !termsAccepted ? "Please accept the Terms and Privacy Policy." : "",
      };
      setErrors(nextErrors);
      const firstInvalid = Object.keys(nextErrors).find(key => nextErrors[key]);
      if (firstInvalid) {
        (formElement.elements.namedItem(firstInvalid) as HTMLInputElement)?.focus();
        return;
      }
    }
    try {
      submitting.current = true;
      setLoading(true);
      if (pendingEmail) {
        try {
          await confirmSignUp(pendingEmail, code);
        } catch (error) {
          if (isAlreadyVerifiedError(error)) {
            await sendApplication();
            goToSignIn({ kind: "already-verified", email: pendingEmail });
            return;
          }
          throw error;
        }
        await finish(pendingEmail, chosenType === "partner");
        return;
      }
      const partnerDetails = accountType === "partner" ? { agencyName, contactPhone: mobile.trim() } : undefined;
      const result = partnerDetails ? await signUpWithPassword(email, password, fullName, partnerDetails) : await signUpWithPassword(email, password, fullName);
      rememberAccountRole(email, roleForAccountType(accountType));
      if (accountType === "partner") {
        const application = { agencyName, contactName: fullName.trim(), contactPhone: mobile.trim() };
        rememberPartnerApplication(email, application);
        partner.current = [email.trim().toLowerCase(), password, application];
      } else partner.current = null;
      if (result.UserConfirmed) {
        await finish(email, accountType === "partner");
      } else {
        setPendingEmail(email);
        toast.success(accountType === "partner" ? "Verification code sent. Partner access will be reviewed after verification." : "Verification code sent to your email.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Signup failed. Please try again.";
      setServerError(message);
      toast.error(message);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <div data-auth-page className="flex-1 travelian-hero-background">
      <SEO title="Create Account | Travelian" description="Create a Travelian customer or partner agency account to manage your travel bookings." noIndex />
      <div className="flex items-start justify-center px-4 py-6 sm:px-6 sm:py-8">
        <Card className="w-full max-w-[880px] shrink-0 overflow-hidden rounded-xl border border-border/60 bg-white shadow-md">
          <CardContent className="grid p-0 lg:grid-cols-[44fr_56fr]">
            <AuthAside variant="minimal" eyebrow="Create account" title="Join Travelian" description="Create your account to manage bookings and access Travelian services." />
            <div className="px-6 py-8 sm:px-8">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Create your Travelian account</h1>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">Set up your account to manage bookings and Travelian services.</p>
              {done ? (
                <div role="status" aria-live="polite" className="mt-6 rounded-lg border border-primary/25 bg-primary/5 p-4">
                  <p className="flex items-start gap-2 text-sm font-medium leading-6 text-foreground">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      {done.kind === "partner" ? SIGN_IN_NOTICE_TEXT.partner
                        : done.kind === "partner-unsent" ? "Your email is verified, but we couldn't send your Travel Partner application to Travelian. Check your connection and try again. Your details are kept, and signing in will also send them."
                          : "Account created. Taking you to sign in…"}
                    </span>
                  </p>
                  {done.kind === "partner-unsent" && (
                    <Button type="button" onClick={() => void retry()} disabled={sending} className="mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                      {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                      {sending ? "Sending…" : "Send application again"}
                    </Button>
                  )}
                  <Button type="button" variant={done.kind === "partner-unsent" ? "outline" : "default"} onClick={() => goToSignIn(done)} disabled={sending}
                    className={done.kind === "partner-unsent" ? "mt-3 h-12 w-full rounded-lg text-sm font-semibold" : "mt-4 h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90"}>Sign in now</Button>
                </div>
              ) : (
              <form onSubmit={register} noValidate aria-busy={loading} className="mt-6 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                {pendingEmail ? (
                  <div className="sm:col-span-2">
                    <Label htmlFor="code" className="text-sm font-medium">Verification code</Label>
                    <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" placeholder="Enter email code" aria-describedby="code-help" className="mt-2 h-12 rounded-lg bg-white" />
                    <p id="code-help" className="mt-2 text-xs text-muted-foreground">We sent a code to {pendingEmail}.</p>
                  </div>
                ) : (
                  <>
                    <div>
                      <Label htmlFor="fullName" className="text-sm font-medium">Full Name</Label>
                      <Input id="fullName" name="fullName" autoComplete="name" placeholder="Your name" required aria-invalid={!!errors.fullName} aria-describedby="fullName-error" onChange={() => clearError("fullName")} className="mt-2 h-12 rounded-lg bg-white" />
                      <p id="fullName-error" aria-live="polite" className="min-h-5 pt-1 text-xs text-destructive">{errors.fullName}</p>
                    </div>
                    <div>
                      <Label htmlFor="email" className="text-sm font-medium">Email</Label>
                      <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required aria-invalid={!!errors.email} aria-describedby="email-error" onChange={() => clearError("email")} className="mt-2 h-12 rounded-lg bg-white" />
                      <p id="email-error" aria-live="polite" className="min-h-5 pt-1 text-xs text-destructive">{errors.email}</p>
                    </div>
                    <div>
                      <Label htmlFor="mobile" className="text-sm font-medium">Mobile Number</Label>
                      <Input id="mobile" name="mobile" type="tel" autoComplete="tel" placeholder="+92 300 0000000" required aria-invalid={!!errors.mobile} aria-describedby="mobile-error" onChange={() => clearError("mobile")} className="mt-2 h-12 rounded-lg bg-white" />
                      <p id="mobile-error" aria-live="polite" className="min-h-5 pt-1 text-xs text-destructive">{errors.mobile}</p>
                    </div>
                    <fieldset aria-describedby="partner-help" className="min-w-0">
                      <legend className="text-sm font-medium">Account Type</legend>
                      <div className="mt-2 grid h-12 grid-cols-2 rounded-lg border border-input">
                        {[{ value: "customer", label: "Customer" }, { value: "partner", label: "Travel Partner" }].map(option => (
                          <label key={option.value} className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-1 text-xs font-medium ${accountType === option.value ? "bg-accent text-primary" : "text-muted-foreground"}`}>
                            <input type="radio" name="accountType" value={option.value} checked={accountType === option.value} onChange={() => setAccountType(option.value)} className="h-5 w-5 shrink-0 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" />
                            {option.label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <p id="partner-help" aria-live="polite" className="min-h-12 text-xs leading-4 text-muted-foreground sm:col-span-2 sm:min-h-8">
                      {accountType === "partner" ? "Travel Partner accounts are reviewed by the Travelian team before agency access is enabled." : ""}
                    </p>
                    {accountType === "partner" && (
                      <div className="sm:col-span-2">
                        <Label htmlFor="agencyName" className="text-sm font-medium">Agency Name</Label>
                        <Input id="agencyName" name="agencyName" autoComplete="organization" placeholder="Your agency name" required aria-invalid={!!errors.agencyName} aria-describedby="agencyName-error" onChange={() => clearError("agencyName")} className="mt-2 h-12 rounded-lg bg-white" />
                        <p id="agencyName-error" aria-live="polite" className="min-h-5 pt-1 text-xs text-destructive">{errors.agencyName}</p>
                      </div>
                    )}
                    <div className="[&_button]:right-1 [&_button]:top-0.5 [&_button]:h-11 [&_button]:w-11 [&_button]:rounded-md [&_button]:focus-visible:outline-none [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-ring">
                      <Label htmlFor="password" className="text-sm font-medium">Password</Label>
                      <div className="mt-2"><PasswordInput id="password" name="password" autoComplete="new-password" placeholder="Password" required aria-invalid={!!errors.password} aria-describedby="password-hint password-error" onChange={() => clearError("password")} className="h-12 rounded-lg bg-white pr-12" /></div>
                      <p id="password-hint" className="pt-1 text-xs leading-5 text-muted-foreground">At least 8 characters, with upper- and lowercase letters and a number.</p>
                      <p id="password-error" aria-live="polite" className="min-h-5 pt-1 text-xs text-destructive">{errors.password}</p>
                    </div>
                    <div className="[&_button]:right-1 [&_button]:top-0.5 [&_button]:h-11 [&_button]:w-11 [&_button]:rounded-md [&_button]:focus-visible:outline-none [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-ring">
                      <Label htmlFor="confirmPassword" className="text-sm font-medium">Confirm Password</Label>
                      <div className="mt-2"><PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" placeholder="Repeat password" required aria-invalid={!!errors.confirmPassword} aria-describedby="confirmPassword-error" onChange={() => clearError("confirmPassword")} className="h-12 rounded-lg bg-white pr-12" /></div>
                      <p id="confirmPassword-error" aria-live="polite" className="min-h-5 pt-1 text-xs text-destructive">{errors.confirmPassword}</p>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="text-xs leading-5 text-muted-foreground">
                        <label htmlFor="terms" className="flex min-h-11 cursor-pointer items-center gap-2.5">
                          <input id="terms" name="terms" type="checkbox" required aria-invalid={!!errors.terms} aria-describedby="terms-error" onChange={() => clearError("terms")} className="h-5 w-5 shrink-0 rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" />
                          I agree to the
                        </label>
                        {/* A new tab, so what was typed here stays. */}
                        <div className="flex flex-wrap items-center gap-x-3 pl-[30px]">
                          <Link to="/terms" target="_blank" rel="noopener" className="inline-flex min-h-11 min-w-11 items-center rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Terms</Link>
                          <span>and</span>
                          <Link to="/privacy" target="_blank" rel="noopener" className="inline-flex min-h-11 items-center rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Privacy Policy</Link>
                        </div>
                      </div>
                      <p id="terms-error" aria-live="polite" className={errors.terms ? "pt-1 text-xs text-destructive" : "sr-only"}>{errors.terms}</p>
                    </div>
                  </>
                )}
                <p role="alert" className={serverError ? "py-1 text-sm leading-5 text-destructive sm:col-span-2" : "sr-only"}>{serverError}</p>
                <Button type="submit" disabled={loading} className="h-12 w-full rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 sm:col-span-2">
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {loading ? (pendingEmail ? "Verifying…" : "Creating account…") : (pendingEmail ? "Verify Account" : "Create Account")}
                </Button>
              </form>
              )}
              <p className="mt-6 text-center text-sm text-muted-foreground">
                Already have an account? <Link to="/signin" className="-my-3 inline-flex min-h-11 min-w-11 items-center justify-center rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Sign in</Link>
              </p>
              <AuthHelpLinks />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
