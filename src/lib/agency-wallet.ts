import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayGet, gatewayPost } from "@/lib/gateway/client";

/** The agency's own wallet: balance and ledger, and paying a held booking from it. Amounts are integer paisa; the gateway
 *  decides everything (what is due, whether the wallet covers it); nothing is computed here. */
const KEY = ["agency-wallet"] as const;

export const useAgencyWallet = () => useQuery({ queryKey: KEY, queryFn: () => gatewayGet("/v1/agency/wallet") });

export function usePayFromWallet(bookingId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => gatewayPost("/v1/agency/bookings/{booking_id}/pay-from-wallet", undefined as never, { pathParams: { booking_id: bookingId } }),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: KEY }), client.invalidateQueries({ queryKey: ["agency-ledger"] }), client.invalidateQueries({ queryKey: ["admin-bookings"] })]),
  });
}

export const LEDGER_KIND_LABEL = { deposit: "Deposit", adjustment: "Correction", booking_payment: "Booking payment" } as const;

/** The agency's complete account (bookings charged, payments, cancellations, refunds) with a running balance owed. */
export const useAgencyLedger = () => useQuery({ queryKey: ["agency-ledger"], queryFn: () => gatewayGet("/v1/agency/ledger") });
