import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/feedback";
import { FieldLabel, FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { formatMoney } from "@/lib/admin-bookings/format";
import { BOARD_STAGES, createBoardCard, updateBoardCard, type BoardCard, type BoardStage } from "@/lib/customer-board";
import { listQuotations } from "@/lib/quotations";
import { searchCustomers } from "@/lib/saved-people/api";
import { fullName } from "@/lib/saved-people/states";

const NONE = "none";
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;

/** Add or edit one card. A saved customer fills the name and contact; the fields stay editable. */
export function BoardCardDialog({ card, onClose, onSaved }: { card?: BoardCard; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState({
    customer_name: card?.customer_name ?? "", phone: card?.phone ?? "", email: card?.email ?? "", person_id: card?.person_id ?? "",
    quotation_id: card?.quotation?.id ?? "", stage: (card?.stage ?? "enquiry") as BoardStage,
    follow_up_on: card?.follow_up_on ?? "", note: card?.note ?? "",
  });
  const [find, setFind] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string; email?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const change = (patch: Partial<typeof draft>) => setDraft(current => ({ ...current, ...patch }));

  const people = useQuery({
    queryKey: ["saved-people", "typeahead", find.trim()],
    queryFn: ({ signal }) => searchCustomers(find.trim(), { signal }),
    enabled: find.trim().length >= 2,
    retry: false,
  });
  const quotations = useQuery({ queryKey: ["quotations", { page: 1 }], queryFn: ({ signal }) => listQuotations({ page: 1 }, signal), retry: false });
  const listed = (quotations.data?.items ?? []).map(q => ({
    value: q.id, label: [q.customer_name, `${q.trip.origin} → ${q.trip.destination}`, formatMoney(q.total)].filter(Boolean).join(" · "),
  }));
  // An older quotation already on the card may not be in the newest page.
  if (card?.quotation && !listed.some(option => option.value === card.quotation!.id)) {
    listed.push({ value: card.quotation.id, label: `${card.quotation.origin} → ${card.quotation.destination} · ${formatMoney(card.quotation.total)}` });
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const next = {
      name: draft.customer_name.trim() ? undefined : "Enter the customer's name.",
      phone: !draft.phone.trim() || PHONE.test(draft.phone.trim()) ? undefined : "Enter a phone number, for example 0300 1234567.",
      email: !draft.email.trim() || EMAIL.test(draft.email.trim()) ? undefined : "Enter an email address, for example name@example.com.",
    };
    setErrors(next);
    if (next.name || next.phone || next.email) return;
    setSaving(true);
    setError(null);
    const body = {
      customer_name: draft.customer_name.trim(), phone: draft.phone.trim() || null, email: draft.email.trim() || null,
      person_id: draft.person_id || null, quotation_id: draft.quotation_id || null, stage: draft.stage,
      follow_up_on: draft.follow_up_on || null, note: draft.note.trim() || null,
    };
    try {
      await (card ? updateBoardCard(card.id, body) : createBoardCard(body));
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{card ? "Edit enquiry" : "Add enquiry"}</DialogTitle>
          <DialogDescription>Whoever adds an enquiry is emailed a reminder on its follow-up date.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <FieldShell id="board-find" label="Find saved customer" hint="Name, phone, email or document number.">
            <Input id="board-find" value={find} autoComplete="off" maxLength={64} onChange={event => setFind(event.target.value)} />
          </FieldShell>
          {find.trim().length >= 2 && people.data && (
            people.data.results.length === 0 ? <p className="text-helper text-muted-foreground">No saved customer matches.</p> : (
              <ul aria-label="Saved customers" className="flex max-h-48 flex-col overflow-y-auto rounded-md border border-border">
                {people.data.results.map(person => (
                  <li key={person.id}>
                    <button type="button" className="flex min-h-11 w-full min-w-0 items-center justify-between gap-2 px-3 text-left text-body hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      onClick={() => {
                        change({ person_id: person.id, customer_name: fullName(person), phone: person.phone ?? "", email: person.email ?? "" });
                        setFind("");
                      }}>
                      <span className="truncate">{fullName(person)}</span>
                      <span className="shrink-0 text-label text-muted-foreground">{person.phone}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}
          <FieldShell id="board-name" label="Customer name" error={errors.name}>
            <Input id="board-name" value={draft.customer_name} maxLength={120} aria-invalid={errors.name ? true : undefined}
              onChange={event => change({ customer_name: event.target.value, person_id: "" })} />
          </FieldShell>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldShell id="board-phone" label="Phone" error={errors.phone}>
              <Input id="board-phone" type="tel" value={draft.phone} maxLength={20} aria-invalid={errors.phone ? true : undefined}
                onChange={event => change({ phone: event.target.value })} />
            </FieldShell>
            <FieldShell id="board-email" label="Email" error={errors.email}>
              <Input id="board-email" type="email" value={draft.email} maxLength={254} aria-invalid={errors.email ? true : undefined}
                onChange={event => change({ email: event.target.value })} />
            </FieldShell>
            <LabeledSelect id="board-stage" label="Stage" value={draft.stage} options={BOARD_STAGES}
              onChange={stage => change({ stage: stage as BoardStage })} />
            <div className="flex min-w-0 flex-col gap-1">
              <FieldLabel htmlFor="board-follow-up">Follow-up date</FieldLabel>
              <DatePickerField id="board-follow-up" appearance="admin" keepOnScreen value={draft.follow_up_on}
                onChange={iso => change({ follow_up_on: iso ?? "" })} />
              {draft.follow_up_on && (
                <button type="button" className="min-h-11 self-start text-label font-medium text-teal hover:underline" onClick={() => change({ follow_up_on: "" })}>
                  Clear date
                </button>
              )}
            </div>
          </div>
          <LabeledSelect id="board-quotation" label="Quotation" value={draft.quotation_id || NONE}
            options={[{ value: NONE, label: quotations.isPending ? "Loading…" : "None" }, ...listed]}
            onChange={value => change({ quotation_id: value === NONE ? "" : value })} />
          <FieldShell id="board-note" label="Note">
            <Textarea id="board-note" value={draft.note} maxLength={500} onChange={event => change({ note: event.target.value })} />
          </FieldShell>
          {error && <Notice tone="critical" title="Not saved" role="alert">{error}</Notice>}
          <DialogFooter className="gap-2">
            <Button type="button" size="control" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" size="control" variant="primary" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
