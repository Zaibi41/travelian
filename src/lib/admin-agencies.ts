// Agencies menu: agencies, sub-agencies, website sign-ups (Pending requests) and each agency's people. The gateway
// stores them, decides who may change what (Super Admin and Admin, and the Agencies module) and audits every change.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayGet, gatewayPatch, gatewayPost, gatewayPut } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type Agency = components["schemas"]["AgencyView"];
export type AgencyCreate = components["schemas"]["AgencyCreate"];
export type AgencyProfileChange = components["schemas"]["AgencyProfileChange"];
export type AgencyUser = components["schemas"]["AgencyUser"];
export type AgencyProvider = components["schemas"]["AgencyProvider"];

const KEY = ["agencies"];
const unavailableMessage = "Agencies can't be loaded right now. Try again in a minute.";
const saveMessage = "Nothing was saved: the server didn't answer. Try again in a minute.";

export function useAgencies(view: "agencies" | "requests", q = "", parent?: string) {
  return useQuery({
    queryKey: [...KEY, "list", view, q, parent ?? ""],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/list", { view, q: q || undefined, parent_agency_id: parent, limit: 200 }, { signal, unavailableMessage }),
  });
}

/** How many website sign-ups wait for approval, for the Agencies menu badge: the Pending requests list, counted.
 *  Same cache entry as the Pending requests tab, so approving or rejecting one updates it at once. Undefined until known
 *  (or when this user can't read it): the badge then shows nothing. */
export function usePendingAgencyRequestCount(): number | undefined {
  const query = useQuery({
    queryKey: [...KEY, "list", "requests", "", ""],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/list", { view: "requests", q: undefined, parent_agency_id: undefined, limit: 200 }, { signal, unavailableMessage }),
    refetchInterval: 60_000,
    retry: false,
  });
  return query.data?.length;
}

export function useAgency(agencyId: string) {
  return useQuery({
    queryKey: [...KEY, "one", agencyId],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/{agency_id}/profile", undefined, { pathParams: { agency_id: agencyId }, signal, unavailableMessage }),
  });
}

export function useAgencyUsers(agencyId: string) {
  return useQuery({
    queryKey: [...KEY, "users", agencyId],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/{agency_id}/users", undefined, { pathParams: { agency_id: agencyId }, signal, unavailableMessage }),
  });
}

export function useAgencyAccess(agencyId: string) {
  return useQuery({
    queryKey: [...KEY, "access", agencyId],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/{agency_id}/access", undefined, { pathParams: { agency_id: agencyId }, signal, unavailableMessage }),
  });
}

export function useSetAgencyAccess(agencyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ code, allowed }: { code: string; allowed: boolean }) =>
      gatewayPut("/v1/admin/agencies/{agency_id}/access/{code}", { allowed }, { pathParams: { agency_id: agencyId, code }, unavailableMessage: saveMessage }),
    onSuccess: data => queryClient.setQueryData([...KEY, "access", agencyId], data),
  });
}

export function useWelcomeEmail(agencyId: string) {
  return useQuery({
    queryKey: [...KEY, "welcome-email", agencyId],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/{agency_id}/welcome-email", undefined, { pathParams: { agency_id: agencyId }, signal, unavailableMessage }),
    retry: false,
  });
}

export function useResendWelcomeEmail(agencyId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => gatewayPost("/v1/admin/agencies/{agency_id}/welcome-email", undefined as never,
      { pathParams: { agency_id: agencyId }, unavailableMessage: "The email wasn't sent: the server didn't answer. Try again in a minute." }),
    onSuccess: data => queryClient.setQueryData([...KEY, "welcome-email", agencyId], data),
  });
}

export type AgencyOwnerLogin = components["schemas"]["AgencyOwnerLogin"];
export type IssuedLogin = components["schemas"]["IssuedLogin"];

export function useOwnerLogins(agencyId: string) {
  return useQuery({
    queryKey: [...KEY, "owner-logins", agencyId],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/{agency_id}/owner-logins", undefined, { pathParams: { agency_id: agencyId }, signal, unavailableMessage }),
    retry: false,
  });
}

