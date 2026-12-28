import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/feedback";
import { FieldLabel, FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { todayIso } from "@/lib/admin-search/date-display";
import { createBoardCard, REMIND_OPTIONS, toPakistanInstant, updateBoardCard } from "@/lib/customer-board";

interface Props {
  /** The card being changed; none when the reminder is new (a new card is added to the customer board). */
  cardId?: string;
  initial: { name: string; pnr: string; date: string; time: string; hours?: number | null };
  /** How the time zone of the date and time was decided. */
  zoneNote?: string;
  onClose: () => void;
  onSaved: (removed: boolean) => void;
}

/** Set, change or remove the email reminder before a ticketing time limit. Nothing is sent to the customer. */
export function TimeLimitDialog({ cardId, initial, zoneNote, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState({ ...initial, hours: String(initial.hours ?? 24) });
  const [errors, setErrors] = useState<{ name?: string; when?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const change = (patch: Partial<typeof draft>) => setDraft(current => ({ ...current, ...patch }));

  const run = async (work: () => Promise<unknown>, removed: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await work();
      onSaved(removed);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
      setSaving(false);
    }
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const instant = draft.date && draft.time ? toPakistanInstant(draft.date, draft.time) : "";
    const next = {
      name: cardId || draft.name.trim() ? undefined : "Enter the customer's name.",
      when: !instant ? "Enter the date and time of the limit." : Date.parse(instant) <= Date.now() ? "This time has already passed." : undefined,
    };
    setErrors(next);
    if (next.name || next.when) return;
    const limit = { ticket_by: instant, ticket_remind_hours: Number(draft.hours) as 1 | 3 | 6 | 24 | 48 };
    void run(() => cardId ? updateBoardCard(cardId, limit)
      : createBoardCard({ customer_name: draft.name.trim(), pnr: draft.pnr || null, stage: "enquiry", ...limit }), false);
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{cardId ? "Edit reminder" : "Set reminder"}</DialogTitle>
          <DialogDescription className="break-words">
            {cardId ? `${initial.name}. The person who added this enquiry is emailed before the limit.`
              : "Adds an enquiry to the customer board and emails you before the limit."} Nothing is sent to the customer.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          {!cardId && (
            <FieldShell id="limit-name" label="Customer name" error={errors.name}>
              <Input id="limit-name" value={draft.name} maxLength={120} aria-invalid={errors.name ? true : undefined}
                onChange={event => change({ name: event.target.value })} />
            </FieldShell>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <FieldLabel htmlFor="limit-date">Time limit date</FieldLabel>
              <DatePickerField id="limit-date" appearance="admin" keepOnScreen min={todayIso()} value={draft.date}
                onChange={iso => change({ date: iso ?? "" })} />
            </div>
            <FieldShell id="limit-time" label="Time (Pakistan time)">
              <Input id="limit-time" type="time" value={draft.time} onChange={event => change({ time: event.target.value })} />
            </FieldShell>
          </div>
          {errors.when && <p role="alert" className="text-label text-destructive">{errors.when}</p>}
          {zoneNote && <p className="text-helper text-muted-foreground">{zoneNote}</p>}
          <LabeledSelect id="limit-hours" label="Email me" value={draft.hours} options={REMIND_OPTIONS} triggerClassName="h-11"
            onChange={hours => change({ hours })} />
          {error && <Notice tone="critical" title="Not saved" role="alert">{error}</Notice>}
          <DialogFooter className="gap-2">
            {cardId && (
              <Button type="button" size="control" variant={removing ? "danger" : "outline"} disabled={saving} className="sm:mr-auto"
                onClick={() => removing ? void run(() => updateBoardCard(cardId, { ticket_by: null }), true) : setRemoving(true)}>
                {removing ? "Confirm removal" : "Remove reminder"}
              </Button>
            )}
            <Button type="button" size="control" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" size="control" variant="primary" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
