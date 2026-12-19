import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { PublicLayout } from "@/components/public/PublicLayout";
import { getSession } from "@/lib/auth-session";
import { currentPortal, portalMove, portalUrl } from "@/lib/portal";
import { roleForSession } from "@/lib/role-mapping";

import NotFound from "@/pages/NotFound";

/** Keeps each audience on its own address (travelian.pk, b2b.travelian.pk, admin.travelian.pk; see lib/portal.ts).
 *  Does nothing when no hosts are configured. */
export function PortalGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const portal = currentPortal();
  const move = portal ? portalMove(portal, location.pathname, roleForSession(getSession())) : ({ kind: "stay" } as const);
  const url = move.kind === "host" ? portalUrl(move.portal, { ...location, pathname: move.path }, undefined, window.location.protocol) : null;

  useEffect(() => {
    if (url) window.location.replace(url);
  }, [url]);

  if (move.kind === "notfound") return <PublicLayout><NotFound /></PublicLayout>;
  if (url) return null;
  return <>{children}</>;
}
