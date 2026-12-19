import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayGet, gatewayPatch, gatewayPost } from "@/lib/gateway/client";

/** The agency owner's staff: add Agency Staff, switch them off or on, reset a password. The gateway keeps every call to the
 *  owner's own agency and refuses anything else; the page only offers these actions. */
const KEY = ["agency-staff"] as const;

export const useAgencyStaff = () => useQuery({ queryKey: KEY, queryFn: () => gatewayGet("/v1/agency/staff") });

export function useAddStaff() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; name: string }) => gatewayPost("/v1/agency/staff", body),
    onSuccess: rows => client.setQueryData(KEY, rows),
  });
}

export function useSetStaffActive() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, active }: { userId: string; active: boolean }) =>
      gatewayPatch("/v1/agency/staff/{user_id}/status", { active }, { pathParams: { user_id: userId } }),
    onSuccess: rows => client.setQueryData(KEY, rows),
  });
}

export const useResetStaffPassword = () => useMutation({
  mutationFn: (userId: string) => gatewayPost("/v1/agency/staff/{user_id}/reset-password", undefined as never, { pathParams: { user_id: userId } }),
});
