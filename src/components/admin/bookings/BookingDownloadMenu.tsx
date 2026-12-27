import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ITINERARY_NOT_YET } from "@/components/admin/bookings/DownloadItineraryButton";
import { downloadAgencyInvoice, downloadItinerary, type BookingsScope } from "@/lib/admin-bookings/api";
import { GatewayError } from "@/lib/gateway/client";

type Choice = "invoice" | "pdf" | "png";

/** Phones (issue 470): the booking's downloads in one menu (DownloadInvoiceButton and DownloadItineraryButton on wider screens). */
export function BookingDownloadMenu({ bookingId, scope, itinerary, available = true }: {
  bookingId: string; scope: BookingsScope; itinerary: boolean; available?: boolean;
}) {
  const [withFare, setWithFare] = useState(scope !== "agency");
  const download = useMutation({
    mutationFn: (choice: Choice) => choice === "invoice" ? downloadAgencyInvoice(bookingId) : downloadItinerary(bookingId, undefined, choice, withFare, scope),
  });
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="control-sm" className="h-11 gap-1.5" disabled={download.isPending}>
            <Download className="h-4 w-4" aria-hidden="true" />{download.isPending ? "Preparing…" : "Download"}<ChevronDown className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 [&_[role^=menuitem]]:min-h-11">
          {scope === "agency" && <DropdownMenuItem onSelect={() => download.mutate("invoice")}>Download invoice</DropdownMenuItem>}
          {itinerary && (
            <>
              <DropdownMenuCheckboxItem checked={withFare} disabled={!available} onCheckedChange={checked => setWithFare(checked === true)}
                onSelect={event => event.preventDefault()}>Include fare</DropdownMenuCheckboxItem>
              <DropdownMenuItem disabled={!available} onSelect={() => download.mutate("pdf")}>Download itinerary (PDF)</DropdownMenuItem>
              <DropdownMenuItem disabled={!available} onSelect={() => download.mutate("png")}>Download PNG</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {itinerary && !available && <p className="text-label text-muted-foreground">{ITINERARY_NOT_YET}</p>}
      {download.error && (
        <p role="alert" className="text-helper text-status-critical-text">
          {download.error instanceof GatewayError ? download.error.message : "The download didn't work. Try again."}
        </p>
      )}
    </div>
  );
}
