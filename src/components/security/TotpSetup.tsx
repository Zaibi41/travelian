import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, Loader2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { TotpCodeField } from "@/components/security/TotpCodeField";
import { Button } from "@/components/ui/button";
import { finishTotpSetup, startTotpSetup } from "@/lib/cognito-auth";
import { otpauthUri, totpError } from "@/lib/totp";

/** Authenticator setup for the signed-in user: scan the QR code (or type the key) and confirm one code. */
export function TotpSetup({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; email: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const start = useCallback(() => {
    setError("");
    startTotpSetup().then(setSetup, cause => setError(totpError(cause).message));
  }, []);
  useEffect(() => {
    // Once: every call makes a new key, and the one on screen must be the one Cognito expects.
    if (started.current) return;
    started.current = true;
    start();
  }, [start]);

  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (code.length !== 6) return setError("Enter the 6 digits shown in your app.");
    setBusy(true);
    setError("");
    try {
      await finishTotpSetup(code);
      toast.success("Authenticator is on. You'll be asked for a code at every sign-in.");
      onDone();
    } catch (cause) {
      setCode("");
      setError(totpError(cause).message);
    } finally {
      setBusy(false);
    }
  };

  if (!setup) {
    return error
      ? <div className="space-y-3 text-left"><p role="alert" className="text-sm text-destructive">{error}</p><Button type="button" variant="outline" className="h-11" onClick={start}>Try again</Button></div>
      : <p role="status" className="text-sm text-muted-foreground">Preparing your setup key…</p>;
  }

  return (
    <form onSubmit={confirm} noValidate aria-busy={busy} className="space-y-4 text-left">
      <p className="text-sm text-foreground">1. Open Google Authenticator (or any authenticator app) and scan this code.</p>
      <div className="flex justify-center rounded-lg border border-border bg-white p-4">
        <QRCodeSVG value={otpauthUri(setup.email, setup.secret)} size={176} title="QR code for your authenticator app" />
      </div>
      <div>
        <p className="text-xs text-muted-foreground">Can't scan? Type this setup key into the app:</p>
        <div className="mt-1 flex items-center gap-2">
          <code data-testid="totp-secret" className="min-w-0 flex-1 break-all rounded-md bg-muted px-3 py-2 text-sm">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label="Copy setup key"
            onClick={() => void navigator.clipboard?.writeText(setup.secret).then(() => toast.success("Setup key copied"))}>
            <Copy className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <p className="text-sm text-foreground">2. Enter the code the app shows.</p>
      <TotpCodeField id="totp-setup-code" value={code} onChange={value => { setCode(value); setError(""); }} invalid={!!error} />
      <p id="totp-setup-code-error" role="alert" className="min-h-5 text-sm text-destructive">{error}</p>
      <Button type="submit" disabled={busy} className="h-11 w-full">
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{busy ? "Checking…" : "Turn on authenticator"}
      </Button>
    </form>
  );
}
