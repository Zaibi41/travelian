import { useId, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Notice } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { formatMoney } from "@/lib/admin-bookings/format";
import { useChangeGroupTestFares, useChangeTestFlightSwitches, useGroupTestFares, useTestFlightSwitches, type TestFlightSwitches as Switches } from "@/lib/integrations";

type Surface = "admin_panel" | "agencies" | "website";

const ROWS: { key: Surface; name: string; label: string; help: string }[] = [
  { key: "admin_panel", name: "Admin panel", label: "Test flight: admin panel", help: "Staff see it in Search and can hold, pay, issue, cancel and refund it." },
  { key: "agencies", name: "Agency accounts", label: "Test flight: agency accounts", help: "Only agencies that have the Travelian Test provider turned on for them." },
  { key: "website", name: "Public website", label: "Test flight: public website", help: "Real customers could book it and expect a ticket. Keep it off while real customers use the site." },
];

/** The test switches in one place: where the Travelian Test flight is shown, and whether suppliers' test fares are. The gateway decides and enforces. */
export function TestFlightSwitches() {
  const id = useId();
  const { data, error, isPending } = useTestFlightSwitches();
  const change = useChangeTestFlightSwitches();
  const fares = useGroupTestFares();
  const changeFares = useChangeGroupTestFares();
  const [askWebsite, setAskWebsite] = useState(false);
  const set = (key: Surface, on: boolean) => change.mutateAsync({ [key]: on }).then(() => toast.success(`${ROWS.find(row => row.key === key)?.label}: ${on ? "on" : "off"}.`));
  const price = data && formatMoney({ amount_minor: data.price_minor, currency: "PKR" });
  const failed = error ?? fares.error;
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3">
      <h3 id={`${id}-title`} className="text-section font-semibold text-foreground">Testing</h3>
      <p className="text-body text-muted-foreground">The Travelian Test flight is a made-up flight and a test group{price ? ` at ${price} per passenger` : ""}. Nothing is sent to an airline or supplier, payment is by bank transfer or agency wallet only (never a card), and its bookings stay out of revenue, reports and balances.</p>
      {(isPending || fares.isPending) && <Skeleton className="h-36 w-full" />}
      {failed && <Notice tone="critical" title="The switches couldn't be loaded">{failed.message}</Notice>}
      {(data || fares.data) && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {data && ROWS.map(({ key, name, label, help }) => (
            <SwitchRow key={key} label={label} help={help} name={`Test flight on ${name}`} checked={data[key]} disabled={change.isPending}
              onChange={on => key === "website" && on ? setAskWebsite(true) : void set(key, on).catch(cause => toast.error(cause.message))} />
          ))}
          {fares.data && (
            <SwitchRow label="Show test fares" name="Show test fares" checked={fares.data.show} disabled={changeFares.isPending}
              help={'Group fares a supplier lists with "TEST" as the airline. Off: only Super Admin and Admin see them.'}
              onChange={show => void changeFares.mutateAsync({ show }).then(() => toast.success(`Show test fares: ${show ? "on" : "off"}.`)).catch(cause => toast.error(cause.message))} />
          )}
        </ul>
      )}
      {askWebsite && (
        <ConfirmDialog title="Show the test flight on the public website?" confirm="Turn on"
          description={`Real customers will see a ${price} test flight with a Test flight badge and could book it by bank transfer. Turn it off again when you have finished testing.`}
          onConfirm={() => set("website", true)} onClose={() => setAskWebsite(false)} />
      )}
    </section>
  );
}

function SwitchRow({ label, help, name, checked, disabled, onChange }: { label: string; help: string; name: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-body font-semibold text-foreground">{label}</p>
        <p className="text-helper text-muted-foreground">{help}</p>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-body text-foreground">
        <Switch checked={checked} disabled={disabled} aria-label={name} onCheckedChange={onChange} />
        <span aria-hidden="true" className="w-7">{checked ? "On" : "Off"}</span>
      </label>
    </li>
  );
}
