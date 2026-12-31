import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { EmptyState, LoadingCards, Notice, Panel } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { TABLE } from "@/components/ui/classes";
import { Fact, FinancePageHeader, SideDrawer } from "@/components/admin/finance/FinanceShared";
import { DepositStatusBadge, Pager, ReceiptPreview } from "@/components/admin/finance/deposits/DepositShared";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { rupeesToPaisa } from "@/lib/admin-bookings/payments";
import {
  checkDuplicateDeposit, dayLabel, fetchDepositAccounts, fetchMyDeposits, fetchMyReceiptLink, receiptProblem, submitDeposit, uploadDepositReceipt,
  type AgencyDeposit, type DepositAccount,
} from "@/lib/deposits";
import { pktDay } from "@/lib/finance/date-range";
import { cn } from "@/lib/utils";
import { DatePickerField } from "@/components/ui/date-picker-field";

// Finance > Deposits for an agency (issue 381): send a bank-transfer receipt, and see what happened to it. The wallet
// changes only when Travelian approves. The gateway returns only this agency's deposits and Travelian's active accounts.
const KEY = ["agency-deposits"];
const PAGE = 50;
const rs = (amount_minor: number) => formatMoney({ amount_minor, currency: "PKR" });
const bankLine = (deposit: AgencyDeposit) => deposit.bank_name || deposit.account_label;

