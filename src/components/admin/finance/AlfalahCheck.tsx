// Finance > Reconciliation > Bank Alfalah (issue 498): choose the bank's settlement file, say which column holds
// what, and see it against the recorded Bank Alfalah payments. The bank's layout isn't assumed. Read only: the gateway
// reads and matches, and stores nothing. Only the column choice is remembered, in this browser.
import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Notice } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { StatusBadge } from "@/components/ui/status-badge";
import { TABLE } from "@/components/ui/classes";
import { formatMoney } from "@/lib/admin-bookings/format";
import { matchAlfalahFile, previewAlfalahFile, type AlfalahCheck as Check, type AlfalahResult, type AlfalahRow } from "@/lib/finance/api";
import { GatewayError } from "@/lib/gateway/client";
import { cn } from "@/lib/utils";

type Field = keyof Check["columns"];
type DateFormat = NonNullable<Check["date_format"]>;
type Choice = { header_row: number; date_format: DateFormat; columns: Partial<Record<Field, string>> };

export const ALFALAH_COLUMNS_KEY = "travelian.recon.alfalah.columns";
const NONE = "__none";
const FIELDS: { field: Field; label: string; required?: boolean }[] = [
  { field: "reference", label: "Transaction or order reference", required: true }, { field: "amount", label: "Amount (gross)", required: true },
  { field: "date", label: "Transaction date", required: true }, { field: "fee", label: "Fee" },
];
const MAX_BYTES = 2 * 1024 * 1024;
const PAGE = 50;

function remembered(): Choice {
  const blank: Choice = { header_row: 1, date_format: "DD/MM/YYYY", columns: {} };
  try {
    return { ...blank, ...JSON.parse(localStorage.getItem(ALFALAH_COLUMNS_KEY) ?? "{}") as Partial<Choice> };
  } catch {
    return blank;
  }
}

const problemsOf = (error: unknown) => error instanceof GatewayError && Array.isArray(error.extra.problems) ? error.extra.problems as string[] : [];

export function AlfalahCheck() {
  const [choosing, setChoosing] = useState(false);
  const [checked, setChecked] = useState<{ name: string; result: AlfalahResult } | null>(null);
  return (
    <Card className="rounded-xl shadow-card">
      <CardContent className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-body text-muted-foreground">Check a Bank Alfalah settlement file against the Bank Alfalah payments Travelian recorded. Nothing is saved or changed.</p>
          <Button size="control" variant="primary" onClick={() => setChoosing(true)}><Upload aria-hidden="true" /> Check a file</Button>
        </div>
        {checked && <Results name={checked.name} result={checked.result} />}
      </CardContent>
      {choosing && <FileDialog onClose={() => setChoosing(false)} onChecked={(name, result) => { setChecked({ name, result }); setChoosing(false); }} />}
    </Card>
  );
}

