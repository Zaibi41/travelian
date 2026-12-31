import { useSearchParams } from "react-router-dom";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { searchStatement } from "@/lib/statement-search";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { GatewayError } from "@/lib/gateway/client";
import { AccountLedgerTable } from "@/components/admin/agency/AccountLedgerTable";
import { LEDGER_KIND_LABEL, useAgencyLedger, useAgencyWallet } from "@/lib/agency-wallet";
import { DatePickerField } from "@/components/ui/date-picker-field";

/** Finance > Wallet (agency owner and staff): the agency's own balance and ledger. Travelian adds deposits and corrections;
 *  booking payments come off the balance. */
export default function AgencyWalletPage() {
  const wallet = useAgencyWallet();
  const ledger = useAgencyLedger();
  const [params, setParams] = useSearchParams();
  const [q, from, to] = ["q", "from", "to"].map(name => params.get(name) ?? "");
  const setFilter = (name: string, value: string) => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (value) next.set(name, value); else next.delete(name);
    return next;
  }, { replace: true });
  const found = searchStatement(ledger.data?.entries ?? [], q, from, to);
  const rs = (amount_minor: number) => formatMoney({ amount_minor, currency: "PKR" });
  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <div>
        <h1 className="font-display text-page-title font-bold text-foreground">Wallet</h1>
        <p className="text-body text-muted-foreground">Your balance and every deposit, correction and booking payment.</p>
      </div>
      {wallet.isPending && <LoadingCards count={2} label="Loading your wallet" itemClassName="h-24" />}
      {wallet.error && <Notice tone="critical" title="The wallet couldn't be loaded">{wallet.error instanceof GatewayError ? wallet.error.message : "Try again."}</Notice>}
      {wallet.data && (
        <>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-label text-muted-foreground">Balance</p>
            <p className="font-display text-page-title font-bold tabular-nums">{rs(wallet.data.balance_minor)}</p>
            {/* travelian#497: the gateway sets this money aside and says what is left. */}
            {!!wallet.data.unpaid_holds_count && (
              <>
                {wallet.data.available_minor !== undefined && (
                  <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-body">
                    <div className="flex gap-1"><dt>Held for bookings:</dt><dd className="font-semibold tabular-nums">{rs(wallet.data.held_minor ?? 0)}</dd></div>
                    <div className="flex gap-1"><dt>Available:</dt><dd className="font-semibold tabular-nums">{rs(wallet.data.available_minor)}</dd></div>
                  </dl>
                )}
                <p className="mt-1 text-body">
                  Due on unpaid holds: <span className="font-semibold tabular-nums">{rs(wallet.data.unpaid_holds_minor ?? 0)}</span>{" "}
                  <span className="text-muted-foreground">({wallet.data.unpaid_holds_count} {wallet.data.unpaid_holds_count === 1 ? "booking" : "bookings"})</span>
                </p>
              </>
            )}
          </div>
          {wallet.data.entries.length === 0 ? (
            <p className="rounded-xl border border-border bg-card p-4 text-body text-muted-foreground">Nothing yet. Travelian adds your deposits here.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-left text-body">
                <caption className="sr-only">Wallet ledger, newest first</caption>
                <thead>
                  <tr className="border-b border-border">
                    {["When", "Type", "Reference", "Amount", "Balance"].map((name, index) => (
                      <th key={name} scope="col" className={`h-table-header px-2.5 font-semibold text-foreground ${index > 2 ? "text-right" : ""}`}>{name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {wallet.data.entries.map((entry, index) => (
                    <tr key={`${entry.at}-${index}`} className="border-b border-border last:border-0">
                      <td className="whitespace-nowrap px-2.5 py-2">{formatDateTime(entry.at)}</td>
                      <td className="px-2.5 py-2">{LEDGER_KIND_LABEL[entry.kind]}{entry.reason ? <span className="block text-label text-muted-foreground">{entry.reason}</span> : null}</td>
                      <td className="max-w-48 truncate px-2.5 py-2" title={entry.reference ?? undefined}>{entry.reference ?? "—"}</td>
                      <td className={`whitespace-nowrap px-2.5 py-2 text-right tabular-nums ${entry.amount_minor < 0 ? "text-status-critical-text" : ""}`}>{rs(entry.amount_minor)}</td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums">{rs(entry.balance_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h2 className="font-display text-section font-bold">Account ledger</h2>
          <p className="-mt-3 text-body text-muted-foreground">Everything between your agency and Travelian: bookings charged, payments, cancellations and refunds. Balance is what you owe after each line; a minus is owed to you.</p>
          {ledger.isPending && <LoadingCards count={1} label="Loading the account ledger" itemClassName="h-24" />}
          {ledger.error && <Notice tone="critical" title="The account ledger couldn't be loaded">{ledger.error instanceof GatewayError ? ledger.error.message : "Try again."}</Notice>}
          {ledger.data && (
            <>
              <dl className="grid gap-3 sm:grid-cols-3">
                {[["Billed", ledger.data.billed_minor], ["Paid", ledger.data.paid_minor], ["Balance owed", ledger.data.balance_minor]].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border bg-card p-4"><dt className="text-label text-muted-foreground">{label}</dt><dd className="font-display text-section font-bold tabular-nums">{rs(value as number)}</dd></div>
                ))}
              </dl>
              {ledger.data.entries.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
                  <FieldShell id="stmt-search" label="Search"><Input id="stmt-search" className="max-md:h-11" type="search" placeholder="PNR, ticket number or passenger name" value={q} onChange={event => setFilter("q", event.target.value)} /></FieldShell>
                  <FieldShell id="stmt-from" label="From"><DatePickerField id="stmt-from" appearance="admin" className="max-md:h-11" value={from} max={to || undefined} onChange={value => setFilter("from", value ?? "")} /></FieldShell>
                  <FieldShell id="stmt-to" label="To"><DatePickerField id="stmt-to" appearance="admin" className="max-md:h-11" value={to} min={from || undefined} onChange={value => setFilter("to", value ?? "")} /></FieldShell>
                </div>
              )}
              {ledger.data.entries.length > 0 && found.length === 0
                ? <p role="status" className="rounded-xl border border-border bg-card p-4 text-body text-muted-foreground">No lines match this search.</p>
                : <AccountLedgerTable rows={found} label="Account ledger, newest first" />}
            </>
          )}
        </>
      )}
    </div>
  );
}
