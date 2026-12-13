import { useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, FileText, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { EmptyState, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Tag } from "@/components/ui/status-badge";
import { TABLE } from "@/components/ui/classes";
import { FinanceForbidden, FinancePageHeader, isForbidden, moneyOrDash } from "@/components/admin/finance/FinanceShared";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { paisaToInput, rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { pktDay } from "@/lib/finance/date-range";
import {
  EXPENSE_CATEGORIES, correctExpense, fetchExpenseReceiptLink, fetchExpenses, fetchSaleOptions, recordExpense, roleName, uploadExpenseReceipt,
  voidExpense, type Expense, type ExpenseCategory, type ExpenseRequest,
} from "@/lib/finance/ops-api";
import { cn } from "@/lib/utils";

// Finance > Expenses (issue 251): operating costs paid from a Travelian account. Saving one takes it off that account's
// balance on Accounts & Ledgers (the gateway works the balance out). Finance records; Super Admin edits (with a reason) or
// voids; the gateway refuses anyone else and says (can_edit) whether to show the buttons.
const NONE = "none";
const KEY = ["finance", "expenses"];
/** "2026-12-10" → "10 Dec 2026" (a calendar day: no time zone shift). */
const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const CATEGORY_LABEL = Object.fromEntries(EXPENSE_CATEGORIES.map(c => [c.value, c.label])) as Record<ExpenseCategory, string>;

interface Draft { date: string; category: ExpenseCategory | typeof NONE; amount: string; account: string; note: string; file: File | null }
const blank = (): Draft => ({ date: pktDay(new Date()), category: NONE, amount: "", account: NONE, note: "", file: null });
const fromExpense = (e: Expense): Draft => ({
  date: e.spent_on, category: e.category, amount: paisaToInput(e.amount.amount_minor), account: e.payment_account_id, note: e.note ?? "", file: null,
});

export default function ExpensesPage() {
  const expenses = useExpenses();
  const [editing, setEditing] = useState<Expense | null>(null);
  if (isForbidden(expenses.error)) {
    return <div className="min-w-0 space-y-6"><FinancePageHeader title="Expenses" description="Operating costs paid from a Travelian account." /><FinanceForbidden /></div>;
  }
  return (
    <div className="min-w-0 space-y-6 animate-fade-in">
      <FinancePageHeader title="Expenses"
        description="Operating costs paid from a Travelian account. Saving one takes it off that account's balance on Accounts & Ledgers." />
      <ExpenseForm key={editing?.id ?? "new"} editing={editing} onDone={() => setEditing(null)} />
      <ExpenseList onEdit={setEditing} />
    </div>
  );
}

function useFilter() {
  const [params, setParams] = useSearchParams();
  const state: "active" | "voided" = params.get("state") === "voided" ? "voided" : "active";
  const setState = (value: string) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value === "voided") next.set("state", value); else next.delete("state");
    return next;
  }, { replace: true });
  return [state, setState] as const;
}

function useExpenses() {
  const [state] = useFilter();
  return useQuery({ queryKey: [...KEY, state], queryFn: ({ signal }) => fetchExpenses(state, { signal }) });
}

