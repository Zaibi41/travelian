import { useState } from "react";
import { EmptyState, LoadingCards, Notice } from "@/components/ui/feedback";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { useBooksAccounts, useBooksDues, useBooksExpenses, useBooksLedger, useBooksSales } from "@/lib/agency-books";
import { Totals, errorText, rs } from "./shared";
import { DuesTable, ExpenseTable, LedgerTable, SalesTable } from "./tables";

const SECTIONS = [
  { value: "ledger", label: "Accounts & Ledger" }, { value: "sales", label: "Ticket sales" },
  { value: "expenses", label: "Expenses" }, { value: "dues", label: "Customer dues" },
];

/** Agency detail > Ledger (Super Admin): the agency's own records, read only. Only the agency changes them. */
export default function AgencyBooksView({ agencyId }: { agencyId: string }) {
  const [section, setSection] = useState("ledger");
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-body text-muted-foreground">The agency's own records, read only. They are not part of Travelian's finance figures.</p>
      <LabeledSelect id="agency-books-section" label="Show" value={section} onChange={value => { if (value) setSection(value); }} options={SECTIONS} triggerClassName="h-control w-full sm:w-64" />
      {section === "ledger" && <Ledger agencyId={agencyId} />}
      {section === "sales" && <Sales agencyId={agencyId} />}
      {section === "expenses" && <Expenses agencyId={agencyId} />}
      {section === "dues" && <Dues agencyId={agencyId} />}
    </div>
  );
}

function State({ query, empty, count }: { query: { isPending: boolean; error: unknown }; empty: string; count?: number }) {
  if (query.isPending) return <LoadingCards count={2} label="Loading" itemClassName="h-12" />;
  if (query.error) return <Notice tone="critical" title="This couldn't be loaded">{errorText(query.error)}</Notice>;
  return count === 0 ? <EmptyState title={empty} /> : null;
}

function Ledger({ agencyId }: { agencyId: string }) {
  const [account, setAccount] = useState("all");
  const accounts = useBooksAccounts(agencyId);
  const ledger = useBooksLedger(account === "all" ? {} : { account_id: account }, agencyId);
  return (
    <>
      <State query={accounts} empty="" />
      {accounts.data && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Accounts">
          {accounts.data.items.map(item => (
            <li key={item.id} className="min-w-0 rounded-xl border border-border bg-card p-4">
              <p className="truncate font-medium" title={item.name}>{item.name}</p>
              <p className="font-display text-section font-bold tabular-nums">{rs(item.balance_minor)}</p>
            </li>
          ))}
        </ul>
      )}
      <LabeledSelect id="agency-books-account" label="Account" value={account} onChange={value => { if (value) setAccount(value); }} triggerClassName="h-control w-full sm:w-64"
        options={[{ value: "all", label: "All the agency's accounts" }, ...(accounts.data?.items ?? []).map(item => ({ value: item.id, label: item.name }))]} />
      <State query={ledger} empty="Nothing in this ledger yet." count={ledger.data?.entries.length} />
      {!!ledger.data?.entries.length && <LedgerTable rows={ledger.data.entries} />}
    </>
  );
}

function Sales({ agencyId }: { agencyId: string }) {
  const sales = useBooksSales({}, agencyId);
  return (
    <>
      <State query={sales} empty="No ticket sales entered yet." count={sales.data?.items.length} />
      {!!sales.data?.items.length && (
        <>
          <Totals items={[["Sales", sales.data.sale_minor], ["Received", sales.data.received_minor], ["Due from customers", sales.data.due_minor]]} />
          <SalesTable rows={sales.data.items} />
        </>
      )}
    </>
  );
}

function Expenses({ agencyId }: { agencyId: string }) {
  const expenses = useBooksExpenses({}, agencyId);
  return (
    <>
      <State query={expenses} empty="No expenses entered yet." count={expenses.data?.items.length} />
      {!!expenses.data?.items.length && <><Totals items={[["Total", expenses.data.total_minor]]} /><ExpenseTable rows={expenses.data.items} /></>}
    </>
  );
}

function Dues({ agencyId }: { agencyId: string }) {
  const dues = useBooksDues(agencyId);
  return (
    <>
      <State query={dues} empty="Nobody owes this agency anything." count={dues.data?.items.length} />
      {!!dues.data?.items.length && <><Totals items={[["Total due", dues.data.due_minor]]} /><DuesTable rows={dues.data.items} /></>}
    </>
  );
}
