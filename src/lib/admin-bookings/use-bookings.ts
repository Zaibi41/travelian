import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRole } from "@/contexts/RoleContext";
import { isAgencyRole } from "@/lib/admin-navigation";
import { fetchBookingDetail, fetchBookings, type BookingsScope } from "./api";
import { isOpenHold } from "./format";
import { pollAtExpiry } from "./poll";
import { PAGE_SIZE, type BookingsFilters } from "./query-params";
import type { BookingListParams, BookingProduct } from "./types";

// refetchOnMount "always" (issue 469): the counts are read again after a hold, payment, issue or cancel on another page.
const LIVE = { staleTime: 60_000, refetchOnWindowFocus: true, refetchOnMount: "always", retry: 1 } as const;

export function bookingListParams(product: BookingProduct | undefined, filters: BookingsFilters): BookingListParams {
  return {
    product,
    period: filters.period,
    q: filters.q,
    booking_status: filters.bookingStatus,
    payment_status: filters.paymentStatus,
    issuance_status: filters.issuanceStatus,
    provider: filters.provider,
    agency: filters.agency,
    card: filters.card,
    limit: PAGE_SIZE,
    offset: (filters.page - 1) * PAGE_SIZE,
  };
}

/** Agency roles use the agency endpoints (their own agency only); everyone else the back-office ones. */
export function useBookingsScope(): BookingsScope {
  const { currentRole } = useRole();
  return isAgencyRole(currentRole) ? "agency" : "admin";
}

export function useBookings(product: BookingProduct | undefined, filters: BookingsFilters) {
  const params = bookingListParams(product, filters);
  const scope = useBookingsScope();
  return useQuery({
    queryKey: ["admin-bookings", scope, "list", params],
    queryFn: ({ signal }) => fetchBookings(params, { signal }, scope),
    placeholderData: keepPreviousData,
    ...LIVE,
    refetchInterval: query => pollAtExpiry((query.state.data?.items ?? []).map(item => (isOpenHold(item.statuses.booking) ? item.expires_at : null))),
  });
}

export function useBookingDetail(bookingId: string) {
  const scope = useBookingsScope();
  return useQuery({
    queryKey: ["admin-bookings", scope, "detail", bookingId],
    queryFn: ({ signal }) => fetchBookingDetail(bookingId, { signal }, scope),
    ...LIVE,
    refetchInterval: query => pollAtExpiry([query.state.data && isOpenHold(query.state.data.statuses.booking) ? query.state.data.deadline : null]),
    retry: (count, error) => !(error instanceof Error && "kind" in error && error.kind === "not_found") && count < 1,
  });
}