function ExpenseForm({ editing, onDone }: { editing: Expense | null; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const options = useQuery({ queryKey: ["finance", "sale-options"], queryFn: ({ signal }) => fetchSaleOptions({ signal }) });
  const [draft, setDraft] = useState<Draft>(() => (editing ? fromExpense(editing) : blank()));
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [fileKey, setFileKey] = useState(0); // clears the file field after saving
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { if (editing) formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }, [editing]);
  const set = (patch: Partial<Draft>) => setDraft(current => ({ ...current, ...patch }));
  const paisa = draft.amount.trim() ? rupeesToPaisa(draft.amount) : null;
  const problem = !draft.date ? "Enter the date." : draft.date > pktDay(new Date()) ? "The date can't be in the future."
    : draft.category === NONE ? "Choose the category." : !paisa ? "Enter the amount in rupees."
    : draft.account === NONE ? "Choose the account it was paid from." : editing && !reason.trim() ? "Say why the expense is being changed." : null;
  const accounts = (options.data?.accounts ?? []).map(account => ({ value: account.id, label: account.detail === "personal" ? `${account.name} (personal)` : account.name }));
  // An expense being edited keeps its account even if that account has since been deactivated.
  if (editing && !accounts.some(account => account.value === editing.payment_account_id)) {
    accounts.push({ value: editing.payment_account_id, label: editing.payment_account ?? "Current account" });
  }
  const save = useMutation({
    mutationFn: async () => {
      const receipt_key = draft.file ? await uploadExpenseReceipt(draft.file) : null;
      const body: ExpenseRequest = {
        spent_on: draft.date, category: draft.category as ExpenseCategory, amount_minor: paisa!, payment_account_id: draft.account,
        note: draft.note.trim() || null, receipt_key,
      };
      return editing ? correctExpense(editing.id, { ...body, reason: reason.trim() }) : recordExpense(body);
    },
    onSuccess: expense => {
      toast.success(editing ? `Expense #${expense.number} updated.` : `Expense #${expense.number} saved.`);
      void queryClient.invalidateQueries({ queryKey: ["finance"] });
      setDraft(blank());
      setReason("");
      setTouched(false);
      setFileKey(key => key + 1);
      if (editing) onDone();
    },
  });
  return (
    <form ref={formRef} id={id} aria-label={editing ? `Edit expense #${editing.number}` : "New expense"} className="scroll-mt-20"
      onSubmit={event => { event.preventDefault(); setTouched(true); if (!problem) save.mutate(); }}>
      <Panel className="flex flex-col gap-4">
        {editing && (
          <Notice tone="action" title={`Editing expense #${editing.number}`}>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>The change is saved in place and the reason is kept in the audit log.</span>
              <Button type="button" variant="outline" size="control-sm" onClick={onDone} disabled={save.isPending}>Cancel edit</Button>
            </span>
          </Notice>
        )}
        {options.error && <Notice tone="critical">{options.error.message}</Notice>}
        <div className="grid gap-3 sm:grid-cols-3">
          <FieldShell id={`${id}-date`} label="Date"><Input id={`${id}-date`} type="date" value={draft.date} max={pktDay(new Date())} onChange={event => set({ date: event.target.value })} /></FieldShell>
          <LabeledSelect id={`${id}-category`} label="Category" value={draft.category} onChange={category => { if (category) set({ category: category as Draft["category"] }); }}
            options={[{ value: NONE, label: "Choose the category" }, ...EXPENSE_CATEGORIES]} />
          <FieldShell id={`${id}-amount`} label="Amount (Rs)"><Input id={`${id}-amount`} inputMode="decimal" value={draft.amount} onChange={event => set({ amount: event.target.value })} /></FieldShell>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <LabeledSelect id={`${id}-account`} label="Payment account" value={draft.account} onChange={account => { if (account) set({ account }); }}
            options={[{ value: NONE, label: options.isPending ? "Loading…" : accounts.length ? "Choose the account" : "No accounts yet" }, ...accounts]} />
          <FieldShell id={`${id}-receipt`} label={editing?.has_receipt ? "Replace the receipt (optional)" : "Receipt (optional)"}>
            <Input key={fileKey} id={`${id}-receipt`} type="file" accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={event => set({ file: event.target.files?.[0] ?? null })} />
          </FieldShell>
        </div>
        <FieldShell id={`${id}-note`} label="Note (optional)"><Textarea id={`${id}-note`} value={draft.note} maxLength={500} rows={2} onChange={event => set({ note: event.target.value })} /></FieldShell>
        {editing && (
          <FieldShell id={`${id}-reason`} label="Reason for the change"><Input id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} /></FieldShell>
        )}
        {touched && problem && <Notice tone="critical">{problem}</Notice>}
        {save.error && <Notice tone="critical">{save.error.message}</Notice>}
        <div className="flex justify-end">
          <Button size="control" type="submit" variant="primary" disabled={save.isPending}>
            {save.isPending ? "Saving…" : editing ? "Save changes" : "Save expense"}
          </Button>
        </div>
      </Panel>
    </form>
  );
}

