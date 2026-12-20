import { StatusKpiCard } from "@/components/admin/StatusKpiCard";
import { usePendingDepositCount } from "@/lib/deposits";

/** Dashboard card (issue 381): agency deposits waiting for Finance. Hidden without the Finance permission or when the
 *  gateway can't count them (never shown as 0); a real zero is the green "fine" stripe. Not date-filtered. */
export function PendingDepositsCard() {
  const pending = usePendingDepositCount();
  if (pending === undefined) return null;
  return (
    <StatusKpiCard
      label="Pending deposits"
      value={String(pending)}
      severity={pending > 0 ? "action" : "fine"}
      hint={pending > 0 ? "Waiting for approval" : "No deposits waiting"}
      to="/admin/finance/deposits?status=pending"
    />
  );
}