/** Create the owner's sign-in, issue a new temporary password, send the details again (issue 426). The answers that
 *  carry a temporary password are dropped from the query cache as soon as the screen showing them closes (gcTime 0). */
export function useOwnerLoginActions() {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: KEY });
  const at = (agencyId: string, userId?: string) => ({ pathParams: { agency_id: agencyId, ...(userId ? { user_id: userId } : {}) }, unavailableMessage: saveMessage });
  return {
    createLogin: useMutation({
      gcTime: 0,
      mutationFn: ({ agencyId, includePassword }: { agencyId: string; includePassword: boolean }) =>
        gatewayPost("/v1/admin/agencies/{agency_id}/owner-logins", { include_password_in_email: includePassword }, at(agencyId)),
      onSuccess: refresh,
    }),
    resetLogin: useMutation({
      gcTime: 0,
      mutationFn: ({ agencyId, userId, includePassword }: { agencyId: string; userId: string; includePassword: boolean }) =>
        gatewayPost("/v1/admin/agencies/{agency_id}/owner-logins/{user_id}/reset-password", { include_password_in_email: includePassword }, at(agencyId, userId)),
      onSuccess: refresh,
    }),
    sendDetails: useMutation({
      mutationFn: ({ agencyId, userId }: { agencyId: string; userId: string }) =>
        gatewayPost("/v1/admin/agencies/{agency_id}/owner-logins/{user_id}/send-details", undefined as never, at(agencyId, userId)),
      onSuccess: refresh,
    }),
  };
}

export function useAgencyActions() {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: KEY });
  const path = (agency: Agency) => ({ pathParams: { agency_id: agency.agency_id }, unavailableMessage: saveMessage });
  return {
    create: useMutation({ mutationFn: (body: AgencyCreate) => gatewayPost("/v1/admin/agencies", body, { unavailableMessage: saveMessage }), onSuccess: refresh }),
    setCity: useMutation({
      mutationFn: ({ agency, city }: { agency: Agency; city: string }) =>
        gatewayPut("/v1/admin/agencies/{agency_id}/city", { city: city || null, expected_revision: agency.revision }, path(agency)),
      onSuccess: refresh,
    }),
    // Super Admin only; the gateway refuses anyone else.
    editProfile: useMutation({
      mutationFn: ({ agency, change }: { agency: Agency; change: Omit<AgencyProfileChange, "expected_revision"> }) =>
        gatewayPatch("/v1/admin/agencies/{agency_id}/profile", { ...change, expected_revision: agency.revision }, path(agency)),
      onSuccess: refresh,
    }),
    // Super Admin only: the agency, its users and their sign-in accounts. Nothing is refetched for the deleted agency.
    remove: useMutation({
      mutationFn: ({ agency, reason }: { agency: Agency; reason: string }) =>
        gatewayPost("/v1/admin/agencies/{agency_id}/delete", { reason }, path(agency)),
      onSuccess: () => void queryClient.invalidateQueries({ queryKey: KEY, refetchType: "none" }),
    }),
    review: useMutation({
      mutationFn: ({ agency, action, reason, providerCodes }: { agency: Agency; action: "approve" | "reject" | "suspend" | "reactivate"; reason: string; providerCodes?: string[] }) => {
        const body = { expected_revision: agency.revision, reason };
        if (action === "approve") return gatewayPost("/v1/admin/agencies/{agency_id}/approve", { ...body, provider_codes: providerCodes ?? [] }, path(agency));
        if (action === "reject") return gatewayPost("/v1/admin/agencies/{agency_id}/reject", body, path(agency));
        if (action === "suspend") return gatewayPost("/v1/admin/agencies/{agency_id}/suspend", body, path(agency));
        return gatewayPost("/v1/admin/agencies/{agency_id}/reactivate", body, path(agency));
      },
      onSuccess: refresh,
    }),
  };
}

export function rupees(minor?: number | null) {
  if (minor == null) return "—";
  return `Rs ${(minor / 100).toLocaleString("en-PK", { maximumFractionDigits: 0 })}`;
}

export const agencyPath = (agencyId: string, tab?: string) => `/admin/agencies/${encodeURIComponent(agencyId)}${tab ? `?tab=${tab}` : ""}`;
