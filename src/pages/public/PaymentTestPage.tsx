import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CreditCard, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SEO } from "@/components/SEO";
import { saveGatewayBooking } from "@/lib/booking-store";
import { submitHostedPayment } from "@/lib/payment-api";
import { getPublicBooking, PublicBookingError, startPayFastCheckout, type PublicBooking } from "@/lib/public-booking";

/** A Rs 10 PayFast payment test made by a Super Admin (admin Settings): pays through the live checkout. The amount comes
 *  from the gateway; nothing is held or booked at a supplier. PayFast sends the payer back to My Bookings. */
/** Exact to the paisa: the card fee on Rs 10 is a fraction of a rupee. */
const rupees = (money: { amount_minor: number }) =>
  `Rs ${(money.amount_minor / 100).toLocaleString("en-PK", { minimumFractionDigits: money.amount_minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export default function PaymentTestPage() {
  const [params] = useSearchParams();
  const reference = params.get("ref") || "";
  const token = params.get("token") || "";
  const [booking, setBooking] = useState<(PublicBooking & { product?: string | null }) | null>(null);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    if (!reference || !token) { setError("This test payment link is incomplete. Create a new test booking in the admin Settings."); return; }
    const controller = new AbortController();
    getPublicBooking(reference, token, controller.signal)
      .then(view => { if (!controller.signal.aborted) setBooking(view); })
      .catch(problem => { if (!controller.signal.aborted) setError(problem instanceof PublicBookingError ? problem.message : "The test booking couldn't be loaded."); });
    return () => controller.abort();
  }, [reference, token]);

  const pay = async () => {
    if (!booking) return;
    setPaying(true);
    setError("");
    const total = booking.total.amount_minor / 100;
    saveGatewayBooking({
      type: booking.product === "hotel" ? "hotel" : "flight", status: "pending_payment", travelers: [], contact: { phone: "" }, addons: [],
      paymentMethod: "card", paymentStatus: "unpaid", ticketStatus: "not_issued", holdExpiresAt: booking.hold_expires_at,
      pricing: { base: total, addons: 0, taxes: 0, total, currency: booking.total.currency },
      gateway: { reference, token, live: true }, paymentTest: true,
    }, reference);
    try {
      const checkout = await startPayFastCheckout(reference, token);
      submitHostedPayment({ method: "POST", action: checkout.action, fields: checkout.fields });
    } catch (problem) {
      setError(problem instanceof PublicBookingError ? problem.message : "PayFast couldn't be opened. Try again.");
      setPaying(false);
    }
  };

  const due = booking?.card_fee?.total ?? booking?.total;
  return (
    <div className="travelian-container flex min-h-[60vh] max-w-xl items-center py-10">
      <SEO title="PayFast test payment | Travelian" description="Travelian PayFast test payment." noIndex />
      <Card className="w-full rounded-xl border-border/70 shadow-card">
        <CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent"><CreditCard className="h-5 w-5 text-primary" aria-hidden="true" /></div>
            <h1 className="text-xl font-bold text-foreground">PayFast test payment</h1>
          </div>
          {!booking && !error && (
            <div role="status" aria-label="Loading the test booking" className="space-y-2">
              <div className="h-5 w-2/3 animate-pulse rounded bg-muted" /><div className="h-5 w-1/2 animate-pulse rounded bg-muted" />
            </div>
          )}
          {booking && (
            <>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Reference</dt><dd className="font-mono font-semibold">{booking.reference}</dd>
                <dt className="text-muted-foreground">Stands for</dt><dd>{booking.product === "hotel" ? "A hotel booking" : "A group booking"} (test only, nothing is booked)</dd>
                <dt className="text-muted-foreground">Amount</dt><dd>{rupees(booking.total)}</dd>
                {booking.card_fee && <><dt className="text-muted-foreground">Card fee ({booking.card_fee.percent}%)</dt><dd>{rupees(booking.card_fee.fee)}</dd></>}
                <dt className="text-muted-foreground">You pay</dt><dd className="text-base font-bold">{due ? rupees(due) : "—"}</dd>
              </dl>
              {booking.can_pay ? (
                <>
                  <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />Real money is charged by PayFast. You come back to My Bookings afterwards.</p>
                  <Button className="min-h-11 w-full rounded-xl" disabled={paying} onClick={pay}>
                    {paying && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                    {paying ? "Opening PayFast…" : `Pay ${due ? rupees(due) : ""} with PayFast`}
                  </Button>
                </>
              ) : (
                <p role="status" className="text-sm text-muted-foreground">
                  {booking.payment_status === "paid" ? "This test booking is paid." : "This test booking can't be paid any more. Create a new one in the admin Settings."}
                </p>
              )}
            </>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Link to="/my-bookings" className="inline-block text-sm font-medium text-primary hover:underline">Go to My Bookings</Link>
        </CardContent>
      </Card>
    </div>
  );
}
