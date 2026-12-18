import { Tag } from "@/components/ui/status-badge";
import { QUOTATION_FILTER_LABEL, type Quotation } from "@/lib/quotations";

/** Status as text (never colour alone): Draft, Sent, Expired or Accepted, plus Expiring when under 2 hours are left. */
export function QuotationStatus({ quotation }: { quotation: Pick<Quotation, "status" | "expiring"> }) {
  const tone = quotation.status === "accepted" ? "teal" : quotation.status === "expired" ? "neutral" : "navy";
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      <Tag tone={tone}>{QUOTATION_FILTER_LABEL[quotation.status]}</Tag>
      {quotation.expiring && quotation.status !== "accepted" && <Tag tone="neutral">{QUOTATION_FILTER_LABEL.expiring}</Tag>}
    </span>
  );
}
