import { useEffect, useRef, useState } from "react";
import { ImagePlus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AgencyContactCard } from "@/components/admin/agency/AgencyContactCard";
import { TotpSetup } from "@/components/security/TotpSetup";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { useRole } from "@/contexts/RoleContext";
import { logoFileProblem, useAgencyLogo, useRemoveAgencyLogo, useSaveAgencyLogo } from "@/lib/agency-logo";
import { GatewayError } from "@/lib/gateway/client";

/** Agency Profile (agency owner and staff): the agency's logo, printed on its own tickets and itineraries, and its contact
 *  details. The owner changes them; staff only see them. Tickets print Travelian's logo while none is set. */
export default function AgencyProfilePage() {
  const { currentRole: role, currentUser, mfa, refreshAccess } = useRole();
  const [settingUp, setSettingUp] = useState(false);
  const canChange = role === "agency_owner";
  const logo = useAgencyLogo();
  const save = useSaveAgencyLogo();
  const remove = useRemoveAgencyLogo();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!logo.data) { setPreview(null); return; }
    const url = URL.createObjectURL(logo.data);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logo.data]);

  const message = (error: unknown) => error instanceof GatewayError ? error.message : "The logo couldn't be saved. Try again.";
  function choose(file: File | undefined) {
    if (!file) return;
    const found = logoFileProblem(file);
    setProblem(found);
    if (found) return;
    save.mutate(file, { onSuccess: () => toast.success("Logo saved. It prints on your tickets."), onError: error => setProblem(message(error)) });
  }

  return (
    <div className="max-w-3xl space-y-6 animate-fade-in">
      <div>
        <h1 className="text-page-title font-bold font-display">Agency Profile</h1>
        <p className="text-body text-muted-foreground">Your logo is printed on your agency's tickets and itineraries.</p>
      </div>
      {currentUser?.agencyName && (
        <Card className="rounded-xl">
          <CardHeader><CardTitle className="font-display text-section">Agency name</CardTitle></CardHeader>
          <CardContent><p className="break-words text-body font-medium">{currentUser.agencyName}</p></CardContent>
        </Card>
      )}
      <Card className="rounded-xl">
        <CardHeader><CardTitle className="font-display text-section">Agency logo</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {logo.isPending && <LoadingCards count={1} label="Loading the logo" itemClassName="h-24" />}
          {logo.error && <Notice tone="critical" title="The logo couldn't be loaded">{message(logo.error)}</Notice>}
          {logo.data !== undefined && (
            <div className="flex min-h-24 items-center rounded-lg border border-border bg-muted/30 p-4">
              {preview
                ? <img src={preview} alt="Your agency logo" className="max-h-20 max-w-full object-contain" />
                : <p className="text-body text-muted-foreground">No logo yet. Tickets print Travelian's logo.</p>}
            </div>
          )}
          <p className="text-label text-muted-foreground">PNG or JPEG, up to 512 KB and 2000 px on each side. A wide logo on a plain background prints best.</p>
          {problem && <p role="alert" className="text-body text-destructive">{problem}</p>}
          {canChange ? (
            <div className="flex flex-wrap gap-2">
              <input ref={input} type="file" accept="image/png,image/jpeg" className="sr-only" aria-label="Choose a logo file" tabIndex={-1}
                onChange={event => { choose(event.target.files?.[0]); event.target.value = ""; }} />
              <Button type="button" size="control" variant="primary" className="gap-1.5" disabled={save.isPending} onClick={() => input.current?.click()}>
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                {save.isPending ? "Saving…" : logo.data ? "Replace logo" : "Upload logo"}
              </Button>
              {logo.data && (
                <Button type="button" variant="outline" className="gap-1.5" disabled={remove.isPending}
                  onClick={() => remove.mutate(undefined, { onSuccess: () => toast.success("Logo removed. Tickets print Travelian's logo."), onError: error => setProblem(message(error)) })}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {remove.isPending ? "Removing…" : "Remove logo"}
                </Button>
              )}
            </div>
          ) : <p className="text-body text-muted-foreground">Only the agency owner can change the logo.</p>}
        </CardContent>
      </Card>
      <AgencyContactCard canChange={canChange} />
      {mfa && (
        <Card className="rounded-xl">
          <CardHeader><CardTitle className="font-display text-section">Security</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {mfa.enrolled === true ? (
              <>
                <p className="flex items-center gap-2 text-body font-semibold text-foreground"><ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />Authenticator app: On</p>
                <p className="text-body text-muted-foreground">You're asked for a code at every sign-in. Lost your phone, or need it removed? Contact Travelian.</p>
              </>
            ) : mfa.enrolled === null ? (
              <p className="text-body text-muted-foreground">Sign out, then sign in again with your email and password to manage your authenticator app.</p>
            ) : settingUp ? (
              <div className="max-w-sm"><TotpSetup onDone={() => { setSettingUp(false); void refreshAccess(); }} /></div>
            ) : (
              <>
                <p className="text-body text-muted-foreground">Add a second step to your sign-in: a 6-digit code from Google Authenticator or any authenticator app.</p>
                <Button type="button" onClick={() => setSettingUp(true)}>Set up authenticator</Button>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
