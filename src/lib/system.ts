// System > Settings and Logs (Errors, Jobs) on the gateway. Super Admin only; the gateway refuses everyone else.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayGet, gatewayPost, gatewayPut, type GetQuery } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type NotificationSettings = components["schemas"]["NotificationSettings"];
export type NotificationSettingsInput = components["schemas"]["NotificationSettingsInput"];
export type ErrorEvent = components["schemas"]["ErrorEvent"];
export type SystemJob = components["schemas"]["JobView"];
export type ErrorQuery = NonNullable<GetQuery<"/v1/admin/system/errors">>;

const SETTINGS_KEY = ["system", "notifications"] as const;
const JOBS_KEY = ["system", "jobs"] as const;

export function useNotificationSettings() {
  return useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/system/notifications", undefined, { signal, unavailableMessage: "The settings couldn't be loaded. Try again in a minute." }),
    retry: 1, refetchOnWindowFocus: false,
  });
}

export function useSaveNotificationSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: NotificationSettingsInput) => gatewayPut("/v1/admin/system/notifications", body, { unavailableMessage: "The settings couldn't be saved right now. Nothing was changed." }),
    onSuccess: saved => queryClient.setQueryData(SETTINGS_KEY, saved),
  });
}

export const sendTestEmail = () =>
  gatewayPost("/v1/admin/system/notifications/test-email", undefined as never, { unavailableMessage: "The test email couldn't be sent right now." });

export const useSystemErrors = (query: ErrorQuery) => useQuery({
  queryKey: ["system", "errors", query],
  queryFn: ({ signal }) => gatewayGet("/v1/admin/system/errors", query, { signal, unavailableMessage: "The errors couldn't be loaded. Try again in a moment." }),
});

export const useSystemJobs = () => useQuery({
  queryKey: JOBS_KEY,
  queryFn: ({ signal }) => gatewayGet("/v1/admin/system/jobs", undefined, { signal, unavailableMessage: "The jobs couldn't be loaded. Try again in a moment." }),
  refetchInterval: 60_000,
});

export function useRunJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => gatewayPost("/v1/admin/system/jobs/{job_id}/run", undefined as never, { pathParams: { job_id: id }, unavailableMessage: "The job couldn't be started right now." }),
    onSuccess: list => queryClient.setQueryData(JOBS_KEY, list),
  });
}

// Hotel prices (gateway#97): the USD to PKR rate RateHawk's USD rates are sold in Rs with.
export type HotelExchangeRate = components["schemas"]["HotelExchangeRate"];
const HOTEL_RATE_KEY = ["system", "hotel-exchange-rate"] as const;

export function useHotelExchangeRate() {
  return useQuery({
    queryKey: HOTEL_RATE_KEY,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/system/hotel-exchange-rate", undefined, { signal, unavailableMessage: "The hotel exchange rate couldn't be loaded." }),
    retry: 1, refetchOnWindowFocus: false,
  });
}

export function useSaveHotelExchangeRate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (usd_to_pkr: string) => gatewayPut("/v1/admin/system/hotel-exchange-rate", { usd_to_pkr }, { unavailableMessage: "The rate couldn't be saved right now. Nothing was changed." }),
    onSuccess: saved => queryClient.setQueryData(HOTEL_RATE_KEY, saved),
  });
}

// PayFast payment test: a Rs 10 test booking (group or hotel) a Super Admin pays through the live website checkout.
// The gateway fixes the amount and never sends it to a supplier.
export type PaymentTestCreated = components["schemas"]["PaymentTestCreated"];
export const createPaymentTest = (product: "group" | "hotel") =>
  gatewayPost("/v1/admin/system/payment-test", { product }, { unavailableMessage: "The test booking couldn't be created right now." });