function FileDialog({ onClose, onChecked }: { onClose: () => void; onChecked: (name: string, result: AlfalahResult) => void }) {
  const id = useId();
  const [saved] = useState(remembered);
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [headerRow, setHeaderRow] = useState(String(saved.header_row));
  const [dateFormat, setDateFormat] = useState<DateFormat>(saved.date_format);
  const [columns, setColumns] = useState<Choice["columns"]>(saved.columns);
  const row = Math.min(50, Math.max(1, Math.trunc(Number(headerRow)) || 1));

  const read = useMutation({ mutationFn: (body: { content: string; header_row: number }) => previewAlfalahFile({ content_base64: body.content, header_row: body.header_row }) });
  const pick = useMutation({
    mutationFn: async (picked: File) => {
      if (picked.size > MAX_BYTES) throw new Error("The file is larger than 2 MB. Split it by month.");
      return new Promise<{ name: string; content: string }>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ name: picked.name, content: String(reader.result ?? "").split(",")[1] ?? "" });
        reader.onerror = () => reject(new Error("The file couldn't be read. Try again."));
        reader.readAsDataURL(picked);
      });
    },
    onMutate: () => { setFile(null); read.reset(); check.reset(); },
    onSuccess: data => { setFile(data); read.mutate({ content: data.content, header_row: row }); },
  });
  const preview = file ? read.data : undefined;
  // A remembered column only counts when this file has it.
  const chosen = Object.fromEntries(Object.entries(columns).filter(([, value]) => value && preview?.columns.includes(value))) as Choice["columns"];
  const missing = FIELDS.filter(f => f.required && !chosen[f.field]).map(f => f.label);
  const ready = !!preview && !missing.length && !read.isPending;
  const check = useMutation({
    mutationFn: () => matchAlfalahFile({ content_base64: file!.content, header_row: row, date_format: dateFormat, columns: chosen as Check["columns"] }),
    onSuccess: result => {
      try {
        localStorage.setItem(ALFALAH_COLUMNS_KEY, JSON.stringify({ header_row: row, date_format: dateFormat, columns: chosen } satisfies Choice));
      } catch { /* storage blocked: the choice just isn't remembered */ }
      onChecked(file!.name, result);
    },
  });
  const error = pick.error ?? read.error ?? check.error;
  const problems = problemsOf(check.error);

  return (
    <Dialog open onOpenChange={open => !open && !check.isPending && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Check a Bank Alfalah file</DialogTitle>
          <DialogDescription>A CSV or Excel (.xlsx) file up to 2 MB. It isn't kept, and no payment, booking or ledger is changed.</DialogDescription>
        </DialogHeader>
        <form id={id} className="flex min-w-0 flex-col gap-3" onSubmit={event => { event.preventDefault(); if (ready) check.mutate(); }}>
          <label className="flex flex-col gap-1 text-label text-muted-foreground">
            Settlement file
            <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="min-w-0 text-body text-foreground file:mr-3 file:h-11 file:rounded-md file:border file:bg-background file:px-3 file:text-body"
              onChange={event => { const picked = event.target.files?.[0]; if (picked) pick.mutate(picked); }} />
          </label>
          <label className="flex flex-col gap-1 text-label text-muted-foreground sm:max-w-xs">
            Column names are on row
            <Input type="number" inputMode="numeric" min={1} max={50} value={headerRow} className="h-11"
              onChange={event => setHeaderRow(event.target.value)}
              onBlur={() => { setHeaderRow(String(row)); if (file && read.variables?.header_row !== row) { check.reset(); read.mutate({ content: file.content, header_row: row }); } }} />
          </label>
          {(pick.isPending || read.isPending) && <p role="status" className="text-body text-muted-foreground">Reading the file…</p>}
          {preview && (
            <>
              <p className="text-body text-muted-foreground">{preview.rows} row{preview.rows === 1 ? "" : "s"}. Say which column holds what:</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {FIELDS.map(f => (
                  <LabeledSelect key={f.field} id={`${id}-${f.field}`} label={`${f.label}${f.required ? "" : " (optional)"}`} value={chosen[f.field] ?? NONE} triggerClassName="h-11"
                    onChange={value => setColumns(current => ({ ...current, [f.field]: value === NONE ? undefined : value }))}
                    options={[{ value: NONE, label: "Not chosen" }, ...[...new Set(preview.columns.filter(Boolean))].map(column => ({ value: column, label: column }))]} />
                ))}
                <LabeledSelect id={`${id}-date-format`} label="Dates are written as" value={dateFormat} triggerClassName="h-11"
                  onChange={value => setDateFormat(value as DateFormat)} options={preview.date_formats.map(format => ({ value: format, label: format }))} />
              </div>
              <div className={cn(TABLE.wrap, "shadow-none")}>
                <table className={cn(TABLE.table, "min-w-[30rem]")} aria-label="First rows of the file">
                  <thead><tr className={TABLE.headRow}>{preview.columns.map((c, i) => <th key={i} scope="col" className={TABLE.th}>{c}</th>)}</tr></thead>
                  <tbody>{preview.sample.map((cells, r) => <tr key={r} className={TABLE.row}>{preview.columns.map((_, c) => <td key={c} className={cn(TABLE.td, "max-w-[12rem] truncate")} title={cells[c]}>{cells[c]}</td>)}</tr>)}</tbody>
                </table>
              </div>
              {missing.length > 0 && <p className="text-label text-muted-foreground">Still to choose: {missing.join(", ")}.</p>}
            </>
          )}
          {error && (
            <Notice tone="critical" title={error.message}>
              {problems.length > 0 && <ul className="list-disc pl-5">{problems.slice(0, 10).map(problem => <li key={problem}>{problem}</li>)}</ul>}
            </Notice>
          )}
        </form>
        <DialogFooter className="sticky bottom-0 gap-2 border-t bg-background pt-3">
          <Button size="control" variant="outline" onClick={onClose} disabled={check.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="primary" disabled={!ready || check.isPending}>{check.isPending ? "Checking…" : "Check"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Booking({ reference }: { reference: string }) {
  return <Link to={`/admin/bookings/${encodeURIComponent(reference)}`} className="font-medium text-primary underline-offset-2 hover:underline">{reference}</Link>;
}

function Results({ name, result }: { name: string; result: AlfalahResult }) {
  const fileRow = (line: AlfalahRow) => (
    <li key={line.line_no} className="flex min-w-0 flex-col gap-1 rounded-lg border p-3 text-body">
      <span className="flex flex-wrap items-center gap-x-2">
        <span className="whitespace-nowrap font-semibold tabular-nums">{formatMoney(line.amount)}</span>
        {line.recorded && line.recorded.amount_minor !== line.amount.amount_minor && <span className="text-muted-foreground">Travelian: {formatMoney(line.recorded)}</span>}
        {line.fee && <span className="text-muted-foreground">fee {formatMoney(line.fee)}</span>}
        {line.booking_reference && <Booking reference={line.booking_reference} />}
      </span>
      <span className="break-all text-label text-muted-foreground">{[`Row ${line.line_no}`, line.occurred_on, line.reference].filter(Boolean).join(" · ")}</span>
      {line.note && <span className="text-label text-muted-foreground">{line.note}</span>}
    </li>
  );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="break-all text-body" role="status">
        <span className="font-semibold">{name}</span>: {result.rows} row{result.rows === 1 ? "" : "s"} dated {result.date_from} to {result.date_to}.
      </p>
      <Group title="Amount differs" severity="critical" items={result.amount_differs.map(fileRow)} />
      <Group title="In file only" severity="action" items={result.file_only.map(fileRow)} />
      <Group title="Recorded but not in file" severity="action" items={result.not_in_file.map((p, i) => (
        <li key={i} className="flex min-w-0 flex-col gap-1 rounded-lg border p-3 text-body">
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="whitespace-nowrap font-semibold tabular-nums">{formatMoney(p.amount)}</span>
            <Booking reference={p.booking_reference} />
          </span>
          <span className="break-all text-label text-muted-foreground">
            {[p.received_on, p.reference, p.order_id && p.order_id !== p.reference ? `order ${p.order_id}` : null].filter(Boolean).join(" · ")}
          </span>
        </li>
      ))} />
      <Group title="Matched" severity="fine" items={result.matched.map(fileRow)} />
    </div>
  );
}

function Group({ title, severity, items }: { title: string; severity: "critical" | "action" | "fine"; items: ReactNode[] }) {
  const [shown, setShown] = useState(PAGE);
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 text-body font-bold">
        {title}
        <StatusBadge severity={items.length ? severity : "fine"}>{items.length}</StatusBadge>
      </h2>
      {items.length > 0 && <ul className="flex flex-col gap-2">{items.slice(0, shown)}</ul>}
      {items.length > shown && (
        <Button variant="outline" size="control" className="self-start" onClick={() => setShown(n => n + PAGE)}>Show more ({items.length - shown} more)</Button>
      )}
    </section>
  );
}
