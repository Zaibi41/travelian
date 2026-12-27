import { useEffect, useId, useState } from "react";
import { Mail, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { TicketNameRulesCard } from "@/components/admin/people/TicketNameRules";
import { sendTestEmail, useHotelExchangeRate, useNotificationSettings, useSaveHotelExchangeRate, useSaveNotificationSettings, type HotelExchangeRate, type NotificationSettings, type NotificationSettingsInput } from "@/lib/system";

// System > Settings: who gets staff alerts by email and the safe journey reminder. Stored and used by the gateway.
export default function SettingsPage() {
  const settings = useNotificationSettings();
  return (
    <div className="max-w-3xl space-y-6 animate-fade-in">
      <div>
        <h1 className="text-page-title font-bold font-display">General Settings</h1>
        <p className="text-body text-muted-foreground">Configure booking request alerts and passenger journey reminders.</p>
      </div>
      {settings.isPending && <LoadingCards count={3} label="Loading settings" itemClassName="h-32" />}
      {settings.error && <Notice tone="critical" title="The settings couldn't be loaded">{settings.error.message}</Notice>}
      {settings.data && <SettingsForm settings={settings.data} />}
      <HotelRateCard />
      <TicketNameRulesCard />
    </div>
  );
}

/** Hotel prices (gateway#97): RateHawk prices in USD until its production key prices in PKR. Hotels are sold in Rs with
 *  this rate (rounded up to a whole rupee, plus the hotel markup); without it they can't be booked. */
function HotelRateCard() {
  const rate = useHotelExchangeRate();
  return (
    <Card className="rounded-xl">
      <CardHeader><CardTitle className="font-display text-section text-section">Hotel exchange rate</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-body text-muted-foreground">Hotel rates arrive in US dollars. They are shown and sold in Rs with this rate. New searches use it at once.</p>
        {rate.isPending && <LoadingCards count={1} label="Loading the hotel exchange rate" itemClassName="h-16" />}
        {rate.error && <Notice tone="critical">{rate.error.message}</Notice>}
        {rate.data && <HotelRateForm saved={rate.data} />}
      </CardContent>
    </Card>
  );
}

function HotelRateForm({ saved }: { saved: HotelExchangeRate }) {
  const save = useSaveHotelExchangeRate();
  const [value, setValue] = useState(saved.usd_to_pkr ?? "");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(saved.usd_to_pkr ?? ""), [saved]);
  const submit = () => {
    const text = value.trim();
    const number = Number(text);
    if (!/^\d{1,4}(\.\d{1,4})?$/.test(text) || number < 50 || number > 2000) return setError("Enter Rs for one US dollar, for example 280.50 (between 50 and 2000).");
    setError(null);
    save.mutate(text, { onSuccess: () => toast.success("Hotel exchange rate saved."), onError: problem => setError(problem.message) });
  };
  return (
    <form className="space-y-2" onSubmit={event => { event.preventDefault(); submit(); }} noValidate>
      {saved.supplier_prices_in === "PKR"
        ? <p className="text-helper text-muted-foreground">The hotel supplier already prices in Rs, so this rate isn't used.</p>
        : !saved.usd_to_pkr && <Notice tone="action">Not set: hotel prices stay in USD and hotels can't be booked.</Notice>}
      <div className="flex flex-wrap items-end gap-3">
        <FieldShell id="hotel-usd-to-pkr" label="Rs for 1 US dollar" error={error ?? undefined} className="w-48">
          <Input id="hotel-usd-to-pkr" inputMode="decimal" value={value} onChange={event => { setValue(event.target.value); setError(null); }} disabled={save.isPending} />
        </FieldShell>
        <Button size="control" type="submit" className="gap-1.5" disabled={save.isPending || value.trim() === (saved.usd_to_pkr ?? "")}>
          <Save className="h-4 w-4" aria-hidden="true" />{save.isPending ? "Saving…" : "Save rate"}
        </Button>
      </div>
      {saved.updated_at && <p className="text-helper text-muted-foreground">Last changed {new Date(saved.updated_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.</p>}
    </form>
  );
}

interface Draft { emails: string[]; emailOn: boolean; reminderOn: boolean; hours: string; text: string }
const draftOf = (s: NotificationSettings): Draft => ({
  emails: s.emails.length ? s.emails : [""], emailOn: s.email_enabled, reminderOn: s.reminder_enabled, hours: String(s.reminder_hours), text: s.reminder_text,
});

function SettingsForm({ settings }: { settings: NotificationSettings }) {
  const id = useId();
  const save = useSaveNotificationSettings();
  const [draft, setDraft] = useState(() => draftOf(settings));
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ sent: boolean; message: string } | null>(null);
  useEffect(() => setDraft(draftOf(settings)), [settings]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(settings));
  const change = (patch: Partial<Draft>) => { setDraft(current => ({ ...current, ...patch })); setError(null); };
  const setEmail = (index: number, value: string) => change({ emails: draft.emails.map((email, i) => (i === index ? value : email)) });
  const hours = Number(draft.hours);

  const submit = () => {
    const emails = draft.emails.map(email => email.trim()).filter(Boolean);
    const invalid = emails.find(email => !/^\S+@\S+\.\S+$/.test(email));
    if (invalid) return setError(`${invalid} isn't a valid email address.`);
    if (draft.emailOn && emails.length === 0) return setError("Add at least one email address, or turn email off.");
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) return setError("The reminder lead time must be 1 to 168 hours.");
    const body: NotificationSettingsInput = { emails, email_enabled: draft.emailOn, reminder_enabled: draft.reminderOn, reminder_hours: hours, reminder_text: draft.text };
    save.mutate(body, { onSuccess: () => toast.success("Settings saved."), onError: problem => setError(problem.message) });
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await sendTestEmail());
    } catch (problem) {
      setTestResult({ sent: false, message: problem instanceof Error ? problem.message : "The test email couldn't be sent." });
    } finally {
      setTesting(false);
    }
  };

  return (
    <form className="space-y-6" noValidate onSubmit={event => { event.preventDefault(); submit(); }}>
      <Card className="rounded-xl shadow-card">
        <CardHeader><CardTitle className="font-display text-section text-body font-display">Travelian notification recipients</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {draft.emails.map((email, index) => (
            <div key={index} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <FieldShell id={`${id}-email-${index}`} label={index === 0 ? "Admin notification email" : `Admin notification email ${index + 1}`}>
                  <Input id={`${id}-email-${index}`} type="email" value={email} maxLength={254} placeholder="name@travelian.pk" onChange={event => setEmail(index, event.target.value)} />
                </FieldShell>
              </div>
              {draft.emails.length > 1 && (
                <Button type="button" variant="ghost" size="control-icon" className="h-11 w-11 shrink-0" aria-label={`Remove email ${index + 1}`}
                  onClick={() => change({ emails: draft.emails.filter((_, i) => i !== index) })}><Trash2 aria-hidden="true" /></Button>
              )}
            </div>
          ))}
          {draft.emails.length < 10 && (
            <Button size="control" type="button" variant="outline" onClick={() => change({ emails: [...draft.emails, ""] })}><Plus aria-hidden="true" /> Add email</Button>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-xl shadow-card">
        <CardHeader><CardTitle className="font-display text-section text-body font-display">Delivery channels</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {!settings.email_ready && <Notice tone="action" title="Email isn't switched on on the server">Nothing is emailed until it is (NOTIFY_EMAIL_ENABLED).</Notice>}
          <Toggle id={`${id}-email-on`} label="Email notifications" description="Email booking alerts to the addresses above. Sent with Amazon SES."
            checked={draft.emailOn} onCheckedChange={emailOn => change({ emailOn })} />
          <div className="flex flex-wrap items-center gap-3">
            <Button size="control" type="button" variant="outline" disabled={testing || dirty} onClick={() => void test()}><Mail aria-hidden="true" /> {testing ? "Sending…" : "Send test"}</Button>
            {dirty && <span className="text-helper text-muted-foreground">Save first, then send a test.</span>}
            {testResult && <p role="status" className={testResult.sent ? "text-body text-status-fine-text" : "text-body text-destructive"}>{testResult.message}</p>}
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-xl shadow-card">
        <CardHeader><CardTitle className="font-display text-section text-body font-display">Safe journey reminders</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <Toggle id={`${id}-reminder-on`} label="Enable reminders"
            description={`Email the customer one safe journey message ${Number.isInteger(hours) && hours > 0 ? hours : "X"} ${hours === 1 ? "hour" : "hours"} before the flight.`}
            checked={draft.reminderOn} onCheckedChange={reminderOn => change({ reminderOn })} />
          <FieldShell id={`${id}-hours`} label="Reminder lead time (hours)">
            <Input id={`${id}-hours`} inputMode="numeric" value={draft.hours} onChange={event => change({ hours: event.target.value })} />
          </FieldShell>
          <FieldShell id={`${id}-text`} label="Message template" hint={`Supported placeholders: ${settings.reminder_placeholders.join(", ")}`}>
            <Textarea id={`${id}-text`} rows={6} maxLength={1000} value={draft.text} onChange={event => change({ text: event.target.value })} />
          </FieldShell>
        </CardContent>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-background px-1 py-3">
        {error && <p role="alert" className="mr-auto text-body text-destructive">{error}</p>}
        {!dirty && !save.isPending && <span className="text-helper text-muted-foreground sm:hidden">No changes to save.</span>}
        <Button size="control" type="submit" variant="primary" disabled={save.isPending || !dirty}><Save aria-hidden="true" /> {save.isPending ? "Saving…" : "Save Settings"}</Button>
      </div>
    </form>
  );
}

function Toggle({ id, label, description, checked, onCheckedChange }: { id: string; label: string; description: string; checked: boolean; onCheckedChange: (checked: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div><label htmlFor={id} className="text-body font-medium">{label}</label><p className="text-helper text-muted-foreground">{description}</p></div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
