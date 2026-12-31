import { useState } from "react";
import { hasTypedDateError } from "@/components/ui/date-text-input";
import { toast } from "sonner";
import { ANY_AIRLINE, AirlineSelect } from "@/components/admin/AirlineSelect";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Tag } from "@/components/ui/status-badge";
import { Switch } from "@/components/ui/switch";
import type { Agency } from "@/lib/admin-agencies";
import { useAgencyPricing, useAgencyPricingActions, type AgencyPricingProvider, type AgencyPricingRule, type AgencyPricingRuleInput } from "@/lib/agency-pricing";
import { airlineName } from "@/lib/flight-pricing";
import { formatDate } from "@/lib/format-date";
import { DatePickerField } from "@/components/ui/date-picker-field";

// Agencies > one agency > Pricing (issue 379): this agency's own discount and markup rules, after the global pricing
// rules. The gateway calculates every price and enforces the cost floor; this tab only shows and sends the rules.

type Product = AgencyPricingRule["product"];
type Direction = AgencyPricingRule["direction"];
type Kind = AgencyPricingRule["kind"];
type Basis = NonNullable<AgencyPricingRule["basis"]>;

const ANY = "any";
const PRODUCTS: Record<Product, string> = { flights: "Flights", groups: "Group Tickets", hotels: "Hotels" };
const DIRECTIONS: Record<Direction, string> = { discount: "Discount", markup: "Markup" };
const KINDS: Record<Kind, string> = { percent: "Percentage (%)", fixed: "Flat amount (Rs)" };
const BASES: Record<Basis, string> = { total: "Total fare", base: "Base fare" };
const options = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }));

interface Draft {
  product: Product; supplier: string; airline: string; direction: Direction; kind: Kind; basis: Basis; amount: string;
  starts: string; ends: string; active: boolean;
}
const EMPTY: Draft = { product: "flights", supplier: ANY, airline: ANY_AIRLINE, direction: "discount", kind: "percent", basis: "total", amount: "", starts: "", ends: "", active: true };

const day = (value: string) => formatDate(value);
const moment = (value: string) => formatDate(value, "Asia/Karachi");
const per = (product: Product) => (product === "hotels" ? "per stay" : "per passenger");

function valueText(rule: AgencyPricingRule) {
  if (rule.kind === "percent") return `${DIRECTIONS[rule.direction]} ${(rule.percent_bp ?? 0) / 100}% of the ${rule.basis === "base" ? "base" : "total"} fare`;
  return `${DIRECTIONS[rule.direction]} Rs ${((rule.amount_minor ?? 0) / 100).toLocaleString("en-PK")} ${per(rule.product)}`;
}

function datesText(rule: AgencyPricingRule) {
  if (rule.starts_on && rule.ends_on) return `${day(rule.starts_on)} to ${day(rule.ends_on)}`;
  if (rule.starts_on) return `From ${day(rule.starts_on)}`;
  if (rule.ends_on) return `Until ${day(rule.ends_on)}`;
  return "No end date";
}

