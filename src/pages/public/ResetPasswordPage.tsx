import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, Mail } from "lucide-react";
import { toast } from "sonner";
import { SEO } from "@/components/SEO";
import { AuthAside } from "@/components/public/AuthAside";
import { AuthHelpLinks } from "@/components/public/AuthHelpLinks";
import { PasswordInput } from "@/components/PasswordInput";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendResetCode, setNewPassword } from "@/lib/password-reset";

// Reset password: forgotten password, or after Travelian staff reset it (Cognito then requires a new one at sign-in).
// Step 1 sends a code to the email (skipped when it was already sent); step 2 sets the new password with it.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [step, setStep] = useState<"email" | "code">(params.get("step") === "code" && EMAIL.test(params.get("email") ?? "") ? "code" : "email");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(step === "code" ? "Enter the code from the email we sent you." : "");
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const send = (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!EMAIL.test(email.trim())) return setError("Enter the email address you sign in with.");
    void run(async () => {
      await sendResetCode(email);
      setStep("code");
      setNotice("If an account uses this email, we've sent it a code. It can take a minute; check spam too.");
    });
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return setError("Enter the code from the email.");
    if (password.length < 8) return setError("Choose a password of at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    void run(async () => {
      await setNewPassword(email, code, password);
      toast.success("Password changed. Sign in with your new password.");
      navigate(`/signin?email=${encodeURIComponent(email.trim().toLowerCase())}`, { replace: true });
    });
  };

  return (
    <div data-auth-page className="flex-1 travelian-hero-background">
      <SEO title="Reset password | Travelian" description="Choose a new password for your Travelian account." noIndex />
      <div className="flex items-start justify-center px-4 py-6 sm:px-6 sm:py-8">
        <Card className="w-full max-w-[880px] shrink-0 overflow-hidden rounded-xl border border-border/60 bg-white shadow-md">
          <CardContent className="grid p-0 lg:grid-cols-[44fr_56fr]">
            <AuthAside variant="minimal" eyebrowSize="text-xs" eyebrow="Account recovery" title="Reset your password" description="We email you a code, then you choose a new password." />
            <div className="px-6 py-8 sm:px-10 sm:py-10">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">Reset password</h1>
              <p className="mt-2 text-sm text-muted-foreground">{step === "email" ? "Enter the email you sign in with. We'll email you a code." : `For ${email.trim().toLowerCase()}`}</p>
              {notice && <p role="status" className="mt-4 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm text-foreground">{notice}</p>}

              {step === "email" ? (
                <form onSubmit={send} noValidate aria-busy={busy} className="mt-6 flex flex-col gap-4">
                  <div>
                    <label htmlFor="reset-email" className="text-sm font-medium text-foreground">Email</label>
                    <div className="relative mt-1.5">
                      <Mail aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input id="reset-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} className="h-12 rounded-lg bg-white pl-10" />
                    </div>
                  </div>
                  <p role="alert" className="min-h-6 text-sm leading-5 text-destructive">{error}</p>
                  <Button type="submit" disabled={busy} className="h-12 w-full rounded-lg text-sm font-semibold">
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{busy ? "Sending…" : "Send code"}
                  </Button>
                </form>
              ) : (
                <form onSubmit={save} noValidate aria-busy={busy} className="mt-6 flex flex-col gap-4">
                  <div>
                    <label htmlFor="reset-code" className="text-sm font-medium text-foreground">Code from the email</label>
                    <Input id="reset-code" inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={12} onChange={event => setCode(event.target.value)} className="mt-1.5 h-12 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label htmlFor="reset-password" className="text-sm font-medium text-foreground">New password</label>
                    <PasswordInput id="reset-password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} aria-describedby="reset-password-hint" className="mt-1.5 h-12 rounded-lg bg-white pr-12" />
                    <p id="reset-password-hint" className="pt-1 text-xs leading-5 text-muted-foreground">At least 8 characters, with upper- and lowercase letters, a number and a symbol.</p>
                  </div>
                  <div>
                    <label htmlFor="reset-confirm" className="text-sm font-medium text-foreground">New password again</label>
                    <PasswordInput id="reset-confirm" autoComplete="new-password" value={confirm} onChange={event => setConfirm(event.target.value)} className="mt-1.5 h-12 rounded-lg bg-white pr-12" />
                  </div>
                  <p role="alert" className="min-h-6 text-sm leading-5 text-destructive">{error}</p>
                  <Button type="submit" disabled={busy} className="h-12 w-full rounded-lg text-sm font-semibold">
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{busy ? "Saving…" : "Set new password"}
                  </Button>
                  <button type="button" disabled={busy} onClick={() => send()} className="min-h-11 rounded text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    Send a new code
                  </button>
                </form>
              )}
              <p className="mt-6 text-center text-sm text-muted-foreground">
                Remembered it? <Link to="/signin" className="-my-3 inline-flex min-h-11 items-center rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Back to sign in</Link>
              </p>
              <AuthHelpLinks />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
