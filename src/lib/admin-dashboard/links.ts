// Where dashboard cards and rows link. A card links to an existing list only
// when that list shows the same count (same records, same rule, same filters);
// otherwise it links to the Attention Queue placeholder (spec 2.01).
//
// The needs-action cards open Bookings with their card picked
// ("Click opens Bookings, already filtered", dashboard mockup). The gateway
// counts each pair with the same rule: Pending issuance = Awaiting issuance,
// Payment pending = Payment pending, Expiring holds = Expiring within N hours
// (same window setting). The list defaults to all dates (needs-action cards
// ignore the date filter) and applies the same provider filter.
// Payment pending and Pending issuance count more than flights, so they open
// the Product filter's tab (All: All Bookings). The others are flight-only:
// they open Flights, and another product filter goes to the placeholder.
//
// The old Flight Operations page (/admin/flight-bookings) reads the legacy
// /content data, not the gateway, so its counts can't match.

import { BOOKINGS_BASE, bookingDetailPath } from "@/lib/admin-bookings/tabs";
import type { AttentionItem, DashboardQuery } from "./types";

export const ATTENTION_QUEUE_PLACEHOLDER = "/admin/attention-queue";

type FlightsCard = "expiring_soon" | "unknown_issuance";

function flightsCardList(card: FlightsCard, query: DashboardQuery) {
  if (query.product && query.product !== "flight") return ATTENTION_QUEUE_PLACEHOLDER;
  const params = new URLSearchParams({ card });
  if (query.provider) params.set("provider", query.provider);
  return `${BOOKINGS_BASE}/flights?${params}`;
}

const PRODUCT_TAB = { flight: "/flights", group: "/group-ticketing" } as const;

function productTabList(card: "payment_pending" | "awaiting_issuance", query: DashboardQuery) {
  const params = new URLSearchParams({ card });
  if (query.provider) params.set("provider", query.provider);
  return `${BOOKINGS_BASE}${query.product ? PRODUCT_TAB[query.product] : ""}?${params}`;
}

export function needsActionLinks(query: DashboardQuery) {
  return {
    pendingIssuance: productTabList("awaiting_issuance", query),
    paymentPending: productTabList("payment_pending", query),
    expiringHolds: flightsCardList("expiring_soon", query),
    unknownIssuance: flightsCardList("unknown_issuance", query),
  };
}

/** A row opens its booking. */
/** The read-only details of one Ticket Sale Entry (issue 472). */
export const ticketSaleDetailsPath = (number: number | string) => `/admin/finance/ticket-sales/${number}`;

/** A Ticket Sale Entry counted with the bookings ("TSE-12", issue 320) opens on Ticket Sale Entry; null for a booking. */
export function ticketSaleEntryPath(reference: string) {
  const entry = /^TSE-(\d+)$/.exec(reference)?.[1];
  return entry ? `/admin/finance/ticket-sales?entry=${entry}` : null;
}

export function attentionRowHref<T extends Pick<AttentionItem, "booking_id">>(item: T) {
  return ticketSaleEntryPath(item.booking_id) ?? bookingDetailPath(item.booking_id);
}
