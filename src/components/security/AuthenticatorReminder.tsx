import { useState } from "react";
import { Link } from "react-router-dom";
import { ShieldAlert, X } from "lucide-react";
import { TotpSetup } from "@/components/security/TotpSetup";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";

const AGAIN_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

/** Agency dashboard: optional, dismissible, back after three days until the authenticator is on. */
export function AgencyAuthenticatorBanner({ account }: { account: string }) {
  const key = `travelian.mfa.reminder.${account}`;
  const [hidden, setHidden] = useState(() => Date.now() - Number(localStorage.getItem(key) || 0) < AGAIN_AFTER_MS);
  if (hidden) return null;
  return (
    <div role="region" aria-label="Sign-in security" className="mb-4 flex items-center gap-2 rounded-xl border border-border bg-card p-3 sm:gap-3">
      <ShieldAlert className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-body font-semibold text-foreground">Protect your wallet with Google Authenticator</p>
      <Button asChild size="control" variant="primary"><Link to="/admin/system/settings">Set up</Link></Button>
      <button type="button" aria-label="Dismiss reminder" onClick={() => { localStorage.setItem(key, String(Date.now())); setHidden(true); }}
        className="inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Travelian staff before enforcement: a reminder that opens setup. Nothing is blocked. */
export function StaffAuthenticatorBanner({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div role="region" aria-label="Sign-in security" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
      <ShieldAlert className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-48 text-body text-foreground">Set up your authenticator app. It will be required for Travelian staff.</p>
      <Button type="button" size="control" variant="primary" onClick={() => setOpen(true)}>Set up</Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Set up your authenticator app</DialogTitle>
              <DialogDescription>You'll be asked for a code each time you sign in.</DialogDescription>
            </DialogHeader>
            <TotpSetup onDone={() => { setOpen(false); onDone(); }} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
