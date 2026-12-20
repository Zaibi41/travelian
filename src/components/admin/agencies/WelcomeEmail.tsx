import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/feedback";
import { useResendWelcomeEmail, useWelcomeEmail, type Agency } from "@/lib/admin-agencies";
import { formatDateTime } from "@/lib/admin-bookings/format";

// Agencies > one agency > Profile: whether the welcome email went out (issue 413), and Resend. Hidden until the
// gateway answers, so there is never a guess about what was sent.

export function WelcomeEmail({ agency, canEdit }: { agency: Agency; canEdit: boolean }) {
  const query = useWelcomeEmail(agency.agency_id);
  const resend = useResendWelcomeEmail(agency.agency_id);
  if (!query.data) return null;
  const { sent_at, sent_to, last_error } = query.data;
  const send = () => resend.mutate(undefined, {
    onSuccess: result => result.last_error ? toast.error(`Welcome email not sent. ${result.last_error}`) : toast.success("Welcome email sent."),
    onError: error => toast.error(error.message),
  });
  return (
    <Panel as="section" aria-labelledby="welcome-email" className="flex min-w-0 flex-col gap-2">
      <PanelHeader id="welcome-email" title="Welcome email" />
      <p className="break-words text-body text-foreground">
        {sent_at ? `Welcome email sent ${formatDateTime(sent_at)}${sent_to ? ` to ${sent_to}` : ""}.` : "Welcome email not sent yet."}
      </p>
      {last_error && <p className="break-words text-body text-muted-foreground">The last try did not go out. {last_error}</p>}
      {canEdit && agency.agency_status === "active" && (
        <div>
          <Button size="control" variant="outline" onClick={send} disabled={resend.isPending}>
            {resend.isPending ? "Sending…" : sent_at ? "Resend welcome email" : "Send welcome email"}
          </Button>
        </div>
      )}
    </Panel>
  );
}
