import { useId, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Notice } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { StatusBadge } from "@/components/ui/status-badge";
import { useChangeTestFlightSwitches, useTestFlightSwitches, type TestFlightSwitches as Switches } from "@/lib/integrations";

const ROWS: { key: keyof Switches; label: string; help: string }[] = [
  { key: "admin_panel", label: "Admin panel", help: "Staff see it in Search and can hold, pay, issue, cancel and refund it." },
  { key: "agencies", label: "Agency accounts", help: "Only agencies that have the Travelian Test provider turned on for them." },
  { key: "website", label: "Public website", help: "Real customers could book it and expect a ticket. Keep it off while real customers use the site." },
];

/** Travelian Test flight (Rs 20 per passenger, flights and a test group): where it is shown. The gateway decides and enforces. */
export function TestFlightSwitches() {
  const id = useId();
  const { data, error, isPending } = useTestFlightSwitches();
  const change = useChangeTestFlightSwitches();
  const [askWebsite, setAskWebsite] = useState(false);
  const set = (key: keyof Switches, on: boolean) => change.mutateAsync({ [key]: on }).then(() => toast.success(`${ROWS.find(row => row.key === key)?.label}: ${on ? "on" : "off"}.`));
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`${id}-title`} className="text-section font-semibold text-foreground">Travelian Test flight</h3>
        <StatusBadge severity="action">Test flight</StatusBadge>
      </div>
      <p className="text-body text-muted-foreground">A made-up flight and a test group at Rs 20 per passenger. Nothing is sent to an airline or supplier, payment is by bank transfer or agency wallet only (never a card), and its bookings stay out of revenue, reports and balances.</p>
      {isPending && <Skeleton className="h-36 w-full" />}
      {error && <Notice tone="critical" title="The switches couldn't be loaded">{error.message}</Notice>}
      {data && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {ROWS.map(({ key, label, help }) => (
            <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-body font-semibold text-foreground">{label}</p>
                <p className="text-helper text-muted-foreground">{help}</p>
              </div>
              <label className="flex min-h-11 items-center gap-2 text-body text-foreground">
                <Switch checked={data[key]} disabled={change.isPending} aria-label={`Test flight on ${label}`}
                  onCheckedChange={on => key === "website" && on ? setAskWebsite(true) : void set(key, on).catch(cause => toast.error(cause.message))} />
                <span aria-hidden="true" className="w-7">{data[key] ? "On" : "Off"}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {askWebsite && (
        <ConfirmDialog title="Show the test flight on the public website?" confirm="Turn on"
          description="Real customers will see a Rs 20 test flight with a Test flight badge and could book it by bank transfer. Turn it off again when you have finished testing."
          onConfirm={() => set("website", true)} onClose={() => setAskWebsite(false)} />
      )}
    </section>
  );
}