function ExpenseList({ onEdit }: { onEdit: (expense: Expense) => void }) {
  const [state, setState] = useFilter();
  const expenses = useExpenses();
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const items = expenses.data?.items ?? [];
  const canEdit = expenses.data?.can_edit ?? false;
  return (
    <section aria-labelledby="expenses-heading" className="space-y-3">
      <PanelHeader id="expenses-heading" title="Expenses"
        action={<LabeledSelect id="expenses-state" label="Show" value={state} onChange={setState} triggerClassName="h-control w-44"
          options={[{ value: "active", label: "Recorded" }, { value: "voided", label: "Voided" }]} />} />
      {expenses.isPending && <LoadingCards count={3} label="Loading expenses" itemClassName="h-12" />}
      {expenses.error && !isForbidden(expenses.error) && <Notice tone="critical">{expenses.error.message}</Notice>}
      {expenses.data && items.length === 0 && <EmptyState title={state === "voided" ? "No voided expenses." : "No expenses recorded yet."} />}
      {items.length > 0 && (
        <>
          <p className="text-body">
            <span className="text-muted-foreground">{state === "voided" ? "Total voided" : "Total"}: </span>
            <span className="font-semibold tabular-nums">{moneyOrDash(expenses.data?.total)}</span>
          </p>
          <div className={cn(TABLE.wrap, "relative")}>
            <table className={cn(TABLE.table, "min-w-[56rem]")}>
              <thead>
                <tr className={TABLE.headRow}>
                  {["#", "Date", "Category", "Amount", "Payment account", "Note", "Recorded by", ""].map(column => (
                    <th key={column || "actions"} scope="col" className={cn(TABLE.th, column === "Amount" && "text-right")}>{column || <span className="sr-only">Actions</span>}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map(expense => (
                  <tr key={expense.id} className={cn(TABLE.row, expense.state === "voided" && "text-muted-foreground")}>
                    <td className={cn(TABLE.td, "tabular-nums")}>{expense.number}</td>
                    <td className={cn(TABLE.td, "whitespace-nowrap tabular-nums")}>{dayLabel(expense.spent_on)}</td>
                    <td className={cn(TABLE.td, "min-w-[7rem]")}>{CATEGORY_LABEL[expense.category]}</td>
                    <td className={cn(TABLE.td, "whitespace-nowrap text-right font-semibold tabular-nums")}>{moneyOrDash(expense.amount)}</td>
                    <td className={cn(TABLE.td, "max-w-[10rem]")}>
                      <span className="block truncate" title={expense.payment_account ?? undefined}>{expense.payment_account ?? "—"}</span>
                      {expense.payment_account_ownership === "personal" && <Tag>Personal</Tag>}
                    </td>
                    <td className={cn(TABLE.td, "max-w-[12rem]")}>
                      <span className="block truncate" title={expense.note ?? undefined}>{expense.note ?? "—"}</span>
                      {expense.void_reason && <span className="block truncate text-label" title={expense.void_reason}>Voided: {expense.void_reason}</span>}
                    </td>
                    <td className={cn(TABLE.td, "max-w-[10rem] text-label text-muted-foreground")}>
                      <span className="block truncate" title={expense.recorded_by ?? undefined}>{expense.recorded_by ?? roleName(expense.recorded_by_role)}</span>
                      <span className="block whitespace-nowrap">{formatDateTime(expense.recorded_at)}</span>
                    </td>
                    <td className={cn(TABLE.td, "whitespace-nowrap text-right")}>
                      <span className="flex justify-end gap-1">
                        {expense.has_receipt && <ReceiptButton expense={expense} />}
                        {canEdit && expense.state === "active" && (
                          <>
                            <Button size="control-sm" variant="outline" onClick={() => onEdit(expense)} aria-label={`Edit expense #${expense.number}`}><Pencil aria-hidden="true" /> Edit</Button>
                            <Button size="control-sm" variant="outline" className="text-status-critical-text" onClick={() => setVoiding(expense)} aria-label={`Void expense #${expense.number}`}>
                              <Ban aria-hidden="true" /> Void
                            </Button>
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {voiding && <VoidDialog expense={voiding} onClose={() => setVoiding(null)} />}
    </section>
  );
}

function ReceiptButton({ expense }: { expense: Expense }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    const tab = window.open("", "_blank"); // opened at once so the browser doesn't block it as a pop-up
    try {
      const { url } = await fetchExpenseReceiptLink(expense.id);
      if (tab) { tab.opener = null; tab.location.replace(url); } else window.location.assign(url);
    } catch (error) {
      tab?.close();
      toast.error(error instanceof Error ? error.message : "The receipt can't be opened right now.");
    }
    setBusy(false);
  };
  return (
    <Button size="control-sm" variant="outline" disabled={busy} onClick={open} aria-label={`Open the receipt for expense #${expense.number}`}>
      <FileText aria-hidden="true" /> Receipt
    </Button>
  );
}

function VoidDialog({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const save = useMutation({
    mutationFn: () => voidExpense(expense.id, reason.trim()),
    onSuccess: () => { toast.success(`Expense #${expense.number} voided.`); void queryClient.invalidateQueries({ queryKey: ["finance"] }); onClose(); },
  });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Void expense #{expense.number}?</DialogTitle>
          <DialogDescription>
            {moneyOrDash(expense.amount)} goes back into {expense.payment_account ?? "the account"}'s balance. It stays under Voided, and the audit log keeps the reason.
          </DialogDescription>
        </DialogHeader>
        <form id={id} onSubmit={event => { event.preventDefault(); setTouched(true); if (reason.trim()) save.mutate(); }}>
          <FieldShell id={`${id}-reason`} label="Reason" error={touched && !reason.trim() ? "Say why it's voided." : undefined}>
            <Input id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} />
          </FieldShell>
          {save.error && <Notice tone="critical" className="mt-3">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="destructive" disabled={save.isPending}>{save.isPending ? "Voiding…" : "Void expense"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
