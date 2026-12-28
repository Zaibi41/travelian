import { useEffect, useState } from "react";
import { getSession, onSessionEvent } from "@/lib/auth-session";

export interface BookingLink { label: "My Bookings"; href: "/find-booking" | "/my-bookings" }

/** #159: where a customer finds their booking: their list when signed in, the lookup by reference for guests. One name for
 *  both (#462). */
export const bookingLinkFor = (signedIn: boolean): BookingLink =>
  signedIn ? { label: "My Bookings", href: "/my-bookings" } : { label: "My Bookings", href: "/find-booking" };

export function useBookingLink(): BookingLink {
  const [signedIn, setSignedIn] = useState(() => Boolean(getSession()));
  useEffect(() => onSessionEvent(() => setSignedIn(Boolean(getSession()))), []);
  return bookingLinkFor(signedIn);
}
