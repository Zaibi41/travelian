import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useRole } from "@/contexts/RoleContext";
import { PublicLayout } from "@/components/public/PublicLayout";
import { clearSession, getSession } from "@/lib/auth-session";
import { currentPortal, portalMove, portalUrl } from "@/lib/portal";
import { canSwitchRoles, roleForSession } from "@/lib/role-mapping";

import NotFound from "@/pages/NotFound";

/** Keeps each audience on its own address (travelian.pk, b2b.travelian.pk, admin.travelian.pk; see lib/portal.ts).
 *  Does nothing when no hosts are configured. */
export function PortalGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const portal = currentPortal();
  const { currentRole, accessLoading, accessKnown, accountDisabled } = useRole();
  const session = getSession();
  // The role is the gateway's answer (/v1/auth/me), not the Cognito groups: a person added by an agency owner has no group
  // and would count as a customer. Until the gateway has answered, and if it failed to answer, nobody is moved (the role would only be a guess). A Super Admin / QA previewing other roles
  // (RoleSwitcher) is routed by their own group, so previewing an agency role does not send them to the b2b address.
  const role = !session ? null : canSwitchRoles(session) ? roleForSession(session) : currentRole;
  const waiting = !!session?.accessToken && (accessLoading || !accessKnown);
  const move = portal && !waiting && !accountDisabled ? portalMove(portal, location.pathname, role) : ({ kind: "stay" } as const);
  const url = move.kind === "host" ? portalUrl(move.portal, { ...location, pathname: move.path }, undefined, window.location.protocol) : null;

  // Each address keeps its own sign-in. An account that does not belong on b2b or admin is signed out there before
  // moving on: otherwise two addresses holding two different accounts send the browser back and forth for ever.
  // Every move away from b2b or admin removes one stored sign-in, so the chain always ends. The public site keeps its own.
  const leaving = useRef(false);
  useEffect(() => {
    if (!url) return;
    leaving.current = true;
    window.location.replace(url);
    if (portal !== "public") clearSession();
  }, [url, portal]);

  if (move.kind === "notfound") return <PublicLayout><NotFound /></PublicLayout>;
  if (url || leaving.current) return null;
  return <>{children}</>;
}
