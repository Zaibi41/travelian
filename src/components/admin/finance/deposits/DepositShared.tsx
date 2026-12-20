import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEPOSIT_STATUS, type DepositStatus } from "@/lib/deposits";

export function DepositStatusBadge({ status }: { status: DepositStatus }) {
  const { label, severity } = DEPOSIT_STATUS[status];
  return <StatusBadge severity={severity}>{label}</StatusBadge>;
}

/** The receipt is a private file: a signed link that works for 5 minutes, fetched when it is shown. */
export function useReceiptLink(depositId: string, fetchLink: (id: string) => Promise<{ url: string }>, enabled = true) {
  return useQuery({ queryKey: ["deposit-receipt", depositId], queryFn: () => fetchLink(depositId), enabled, staleTime: 60_000, gcTime: 120_000 });
}

export const isPdfUrl = (url: string) => /\.pdf$/i.test(url.split("?")[0]);

export function ReceiptPreview({ depositId, fetchLink }: { depositId: string; fetchLink: (id: string) => Promise<{ url: string }> }) {
  const link = useReceiptLink(depositId, fetchLink);
  if (link.isPending) return <LoadingCards count={1} label="Opening the receipt" itemClassName="h-64" />;
  if (link.error) {
    return (
      <Notice tone="critical">
        <span className="flex flex-wrap items-center gap-2">{link.error.message}
          <Button size="control-sm" variant="outline" onClick={() => void link.refetch()}>Try again</Button></span>
      </Notice>
    );
  }
  const { url } = link.data;
  return (
    <div className="flex flex-col gap-2">
      {isPdfUrl(url)
        ? <iframe src={url} title="Receipt (PDF)" className="h-[45vh] w-full rounded-lg border bg-white" />
        : <img src={url} alt="Receipt" className="max-h-[45vh] w-full rounded-lg border bg-white object-contain" />}
      <a href={url} target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center gap-1 self-start rounded-sm text-body font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open in a new tab (link works for 5 minutes)
      </a>
    </div>
  );
}

export function Pager({ offset, limit, total, onChange }: { offset: number; limit: number; total: number; onChange: (offset: number) => void }) {
  if (total <= limit && offset === 0) return null;
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-label text-muted-foreground tabular-nums">{Math.min(offset + 1, total)}–{Math.min(offset + limit, total)} of {total}</p>
      <div className="flex gap-2">
        <Button size="control-sm" variant="outline" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>Previous</Button>
        <Button size="control-sm" variant="outline" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>Next</Button>
      </div>
    </nav>
  );
}
