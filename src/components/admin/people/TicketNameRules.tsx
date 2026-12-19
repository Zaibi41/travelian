import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { Input } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDay } from "@/lib/admin-search/date-display";
import { todayIso } from "@/lib/date-iso";
import { deleteTicketNameRule, listTicketNameRules, saveTicketNameRule, type TicketNameRule } from "@/lib/ticket-names/api";

// Ticket-name rules (issue 333): how each airline writes a passenger who has only one name on the passport, with the source
// and the date the rule was checked. An airline without a rule stops the booking. The gateway makes the ticket name.

const KEY = ["ticket-name-rules"] as const;
const FILLER_TEXT: Record<TicketNameRule["filler"], string> = {
  FNU: "FNU: the passport name is the surname (AQSA/FNU)",
  LNU: "LNU: the passport name is the given name (LNU/AQSA)",
};
const FILLER_SHORT: Record<TicketNameRule["filler"], string> = { FNU: "FNU as the given name", LNU: "LNU as the surname" };

interface Draft { code: string; name: string; filler: TicketNameRule["filler"]; source: string; checked: string }
const blank = (): Draft => ({ code: "", name: "", filler: "FNU", source: "", checked: todayIso() });

export function TicketNameRulesCard() {
  const rules = useQuery({ queryKey: KEY, queryFn: ({ signal }) => listTicketNameRules({ signal }), retry: 1, refetchOnWindowFocus: false });
  const [editing, setEditing] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<TicketNameRule | null>(null);
  const canEdit = rules.data?.can_edit ?? false;
  return (
    <Card className="rounded-xl shadow-card">
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="font-display text-section text-body font-display">Ticket-name rules</CardTitle>
        {canEdit && <Button size="control-sm" variant="outline" onClick={() => setEditing(blank())}>Add rule</Button>}
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-body text-muted-foreground">
          How an airline writes a passenger whose passport has only one name. An airline without a rule stops the booking until the format is confirmed with the airline or supplier.
        </p>
        {rules.isPending && <LoadingCards count={1} label="Loading the ticket-name rules" itemClassName="h-16" />}
        {rules.error && <Notice tone="critical" title="The ticket-name rules couldn't be loaded">{rules.error.message}</Notice>}
        {rules.data && rules.data.rules.length === 0 && <p className="text-body text-muted-foreground">No rules yet.</p>}
        {rules.data && rules.data.rules.length > 0 && (
          <ul className="divide-y divide-border rounded-md border border-border">
            {rules.data.rules.map(rule => (
              <li key={rule.airline_code} className="flex min-w-0 flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-body font-medium text-foreground" title={`${rule.airline_name} (${rule.airline_code})`}>{rule.airline_name} ({rule.airline_code})</span>
                  <span className="text-label text-muted-foreground">{FILLER_SHORT[rule.filler]}</span>
                  <span className="truncate text-label text-muted-foreground" title={rule.source}>Source: {rule.source}</span>
                  <span className="text-label text-muted-foreground">Checked {formatDay(rule.checked_on)}</span>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 gap-2">
                    <Button size="control-sm" variant="outline" aria-label={`Edit the rule for ${rule.airline_name}`}
                      onClick={() => setEditing({ code: rule.airline_code, name: rule.airline_name, filler: rule.filler, source: rule.source, checked: rule.checked_on })}>
                      <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
                    </Button>
                    <Button size="control-sm" variant="outline" aria-label={`Delete the rule for ${rule.airline_name}`} onClick={() => setRemoving(rule)}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <RuleDialog draft={editing} onClose={() => setEditing(null)} />
      <RemoveDialog rule={removing} onClose={() => setRemoving(null)} />
    </Card>
  );
}

function RuleDialog({ draft: initial, onClose }: { draft: Draft | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<Partial<Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const draft = initial ? { ...initial, ...edits } : null;
  const isNew = initial !== null && !initial.code;
  const save = useMutation({
    mutationFn: (value: Draft) => saveTicketNameRule(value.code, { airline_name: value.name.trim(), filler: value.filler, source: value.source.trim(), checked_on: value.checked }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: KEY }); toast.success("Rule saved."); close(); },
    onError: problem => setError(problem.message),
  });
  const close = () => { setEdits({}); setError(null); onClose(); };
  const set = (patch: Partial<Draft>) => setEdits(current => ({ ...current, ...patch }));
  const complete = draft !== null && /^[A-Za-z0-9]{2,3}$/.test(draft.code.trim()) && draft.name.trim().length >= 2 && draft.source.trim().length >= 3 && Boolean(draft.checked);
  return (
    <Dialog open={draft !== null} onOpenChange={open => { if (!open && !save.isPending) close(); }}>
      <DialogContent className="flex max-h-[85vh] w-[calc(100%-2rem)] max-w-lg flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle>{isNew ? "Add ticket-name rule" : "Edit ticket-name rule"}</DialogTitle>
          <DialogDescription>Write down where the rule comes from and when it was checked.</DialogDescription>
        </DialogHeader>
        {draft && (
          <form className="flex min-h-0 flex-col gap-3" onSubmit={event => { event.preventDefault(); setError(null); if (complete) save.mutate(draft); }}>
            <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
                <Labeled id="rule-code" label="Airline code">
                  <Input id="rule-code" value={draft.code} maxLength={3} disabled={!isNew} className="h-control text-body uppercase" onChange={event => set({ code: event.target.value.toUpperCase() })} />
                </Labeled>
                <Labeled id="rule-name" label="Airline name">
                  <Input id="rule-name" value={draft.name} maxLength={80} className="h-control text-body" onChange={event => set({ name: event.target.value })} />
                </Labeled>
              </div>
              <Labeled id="rule-filler" label="How the name is written">
                <Select value={draft.filler} onValueChange={value => set({ filler: value as Draft["filler"] })}>
                  <SelectTrigger id="rule-filler" className="h-control text-body"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(["FNU", "LNU"] as const).map(value => <SelectItem key={value} value={value} className="text-body">{FILLER_TEXT[value]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Labeled>
              <Labeled id="rule-source" label="Source">
                <Input id="rule-source" value={draft.source} maxLength={300} className="h-control text-body" onChange={event => set({ source: event.target.value })} />
              </Labeled>
              <Labeled id="rule-checked" label="Date checked">
                <DatePickerField id="rule-checked" appearance="admin" value={draft.checked} max={todayIso()} placeholder="Select date checked" onChange={value => set({ checked: value ?? "" })} />
              </Labeled>
              {error && <p role="alert" className="text-body text-status-critical-text">{error}</p>}
            </div>
            <DialogFooter className="gap-2">
              <Button size="control" type="button" variant="outline" disabled={save.isPending} onClick={close}>Cancel</Button>
              <Button size="control" type="submit" disabled={save.isPending || !complete}>{save.isPending ? "Saving…" : "Save rule"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Labeled({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-label font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function RemoveDialog({ rule, onClose }: { rule: TicketNameRule | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (code: string) => deleteTicketNameRule(code),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: KEY }); toast.success("Rule deleted."); setError(null); onClose(); },
    onError: problem => setError(problem.message),
  });
  return (
    <AlertDialog open={rule !== null} onOpenChange={open => { if (!open && !remove.isPending) { setError(null); onClose(); } }}>
      <AlertDialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this rule?</AlertDialogTitle>
          <AlertDialogDescription>
            {rule ? `${rule.airline_name} (${rule.airline_code}). ` : ""}Bookings with a one-name passenger on this airline stop until a rule is added again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-body text-status-critical-text">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={remove.isPending} onClick={event => { event.preventDefault(); if (rule) remove.mutate(rule.airline_code); }}>
            {remove.isPending ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