export default function AgencyDeposits() {
  const [offset, setOffset] = useState(0);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<AgencyDeposit | null>(null);
  const deposits = useQuery({ queryKey: [...KEY, offset], queryFn: ({ signal }) => fetchMyDeposits(offset, PAGE, { signal }) });
  const items = deposits.data?.items ?? [];
  return (
    <div className="min-w-0 space-y-6 animate-fade-in">
      <FinancePageHeader title="Deposits" description="Send the receipt of a bank transfer to Travelian. It is added to your wallet after Travelian approves it."
        action={<Button size="control" variant="primary" onClick={() => setAdding(true)}><Plus aria-hidden="true" /> Add deposit</Button>} />
      <section aria-labelledby="my-deposits" className="space-y-3">
        <h2 id="my-deposits" className="font-display text-section font-semibold">My deposits</h2>
        {deposits.isPending && <LoadingCards count={3} label="Loading your deposits" itemClassName="h-12" />}
        {deposits.error && <Notice tone="critical">{deposits.error.message}</Notice>}
        {deposits.data && items.length === 0 && <EmptyState title="No deposits yet.">Use Add deposit after you transfer money to Travelian.</EmptyState>}
        {items.length > 0 && (
          <>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:hidden" aria-label="My deposits">
              {items.map(deposit => (
                <li key={deposit.id}>
                  <Panel className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-section font-semibold tabular-nums">{rs(deposit.amount_minor)}</span>
                      <DepositStatusBadge status={deposit.status} />
                    </div>
                    <dl className="grid grid-cols-2 gap-2">
                      <Fact label="Date">{dayLabel(deposit.paid_on)}</Fact>
                      <Fact label="Bank">{bankLine(deposit)}</Fact>
                      <Fact label="Reference" className="col-span-2"><span className="break-all">{deposit.reference}</span></Fact>
                      {deposit.rejection_reason && <Fact label="Reason rejected" className="col-span-2">{deposit.rejection_reason}</Fact>}
                    </dl>
                    <Button size="control-sm" variant="outline" className="self-start" onClick={() => setOpen(deposit)}>View deposit</Button>
                  </Panel>
                </li>
              ))}
            </ul>
            <div className={cn(TABLE.wrap, "relative hidden xl:block")}>
              <table className={cn(TABLE.table, "min-w-[44rem]")}>
                <caption className="sr-only">My deposits, newest first</caption>
                <thead>
                  <tr className={TABLE.headRow}>
                    {["Date", "Amount", "Bank", "Reference", "Status", ""].map(column => (
                      <th key={column || "actions"} scope="col" className={cn(TABLE.th, column === "Amount" && "text-right")}>{column || <span className="sr-only">Actions</span>}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map(deposit => (
                    <tr key={deposit.id} className={TABLE.row}>
                      <td className={cn(TABLE.td, "whitespace-nowrap tabular-nums")}>{dayLabel(deposit.paid_on)}</td>
                      <td className={cn(TABLE.td, "whitespace-nowrap text-right font-semibold tabular-nums")}>{rs(deposit.amount_minor)}</td>
                      <td className={cn(TABLE.td, "max-w-[11rem]")}><span className="block truncate" title={bankLine(deposit)}>{bankLine(deposit)}</span></td>
                      <td className={cn(TABLE.td, "max-w-[11rem]")}><span className="block truncate" title={deposit.reference}>{deposit.reference}</span></td>
                      <td className={cn(TABLE.td, "max-w-[12rem]")}>
                        <DepositStatusBadge status={deposit.status} />
                        {deposit.rejection_reason && <span className="block truncate text-label text-muted-foreground" title={deposit.rejection_reason}>{deposit.rejection_reason}</span>}
                      </td>
                      <td className={cn(TABLE.td, "text-right")}>
                        <Button size="control-sm" variant="outline" onClick={() => setOpen(deposit)} aria-label={`View deposit ${deposit.reference}`}>View</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager offset={offset} limit={PAGE} total={deposits.data?.total ?? 0} onChange={setOffset} />
          </>
        )}
      </section>
      {adding && <AddDepositDialog onClose={() => setAdding(false)} onSaved={() => setOffset(0)} />}
      {open && (
        <SideDrawer open onClose={() => setOpen(null)} title={`Deposit of ${rs(open.amount_minor)}`} description={`Sent ${formatDateTime(open.submitted_at)}`}>
          <div className="flex flex-col gap-4">
            <DepositStatusBadge status={open.status} />
            {open.rejection_reason && <Notice tone="critical" title="Reason rejected">{open.rejection_reason}</Notice>}
            <dl className="grid grid-cols-2 gap-3">
              <Fact label="Payment date">{dayLabel(open.paid_on)}</Fact>
              <Fact label="Reference"><span className="break-all">{open.reference}</span></Fact>
              <Fact label="Paid into" className="col-span-2">{[open.bank_name, open.account_title, open.account_label].filter(Boolean).join(" · ")}</Fact>
              {open.note && <Fact label="Description" className="col-span-2">{open.note}</Fact>}
            </dl>
            <ReceiptPreview depositId={open.id} fetchLink={fetchMyReceiptLink} />
          </div>
        </SideDrawer>
      )}
    </div>
  );
}

function AccountChoice({ account, checked, name, onSelect }: { account: DepositAccount; checked: boolean; name: string; onSelect: () => void }) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors hover:bg-accent/40 focus-within:ring-2 focus-within:ring-ring",
      checked ? "border-primary bg-accent/40" : "border-border")}>
      <input type="radio" name={name} className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" checked={checked} onChange={onSelect} />
      <span className="flex min-w-0 flex-col break-words">
        <span className="font-semibold">{account.bank_name || account.label}</span>
        {account.account_title && <span className="text-label text-muted-foreground">{account.account_title}</span>}
        {account.account_number && <span className="break-all text-body tabular-nums">Account {account.account_number}</span>}
        {account.iban && <span className="break-all text-body tabular-nums">IBAN {account.iban}</span>}
      </span>
    </label>
  );
}

function AddDepositDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey: [...KEY, "accounts"], queryFn: ({ signal }) => fetchDepositAccounts({ signal }) });
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(pktDay(new Date()));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [touched, setTouched] = useState(false);
  const [duplicates, setDuplicates] = useState<AgencyDeposit[]>([]);
  const paisa = rupeesToPaisa(amount);
  const problem = !account ? "Choose the Travelian account you sent the money to."
    : !paisa ? "Enter the amount in rupees."
    : !paidOn ? "Enter the payment date." : paidOn > pktDay(new Date()) ? "The payment date can't be in the future."
    : !reference.trim() ? "Enter the transaction ID or slip number."
    : receiptProblem(file);

  const save = useMutation({
    // The first Save stops at a warning when something like it was already sent; the second one saves.
    mutationFn: async (confirmed: boolean) => {
      if (!confirmed) {
        const found = await checkDuplicateDeposit({ account_id: account, amount_minor: paisa!, paid_on: paidOn, reference: reference.trim() });
        if (found.length) { setDuplicates(found); return false; }
      }
      const receipt_key = await uploadDepositReceipt(file!);
      await submitDeposit({ account_id: account, amount_minor: paisa!, paid_on: paidOn, reference: reference.trim(), note: note.trim() || null, receipt_key });
      return true;
    },
    onSuccess: saved => {
      if (!saved) return;
      toast.success("Deposit sent for approval.");
      void queryClient.invalidateQueries({ queryKey: KEY });
      onSaved();
      onClose();
    },
  });
  // A warning belongs to the values it was raised for.
  const edit = <T,>(set: (value: T) => void) => (value: T) => { setDuplicates([]); save.reset(); set(value); };

  return (
    <Dialog open onOpenChange={open => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add deposit: manual transfer</DialogTitle>
          <DialogDescription>Transfer the money to a Travelian account first, then send the receipt here.</DialogDescription>
        </DialogHeader>
        <form id={id} noValidate className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); setTouched(true); if (!problem && !save.isPending) save.mutate(duplicates.length > 0); }}>
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-1 text-label font-medium text-muted-foreground">Travelian bank account</legend>
            {accounts.isPending && <LoadingCards count={2} label="Loading bank accounts" itemClassName="h-20" />}
            {accounts.error && <Notice tone="critical">{accounts.error.message}</Notice>}
            {accounts.data?.accounts.length === 0 && <Notice tone="action">Travelian has no receiving account set up yet. Contact Travelian.</Notice>}
            {accounts.data?.accounts.map(option => (
              <AccountChoice key={option.id} account={option} name={`${id}-account`} checked={account === option.id} onSelect={() => edit(setAccount)(option.id)} />
            ))}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <FieldShell id={`${id}-amount`} label="Amount (Rs)"><Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={event => edit(setAmount)(event.target.value)} /></FieldShell>
            <FieldShell id={`${id}-date`} label="Payment date"><DatePickerField id={`${id}-date`} appearance="admin" value={paidOn} max={pktDay(new Date())} onChange={value => edit(setPaidOn)(value ?? "")} /></FieldShell>
          </div>
          <FieldShell id={`${id}-reference`} label="Reference (transaction ID or slip number)">
            <Input id={`${id}-reference`} value={reference} maxLength={120} onChange={event => edit(setReference)(event.target.value)} />
          </FieldShell>
          <FieldShell id={`${id}-receipt`} label="Attachment (receipt or screenshot)" hint="JPG, PNG, WebP or PDF, up to 5 MB.">
            <Input id={`${id}-receipt`} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-describedby={`${id}-receipt-hint`}
              onChange={event => edit(setFile)(event.target.files?.[0] ?? null)} />
          </FieldShell>
          <FieldShell id={`${id}-note`} label="Description (optional)"><Textarea id={`${id}-note`} value={note} maxLength={500} rows={2} onChange={event => setNote(event.target.value)} /></FieldShell>
          {touched && problem && <Notice tone="critical">{problem}</Notice>}
          {duplicates.length > 0 && (
            <Notice tone="action" role="alert" title="This may already be sent">
              <ul>{duplicates.map(d => <li key={d.id} className="break-words">{rs(d.amount_minor)} on {dayLabel(d.paid_on)}, reference {d.reference} ({d.status})</li>)}</ul>
              <p>Press Save anyway if it is a different payment.</p>
            </Notice>
          )}
          {save.error && <Notice tone="critical">{save.error.message}</Notice>}
        </form>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="control" type="submit" form={id} variant="primary" disabled={save.isPending}>
            {save.isPending ? "Saving…" : duplicates.length ? "Save anyway" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
