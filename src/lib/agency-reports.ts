import { useQuery } from "@tanstack/react-query";
import { gatewayGet } from "@/lib/gateway/client";

/** The agency's sales report: its own bookings by day and product. The gateway adds nothing about cost or profit. */
export const useAgencySales = (dateFrom: string, dateTo: string, product: "flight" | "group" | "hotel" | "") =>
  useQuery({
    queryKey: ["agency-sales", dateFrom, dateTo, product],
    queryFn: () => gatewayGet("/v1/agency/reports/sales", { date_from: dateFrom, date_to: dateTo, ...(product ? { product } : {}) }),
    enabled: Boolean(dateFrom && dateTo && dateFrom <= dateTo),
  });
