import { useQuery } from "@tanstack/react-query";
import { StatusKpiCard } from "@/components/admin/StatusKpiCard";
import { QUOTATIONS_PATH, quotationsPending } from "@/lib/quotations";

/** Search page card (spec 6): quotations drafted but not sent or accepted. Hidden when the gateway can't count them (never shown as 0);
 *  a real zero is the green "fine" stripe, anything waiting is "action" and opens the Draft quotations. */
export function QuotesPendingCard() {
  const pending = useQuery({ queryKey: ["quotations", "summary"], queryFn: ({ signal }) => quotationsPending(signal), retry: false, refetchInterval: 60_000 });
  if (pending.data === undefined) return null;
  return (
    <div className="w-full sm:max-w-xs">
      <StatusKpiCard
        label="Quotes pending"
        value={String(pending.data)}
        severity={pending.data > 0 ? "action" : "fine"}
        hint={pending.data > 0 ? "Drafted, not sent or accepted" : "No drafts waiting"}
        to={`${QUOTATIONS_PATH}?status=draft`}
        size="sm"
      />
    </div>
  );
}
