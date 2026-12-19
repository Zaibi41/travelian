import { LoadingCards, Notice } from "@/components/ui/feedback";
import { formatDateTime, formatMoney } from "@/lib/admin-bookings/format";
import { GatewayError } from "@/lib/gateway/client";
import { AccountLedgerTable } from "@/components/admin/agency/AccountLedgerTable";
import { LEDGER_KIND_LABEL, useAgencyLedger, useAgencyWallet } from "@/lib/agency-wallet";

/** Finance > Wallet (agency owner and staff): the agency's own balance and ledger. Travelian adds deposits and corrections;
 *  booking payments come off the balance. */
export default function AgencyWalletPage() {
  const wallet = useAgencyWallet();
  const ledger = useAgencyLedger();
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
              <AccountLedgerTable rows={ledger.data.entries} label="Account ledger, newest first" />
            </>
          )}
        </>
      )}
    </div>
  );
}
