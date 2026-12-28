import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { ANY_AIRLINE as ANY, AirlineSelect } from "@/components/admin/AirlineSelect";
import { Button } from "@/components/ui/button";
import { Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { useAgencies } from "@/lib/admin-agencies";
import { formatMoney } from "@/lib/admin-bookings/format";
import { airlineName, ruleValueText, useFlightPricingRules, useFlightSuppliers } from "@/lib/flight-pricing";
import { gatewayPost } from "@/lib/gateway/client";
import type { components } from "@/lib/gateway/schema";

type Simulation = components["schemas"]["FareSimulation"];

const RUPEES = /^\d{1,7}$/;
const money = (minor: number) => formatMoney({ amount_minor: minor, currency: "PKR" });

// Pricing > Fare Simulator (spec P2, travelian#474; Super Admin): what one supplier fare would sell at, with today's
// rules or with a saved rule that is still off. The gateway does the arithmetic; nothing is saved or sent to a supplier.
export default function FareSimulatorPage() {
  const suppliers = (useFlightSuppliers().data?.suppliers ?? []).filter(s => s.product !== "groups");
  const rules = useFlightPricingRules().data?.rules ?? [];
  const agencies = useAgencies("agencies").data ?? [];
  const [draft, setDraft] = useState({ supplier: "southair", source: ANY, airline: ANY, channel: "b2c", agency: ANY, rule: ANY, adults: "1", fare: "", base: "" });
  const [errors, setErrors] = useState<{ fare?: string; base?: string }>({});
  const simulate = useMutation({
    mutationFn: (body: Simulation) => gatewayPost("/v1/admin/flight-pricing/simulate", body, { unavailableMessage: "The price can't be worked out right now. Try again in a minute." }),
  });
  const change = (patch: Partial<typeof draft>) => { setDraft(current => ({ ...current, ...patch })); setErrors({}); simulate.reset(); };
  const chosen = suppliers.find(s => s.code === draft.supplier);
  const ruleText = (id?: string | null) => {
    const rule = rules.find(r => r.id === id);
    if (!rule) return "No rule";
    return [ruleValueText(rule), rule.airline_code ? airlineName(rule.airline_code) : "any airline", rule.active === false ? "off" : null]
      .filter(Boolean).join(" · ");
  };

  const calculate = (event: React.FormEvent) => {
    event.preventDefault();
    const fare = draft.fare.trim(), base = draft.base.trim();
    const next = {
      fare: RUPEES.test(fare) && Number(fare) > 0 ? undefined : "Enter the fare in whole rupees, for example 25000.",
      base: !base || (RUPEES.test(base) && Number(base) > 0 && Number(base) <= Number(fare)) ? undefined : "Enter whole rupees, not more than the total fare.",
    };
    setErrors(next);
    if (next.fare || next.base) return;
    simulate.mutate({
      supplier: draft.supplier as Simulation["supplier"], channel: draft.channel as Simulation["channel"], adults: Number(draft.adults),
      fare_minor: Number(fare) * 100, base_fare_minor: base ? Number(base) * 100 : null,
      source: draft.supplier === "sooperfare" && draft.source !== ANY ? draft.source : null,
      airline_code: draft.airline !== ANY ? draft.airline : null,
      agency_id: draft.agency !== ANY ? draft.agency : null,
      rule_id: draft.rule !== ANY ? draft.rule : null,
    });
  };

  const result = simulate.data;
  const rows: { label: string; value: string; detail?: string }[] = result ? [
    { label: "Supplier fare", value: money(result.supplier_fare_minor) },
    ...(result.taxes_minor != null ? [{ label: "Taxes in that fare", value: money(result.taxes_minor) }] : []),
    { label: "Markup / rule", value: money(result.markup_minor), detail: ruleText(result.rule_id) },
    ...(draft.agency !== ANY ? [{ label: "Agency adjustment", value: money(result.agency_adjustment_minor), detail: result.agency_rule_id ? "Agency's own rule" : "No rule" }] : []),
    ...(result.platform_fee_minor ? [{ label: "Supplier platform fee", value: money(result.platform_fee_minor) }] : []),
    { label: "Selling price per adult", value: money(result.selling_minor) },
    { label: `Total for ${result.adults} ${result.adults === 1 ? "adult" : "adults"}`, value: money(result.total_minor) },
    { label: "Cost", value: money(result.total_cost_minor) },
    { label: "Margin", value: money(result.margin_minor) },
  ] : [];

  return (
    <div className="mx-auto flex max-w-5xl min-w-0 flex-col gap-section-gap">
      <div>
        <PageHeading className="font-display text-page-title font-bold text-foreground">Fare Simulator</PageHeading>
        <p className="mt-1 text-body text-muted-foreground">See the selling price, cost and margin of a supplier fare before switching a rule on. Nothing is saved.</p>
      </div>
      <div className="grid min-w-0 items-start gap-card-gap lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel as="section" aria-labelledby="simulator-fare">
          <form onSubmit={calculate} noValidate className="flex flex-col gap-3">
            <PanelHeader id="simulator-fare" title="Fare" />
            <div className="grid gap-3 sm:grid-cols-2">
              <LabeledSelect id="sim-supplier" label="Supplier" value={draft.supplier} triggerClassName="h-11"
                options={suppliers.length ? suppliers.map(s => ({ value: s.code, label: s.name })) : [{ value: draft.supplier, label: "Loading…" }]}
                onChange={supplier => change({ supplier, source: ANY, rule: ANY })} />
              {draft.supplier === "sooperfare" && (
                <LabeledSelect id="sim-source" label="Source" value={draft.source} triggerClassName="h-11"
                  options={[{ value: ANY, label: "Any source" }, ...(chosen?.sources ?? []).map(s => ({ value: s.code, label: s.name }))]}
                  onChange={source => change({ source })} />
              )}
              <FieldShell id="sim-airline" label="Airline">
                <AirlineSelect id="sim-airline" value={draft.airline} onChange={airline => change({ airline })} />
              </FieldShell>
              <LabeledSelect id="sim-channel" label="Channel" value={draft.agency !== ANY ? "b2b" : draft.channel} disabled={draft.agency !== ANY} triggerClassName="h-11"
                options={[{ value: "b2c", label: "B2C" }, { value: "b2b", label: "B2B" }]} onChange={channel => change({ channel })} />
              <LabeledSelect id="sim-agency" label="Agency" value={draft.agency} triggerClassName="h-11"
                options={[{ value: ANY, label: "No agency" }, ...agencies.map(a => ({ value: a.agency_id, label: a.agency_name }))]}
                onChange={agency => change({ agency })} />
              <LabeledSelect id="sim-rule" label="Rule" value={draft.rule} triggerClassName="h-11"
                options={[{ value: ANY, label: "Active rules" }, ...rules.filter(r => (r.product ?? "flights") === "flights" && r.supplier === draft.supplier)
                  .map(r => ({ value: r.id, label: ruleText(r.id) }))]}
                onChange={rule => change({ rule })} />
              <FieldShell id="sim-fare" label="Total fare per adult (Rs)" error={errors.fare}>
                <Input id="sim-fare" inputMode="numeric" className="h-11" value={draft.fare} aria-invalid={errors.fare ? true : undefined}
                  onChange={event => change({ fare: event.target.value })} />
              </FieldShell>
              <FieldShell id="sim-base" label="Base fare per adult (Rs, optional)" error={errors.base}>
                <Input id="sim-base" inputMode="numeric" className="h-11" value={draft.base} aria-invalid={errors.base ? true : undefined}
                  onChange={event => change({ base: event.target.value })} />
              </FieldShell>
              <LabeledSelect id="sim-adults" label="Adults" value={draft.adults} triggerClassName="h-11"
                options={Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
                onChange={adults => change({ adults })} />
            </div>
            <Button type="submit" size="control" variant="primary" className="min-h-11 sm:self-start" disabled={simulate.isPending}>
              {simulate.isPending ? "Calculating…" : "Calculate"}
            </Button>
          </form>
        </Panel>
        <Panel as="section" aria-labelledby="simulator-result" aria-live="polite" className="flex flex-col gap-3">
          <PanelHeader id="simulator-result" title="Result" />
          {simulate.error && <Notice tone="critical" title="Not calculated">{simulate.error.message}</Notice>}
          {!result && !simulate.error && <p className="text-body text-muted-foreground">Enter a fare and press Calculate.</p>}
          {result && (
            <dl className="flex flex-col divide-y divide-border">
              {rows.map(({ label, value, detail }) => (
                <div key={label} className="flex min-w-0 items-start justify-between gap-3 py-2">
                  <dt className="min-w-0 text-body text-muted-foreground">{label}{detail && <span className="block break-words text-label">{detail}</span>}</dt>
                  <dd className="shrink-0 text-body font-semibold tabular-nums text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>
      </div>
    </div>
  );
}
