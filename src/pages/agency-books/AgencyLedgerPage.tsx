import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Ban, Minus, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { BooksHeader, DateFilter, ExportButtons, FormDialog, Totals, VoidDialog, errorText, rs, useRange } from "@/components/admin/agency-books/shared";
import { LedgerTable } from "@/components/admin/agency-books/tables";
import { paisaToInput, rupeesToPaisa } from "@/lib/admin-bookings/payments";
import { pktDay } from "@/lib/finance/date-range";
import {
  WALLET_ACCOUNT, addAccount, addMoney, updateAccount, useBooksAccounts, useBooksLedger, voidEntry, type BooksAccount, type LedgerRow,
} from "@/lib/agency-books";
import { DatePickerField } from "@/components/ui/date-picker-field";

const ALL = "all";
const KIND = { cash: "Cash", bank: "Bank", wallet: "Travelian wallet" } as const;

/** Finance > Accounts & Ledgers (agency): its own cash and bank accounts and the money in and out, with the Travelian
 *  wallet shown read only. It works on its own: no booking or ticket sale is needed. */
export default function AgencyLedgerPage() {
  const [params, setParams] = useSearchParams();
  const account = params.get("account") ?? ALL;
  const [range] = useRange();
  const query = { ...range, ...(account === ALL ? {} : { account_id: account }) };
  const accounts = useBooksAccounts();
  const ledger = useBooksLedger(query);
  const [open, setOpen] = useState<
    { type: "account"; account?: BooksAccount } | { type: "money"; kind: "money_in" | "money_out" } | { type: "void"; row: LedgerRow } | null>(null);
  const close = () => setOpen(null);
  const choose = (value: string) => setParams(current => {
    const next = new URLSearchParams(current);
    if (value === ALL) next.delete("account"); else next.set("account", value);
    return next;
  }, { replace: true });
  const own = (accounts.data?.items ?? []).filter(item => !item.read_only);
  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <BooksHeader title="Accounts & Ledgers" description="Your cash and bank accounts, and every rupee in and out of them."
        action={<Button size="control" variant="primary" onClick={() => setOpen({ type: "account" })}><Plus aria-hidden="true" /> New account</Button>} />
      {accounts.isPending && <LoadingCards count={2} label="Loading your accounts" itemClassName="h-20" />}
      {accounts.error && <Notice tone="critical" title="Accounts couldn't be loaded">{errorText(accounts.error)}</Notice>}
      {accounts.data && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Accounts">
          {accounts.data.items.map(item => (
            <li key={item.id} className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-4">
              <p className="truncate text-label text-muted-foreground">{KIND[item.kind]}{item.active ? "" : " · Switched off"}</p>
              <p className="truncate font-medium" title={item.name}>{item.name}</p>
              <p className="font-display text-section font-bold tabular-nums">{rs(item.balance_minor)}</p>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" size="control-sm" variant="outline" onClick={() => choose(item.id)} aria-pressed={account === item.id}>View ledger</Button>
                {item.read_only ? (
                  <>
                    <Link className="inline-flex min-h-11 items-center text-body font-medium text-primary hover:underline" to="/admin/finance/wallet">Wallet</Link>
                    <Link className="inline-flex min-h-11 items-center text-body font-medium text-primary hover:underline" to="/admin/finance/deposits">Deposits</Link>
                  </>
                ) : <Button type="button" size="control-sm" variant="outline" onClick={() => setOpen({ type: "account", account: item })} aria-label={`Edit ${item.name}`}><Pencil aria-hidden="true" /> Edit</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {accounts.data && own.length === 0 && <EmptyState title="Add your cash or bank account to start your ledger." />}
      <DateFilter>
        <LabeledSelect id="ledger-account" label="Account" value={account} onChange={value => { if (value) choose(value); }} triggerClassName="h-control w-56"
          options={[{ value: ALL, label: "All your accounts" }, ...(accounts.data?.items ?? []).map(item => ({ value: item.id, label: item.name }))]} />
        <ExportButtons report="ledger" query={query} />
        {own.length > 0 && account !== WALLET_ACCOUNT && (
          <div className="flex gap-2">
            <Button size="control" variant="outline" onClick={() => setOpen({ type: "money", kind: "money_in" })}><Plus aria-hidden="true" /> Money in</Button>
            <Button size="control" variant="outline" onClick={() => setOpen({ type: "money", kind: "money_out" })}><Minus aria-hidden="true" /> Money out</Button>
          </div>
        )}
      </DateFilter>
      {ledger.isPending && <LoadingCards count={3} label="Loading the ledger" itemClassName="h-12" />}
      {ledger.error && <Notice tone="critical" title="The ledger couldn't be loaded">{errorText(ledger.error)}</Notice>}
      {ledger.data && (
        <>
          <Totals items={[["Money in", ledger.data.in_minor], ["Money out", ledger.data.out_minor], ["Closing balance", ledger.data.closing_minor]]} />
          {ledger.data.entries.length === 0 ? <EmptyState title="Nothing in this ledger for these dates." /> : (
            <LedgerTable rows={ledger.data.entries} actions={account === WALLET_ACCOUNT ? undefined : row => row.voidable && (
              <Button size="control-sm" variant="outline" className="text-status-critical-text" onClick={() => setOpen({ type: "void", row })} aria-label={`Void ${row.description}`}><Ban aria-hidden="true" /> Void</Button>
            )} />
          )}
        </>
      )}
      {open?.type === "account" && <AccountDialog editing={open.account ?? null} onClose={close} />}
      {open?.type === "money" && <MoneyDialog kind={open.kind} accounts={own.filter(item => item.active)} chosen={account} onClose={close} />}
      {open?.type === "void" && <VoidDialog title="Void this entry?" description={open.row.description} onVoid={reason => voidEntry(open.row.id!, reason)} onClose={close} />}
    </div>
  );
}

function AccountDialog({ editing, onClose }: { editing: BooksAccount | null; onClose: () => void }) {
  const id = useId();
  const [kind, setKind] = useState<"cash" | "bank">(editing?.kind === "cash" ? "cash" : "bank");
  const [name, setName] = useState(editing?.name ?? "");
  const [opening, setOpening] = useState(editing ? paisaToInput(editing.opening_balance_minor) : "");
  const [active, setActive] = useState(editing?.active ?? true);
  const paisa = !opening.trim() || /^0+(\.0{1,2})?$/.test(opening.trim()) ? 0 : rupeesToPaisa(opening);
  return (
    <FormDialog title={editing ? "Edit account" : "New account"} submit={editing ? "Save changes" : "Add account"} saved="Account saved." onClose={onClose}
      check={() => !name.trim() ? "Enter the account name." : paisa === null ? "Enter the opening balance in rupees." : null}
      onSave={() => editing ? updateAccount(editing.id, { name, opening_balance_minor: paisa!, active }) : addAccount({ kind, name, opening_balance_minor: paisa! })}>
      {!editing && <LabeledSelect id={`${id}-kind`} label="Type" value={kind} onChange={value => { if (value) setKind(value as "cash" | "bank"); }}
        options={[{ value: "bank", label: "Bank" }, { value: "cash", label: "Cash" }]} />}
      <FieldShell id={`${id}-name`} label="Account name"><Input id={`${id}-name`} value={name} maxLength={120} onChange={event => setName(event.target.value)} /></FieldShell>
      <FieldShell id={`${id}-opening`} label="Opening balance (Rs)"><Input id={`${id}-opening`} inputMode="decimal" value={opening} onChange={event => setOpening(event.target.value)} /></FieldShell>
      {editing && <LabeledSelect id={`${id}-active`} label="In use" value={active ? "yes" : "no"} onChange={value => { if (value) setActive(value === "yes"); }}
        options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No, switched off" }]} />}
    </FormDialog>
  );
}

function MoneyDialog({ kind, accounts, chosen, onClose }: { kind: "money_in" | "money_out"; accounts: BooksAccount[]; chosen: string; onClose: () => void }) {
  const id = useId();
  const today = pktDay(new Date());
  const [account, setAccount] = useState(accounts.some(item => item.id === chosen) ? chosen : accounts[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState("");
  const paisa = rupeesToPaisa(amount);
  return (
    <FormDialog title={kind === "money_in" ? "Money in" : "Money out"} submit="Save" saved="Saved to the ledger." onClose={onClose}
      check={() => !account ? "Choose the account." : !paisa ? "Enter the amount in rupees." : !date || date > today ? "Enter the date (not in the future)."
        : !description.trim() ? "Say what the money was for." : null}
      onSave={() => addMoney({ kind, account_id: account, amount_minor: paisa!, entry_date: date, description })}>
      <LabeledSelect id={`${id}-account`} label="Account" value={account} onChange={value => { if (value) setAccount(value); }}
        options={accounts.map(item => ({ value: item.id, label: item.name }))} />
      <div className="grid gap-3 sm:grid-cols-2">
        <FieldShell id={`${id}-amount`} label="Amount (Rs)"><Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} /></FieldShell>
        <FieldShell id={`${id}-date`} label="Date"><DatePickerField id={`${id}-date`} appearance="admin" value={date} max={today} onChange={value => setDate(value ?? "")} /></FieldShell>
      </div>
      <FieldShell id={`${id}-description`} label="What for"><Input id={`${id}-description`} value={description} maxLength={500} onChange={event => setDescription(event.target.value)} /></FieldShell>
    </FormDialog>
  );
}
