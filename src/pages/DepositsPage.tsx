import AgencyDeposits from "@/components/admin/finance/deposits/AgencyDeposits";
import DepositQueue from "@/components/admin/finance/deposits/DepositQueue";
import { useRole } from "@/contexts/RoleContext";
import { isAgencyRole } from "@/lib/admin-navigation";

/** Finance > Deposits (issue 381): an agency sends and follows its own; Finance approves or rejects. */
export default function DepositsPage() {
  const { currentRole } = useRole();
  return isAgencyRole(currentRole) ? <AgencyDeposits /> : <DepositQueue />;
}
