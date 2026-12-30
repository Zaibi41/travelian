import { useRole } from "@/contexts/RoleContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { isAgencyRole } from "@/lib/admin-navigation";

/** Agency Owner or Agency Staff. False where the admin's role provider isn't there. */
export function useIsAgencyUser(): boolean {
  try {
    // useRole always runs, on every render: the try only covers its "no RoleProvider" error (component tests).
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return isAgencyRole(useRole().currentRole);
  } catch {
    return false;
  }
}

/** A phone in the booking flow, for every admin role (travelian issues 470 and 584). The name is kept; staff see the same layout plus their staff-only fields. */
export function useIsAgencyPhone(): boolean {
  return useIsMobile();
}
