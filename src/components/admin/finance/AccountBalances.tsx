import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { Tag } from "@/components/ui/status-badge";
import { TABLE } from "@/components/ui/classes";
import { isForbidden, moneyOrDash } from "@/components/admin/finance/FinanceShared";
import { paisaToInput, rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { fetchFinanceAccounts, updateFinanceAccount, type CashReceipt, type FinanceAccount } from "@/lib/finance/ops-api";
import { formatDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";

// Accounts & Ledgers: each account's balance, split Business / Personal (D54). Sales received are fed automatically from
// bank-transfer booking payments and Ticket Sale Entries; personal accounts are never in the company totals.
const KEY = ["finance", "account-balances"];

export function AccountBalances() {
  const accounts = useQuery({ queryKey: KEY, queryFn: ({ signal }) => fetchFinanceAccounts({ signal }) });
  const [editing, setEditing] = useState<FinanceAccount | null>(null);
  if (isForbidden(accounts.error)) return null; // the Receiving accounts card below says who may see this
  return (
    <Card className="rounded-xl shadow-card">
      <CardHeader className="space-y-1 p-5">
        <CardTitle className="font-display text-section" id="account-balances">Account balances</CardTitle>
        <p className="text-label text-muted-foreground">Opening balance + sales received + approved agency deposits − supplier top-ups paid from the account. Personal accounts aren't in the company totals.</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 p-5 pt-0">
        {accounts.isPending && <LoadingCards count={2} label="Loading account balances" itemClassName="h-10" />}
        {accounts.error && <Notice tone="critical">{accounts.error.message}</Notice>}
        {accounts.data && (
          <>
            <Section title="Business" total={moneyOrDash(accounts.data.business_total)} totalLabel="Company total" rows={accounts.data.business} onEdit={setEditing} />
            <Section title="Personal" total={moneyOrDash(accounts.data.personal_total)} totalLabel="Personal total (not in company totals)" rows={accounts.data.personal} onEdit={setEditing} />
            {!!accounts.data.cash?.length && accounts.data.cash_total && (
              <CashSection total={moneyOrDash(accounts.data.cash_total)} rows={accounts.data.cash} receipts={accounts.data.cash_receipts ?? []} onEdit={setEditing} />
            )}
          </>
        )}
      </CardContent>
      {editing && <EditBalanceDialog account={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function Section({ title, total, totalLabel, rows, onEdit }: { title: string; total: string; totalLabel: string; rows: FinanceAccount[]; onEdit: (account: FinanceAccount) => void }) {
  const headingId = `accounts-${title.toLowerCase()}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={headingId} className="text-body font-semibold">{title}</h3>
        <span className="text-label text-muted-foreground">{totalLabel}: <span className="font-semibold text-foreground tabular-nums">{total}</span></span>
      </div>
      {rows.length === 0 ? <EmptyState title={`No ${title.toLowerCase()} account.`} className="py-4">{title === "Personal" ? "Mark an account as personal to keep it out of the company totals." : undefined}</EmptyState> : (
        <div className={cn(TABLE.wrap, "relative shadow-none")}>
          <table className={cn(TABLE.table, "stack-rows min-w-[68rem]")}>
            <thead>
              <tr className={TABLE.headRow}>
                {["Account", "Account / IBAN", "Opening balance", "Sales received", "Agency deposits", "Top-ups paid", "Supplier payments", "Expenses", "Current balance", ""].map(column => (
                  <th key={column || "actions"} scope="col" className={cn(TABLE.th, ["Opening balance", "Sales received", "Agency deposits", "Top-ups paid", "Supplier payments", "Expenses", "Current balance"].includes(column) && "text-right")}>
                    {column || <span className="sr-only">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(account => (
                <tr key={account.id} className={cn(TABLE.row, !account.active && "text-muted-foreground")}>
                  <td className={cn(TABLE.td, "max-w-[14rem]")}>
                    <span className="block truncate font-medium" title={account.label}>{account.label}</span>
                    {!account.active && <Tag>Inactive</Tag>}
                  </td>
                  <td data-label="Account / IBAN" className={cn(TABLE.td, "max-w-[14rem] truncate tabular-nums")} title={account.iban ?? account.account_number ?? undefined}>{account.iban ?? account.account_number ?? "—"}</td>
                  <td data-label="Opening balance" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(account.opening_balance)}</td>
                  <td data-label="Sales received" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(account.sales_received)}</td>
                  <td data-label="Agency deposits" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(account.agency_deposits)}</td>
                  <td data-label="Top-ups paid" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(account.top_ups_paid)}</td>
                  <td data-label="Supplier payments" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(account.supplier_payments)}</td>
                  <td data-label="Expenses" className={cn(TABLE.td, "whitespace-nowrap text-right tabular-nums")}>{moneyOrDash(account.expenses)}</td>
                  <td data-label="Current balance" className={cn(TABLE.td, "whitespace-nowrap text-right font-semibold tabular-nums")}>{moneyOrDash(account.current_balance)}</td>
                  <td className={cn(TABLE.td, "text-right")}><Button size="control-sm" variant="outline" onClick={() => onEdit(account)} aria-label={`Edit ${account.label} balance`}>Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Travelian's cash (issue 546): its own balance, apart from the bank accounts, and what was received with any note. */
function CashSection({ total, rows, receipts, onEdit }: {
  total: string; rows: FinanceAccount[]; receipts: CashReceipt[]; onEdit: (account: FinanceAccount) => void;
}) {
  const money = "whitespace-nowrap text-right tabular-nums";
  return (
    <section aria-labelledby="accounts-cash" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="accounts-cash" className="text-body font-semibold">Cash</h3>
        <span className="text-label text-muted-foreground">Cash balance (not in bank totals): <span className="font-semibold text-foreground tabular-nums">{total}</span></span>
      </div>
      <div className={cn(TABLE.wrap, "relative shadow-none")}>
        <table className={cn(TABLE.table, "stack-rows")}>
          <thead>
            <tr className={TABLE.headRow}>
              {["Account", "Opening balance", "Sales received", "Current balance", ""].map(column => (
                <th key={column || "actions"} scope="col" className={cn(TABLE.th, column && column !== "Account" && "text-right")}>
                  {column || <span className="sr-only">Actions</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(account => (
              <tr key={account.id} className={TABLE.row}>
                <td className={cn(TABLE.td, "font-medium")}>{account.label}</td>
                <td data-label="Opening balance" className={cn(TABLE.td, money)}>{moneyOrDash(account.opening_balance)}</td>
                <td data-label="Sales received" className={cn(TABLE.td, money)}>{moneyOrDash(account.sales_received)}</td>
                <td data-label="Current balance" className={cn(TABLE.td, money, "font-semibold")}>{moneyOrDash(account.current_balance)}</td>
                <td className={cn(TABLE.td, "text-right")}><Button size="control-sm" variant="outline" onClick={() => onEdit(account)} aria-label={`Edit ${account.label} balance`}>Edit</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {receipts.length > 0 && (
        <div className={cn(TABLE.wrap, "relative shadow-none")}>
          <table className={cn(TABLE.table, "stack-rows")}>
            <caption className="sr-only">Cash received, newest first</caption>
            <thead>
              <tr className={TABLE.headRow}>
                {["Date", "Entry", "Customer", "Note", "Amount"].map(column => (
                  <th key={column} scope="col" className={cn(TABLE.th, column === "Amount" && "text-right")}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {receipts.map(receipt => (
                <tr key={receipt.number} className={TABLE.row}>
                  <td data-label="Date" className={cn(TABLE.td, "whitespace-nowrap tabular-nums")}>{formatDate(receipt.at)}</td>
                  <td data-label="Entry" className={cn(TABLE.td, "whitespace-nowrap")}>
                    <Link className="inline-flex min-h-11 items-center font-medium text-primary underline" to={`/admin/finance/ticket-sales/${receipt.number}`}>TSE-{receipt.number}</Link>
                  </td>
                  <td data-label="Customer" className={cn(TABLE.td, "max-w-[14rem] break-words")}>{receipt.customer}</td>
                  <td data-label="Note" className={cn(TABLE.td, "max-w-[20rem] break-words")}>{receipt.note ?? "—"}</td>
                  <td data-label="Amount" className={cn(TABLE.td, money, "font-semibold")}>{moneyOrDash(receipt.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function EditBalanceDialog({ account, onClose }: { account: FinanceAccount; onClose: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [ownership, setOwnership] = useState(account.ownership);
  const [opening, setOpening] = useState(paisaToInput(account.opening_balance.amount_minor));
  const openingPaisa = opening.trim() ? (opening.trim() === "0" ? 0 : rupeesToPaisa(opening)) : 0;
  const save = useMutation({
    mutationFn: () => updateFinanceAccount(account.id, { ownership, opening_balance_minor: openingPaisa }),
    onSuccess: () => { toast.success(`${account.label} saved.`); void queryClient.invalidateQueries({ queryKey: ["finance"] }); onClose(); },
  });
  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{account.label}</DialogTitle>
          <DialogDescription>{account.method === "cash" ? "The cash held when Travelian started tracking it here." : "Whose account it is, and the balance it held when Travelian started tracking it here."}</DialogDescription>
        </DialogHeader>
        <form id={id} className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); if (openingPaisa !== null) save.mutate(); }}>
          {account.method !== "cash" && <div role="radiogroup" aria-label="Account type" className="flex gap-2">
            {(["business", "personal"] as const).map(value => (
              <Button key={value} type="button" role="radio" aria-checked={ownership === value} size="control-sm" variant={ownership === value ? "secondary" : "outline"}
                onClick={() => setOwnership(value)}>{value === "business" ? "Business" : "Personal"}</Button>
            ))}
          </div>}
          <FieldShell id={`${id}-opening`} label="Opening balance (Rs)" error={openingPaisa === null ? "Enter an amount in rupees." : undefined}>
            <Input id={`${id}-opening`} inputMode="decimal" value={opening} onChange={event => setOpening(event.target.value)} />
          </FieldShell>
          {save.error && <Notice tone="critical">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="primary" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
