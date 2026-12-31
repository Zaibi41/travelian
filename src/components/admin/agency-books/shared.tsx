import { useId, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Notice } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { formatMoney } from "@/lib/admin-bookings/format";
import { GatewayError } from "@/lib/gateway/client";
import { downloadReport, useRefreshBooks, type Range, type Report } from "@/lib/agency-books";
import { formatDate } from "@/lib/format-date";
import { DatePickerField } from "@/components/ui/date-picker-field";

export const rs = (amount_minor: number) => formatMoney({ amount_minor, currency: "PKR" });

/** "2026-12-10" → "10 Dec 2026" (a calendar day: no time zone shift). */
export const dayLabel = (day: string) =>
  formatDate(day);

export function errorText(error: unknown) {
  if (error instanceof GatewayError && error.kind === "forbidden") return "Ask your agency owner for access to this page.";
  return error instanceof Error ? error.message : "Try again.";
}

export function BooksHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h1 className="font-display text-page-title font-bold text-foreground">{title}</h1>
        <p className="max-w-[70ch] text-body text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

/** From and To, kept in the address. No dates means everything. */
export function useRange() {
  const [params, setParams] = useSearchParams();
  const range: Range = { ...(params.get("from") ? { date_from: params.get("from")! } : {}), ...(params.get("to") ? { date_to: params.get("to")! } : {}) };
  const set = (name: "from" | "to", value: string) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value) next.set(name, value); else next.delete(name);
    return next;
  }, { replace: true });
  return [range, set] as const;
}

export function DateFilter({ children }: { children?: ReactNode }) {
  const id = useId();
  const [range, set] = useRange();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <FieldShell id={`${id}-from`} label="From"><DatePickerField id={`${id}-from`} appearance="admin" value={range.date_from ?? ""} onChange={value => set("from", value ?? "")} /></FieldShell>
      <FieldShell id={`${id}-to`} label="To"><DatePickerField id={`${id}-to`} appearance="admin" value={range.date_to ?? ""} onChange={value => set("to", value ?? "")} /></FieldShell>
      {children}
    </div>
  );
}

export function ExportButtons({ report, query = {} }: { report: Report; query?: Range & { account_id?: string } }) {
  const download = useMutation({
    mutationFn: (type: "xlsx" | "pdf") => downloadReport(report, type, query),
    onError: error => toast.error(errorText(error)),
  });
  return (
    <div className="flex gap-2">
      {(["xlsx", "pdf"] as const).map(type => (
        <Button key={type} type="button" size="control" variant="outline" disabled={download.isPending} onClick={() => download.mutate(type)}>
          <Download aria-hidden="true" /> {type === "xlsx" ? "Excel" : "PDF"}
        </Button>
      ))}
    </div>
  );
}

export function Totals({ items }: { items: [string, number][] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border border-border bg-card p-4">
          <dt className="text-label text-muted-foreground">{label}</dt>
          <dd className="font-display text-section font-bold tabular-nums">{rs(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A dialog with one form; it stays open until the gateway accepts it. `check` returns what still needs filling in. */
export function FormDialog({ title, description, submit, destructive, check, onSave, onClose, saved, children }: {
  title: string; description?: string; submit: string; destructive?: boolean; check?: () => string | null;
  onSave: () => Promise<unknown>; onClose: () => void; saved: string; children: ReactNode;
}) {
  const id = useId();
  const refresh = useRefreshBooks();
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({ mutationFn: onSave, onSuccess: () => { toast.success(saved); void refresh(); onClose(); } });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="overflow-hidden sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form id={id} noValidate className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-1" onSubmit={event => {
          event.preventDefault();
          const found = check?.() ?? null;
          setProblem(found);
          if (!found) save.mutate();
        }}>
          {children}
          {problem && <Notice tone="critical">{problem}</Notice>}
          {save.error && <Notice tone="critical">{errorText(save.error)}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant={destructive ? "destructive" : "primary"} disabled={save.isPending}>
            {save.isPending ? "Saving…" : submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VoidDialog({ title, description, onVoid, onClose }: {
  title: string; description: string; onVoid: (reason: string) => Promise<unknown>; onClose: () => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  return (
    <FormDialog title={title} description={description} submit="Void" destructive saved="Voided." onClose={onClose}
      check={() => (reason.trim() ? null : "Say why it's voided.")} onSave={() => onVoid(reason.trim())}>
      <FieldShell id={`${id}-reason`} label="Reason"><Input id={`${id}-reason`} value={reason} maxLength={500} onChange={event => setReason(event.target.value)} /></FieldShell>
    </FormDialog>
  );
}
