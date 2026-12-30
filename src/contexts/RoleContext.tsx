import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { UserRole } from "@/data/models";
import type { ModuleLevels } from "@/lib/admin-modules";
import { getSession, type AuthSession } from "@/lib/auth-session";
import { roleForSession } from "@/lib/role-mapping";

/** travelian#383: the signed-in user's authenticator status. Null or absent: switched off, or a customer. */
export type MfaState = { enrolled: boolean | null; required: boolean; enforced: boolean } | null;

interface RoleContextType {
  mfa?: MfaState;
  /** Sign out after this many idle minutes; null or absent: never. */
  idleMinutes?: number | null;
  currentRole: UserRole;
  /** manual: a Super Admin trying another role (RoleSwitcher). The sign-in role is only a starting point: the gateway's role replaces it. */
  setCurrentRole: (role: UserRole, manual?: boolean) => void;
  currentUser: { name: string; email: string; agencyId?: string; agencyName?: string };
  /** The role's module access from the gateway (Users > Roles); null until known, or after a manual role switch. */
  modules: ModuleLevels;
  /** True while the gateway's answer for the signed-in user is pending (the admin waits before deciding access). */
  accessLoading: boolean;
  /** True once the gateway has answered for the signed-in user (false when it failed or is unreachable: the role is then only the sign-in guess). */
  accessKnown: boolean;
  /** The gateway refused this person: a Super Admin or Admin disabled the account (Users > Disable). */
  accountDisabled: boolean;
  /** Asks the gateway for the signed-in user's role again (e.g. a Travel Partner was approved while signed in). Resolves to the role, or null when it couldn't be read. */
  refreshAccess: () => Promise<UserRole | null>;
}

const roleUsers: Record<UserRole, { name: string; email: string; agencyId?: string; agencyName?: string }> = {
  super_admin: { name: "Super Admin", email: "" },
  admin: { name: "Admin", email: "" },
  staff: { name: "Travelian Staff", email: "" },
  agency_owner: { name: "Agency Owner", email: "" },
  agency_staff: { name: "Agency Staff", email: "" },
  customer: { name: "Customer", email: "" },
  qa: { name: "QA", email: "" },
  internal_support: { name: "Internal Support", email: "" },
};

const RoleContext = createContext<RoleContextType | undefined>(undefined);
const ROLE_STORAGE_KEY = "travelian.admin.role.v1";

function getInitialRole(): UserRole {
  try {
    const sessionRole = roleForSession(getSession());
    if (sessionRole) return sessionRole;
    const stored = localStorage.getItem(ROLE_STORAGE_KEY) as UserRole | null;
    if (stored && stored in roleUsers) return stored;
  } catch {
    // localStorage can be unavailable in non-browser rendering.
  }
  // No session: still return customer as a safe public-facing default.
  // AdminLayout enforces auth and redirects unauthenticated users to /signin.
  return "customer";
}

const PROFILE_SYNC_KEY = "travelian.profile.synced.v1";

/** Once per sign-in: the gateway saves the user's name and email from their own ID token (it verifies it). */
async function syncProfile(session: AuthSession) {
  const { gatewayPost } = await import("@/lib/gateway/client");
  const marker = session.idToken!.slice(-24);
  if (sessionStorage.getItem(PROFILE_SYNC_KEY) === marker) return;
  await gatewayPost("/v1/auth/me/profile", { id_token: session.idToken! });
  sessionStorage.setItem(PROFILE_SYNC_KEY, marker);
}

/** The signed-in user's role and module access as the gateway holds them (roadmap item 8: one role source). */
/** What the gateway says when a Super Admin or Admin has disabled the account (Users > Disable). */
const INACTIVE = "User account is inactive.";

async function loadAccess(): Promise<{ role: UserRole; modules: ModuleLevels; mfa: MfaState; idleMinutes: number | null; agencyName: string | null }> {
  const { gatewayGet } = await import("@/lib/gateway/client");
  const me = await gatewayGet("/v1/auth/me");
  if (!me || typeof me.role !== "string" || !(me.role in roleUsers)) throw new Error("Unexpected identity answer");
  return {
    role: me.role as UserRole, modules: me.modules && typeof me.modules === "object" ? me.modules : {},
    mfa: me.mfa ?? null, idleMinutes: me.idle_timeout_minutes ?? null, agencyName: me.agency_name?.trim() || null,
  };
}

