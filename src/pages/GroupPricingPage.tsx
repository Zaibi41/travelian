import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ANY_AIRLINE as ANY, AirlineSelect } from "@/components/admin/AirlineSelect";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Tag } from "@/components/ui/status-badge";
import {
  CHANNEL_LABEL, KIND_LABEL, airlineName, ruleAmountProblem, ruleIsNegative, ruleValueText, useFlightPricingActions, useFlightPricingRules,
  useFlightSuppliers, useGroupRoutes, type FlightPricingRule, type FlightPricingRuleInput, type RuleChannel, type RuleKind,
} from "@/lib/flight-pricing";
import { formatDateAndTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";

// Pricing Rules > Group (Super Admin): rules on group fares by channel, group supplier, route and airline. The gateway
// stores the rules and works out every price; this page only shows and sends.

interface Draft { channel: RuleChannel; supplier: string; route: string; airline: string; kind: RuleKind; amount: string; active: boolean }
/** Every group supplier; a supplier's own rule wins over it (the gateway decides). Never preselected. */
const ALL_SUPPLIERS = { value: "all", label: "All suppliers" };
const EMPTY: Draft = { channel: "both", supplier: "", route: ANY, airline: ANY, kind: "fixed", amount: "", active: true };

export default function GroupPricingPage() {
  const suppliersQuery = useFlightSuppliers();
  const rulesQuery = useFlightPricingRules();
  const routesQuery = useGroupRoutes();
  const { create, update, remove } = useFlightPricingActions();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<FlightPricingRule | null>(null);

  const suppliers = useMemo(() => (suppliersQuery.data?.suppliers ?? []).filter(s => s.product === "groups"), [suppliersQuery.data]);
  const rules = (rulesQuery.data?.rules ?? []).filter(rule => rule.product === "groups");
  const supplier = draft.supplier || suppliers[0]?.code || "";
  // The edited rule's route stays listed when no fare is offered on it now.
  const routes = [...new Set([...(routesQuery.data?.routes ?? []), ...(draft.route === ANY ? [] : [draft.route])])].sort();
  const percent = draft.kind === "percent";
  const saving = create.isPending || update.isPending;
  const supplierName = (code: string) => code === ALL_SUPPLIERS.value ? ALL_SUPPLIERS.label : suppliers.find(s => s.code === code)?.name ?? code;

  const change = (patch: Partial<Draft>) => { setDraft(current => ({ ...current, ...patch })); setFormError(null); };
  const cancel = () => { setEditingId(null); setDraft(EMPTY); setFormError(null); };
  const startEdit = (rule: FlightPricingRule) => {
    setEditingId(rule.id);
    const isPercent = rule.kind === "percent";
    setDraft({
      channel: rule.channel ?? "both", supplier: rule.supplier, route: rule.route ?? ANY, airline: rule.airline_code ?? ANY,
      kind: isPercent ? "percent" : "fixed",
      amount: String((isPercent ? rule.percent_bp ?? 0 : rule.amount_minor ?? 0) / 100), active: rule.active ?? true,
    });
    setFormError(null);
    document.getElementById("group-rule-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const save = () => {
    if (!supplier) return setFormError("Choose a supplier.");
    const problem = ruleAmountProblem(draft.kind, draft.amount);
    if (problem) return setFormError(problem);
    const value = Number(draft.amount.trim());
    const body: FlightPricingRuleInput = {
      product: "groups",
      channel: draft.channel,
      supplier: supplier as FlightPricingRuleInput["supplier"],
      source: null,
      route: draft.route === ANY ? null : draft.route,
      airline_code: draft.airline === ANY ? null : draft.airline,
      kind: draft.kind,
      amount_minor: percent ? 0 : value * 100,
      percent_bp: percent ? Math.round(value * 100) : null,
      basis: "total",
      active: draft.active,
    };
    const done = (message: string) => { toast.success(message); cancel(); };
    const failed = (error: Error) => setFormError(error.message);
    if (editingId) update.mutate({ id: editingId, body }, { onSuccess: () => done("Rule updated. New searches use it within a minute."), onError: failed });
    else create.mutate(body, { onSuccess: () => done("Rule saved. New searches use it within a minute."), onError: failed });
  };

  const deleteNow = (rule: FlightPricingRule) => remove.mutate(rule.id, {
    onSuccess: () => { setConfirmDelete(null); if (editingId === rule.id) cancel(); toast.success("Rule deleted."); },
    onError: error => toast.error(error.message),
  });

  const scopeText = (rule: FlightPricingRule) => [
    supplierName(rule.supplier),
    `Route: ${rule.route ?? "All routes"}`,
    `Airline: ${rule.airline_code ? `${airlineName(rule.airline_code)} (${rule.airline_code})` : "All airlines"}`,
    `Channel: ${CHANNEL_LABEL[rule.channel ?? "both"]}`,
  ].join(" · ");

  return (
    <div className="mx-auto flex max-w-5xl min-w-0 flex-col gap-section-gap">
      {suppliersQuery.error && <Notice tone="critical" title="Suppliers couldn't be loaded">{suppliersQuery.error.message}</Notice>}

      <Panel as="section" id="group-rule-form" aria-labelledby="group-rule-title" className="flex scroll-mt-6 flex-col gap-3">
        <PanelHeader id="group-rule-title" title={editingId ? "Edit rule" : "New rule"} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <LabeledSelect id="group-rule-channel" label="Channel" value={draft.channel}
            options={(["b2c", "b2b", "both"] as const).map(value => ({ value, label: CHANNEL_LABEL[value] }))}
            onChange={value => change({ channel: value as RuleChannel })} />
          <LabeledSelect id="group-rule-supplier" label="Supplier" value={supplier || ANY}
            options={suppliers.length ? [ALL_SUPPLIERS, ...suppliers.map(s => ({ value: s.code, label: s.name }))] : [{ value: supplier || ANY, label: "Loading…" }]}
            onChange={value => change({ supplier: value })} />
          <LabeledSelect id="group-rule-route" label="Route" value={draft.route}
            options={[{ value: ANY, label: "All routes" }, ...routes.map(route => ({ value: route, label: route }))]}
            note={routesQuery.error ? "Routes couldn't be loaded. Try again in a minute." : undefined}
            onChange={route => change({ route })} />
          <FieldShell id="group-rule-airline" label="Airline">
            <AirlineSelect id="group-rule-airline" value={draft.airline} anyLabel="All airlines" onChange={airline => change({ airline })} />
          </FieldShell>
          <LabeledSelect id="group-rule-kind" label="Type" value={draft.kind}
            options={(Object.keys(KIND_LABEL) as RuleKind[]).map(value => ({ value, label: KIND_LABEL[value] }))}
            onChange={value => change({ kind: value as RuleKind, amount: "" })} />
          <FieldShell id="group-rule-amount" label={percent ? "% per passenger" : "Rs per passenger"}
            hint={percent ? "-5 takes 5% of the total fare off; 2.5 adds 2.5%." : "-100 takes Rs 100 off; 500 adds Rs 500."}
            error={formError ?? undefined}>
            <Input id="group-rule-amount" inputMode={percent ? "decimal" : "numeric"} value={draft.amount} placeholder={percent ? "-5" : "-100"}
              aria-describedby={formError ? "group-rule-amount-error" : "group-rule-amount-hint"} aria-invalid={formError ? true : undefined}
              onChange={event => change({ amount: event.target.value.replace(percent ? /[^\d.-]/g : /[^\d-]/g, "") })} />
          </FieldShell>
        </div>
        {Number(draft.amount) < 0 && <Notice tone="action">This sells below supplier price.</Notice>}
        <div className="flex justify-end gap-2">
          {editingId && <Button size="control" variant="outline" onClick={cancel} disabled={saving} className="flex-1 sm:flex-none">Cancel</Button>}
          <Button size="control" variant="primary" onClick={save} disabled={saving} className="flex-1 sm:flex-none">
            {saving ? "Saving…" : editingId ? "Update rule" : "Save rule"}
          </Button>
        </div>
      </Panel>

      <section aria-labelledby="group-rules" className="flex flex-col gap-3">
        <h2 id="group-rules" className="text-section font-semibold text-foreground">Rules</h2>
        {rulesQuery.isLoading && <LoadingCards count={2} label="Loading rules" />}
        {rulesQuery.error && <Notice tone="critical" title="Rules couldn't be loaded">{rulesQuery.error.message}</Notice>}
        {rulesQuery.isSuccess && rules.length === 0 && (
          <EmptyState title="No rules yet">Fares are sold at the standard markup until you add a rule above.</EmptyState>
        )}
        {rules.map(rule => (
          <Panel key={rule.id} as="article" data-testid="group-rule" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="break-words text-body font-semibold text-foreground">{scopeText(rule)}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-helper text-muted-foreground">
                <span className={cn("text-body font-semibold", ruleIsNegative(rule) ? "text-status-fine-text" : "text-foreground")}>
                  {ruleValueText(rule)}
                </span>
                <Tag tone={rule.active ? "teal" : "neutral"}>{rule.active ? "Active" : "Off"}</Tag>
                <span>Updated {formatDateAndTime(rule.updated_at)}</span>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="control" variant="outline" onClick={() => startEdit(rule)} aria-label={`Edit rule: ${scopeText(rule)}`} className="flex-1 sm:flex-none">Edit</Button>
              <Button size="control" variant="ghost" onClick={() => setConfirmDelete(rule)} aria-label={`Delete rule: ${scopeText(rule)}`}
                className="flex-1 text-destructive sm:flex-none">Delete</Button>
            </div>
          </Panel>
        ))}
      </section>

      <Dialog open={!!confirmDelete} onOpenChange={open => { if (!open && !remove.isPending) setConfirmDelete(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this rule?</DialogTitle>
            <DialogDescription className="break-words">
              {confirmDelete && `${scopeText(confirmDelete)}: ${ruleValueText(confirmDelete)}`}
            </DialogDescription>
          </DialogHeader>
          <p className="text-body text-muted-foreground">New searches go back to the standard markup for these fares.</p>
          <DialogFooter className="gap-2">
            <Button size="control" variant="outline" onClick={() => setConfirmDelete(null)} disabled={remove.isPending}>Cancel</Button>
            <Button size="control" variant="danger" onClick={() => confirmDelete && deleteNow(confirmDelete)} disabled={remove.isPending}>
              {remove.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
