// Users > Users and Users > Roles. The gateway stores users, roles and module access, decides who may change what
// (Super Admin; Admin within limits) and audits every change; this file only fetches and sends.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayGet, gatewayPatch, gatewayPost, gatewayPut } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type AdminUser = components["schemas"]["UserRecord"];
export type RoleAccess = components["schemas"]["RoleAccess"];
export type GatewayRole = AdminUser["role"];
export type Audience = "staff" | "agency" | "all";
export type AccessLevel = "none" | "view" | "edit";

export const ROLE_LABELS: Record<GatewayRole, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  staff: "Travelian Staff",
  agency_owner: "Agency Owner",
  agency_staff: "Agency Staff",
  customer: "Customer",
};

/** The gateway's role IDs (migration 0042). */
export const ROLE_IDS: Record<GatewayRole, 1 | 2 | 3 | 4 | 5 | 6> = {
  customer: 1, agency_owner: 2, super_admin: 3, staff: 4, admin: 5, agency_staff: 6,
};

/** Only a Super Admin may give these roles or change someone who has one (the gateway enforces it). */
export const PROTECTED_ROLES: GatewayRole[] = ["super_admin", "admin"];

const KEY = ["admin-users"] as const;
const PAGE = 100;
const unavailableMessage = "Users can't be loaded right now. Try again in a minute.";
const saveMessage = "The change wasn't saved: the server didn't answer. Try again in a minute.";

export function useAdminUsers(audience: Audience, q: string) {
  return useQuery({
    queryKey: [...KEY, "list", audience, q],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/users", { audience, q: q || undefined, limit: PAGE, offset: 0 }, { signal, unavailableMessage }),
  });
}

export const USERS_PAGE_SIZE = PAGE;

export function useUserActions() {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: [...KEY, "list"] });
  const changeRole = useMutation({
    mutationFn: ({ user, role, reason }: { user: AdminUser; role: GatewayRole; reason: string }) =>
      gatewayPatch("/v1/admin/users/{user_id}/role", { role_id: ROLE_IDS[role], expected_revision: user.revision, reason },
        { pathParams: { user_id: user.user_id }, unavailableMessage: saveMessage }),
    onSuccess: refresh,
  });
  const setActive = useMutation({
    mutationFn: ({ user, active, reason }: { user: AdminUser; active: boolean; reason: string }) =>
      gatewayPatch("/v1/admin/users/{user_id}/status", { active, expected_revision: user.revision, reason },
        { pathParams: { user_id: user.user_id }, unavailableMessage: saveMessage }),
    onSuccess: refresh,
  });
  const resetPassword = useMutation({
    mutationFn: ({ user, reason }: { user: AdminUser; reason: string }) =>
      gatewayPost("/v1/admin/users/{user_id}/reset-password", { reason },
        { pathParams: { user_id: user.user_id }, unavailableMessage: saveMessage }),
  });
  const resetAuthenticator = useMutation({
    mutationFn: ({ user, reason }: { user: AdminUser; reason: string }) =>
      gatewayPost("/v1/admin/users/{user_id}/reset-authenticator", { reason },
        { pathParams: { user_id: user.user_id }, unavailableMessage: saveMessage }),
  });
  return { changeRole, setActive, resetPassword, resetAuthenticator };
}

export function useRoleAccess() {
  return useQuery({
    queryKey: [...KEY, "roles"],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/roles/access", undefined, { signal, unavailableMessage: "Roles can't be loaded right now. Try again in a minute." }),
  });
}

export function useSaveRoleAccess() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ role, modules, reason }: { role: RoleAccess["role"]; modules: Record<string, AccessLevel>; reason?: string }) =>
      gatewayPut("/v1/admin/roles/{role}/access", { modules: modules as components["schemas"]["RoleAccessChange"]["modules"], reason: reason || undefined },
        { pathParams: { role }, unavailableMessage: saveMessage }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: [...KEY, "roles"] }),
  });
}

/** How a user is named in lists and dialogs: name, else email, else a short note. */
export function userLabel(user: AdminUser) {
  return user.display_name || user.email || "Name not saved yet";
}
