import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { PnrConversion } from "@/lib/pnr-converter";
import { useSettled } from "@/components/admin/search/ShareQuoteDialog";
import { formatMoney } from "@/lib/admin-bookings/format";
import {
  createManualQuotation, previewManualQuotation, quotationError, reviseQuotation, type ManualQuotationCreate, type Quotation,
} from "@/lib/quotations";
import { DocumentFrame } from "@/components/DocumentFrame";
import { cn } from "@/lib/utils";
import { FlightQuoteForm } from "./FlightQuoteForm";
import { Check, ExtraLines, Field, Section } from "./ManualFields";
import { blankDraft, draftFrom, fillFromPnr, minorToRs, toRequest, type Draft, type Product } from "./manualQuoteForm";
import { QuoteActions } from "./QuoteActions";
import { UmrahQuoteForm } from "./UmrahQuoteForm";

const MODES = [{ value: "amount", label: "Rs", name: "Markup in Rs" }, { value: "percent", label: "%", name: "Markup in percent" }] as const;

/** New quote (or Revise of a manual one): an Umrah package or a flight typed by hand, with the image the customer will get.
 *  The gateway works out every price and draws the image. */
export function ManualQuoteDialog({ editing, pnr, onClose }: { editing?: Quotation; pnr?: PnrConversion; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [product, setProduct] = useState<Product>(editing?.manual?.product ?? (pnr ? "flight" : "umrah"));
  // Each tab keeps what was typed in it.
  const [drafts, setDrafts] = useState<Record<Product, Draft>>(() => ({
    umrah: editing?.manual?.product === "umrah" ? draftFrom(editing.manual) : blankDraft("umrah"),
    flight: editing?.manual?.product === "flight" ? draftFrom(editing.manual) : pnr ? fillFromPnr(blankDraft("flight"), pnr) : blankDraft("flight"),
  }));
  const draft = drafts[product];
  const set = (patch: Partial<Draft>) => setDrafts(all => ({ ...all, [product]: { ...all[product], ...patch } }));
  const [attempted, setAttempted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Quotation | null>(null);

  const request = useMemo(() => toRequest(product, draft), [product, draft]);
  const errors = attempted && "errors" in request ? request.errors : {};
  const wanted = "body" in request ? JSON.stringify(request.body) : null;
  const settled = useSettled(wanted);
  const preview = useQuery({
    queryKey: ["quotation-manual-preview", settled],
    queryFn: ({ signal }) => previewManualQuotation(JSON.parse(settled!) as ManualQuotationCreate, signal),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const data = wanted === null ? undefined : preview.data;
  const current = Boolean(data) && wanted === settled && !preview.isFetching && !preview.isError && !preview.isPlaceholderData;
  // A changed form clears what the last save said.
  useEffect(() => setError(null), [wanted]);

  const mode = draft.markup?.mode ?? (data?.markup_percent != null ? "percent" : "amount");
  const markup = draft.markup ? draft.markup.value
    : !data ? "" : data.markup_percent != null ? String(data.markup_percent) : data.markup.amount_minor ? minorToRs(data.markup.amount_minor) : "";

  const save = async () => {
    setAttempted(true);
    if (!("body" in request)) {
      setError("Fill in or correct the marked fields.");
      return;
    }
    if (!current || !data) return;
    setPending(true);
    setError(null);
    // Saved exactly as previewed, including the markup the gateway started with.
    const body: ManualQuotationCreate = {
      ...request.body, valid_until: data.valid_until, expected_total_minor: data.total.amount_minor,
      ...(data.markup_percent != null ? { markup_percent: data.markup_percent } : { markup_minor: request.body.markup_minor ?? data.markup.amount_minor }),
    };
    try {
      const quotation = editing
        // The time goes beside `manual` too: without it the gateway refuses to revise an expired quotation.
        ? await reviseQuotation(editing.id, { manual: body, valid_until: body.valid_until } as Parameters<typeof reviseQuotation>[1])
        : await createManualQuotation(body);
      void queryClient.invalidateQueries({ queryKey: ["quotations"] });
      setSaved(quotation);
    } catch (cause) {
      if ((cause as { code?: string }).code === "price_changed") void preview.refetch();
      setError(quotationError(cause));
    } finally {
      setPending(false);
    }
  };

  const text = (name: "customer_name" | "customer_phone" | "customer_email" | "discount" | "tax", label: string, props: Partial<React.ComponentProps<typeof Field>> = {}) => (
    <Field id={name} label={label} value={draft[name]} error={errors[name]} onChange={value => set({ [name]: value })} {...props} />
  );

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className={cn("max-h-[90vh] overflow-hidden", saved ? "sm:max-w-md" : "sm:max-w-4xl")}>
        <DialogHeader>
          <DialogTitle>{saved ? "Quotation saved" : editing ? "Revise quotation" : "New quote"}</DialogTitle>
          <DialogDescription className="break-words">
            {saved ? `${saved.customer_name ? `${saved.customer_name} · ` : ""}Total ${formatMoney(saved.total)}`
              : editing ? "It goes back to Draft; share it again after saving." : "Fill in the quote. The quotation shows the customer's price, never your cost or markup."}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1">
          {saved ? (
            <>
              <QuoteActions id={saved.id} />
              <div className="flex justify-end"><Button type="button" size="control" variant="outline" onClick={onClose}>Done</Button></div>
            </>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
              <form noValidate className="flex min-w-0 flex-col gap-5" onSubmit={event => { event.preventDefault(); void save(); }}>
                <Section title="Customer">
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    {text("customer_name", "Customer name (optional)", { maxLength: 120, className: "sm:col-span-2" })}
                    {text("customer_phone", "Phone (optional)", { maxLength: 30, inputMode: "tel" })}
                    {text("customer_email", "Email (optional)", { maxLength: 120, inputMode: "email" })}
                  </div>
                  <Check label="Print phone and email on the quotation" checked={draft.show_contact} onChange={show_contact => set({ show_contact })} />
                </Section>
                <Tabs value={product} onValueChange={value => { setProduct(value as Product); setAttempted(false); }}>
                  {!editing && (
                    <TabsList className="grid h-12 w-full grid-cols-2">
                      <TabsTrigger value="umrah" className="min-h-11">Umrah</TabsTrigger>
                      <TabsTrigger value="flight" className="min-h-11">Flight</TabsTrigger>
                    </TabsList>
                  )}
                  <TabsContent value="umrah" className="flex flex-col gap-5"><UmrahQuoteForm draft={draft} set={set} errors={errors} /></TabsContent>
                  <TabsContent value="flight" className="flex flex-col gap-5"><FlightQuoteForm draft={draft} set={set} errors={errors} /></TabsContent>
                </Tabs>
                <ExtraLines draft={draft} set={set} errors={errors} />
                <Section title="Markup, discount and validity">
                  <FieldShell id="mq-markup" label="Markup" hint="Leave as is to use the last one. In Rs it is for the whole quotation." error={errors.markup}>
                    <div className="flex min-w-0 gap-2">
                      <Input id="mq-markup" inputMode="decimal" value={markup} placeholder="0" className="min-w-0 flex-1" aria-invalid={errors.markup ? true : undefined}
                        onChange={event => set({ markup: { mode, value: event.target.value } })} />
                      <div role="group" aria-label="Markup type" className="flex shrink-0 gap-1">
                        {MODES.map(option => (
                          <Button key={option.value} type="button" size="control" variant="outline" aria-label={option.name} aria-pressed={mode === option.value}
                            className={cn("min-w-11", mode === option.value && "border-primary bg-primary/10 text-primary")}
                            onClick={() => mode !== option.value && set({ markup: { mode: option.value, value: "" } })}>{option.label}</Button>
                        ))}
                      </div>
                    </div>
                  </FieldShell>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    {text("discount", "Discount (Rs, optional)", { inputMode: "decimal" })}
                    {text("tax", "Tax (Rs, optional)", { inputMode: "decimal" })}
                    <Field id="valid_until" label="Valid until" type="datetime-local" hint="At most 30 days." value={draft.valid_until} error={errors.valid_until}
                      onChange={valid_until => set({ valid_until })} />
                  </div>
                  <div className="flex flex-wrap gap-x-5">
                    <Check label="Print price per person" checked={draft.show_per_person} onChange={show_per_person => set({ show_per_person })} />
                    <Check label="Print valid-until time" checked={draft.show_validity} onChange={show_validity => set({ show_validity })} />
                  </div>
                  <FieldShell id="mq-notes" label="Notes for the customer (optional)">
                    <Textarea id="mq-notes" value={draft.notes} maxLength={300} rows={3} onChange={event => set({ notes: event.target.value })} />
                  </FieldShell>
                </Section>
                {error && <p role="alert" className="text-body text-destructive">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
                  <Button type="submit" size="control" variant="primary" disabled={pending || (wanted !== null && !current && !preview.isError)}>
                    {pending ? "Saving…" : editing ? "Save changes" : "Save quote"}
                  </Button>
                </div>
              </form>
              <section aria-label="Preview" className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-0 lg:self-start">
                {data && (
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-body" aria-live="polite">
                    <span className="text-muted-foreground">Total</span>
                    <span className="text-section font-semibold tabular-nums text-foreground">{current ? formatMoney(data.total) : "…"}</span>
                  </p>
                )}
                {preview.isError && wanted !== null ? (
                  <div role="alert" className="flex flex-col items-start gap-2 text-body text-destructive">
                    <p>{quotationError(preview.error, "The preview couldn't be made. Try again.")}</p>
                    <Button type="button" size="control" variant="outline" onClick={() => void preview.refetch()}>Try again</Button>
                  </div>
                ) : wanted === null ? (
                  <p className="rounded-md border border-dashed border-border p-4 text-body text-muted-foreground">The preview appears when the required fields are filled in.</p>
                ) : !data ? (
                  <Skeleton className="h-64 rounded-md" aria-label="Making the preview" aria-busy="true" />
                ) : (
                  <div tabIndex={0} className="max-h-[60vh] overflow-y-auto rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <DocumentFrame html={data.html} title="The quotation the customer will get" className={cn(!current && "opacity-50")} />
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
