import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { whatsappShareUrl } from "@/lib/admin-search/share";
import { createCustomerLink, fetchCustomerLink, turnOffCustomerLink } from "@/lib/customer-link";
import { GatewayError } from "@/lib/gateway/client";

const problem = (error: unknown) => {
  if (!(error instanceof GatewayError)) return "That didn't work. Try again.";
  return error.kind === "forbidden" && typeof error.extra.detail === "string" ? error.extra.detail : error.message;
};

/** A booking's "Customer link": the read-only page a customer opens without signing in. The address is shown only right
 *  after it is made (the gateway keeps a hash of it); making a new one or turning it off stops the old one. */
export function CustomerLinkButton({ bookingId, className }: { bookingId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="control-sm" className={`h-11 gap-1.5 sm:h-9 ${className ?? ""}`}>
          <Link2 className="h-4 w-4" aria-hidden="true" />Customer link
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Customer link</DialogTitle>
          <DialogDescription>A read-only page with this booking's trip details. Anyone who has the link can open it.</DialogDescription>
        </DialogHeader>
        {open && <LinkPanel bookingId={bookingId} />}
      </DialogContent>
    </Dialog>
  );
}

function LinkPanel({ bookingId }: { bookingId: string }) {
  const queryClient = useQueryClient();
  const key = ["customer-link", bookingId];
  const state = useQuery({ queryKey: key, queryFn: () => fetchCustomerLink(bookingId), retry: false, gcTime: 0 });
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [confirming, setConfirming] = useState(false);

  const create = useMutation({
    mutationFn: () => createCustomerLink(bookingId),
    onSuccess: made => {
      setUrl(made.url);
      setCopied(null);
      queryClient.setQueryData(key, { active: true, expires_at: made.expires_at });
    },
  });
  const turnOff = useMutation({
    mutationFn: () => turnOffCustomerLink(bookingId),
    onSuccess: off => {
      setUrl("");
      setConfirming(false);
      queryClient.setQueryData(key, off);
    },
  });
  const busy = create.isPending || turnOff.isPending;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };

  if (state.isPending) return <Skeleton aria-label="Loading the customer link" className="h-24 rounded-xl" />;
  if (state.error) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-body text-status-critical-text">{problem(state.error)}</p>
        <Button type="button" variant="outline" size="control" className="min-h-11" onClick={() => void state.refetch()}>Try again</Button>
      </div>
    );
  }
  const active = state.data.active;
  const failed = create.error ?? turnOff.error;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {url && (
        <>
          <label className="flex min-w-0 flex-col gap-1 text-label font-medium text-foreground">
            Link
            <Input readOnly value={url} className="h-11" onFocus={event => event.currentTarget.select()} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="control" className="min-h-11 gap-1.5" onClick={() => void copy()}>
              {copied === "yes" ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied === "yes" ? "Copied" : "Copy link"}
            </Button>
            <Button asChild variant="outline" size="control" className="min-h-11 gap-1.5">
              <a href={whatsappShareUrl(`Your trip details for booking ${bookingId}: ${url}`)} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-4 w-4" aria-hidden="true" />Share on WhatsApp
              </a>
            </Button>
          </div>
          {copied === "no" && <p role="alert" className="text-helper text-status-critical-text">Couldn't copy. Select the link above and copy it.</p>}
        </>
      )}
      <p role="status" className="text-body text-foreground">
        {active && state.data.expires_at ? `The link is on until ${formatDateTime(state.data.expires_at)}.` : "No link is on for this booking."}
      </p>
      {active && !url && <p className="text-body text-muted-foreground">Its address can't be shown again. Create a new link to copy or share it; the old one stops working.</p>}
      {failed && <p role="alert" className="text-helper text-status-critical-text">{problem(failed)}</p>}
      {confirming ? (
        <div role="group" aria-label="Turn off link" className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <p className="text-body text-foreground">Turn off this link? Anyone who has it will no longer be able to open the page.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" size="control" className="min-h-11" disabled={busy} onClick={() => turnOff.mutate()}>
              {turnOff.isPending ? "Turning off…" : "Turn off link"}
            </Button>
            <Button type="button" variant="outline" size="control" className="min-h-11" disabled={busy} onClick={() => setConfirming(false)}>Keep it on</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {!url && (
            <Button type="button" variant={active ? "outline" : "default"} size="control" className="min-h-11" disabled={busy} onClick={() => create.mutate()}>
              {create.isPending ? "Creating…" : active ? "Create new link" : "Create link"}
            </Button>
          )}
          {active && <Button type="button" variant="outline" size="control" className="min-h-11" disabled={busy} onClick={() => setConfirming(true)}>Turn off link</Button>}
        </div>
      )}
    </div>
  );
}
