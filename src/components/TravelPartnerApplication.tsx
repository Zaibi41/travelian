import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useRole } from "@/contexts/RoleContext";
import { Building2, Clock, XCircle, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { getSession } from "@/lib/auth-session";
import { registeredAsPartner } from "@/lib/role-mapping";
import { loadMyApplication, submitApplication, type AgencyApplication } from "@/lib/agency-application";

const STATUS_TEXT: Record<AgencyApplication["application_status"], { icon: typeof Clock; text: string }> = {
  pending_review: { icon: Clock, text: "Under review. Travelian will enable agency access once it is approved." },
  more_information_required: { icon: AlertCircle, text: "Travelian needs more information. Please contact Travelian." },
  approved: { icon: CheckCircle2, text: "Approved. Opening your agency workspace. If it doesn't open, sign out and sign in again." },
  rejected: { icon: XCircle, text: "Not approved. Please contact Travelian." },
};

/** Travel Partner (B2B agency) application. Shown only to a user who registered as a Travel Partner or already applied. */
export default function TravelPartnerApplication() {
  const session = getSession();
  const [application, setApplication] = useState<AgencyApplication | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    loadMyApplication()
      .then((result) => { if (active) setApplication(result); })
      .catch(() => { /* No status to show; the form stays available only to partner sign-ups. */ })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);

  const status = application?.application_status;
  const navigate = useNavigate();
  const { refreshAccess } = useRole();
  const refresh = useRef(refreshAccess);
  refresh.current = refreshAccess;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // Still waiting: look again every minute, so an approval made while this person is signed in shows up without a reload.
  useEffect(() => {
    if (status !== "pending_review" && status !== "more_information_required") return;
    const timer = window.setInterval(() => {
      loadMyApplication().then(result => { if (result) setApplication(result); }).catch(() => undefined);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [status]);
  // Approved while signed in: take the new role from the gateway and open the agency workspace (no sign-out needed).
  useEffect(() => {
    if (status !== "approved") return;
    void refresh.current?.().then(role => { if (role && role !== "customer") navigateRef.current("/admin", { replace: true }); });
  }, [status]);

  if (!loaded || (!application && !registeredAsPartner(session?.email))) return null;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setSaving(true);
    try {
      setApplication(await submitApplication({
        agency_name: String(form.get("agency_name") || "").trim(),
        contact_name: String(form.get("contact_name") || "").trim(),
        contact_email: String(form.get("contact_email") || "").trim(),
        contact_phone: String(form.get("contact_phone") || "").trim().replace(/[\s-]/g, ""),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your application. Check the details and try again.");
    } finally {
      setSaving(false);
    }
  };

  if (application) {
    const status = STATUS_TEXT[application.application_status];
    return (
      <Card className="rounded-xl shadow-card">
        <CardContent className="flex items-start gap-3 p-5">
          <status.icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="font-bold text-foreground">Travel Partner application</h2>
            <p className="mt-1 truncate text-body text-foreground">{application.agency_name}</p>
            <p className="mt-1 text-helper text-muted-foreground">{status.text}</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="rounded-xl shadow-card">
      <CardContent className="p-5">
        <div className="flex items-center gap-3">
          <Building2 className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="font-bold text-foreground">Travel Partner application</h2>
        </div>
        <p className="mt-1 text-helper text-muted-foreground">Send your agency details. Travelian reviews them before agency access is enabled.</p>
        <form onSubmit={onSubmit} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="agency_name">Agency name</Label><Input id="agency_name" name="agency_name" required maxLength={200} /></div>
          <div className="space-y-1.5"><Label htmlFor="contact_name">Contact name</Label><Input id="contact_name" name="contact_name" required maxLength={200} defaultValue={session?.name || ""} /></div>
          <div className="space-y-1.5"><Label htmlFor="contact_email">Contact email</Label><Input id="contact_email" name="contact_email" type="email" required maxLength={254} defaultValue={session?.email || ""} /></div>
          <div className="space-y-1.5"><Label htmlFor="contact_phone">Contact phone</Label><Input id="contact_phone" name="contact_phone" type="tel" required placeholder="+92 300 0000000" /></div>
          {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
          <div className="sm:col-span-2"><Button type="submit" disabled={saving}>{saving ? "Sending…" : "Send application"}</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}
