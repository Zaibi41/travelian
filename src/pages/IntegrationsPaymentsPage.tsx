import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { SupplierRows } from "@/components/admin/integrations/SupplierRows";
import { Switch } from "@/components/admin/ui/choice";
import { EmptyState, LoadingCards, Notice } from "@/components/admin/ui/feedback";
import { Button } from "@/components/admin/ui/button";
import { useSuppliers } from "@/lib/integrations";
import { activateReceivingAccount, deactivateReceivingAccount, fetchReceivingAccounts, type ReceivingAccount } from "@/lib/finance/payment-accounts";

// Integrations > Payments: online gateways and Travelian's bank accounts. The accounts are the ones in Finance
// (Accounts & Ledgers), where they are added and edited.
const ACCOUNTS_KEY = ["finance", "payment-accounts"];

export default function IntegrationsPaymentsPage() {
  const gateways = useSuppliers();
  const accounts = useQuery({ queryKey: ACCOUNTS_KEY, queryFn: ({ signal }) => fetchReceivingAccounts({ signal }) });
  const queryClient = useQueryClient();
  const [turningOff, setTurningOff] = useState<ReceivingAccount | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ACCOUNTS_KEY });
    void queryClient.invalidateQueries({ queryKey: ["admin-bookings", "payment-accounts"] });
  };
  const turnOn = useMutation({
    mutationFn: (account: ReceivingAccount) => activateReceivingAccount(account.id),
    onSuccess: account => { toast.success(`${account.label} is on.`); refresh(); },
    onError: error => toast.error(error.message),
  });
  const online = gateways.data?.suppliers.filter(supplier => supplier.product === "payments") ?? [];
  const banks = accounts.data?.accounts.filter(account => account.method === "bank_transfer") ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <PageHeading className="font-display text-page-title font-bold text-foreground">Payments</PageHeading>
      <section aria-labelledby="online-gateways" className="space-y-3">
        <h3 id="online-gateways" className="text-section font-semibold text-foreground">Online Gateways</h3>
        {gateways.isPending && <LoadingCards count={2} label="Loading online gateways" itemClassName="h-14" />}
        {gateways.error && <Notice tone="critical" title="Online gateways couldn't be loaded">{gateways.error.message}</Notice>}
        {online.length > 0 && <SupplierRows suppliers={online} ordered={false} />}
      </section>
      <section aria-labelledby="bank-accounts" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="bank-accounts" className="text-section font-semibold text-foreground">Bank Accounts</h3>
          <Button asChild variant="outline"><Link to="/admin/finance/accounts-ledgers">Add or edit accounts</Link></Button>
        </div>
        {accounts.isPending && <LoadingCards count={2} label="Loading bank accounts" itemClassName="h-14" />}
        {accounts.error && <Notice tone="critical" title="Bank accounts couldn't be loaded">{accounts.error.message}</Notice>}
        {accounts.data && banks.length === 0 && <EmptyState title="No bank accounts yet. Add one in Accounts & Ledgers." />}
        {banks.length > 0 && (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {banks.map(account => (
              <li key={account.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-body">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="truncate font-semibold text-foreground" title={account.bank_name ?? account.label}>{account.bank_name ?? account.label}</p>
                  <p className="truncate text-muted-foreground" title={account.account_title ?? undefined}>{account.account_title ?? "No account title"}</p>
                </div>
                <p className="min-w-0 flex-1 basis-56 break-all tabular-nums text-foreground">{[account.account_number ?? account.account_number_masked, account.iban].filter(Boolean).join(" · ") || "No account number"}</p>
                <label className="ml-auto flex min-h-11 items-center gap-2 text-foreground">
                  <Switch checked={account.active} disabled={turnOn.isPending} aria-label={`${account.label} on or off`}
                    onCheckedChange={on => on ? turnOn.mutate(account) : setTurningOff(account)} />
                  <span aria-hidden="true" className="w-7">{account.active ? "On" : "Off"}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>
      {turningOff && (
        <ConfirmDialog title={`Turn off ${turningOff.label}?`} confirm="Turn off"
          description="It can't be chosen for new payments. Payments already recorded keep it."
          onConfirm={async () => { await deactivateReceivingAccount(turningOff.id); toast.success(`${turningOff.label} is off.`); refresh(); }}
          onClose={() => setTurningOff(null)} />
      )}
    </div>
  );
}
