import type { BookingRecord } from "@/lib/booking-store";
import { downloadPublicItinerary } from "@/lib/public-booking";

// A website flight or group booking: the gateway's itinerary PDF (the admin's itinerary design). Anything else, or if the
// gateway can't give it, the summary made here; the PDF library is large, so it loads only when asked for.
export async function downloadETicket(booking: BookingRecord): Promise<void> {
  if (booking.gateway?.reference && booking.gateway.token && booking.type === "flight" && !booking.paymentTest) {
    try {
      await downloadPublicItinerary(booking.gateway.reference, booking.gateway.token);
      return;
    } catch {
      // fall back to the summary below
    }
  }
  const module = await import("@/lib/eticket-pdf");
  return module.downloadETicket(booking);
}