export function AgencyPricing({ agency, canEdit }: { agency: Agency; canEdit: boolean }) {
  const query = useAgencyPricing(agency.agency_id);
  const { save, remove } = useAgencyPricingActions(agency.agency_id);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AgencyPricingRule | null>(null);

  if (query.isLoading) return <LoadingCards count={3} label="Loading pricing rules" />;
  if (!query.data) {
    return (
      <Notice tone="critical" title="Pricing rules couldn't be loaded" role="alert">
        {query.error?.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
      </Notice>
    );
  }
  const { rules, providers } = query.data;
  const providerName = (code: string) => providers.find((provider: AgencyPricingProvider) => provider.code === code)?.name ?? code;
  const scopeText = (rule: AgencyPricingRule) => [
    PRODUCTS[rule.product],
    rule.supplier ? providerName(rule.supplier) : "Any provider",
    rule.product === "hotels" ? null : rule.airline_code ? `${airlineName(rule.airline_code)} (${rule.airline_code})` : "Any airline",
  ].filter(Boolean).join(" · ");

  const flights = draft.product === "flights";
  const hotels = draft.product === "hotels";
  const percent = draft.kind === "percent";
  const onBase = flights && percent && draft.basis === "base";
  const chosen = providers.find(provider => provider.code === draft.supplier);
  const change = (patch: Partial<Draft>) => { setDraft(current => ({ ...current, ...patch })); setFormError(null); };
  const cancel = () => { setEditingId(null); setDraft(EMPTY); setFormError(null); };
  const startEdit = (rule: AgencyPricingRule) => {
    setEditingId(rule.id);
    setDraft({
      product: rule.product, supplier: rule.supplier ?? ANY, airline: rule.airline_code ?? ANY_AIRLINE, direction: rule.direction,
      kind: rule.kind, basis: rule.basis ?? "total", amount: String((rule.kind === "percent" ? rule.percent_bp ?? 0 : rule.amount_minor ?? 0) / 100),
      starts: rule.starts_on ?? "", ends: rule.ends_on ?? "", active: rule.active ?? true,
    });
    setFormError(null);
    document.getElementById("agency-rule-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const submit = () => {
    if (hasTypedDateError()) return;
    const amount = draft.amount.trim();
    const value = Number(amount);
    if (draft.supplier === ANY && (hotels || draft.airline === ANY_AIRLINE)) return setFormError(hotels ? "Choose a provider." : "Choose a provider, an airline, or both.");
    if (percent && (!/^\d{1,2}(\.\d{1,2})?$/.test(amount) || value <= 0 || value > 50)) return setFormError("Enter a percentage above 0 and at most 50 (up to two decimals).");
    if (!percent && (!/^\d+$/.test(amount) || value <= 0 || value > 100_000)) return setFormError("Enter the amount in whole rupees, at most 100,000.");
    if (draft.starts && draft.ends && draft.ends < draft.starts) return setFormError("The end date is before the start date.");
    const body: AgencyPricingRuleInput = {
      product: draft.product,
      supplier: draft.supplier === ANY ? null : draft.supplier,
      airline_code: hotels || draft.airline === ANY_AIRLINE ? null : draft.airline,
      direction: draft.direction,
      kind: draft.kind,
      amount_minor: percent ? 0 : value * 100,
      percent_bp: percent ? Math.round(value * 100) : null,
      basis: onBase ? "base" : "total",
      starts_on: draft.starts || null,
      ends_on: draft.ends || null,
      active: draft.active,
    };
    save.mutate({ id: editingId, body }, {
      onSuccess: saved => {
        if (saved.warning) toast.warning(saved.warning);
        else toast.success(editingId ? "Rule updated. New searches use it within a minute." : "Rule saved. New searches use it within a minute.");
        cancel();
      },
      onError: problem => setFormError(problem.message),
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-section-gap">
      <p className="max-w-[75ch] text-body text-muted-foreground">
        {agency.agency_name}'s own prices. Order: supplier fare and Travelian's markup, then the global pricing rule, then the rule here.
        A discount never takes the price below Travelian's cost. The agency sees only its final price.
      </p>

      {canEdit && (
        <Panel as="section" id="agency-rule-form" aria-labelledby="agency-rule-title" className="flex scroll-mt-6 flex-col gap-3">
          <PanelHeader id="agency-rule-title" title={editingId ? "Edit rule" : "New rule"} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <LabeledSelect id="agency-rule-product" label="Product" value={draft.product} options={options(PRODUCTS)}
              onChange={value => change({ product: value as Product, supplier: ANY, airline: ANY_AIRLINE, basis: "total" })} />
            <LabeledSelect id="agency-rule-provider" label="Provider" value={draft.supplier}
              options={[{ value: ANY, label: hotels ? "Choose a provider" : "Any provider" }, ...providers.filter(p => p.product === draft.product).map(p => ({ value: p.code, label: p.name }))]}
              onChange={supplier => change({ supplier })} />
            {!hotels && (
              <FieldShell id="agency-rule-airline" label="Airline">
                <AirlineSelect id="agency-rule-airline" value={draft.airline} onChange={airline => change({ airline })} />
              </FieldShell>
            )}
            <LabeledSelect id="agency-rule-direction" label="Type" value={draft.direction} options={options(DIRECTIONS)}
              onChange={value => change({ direction: value as Direction })} />
            <LabeledSelect id="agency-rule-kind" label="Amount in" value={draft.kind} options={options(KINDS)}
              onChange={value => change({ kind: value as Kind, amount: "" })} />
            <FieldShell id="agency-rule-amount" label={percent ? "Percentage" : `Rs ${per(draft.product)}`} error={formError ?? undefined}>
              <Input id="agency-rule-amount" inputMode={percent ? "decimal" : "numeric"} value={draft.amount} placeholder={percent ? "1" : "500"}
                aria-invalid={formError ? true : undefined} aria-describedby={formError ? "agency-rule-amount-error" : undefined}
                onChange={event => change({ amount: event.target.value.replace(percent ? /[^\d.]/g : /\D/g, "") })} />
            </FieldShell>
            {percent && (
              <LabeledSelect id="agency-rule-basis" label="Applies to" value={flights ? draft.basis : "total"}
                options={flights ? options(BASES) : [{ value: "total", label: BASES.total }]}
                onChange={value => change({ basis: value as Basis })} />
            )}
            <FieldShell id="agency-rule-starts" label="Start date (optional)">
              <DatePickerField id="agency-rule-starts" appearance="admin" value={draft.starts} onChange={value => change({ starts: value ?? "" })} />
            </FieldShell>
            <FieldShell id="agency-rule-ends" label="End date (optional)">
              <DatePickerField id="agency-rule-ends" appearance="admin" value={draft.ends} min={draft.starts || undefined} onChange={value => change({ ends: value ?? "" })} />
            </FieldShell>
          </div>
          {onBase && !chosen?.base_fare && (
            <Notice tone="info">Only SooperFare sends a base fare. For other providers the percentage is taken from the total fare.</Notice>
          )}
          <p className="text-table text-muted-foreground">The dates are the days a price is quoted (Pakistan time), not the travel dates.</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label htmlFor="agency-rule-active" className="flex min-h-11 items-center gap-2 text-body text-foreground">
              <Switch id="agency-rule-active" checked={draft.active} onCheckedChange={active => change({ active })} /> On
            </label>
            <div className="flex gap-2">
              {editingId && <Button size="control" variant="outline" onClick={cancel} disabled={save.isPending} className="flex-1 sm:flex-none">Cancel</Button>}
              <Button size="control" variant="primary" onClick={submit} disabled={save.isPending} className="flex-1 sm:flex-none">
                {save.isPending ? "Saving…" : editingId ? "Update rule" : "Save rule"}
              </Button>
            </div>
          </div>
        </Panel>
      )}

      <section aria-labelledby="agency-rules" className="flex flex-col gap-3">
        <h2 id="agency-rules" className="text-section font-semibold text-foreground">Rules</h2>
        {rules.length === 0 && <EmptyState title="No rules yet">{agency.agency_name} pays the same prices as other agencies.</EmptyState>}
        {rules.map(rule => (
          <Panel key={rule.id} as="article" data-testid="agency-rule" className="flex flex-col gap-2">
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="break-words text-body font-semibold text-foreground">{scopeText(rule)}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-table text-muted-foreground">
                  <span className="text-body font-semibold text-foreground">{valueText(rule)}</span>
                  <Tag tone={rule.active ? "teal" : "neutral"}>{rule.active ? "On" : "Off"}</Tag>
                  <span>{datesText(rule)}</span>
                </div>
                <p className="break-words text-table text-muted-foreground">Added by {rule.created_by ?? "a former user"} on {moment(rule.created_at)}</p>
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-2">
                  <Button size="control" variant="outline" onClick={() => startEdit(rule)} aria-label={`Edit rule: ${scopeText(rule)}`} className="flex-1 sm:flex-none">Edit</Button>
                  <Button size="control" variant="ghost" onClick={() => setDeleting(rule)} aria-label={`Delete rule: ${scopeText(rule)}`} className="flex-1 text-destructive sm:flex-none">Delete</Button>
                </div>
              )}
            </div>
            {rule.warning && <Notice tone="action">{rule.warning}</Notice>}
            {rule.floor_hit_at && <Notice tone="action">A price was limited to Travelian's cost on {moment(rule.floor_hit_at)}: the agency got less than the full discount.</Notice>}
          </Panel>
        ))}
      </section>

      {deleting && (
        <ConfirmDialog title="Delete this rule?" confirm="Delete" description={`${scopeText(deleting)}: ${valueText(deleting)}. New searches go back to the normal price.`}
          onConfirm={async () => { await remove.mutateAsync(deleting.id); if (editingId === deleting.id) cancel(); toast.success("Rule deleted."); }}
          onClose={() => setDeleting(null)} />
      )}
    </div>
  );
}
