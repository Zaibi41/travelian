// Agencies > one agency > Pricing: the agency's own discount and markup rules. The gateway stores and applies them and
// decides who may see them (cost and margin and supplier names permissions); this file only fetches and sends.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayDelete, gatewayGet, gatewayPost, gatewayPut } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

export type AgencyPricingRule = components["schemas"]["AgencyPricingRule"];
export type AgencyPricingRuleInput = components["schemas"]["AgencyPricingRuleInput"];
export type AgencyPricingProvider = components["schemas"]["AgencyPricingProvider"];

const key = (agencyId: string) => ["agencies", "pricing", agencyId] as const;
const unavailableMessage = "Pricing rules can't be loaded right now. Try again in a minute.";
const saveMessage = "The rule couldn't be saved right now. Nothing was changed.";

export function useAgencyPricing(agencyId: string) {
  return useQuery({
    queryKey: key(agencyId),
    queryFn: ({ signal }) => gatewayGet("/v1/admin/agencies/{agency_id}/pricing-rules", undefined, { pathParams: { agency_id: agencyId }, signal, unavailableMessage }),
    retry: false,
  });
}

export function useAgencyPricingActions(agencyId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: key(agencyId) });
  const save = useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: AgencyPricingRuleInput }) => id
      ? gatewayPut("/v1/admin/agencies/{agency_id}/pricing-rules/{rule_id}", body, { pathParams: { agency_id: agencyId, rule_id: id }, unavailableMessage: saveMessage })
      : gatewayPost("/v1/admin/agencies/{agency_id}/pricing-rules", body, { pathParams: { agency_id: agencyId }, unavailableMessage: saveMessage }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => gatewayDelete("/v1/admin/agencies/{agency_id}/pricing-rules/{rule_id}", { pathParams: { agency_id: agencyId, rule_id: id }, unavailableMessage: saveMessage }),
    onSuccess: refresh,
  });
  return { save, remove };
}
