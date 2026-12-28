import { useState } from "react";
import { Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Notice } from "@/components/ui/feedback";
import { formatMoney } from "@/lib/admin-bookings/format";
import { GatewayError } from "@/lib/gateway/client";
import { useAgencyWallet, usePayFromWallet } from "@/lib/agency-wallet";

type Money = { amount_minor: number; currency: string };

/** Pay what is still due on a held booking from the agency wallet. The gateway decides: it takes exactly what is due, all or
 *  nothing, and refuses with the reason (not enough in the wallet, hold expired). The wallet balance shown is only for reading. */
export function PayFromWalletCard({ bookingId, due }: { bookingId: string; due: Money }) {
  const wallet = useAgencyWallet();
  const pay = usePayFromWallet(bookingId);
  const [confirming, setConfirming] = useState(false);
  const short = wallet.data !== undefined && wallet.data.balance_minor < due.amount_minor;
  const message = pay.error instanceof GatewayError ? pay.error.message : pay.error ? "The payment couldn't be made. Nothing was paid. Try again." : null;

  return (
    <section aria-labelledby="pay-wallet" className="rounded-xl border border-border bg-card p-4">
      <h2 id="pay-wallet" className="flex items-center gap-2 font-display text-section font-bold"><Wallet className="h-4 w-4" aria-hidden="true" />Pay from wallet</h2>
      <p className="mt-1 text-body text-muted-foreground">
        {formatMoney(due)} is due.{wallet.data ? ` Wallet balance: ${formatMoney({ amount_minor: wallet.data.balance_minor, currency: "PKR" })}.` : ""}
      </p>
      {short && (
        <p className="mt-2 text-body text-status-action-text">
          Your wallet doesn't cover this.{" "}
          <Link to="/admin/finance/deposits" className="inline-flex items-center font-semibold underline underline-offset-2 max-md:min-h-11">Add money in Deposits</Link>
        </p>
      )}
      {message && <div className="mt-2"><Notice tone="critical">{message}</Notice></div>}
      <Button type="button" className="mt-3" disabled={pay.isPending || wallet.isPending || short} onClick={() => { pay.reset(); setConfirming(true); }}>
        {pay.isPending ? "Paying…" : `Pay ${formatMoney(due)} from wallet`}
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pay from your wallet?</DialogTitle>
            <DialogDescription>{formatMoney(due)} is taken from your wallet for booking {bookingId}. This can't be undone here.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button type="button" disabled={pay.isPending} onClick={() => pay.mutate(undefined, {
              onSuccess: () => { setConfirming(false); toast.success("Paid from your wallet."); },
              onError: () => setConfirming(false),
            })}>{pay.isPending ? "Paying…" : "Pay now"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
