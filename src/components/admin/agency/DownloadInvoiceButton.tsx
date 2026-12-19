import { useMutation } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadAgencyInvoice } from "@/lib/admin-bookings/api";
import { GatewayError } from "@/lib/gateway/client";

/** "Download invoice" (agency): the agency's sale invoice for this booking, from the gateway with the user's token. */
export function DownloadInvoiceButton({ bookingId }: { bookingId: string }) {
  const download = useMutation({ mutationFn: () => downloadAgencyInvoice(bookingId) });
  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="outline" size="control-sm" className="gap-1.5" disabled={download.isPending} onClick={() => download.mutate()}>
        <FileText className="h-4 w-4" aria-hidden="true" />{download.isPending ? "Preparing…" : "Download invoice"}
      </Button>
      {download.error && <p role="alert" className="text-helper text-status-critical-text">{download.error instanceof GatewayError ? download.error.message : "The invoice couldn't be downloaded. Try again."}</p>}
    </div>
  );
}