export function RoleProvider({ children }: { children: ReactNode }) {
  const [currentRoleState, setCurrentRoleState] = useState<UserRole>(getInitialRole);
  const [modules, setModules] = useState<ModuleLevels>(null);
  // Refs: an answer that arrives later must see a role switch made meanwhile, and which user was already loaded.
  const switched = useRef(false);
  const loadedFor = useRef<string | null>(null);
  const [accessLoading, setAccessLoading] = useState(() => !!getSession()?.accessToken);
  const [accountDisabled, setAccountDisabled] = useState(false);
  const [accessKnown, setAccessKnown] = useState(false);
  const [security, setSecurity] = useState<{ mfa: MfaState; idleMinutes: number | null; agencyName: string | null }>({ mfa: null, idleMinutes: null, agencyName: null });
  const setCurrentRole = (role: UserRole, manual = false) => {
    // A manual switch (Super Admin testing another role) shows that role's static menus only. The role set at sign-in comes from
    // the token's groups, which a person added by an agency owner doesn't have: the gateway's answer (/v1/auth/me) must still win.
    switched.current = manual;
    setModules(null);
    setCurrentRoleState(role);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, role);
    } catch {
      // Ignore storage failures and keep the in-memory role.
    }
  };
  const refreshAccess = async (): Promise<UserRole | null> => {
    try {
      const access = await loadAccess();
      setSecurity(access);
      if (!switched.current) {
        setCurrentRoleState(access.role);
        setModules(access.modules);
      }
      setAccessKnown(true);
      return access.role;
    } catch {
      return null;
    }
  };
  const currentRole = currentRoleState;
  const [session, setSessionState] = useState(getSession);
  useEffect(() => {
    const update = () => setSessionState(getSession());
    window.addEventListener("travelian:session", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("travelian:session", update);
      window.removeEventListener("storage", update);
    };
  }, []);
  const accessToken = session?.accessToken;
  useEffect(() => {
    if (!session?.accessToken) {
      setModules(null);
      setAccessLoading(false);
      setAccountDisabled(false);
      setAccessKnown(false);
      setSecurity({ mfa: null, idleMinutes: null, agencyName: null });
      loadedFor.current = null;
      switched.current = false;
      return;
    }
    let cancelled = false;
    // Same user with a renewed token: check again in the background, so the open page (and its form) stays mounted.
    const user = session.sub || session.email;
    if (loadedFor.current !== user) {
      setAccessLoading(true);
      setSecurity({ mfa: null, idleMinutes: null, agencyName: null });
    }
    if (session.idToken) void syncProfile(session).catch(() => undefined);
    loadAccess()
      .then((access) => {
        if (cancelled || switched.current) return;
        setAccountDisabled(false);
        setCurrentRoleState(access.role);
        setModules(access.modules);
        setSecurity(access);
        setAccessKnown(true);
      })
      .catch((error: { status?: number; extra?: { detail?: unknown } }) => {
        if (cancelled) return;
        setAccessKnown(false);
        // The gateway's answer for a disabled account (app.db.users.ensure_user). Never fall back to the sign-in role
        // (that showed a disabled staff member the customer menu); the admin shows only "account disabled" and Sign out.
        if (error?.status === 403 && error.extra?.detail === INACTIVE) {
          setAccountDisabled(true);
          setModules({});
          setCurrentRoleState("customer");
        }
        // Otherwise the gateway is unreachable or not configured: keep the sign-in role and its static menus.
      })
      .finally(() => {
        if (cancelled) return;
        loadedFor.current = user;
        setAccessLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the signed-in token changes
  }, [accessToken]);
  // A new sign-in is loading its role from the gateway from the first render: the effect above only turns accessLoading on
  // after that render, and in that moment the admin saw the sign-in role ("customer") and sent a new Agency Owner to /admin/customer.
  const accessPending = !!session?.accessToken && loadedFor.current !== (session.sub || session.email);
  const fallbackUser = roleUsers[currentRole];
  const currentUser = session
    ? { ...fallbackUser, name: session.name || fallbackUser.name, email: session.email || fallbackUser.email, agencyName: security.agencyName ?? undefined }
    : fallbackUser;

  return (
    <RoleContext.Provider value={{ currentRole, setCurrentRole, currentUser, modules, accessLoading: accessLoading || accessPending, accessKnown, accountDisabled, refreshAccess, mfa: security.mfa, idleMinutes: security.idleMinutes }}>
      {children}
    </RoleContext.Provider>
  );
}

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
}
