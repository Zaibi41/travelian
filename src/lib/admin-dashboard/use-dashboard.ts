import { useQuery } from "@tanstack/react-query";
import { type DashboardScope, fetchAttentionQueue, fetchBookingReport, fetchDashboardFilterOptions, fetchDashboardSummary } from "./api";
import type { DashboardQuery } from "./types";

export const ATTENTION_LIMIT = 6;

// No refresh button (decided 2026-10-31): data reloads on tab focus and every minute.
const LIVE = { staleTime: 60_000, refetchInterval: 60_000, refetchOnWindowFocus: true, refetchOnMount: "always", retry: 1 } as const;

export function useDashboard(query: DashboardQuery, scope: DashboardScope = "admin") {
  const summary = useQuery({
    queryKey: ["admin-dashboard", scope, "summary", query],
    queryFn: ({ signal }) => fetchDashboardSummary(query, { signal }, scope),
    ...LIVE,
  });
  const report = useQuery({
    queryKey: ["admin-dashboard", scope, "booking-report", query.period],
    queryFn: ({ signal }) => fetchBookingReport(query, { signal }, scope),
    ...LIVE,
  });
  const attention = useQuery({
    queryKey: ["admin-dashboard", scope, "attention", query.product, query.provider],
    queryFn: ({ signal }) => fetchAttentionQueue(query, ATTENTION_LIMIT, { signal }, scope),
    ...LIVE,
  });
  const filterOptions = useQuery({
    queryKey: ["admin-dashboard", scope, "filter-options"],
    queryFn: ({ signal }) => fetchDashboardFilterOptions({ signal }, scope),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return { summary, report, attention, filterOptions };
}
