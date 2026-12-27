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

/** An agency user on a phone: the agency booking flow's phone layout (travelian issue 470). Travelian's staff screens are unchanged. */
export function useIsAgencyPhone(): boolean {
  const agency = useIsAgencyUser();
  return useIsMobile() && agency;
}
