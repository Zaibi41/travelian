import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { FieldShell, Textarea } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { convertPnr, PNR_TEXT_LIMIT } from "@/lib/pnr-converter";
import { Field, FlightRows, Section, type FormProps } from "./ManualFields";
import { FARES, fillFromPnr, type TripType } from "./manualQuoteForm";

/** A flight quote typed by hand, or started from a pasted PNR (the PNR converter reads it). */
export function FlightQuoteForm({ draft, set, errors }: FormProps) {
  const [pnr, setPnr] = useState("");
  const convert = useMutation({
    mutationFn: () => convertPnr(pnr),
    onSuccess: result => { if (result.flights.length) set(fillFromPnr(draft, result)); },
    gcTime: 0,
  });
  return (
    <>
      <Section title="Paste a PNR (optional)">
        <FieldShell id="mq-pnr" label="Booking text">
          <Textarea id="mq-pnr" rows={4} value={pnr} maxLength={PNR_TEXT_LIMIT} spellCheck={false} autoComplete="off" className="font-mono"
            onChange={event => setPnr(event.target.value)} />
        </FieldShell>
        <div>
          <Button type="button" size="control" variant="outline" disabled={!pnr.trim() || convert.isPending} onClick={() => convert.mutate()}>
            {convert.isPending ? "Reading…" : "Fill from PNR"}
          </Button>
        </div>
        {convert.error && <p role="alert" className="text-body text-destructive">{convert.error.message}</p>}
        {convert.data && <p role="status" className="text-body text-muted-foreground">
          {convert.data.flights.length ? "Flights and passengers filled. Check them; you can edit every field." : "No flights were found in that text."}
        </p>}
      </Section>
      <Section title="Flights" error={errors.flights}>
        <LabeledSelect id="mq-trip-type" label="Trip type" value={draft.trip_type}
          options={[{ value: "oneway", label: "One-way" }, { value: "roundtrip", label: "Return" }, { value: "multicity", label: "Multi-city" }]}
          onChange={value => set({ trip_type: value as TripType })} />
        <FlightRows draft={draft} set={set} errors={errors} direction={draft.trip_type === "roundtrip"} />
      </Section>
      <Section title="Printed on the quotation (optional)">
        <Field id="pnr_code" label="PNR (optional)" maxLength={10} value={draft.pnr_code} error={errors.pnr_code} onChange={pnr_code => set({ pnr_code })} />
        <FieldShell id="mq-passengers" label="Passenger names (optional)" hint="One per line. Add ', child' or ', infant' where needed." error={errors.passengers}>
          <Textarea id="mq-passengers" rows={3} value={draft.passengers} onChange={event => set({ passengers: event.target.value })} />
        </FieldShell>
      </Section>
      <Section title="Price per passenger">
        {FARES.map(([kind, label]) => (
          <div key={kind} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,7rem)] gap-3">
            <Field id={`price-${kind}`} label={`${label} cost (Rs)`} inputMode="decimal" value={draft.prices[kind].cost} error={errors[`price-${kind}`]}
              onChange={cost => set({ prices: { ...draft.prices, [kind]: { ...draft.prices[kind], cost } } })} />
            <Field id={`count-${kind}`} label={`${label}s`.replace("Childs", "Children")} inputMode="numeric" value={draft.prices[kind].count} error={errors[`count-${kind}`]}
              onChange={count => set({ prices: { ...draft.prices, [kind]: { ...draft.prices[kind], count } } })} />
          </div>
        ))}
        <Field id="refund_note" label="Refund and change note (optional)" maxLength={120} placeholder="Non-refundable, date change Rs 5,000"
          value={draft.refund_note} onChange={refund_note => set({ refund_note })} />
      </Section>
    </>
  );
}
