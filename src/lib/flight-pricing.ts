// Pricing & Revenue > Flight Pricing & Rules: the flight suppliers and the rules on their fares (a flat Rs amount or a
// percentage of the base or total fare, per passenger).
// Stored and applied by the gateway (Super Admin only; it refuses everyone else); this file only fetches and sends.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gatewayDelete, gatewayGet, gatewayPost, gatewayPut } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";
import { CARRIER_CODE_TO_AIRLINE } from "@/lib/airline-normalization";
import logoManifest from "../../public/airline-logos/index.json";

export type FlightSupplier = components["schemas"]["FlightSupplier"];
export type FlightPricingRule = components["schemas"]["FlightPricingRule"];
export type FlightPricingRuleInput = components["schemas"]["FlightPricingRuleInput"];

const KEY = ["flight-pricing"] as const;
const unavailableMessage = "Flight pricing rules can't be reached right now. Try again in a minute.";

export function useFlightSuppliers() {
  return useQuery({
    queryKey: [...KEY, "suppliers"],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/flight-pricing/suppliers", undefined, { signal, unavailableMessage }),
    retry: 1,
  });
}

export function useFlightPricingRules() {
  return useQuery({
    queryKey: [...KEY, "rules"],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/flight-pricing/rules", undefined, { signal, unavailableMessage }),
    retry: 1,
  });
}

/** The routes a group rule can be limited to: those in the group stock offered now. */
export function useGroupRoutes() {
  return useQuery({
    queryKey: [...KEY, "group-routes"],
    queryFn: ({ signal }) => gatewayGet("/v1/admin/flight-pricing/group-routes", undefined, { signal, unavailableMessage }),
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useFlightPricingActions() {
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: [...KEY, "rules"] });
  const saveMessage = "The rule couldn't be saved right now. Nothing was changed.";
  const create = useMutation({
    mutationFn: (body: FlightPricingRuleInput) => gatewayPost("/v1/admin/flight-pricing/rules", body, { unavailableMessage: saveMessage }),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: FlightPricingRuleInput }) =>
      gatewayPut("/v1/admin/flight-pricing/rules/{rule_id}", body, { pathParams: { rule_id: id }, unavailableMessage: saveMessage }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => gatewayDelete("/v1/admin/flight-pricing/rules/{rule_id}", { pathParams: { rule_id: id }, unavailableMessage: saveMessage }),
    onSuccess: refresh,
  });
  return { create, update, remove };
}

// Labels and checks shared by the Flights and Group tabs of Pricing Rules.
export type RuleChannel = NonNullable<FlightPricingRule["channel"]>;
export type RuleKind = NonNullable<FlightPricingRule["kind"]>;
export const KIND_LABEL: Record<RuleKind, string> = { fixed: "Flat amount (Rs)", percent: "Percentage (%)" };
export const CHANNEL_LABEL: Record<RuleChannel, string> = { b2c: "B2C", b2b: "B2B", both: "Both" };
/** A percentage with at most two decimals, e.g. "-5" or "2.5". */
const PERCENT = /^-?\d{1,2}(\.\d{1,2})?$/;

/** What is wrong with the amount typed in a rule form, or null. */
export function ruleAmountProblem(kind: RuleKind, amount: string): string | null {
  const value = Number(amount.trim());
  if (kind === "percent") {
    if (!PERCENT.test(amount.trim()) || value === 0) return "Enter the percentage, for example -5 or 2.5 (up to two decimals).";
    return Math.abs(value) > 50 ? "The percentage can be at most 50% either way." : null;
  }
  return !amount.trim() || !Number.isInteger(value) || value === 0 ? "Enter the amount in whole rupees, for example -100 or 500." : null;
}

/** "-Rs 100" / "+Rs 500" from paisa. */
export function ruleAmountText(amountMinor: number) {
  const rupees = Math.abs(amountMinor) / 100;
  return `${amountMinor < 0 ? "-" : "+"}Rs ${rupees.toLocaleString("en-PK")}`;
}

/** "-5%" / "+2.5%" from hundredths of a percent. */
export function rulePercentText(percentBp: number) {
  return `${percentBp < 0 ? "-" : "+"}${(Math.abs(percentBp) / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 })}%`;
}

/** What a rule does, per passenger: "-Rs 500 per passenger" or "-5% of the base fare per passenger". */
export function ruleValueText(rule: Pick<FlightPricingRule, "kind" | "amount_minor" | "percent_bp" | "basis">) {
  if (rule.kind === "percent" && rule.percent_bp) {
    return `${rulePercentText(rule.percent_bp)} of the ${rule.basis === "base" ? "base" : "total"} fare per passenger`;
  }
  return `${ruleAmountText(rule.amount_minor ?? 0)} per passenger`;
}

/** Whether a rule takes something off (it can then sell below the supplier's price). */
export function ruleIsNegative(rule: Pick<FlightPricingRule, "kind" | "amount_minor" | "percent_bp">) {
  return (rule.kind === "percent" ? rule.percent_bp ?? 0 : rule.amount_minor ?? 0) < 0;
}

const titleCase = (text: string) => text.replace(/\b[a-z]/g, letter => letter.toUpperCase());

/** Every airline we know by code (the logo list's names), "PK" -> "PIA", sorted by name. */
export const AIRLINE_OPTIONS: { code: string; name: string }[] = (() => {
  const names = new Map<string, string>();
  for (const [name, code] of Object.entries(logoManifest.codes as Record<string, string>)) {
    const upper = code.toUpperCase();
    if (name.toLowerCase() === upper.toLowerCase()) continue;
    const current = names.get(upper);
    if (!current || name.length > current.length) names.set(upper, name);
  }
  for (const [code, name] of Object.entries(CARRIER_CODE_TO_AIRLINE)) names.set(code.toUpperCase(), name);
  return [...names.entries()]
    .map(([code, name]) => ({ code, name: CARRIER_CODE_TO_AIRLINE[code] ?? titleCase(name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
})();

export function airlineName(code?: string | null) {
  if (!code) return "Any airline";
  return AIRLINE_OPTIONS.find(option => option.code === code)?.name ?? code;
}
