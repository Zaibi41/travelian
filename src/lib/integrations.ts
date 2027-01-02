// Integrations: the gateway's real suppliers and payment gateways (Super Admin only; the gateway refuses everyone else).
// This file only fetches and sends. Credentials stay on the server.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayGet, gatewayPatch, gatewayPut } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type Supplier = components["schemas"]["SupplierRow"];
export type SupplierChange = components["schemas"]["SupplierChange"];
export type SupplierProduct = Supplier["product"];

const KEY = ["integrations", "suppliers"] as const;
const unavailableMessage = "Suppliers can't be reached right now. Try again in a minute.";
const saveMessage = "The change couldn't be saved right now. Nothing was changed.";

export function useSuppliers() {
  return useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/suppliers", undefined, { signal, unavailableMessage }),
    retry: 1,
  });
}

export function useSupplierActions() {
  const queryClient = useQueryClient();
  const onSuccess = (list: { suppliers: Supplier[] }) => queryClient.setQueryData(KEY, list);
  const change = useMutation({
    mutationFn: ({ code, body }: { code: string; body: SupplierChange }) =>
      gatewayPatch("/v1/admin/suppliers/{code}", body, { pathParams: { code }, unavailableMessage: saveMessage }),
    onSuccess,
  });
  const reorder = useMutation({
    mutationFn: (body: { product: SupplierProduct; codes: string[]; expected: string[] }) =>
      gatewayPut("/v1/admin/suppliers/order", body, { unavailableMessage: saveMessage }),
    onSuccess,
    onError: () => void queryClient.invalidateQueries({ queryKey: KEY }),
  });
  return { change, reorder };
}

export type TestFlightSwitches = components["schemas"]["TestFlightSwitches"];
const SWITCHES_KEY = ["integrations", "test-flight"] as const;

/** Where the Travelian Test flight is shown: the admin panel, agency accounts and the public website. Super Admin only. */
export function useTestFlightSwitches() {
  return useQuery({
    queryKey: SWITCHES_KEY,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/suppliers/test-flight", undefined, { signal, unavailableMessage: "The test flight switches can't be reached right now. Try again in a minute." }),
    retry: 1,
  });
}

export function useChangeTestFlightSwitches() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<TestFlightSwitches>) => gatewayPut("/v1/admin/suppliers/test-flight", body, { unavailableMessage: saveMessage }),
    onSuccess: switches => {
      queryClient.setQueryData(SWITCHES_KEY, switches);
      // The row of the provider in the list shows the admin panel switch as its On or Off.
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

export type GroupTestFares = components["schemas"]["GroupTestFares"];
const TEST_FARES_KEY = ["integrations", "group-test-fares"] as const;

/** "Show test fares": whether a group supplier's own test listing is shown to everyone. Super Admin only. */
export function useGroupTestFares() {
  return useQuery({
    queryKey: TEST_FARES_KEY,
    queryFn: ({ signal }) => gatewayGet("/v1/admin/suppliers/group-test-fares", undefined, { signal, unavailableMessage: "The test fare switch can't be reached right now. Try again in a minute." }),
    retry: 1,
  });
}

export function useChangeGroupTestFares() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: GroupTestFares) => gatewayPut("/v1/admin/suppliers/group-test-fares", body, { unavailableMessage: saveMessage }),
    onSuccess: fares => queryClient.setQueryData(TEST_FARES_KEY, fares),
  });
}

/** Testing: searched and shown to Super Admin and Admin only; Live: everyone (issue 377). Not the environment above. */
export const STATUS_LABEL: Record<Supplier["status"], string> = { testing: "Testing", live: "Live" };

export const ENVIRONMENT_LABEL: Record<Supplier["environment"], string> = { live: "Live", test: "Test" };

export const HEALTH: Record<Supplier["health"], { label: string; severity: "fine" | "critical" | null }> = {
  ok: { label: "Healthy", severity: "fine" },
  failing: { label: "Failing", severity: "critical" },
  unknown: { label: "Not used lately", severity: null },
  not_set_up: { label: "Not set up", severity: null },
};
