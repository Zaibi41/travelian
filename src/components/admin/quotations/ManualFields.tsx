import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldShell, Input } from "@/components/ui/field";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimeField } from "@/components/ui/date-time-field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { cn } from "@/lib/utils";
import { blankExtra, blankFlight, MAX_FLIGHTS, type Draft, type FlightRow, type HotelStayDraft } from "./manualQuoteForm";

export type FormProps = { draft: Draft; set: (patch: Partial<Draft>) => void; errors: Record<string, string> };

export function Field({ id, label, value, onChange, error, hint, className, ...props }: {
  id: string; label: string; value: string; onChange: (value: string) => void; error?: string; hint?: string; className?: string;
} & Omit<React.ComponentProps<"input">, "onChange" | "value" | "id">) {
  const describedBy = error ? `mq-${id}-error` : hint ? `mq-${id}-hint` : undefined;
  return (
    <FieldShell id={`mq-${id}`} label={label} error={error} hint={hint} className={className}>
      {props.type === "date" ? (
        <DatePickerField id={`mq-${id}`} appearance="admin" value={value} onChange={date => onChange(date ?? "")} invalid={!!error} describedBy={describedBy} />
      ) : props.type === "datetime-local" ? (
        <DateTimeField id={`mq-${id}`} timeLabel={`${label} time`} value={value} onChange={onChange} invalid={!!error} describedBy={describedBy} />
      ) : (
        <Input id={`mq-${id}`} value={value} autoComplete="off" {...props} onChange={event => onChange(event.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={describedBy} />
      )}
    </FieldShell>
  );
}

export function Section({ title, error, children }: { title: string; error?: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-2 text-body font-semibold text-foreground">{title}</legend>
      {children}
      {error && <p role="alert" className="text-label text-destructive">{error}</p>}
    </fieldset>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-body">
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} className="h-4 w-4 accent-primary" />
      {label}
    </label>
  );
}

const grid = "grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2";

/** The flight rows, shared by the flight and Umrah forms. */
export function FlightRows({ draft, set, errors, direction }: FormProps & { direction: boolean }) {
  const change = (key: number, patch: Partial<FlightRow>) => set({ flights: draft.flights.map(row => (row.key === key ? { ...row, ...patch } : row)) });
  return (
    <>
      {draft.flights.map((row, index) => {
        const field = (name: keyof FlightRow, label: string, props: Partial<React.ComponentProps<typeof Field>> = {}) => (
          <Field id={`flight-${index}-${name}`} label={label} value={String(row[name])} error={errors[`flight-${index}-${name}`]}
            onChange={value => change(row.key, { [name]: value })} {...props} />
        );
        return (
          <div key={row.key} role="group" aria-label={`Flight ${index + 1}`} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-body font-semibold">Flight {index + 1}</p>
              <Button type="button" size="control" variant="outline" aria-label={`Remove flight ${index + 1}`}
                onClick={() => set({ flights: draft.flights.filter(other => other.key !== row.key) })}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
            </div>
            <div className={grid}>
              {direction && <LabeledSelect id={`mq-flight-${index}-direction`} label="Direction" value={row.direction}
                options={[{ value: "outbound", label: "Outbound" }, { value: "return", label: "Return" }]}
                onChange={value => change(row.key, { direction: value as FlightRow["direction"] })} />}
              {field("origin", "From (airport code)", { maxLength: 3 })}
              {field("destination", "To (airport code)", { maxLength: 3 })}
              {field("airline", "Airline", { maxLength: 60 })}
              {field("flight_number", "Flight number", { maxLength: 10 })}
              {field("date", "Date", { type: "date" })}
              {field("departure_time", "Departure time", { type: "time" })}
              {field("arrival_time", "Arrival time", { type: "time" })}
              {field("stops", "Stops", { inputMode: "numeric" })}
              {field("via", "Via cities (optional)", { hint: "Separate with commas." })}
              {field("baggage", "Baggage (optional)", { maxLength: 40 })}
              {field("meal", "Meal (optional)", { maxLength: 40 })}
              {field("fare_name", "Fare name (optional)", { maxLength: 40 })}
              {field("status", "Status (optional)", { maxLength: 20 })}
            </div>
          </div>
        );
      })}
      <div>
        <Button type="button" size="control" variant="outline" disabled={draft.flights.length >= MAX_FLIGHTS}
          onClick={() => set({ flights: [...draft.flights, blankFlight(direction && draft.flights.length ? "return" : "outbound")] })}>Add flight</Button>
      </div>
    </>
  );
}

/** One priced hotel stay, in the manual quote form and the PNR invoice. */
export function HotelStayFields({ prefix, value, onChange, errors }: {
  prefix: string; value: HotelStayDraft; onChange: (patch: Partial<HotelStayDraft>) => void; errors: Record<string, string>;
}) {
  const field = (name: keyof HotelStayDraft, label: string, props: Partial<React.ComponentProps<typeof Field>> = {}) => (
    <Field id={`${prefix}-${name}`} label={label} value={value[name]} error={errors[`${prefix}-${name}`]} onChange={typed => onChange({ [name]: typed })} {...props} />
  );
  return (
    <>
      {field("name", "Hotel name", { maxLength: 120 })}
      {field("city", "City (optional)", { maxLength: 60 })}
      {field("check_in", "Check-in", { type: "date" })}
      {field("check_out", "Check-out", { type: "date" })}
      {field("room_type", "Room type (optional)", { maxLength: 60 })}
      {field("meal", "Meal (optional)", { maxLength: 60 })}
      {field("count", "Rooms", { inputMode: "numeric" })}
      {field("price", "Rate per night (Rs)", { inputMode: "decimal" })}
    </>
  );
}

/** Visa, hotel and transport or other service lines; their prices are what the customer pays. */
export function ExtraLines({ draft, set, errors }: FormProps) {
  return (
    <Section title="Other priced lines (optional)">
      {draft.extras.map((row, index) => {
        const what = row.kind === "visa" ? "Visa" : row.kind === "hotel" ? "Hotel" : "Transport or other service";
        const field = (name: "country" | "visa_type" | "entries" | "processing_time" | "name" | "count" | "price", label: string, props: Partial<React.ComponentProps<typeof Field>> = {}) => (
          <Field id={`extra-${index}-${name}`} label={label} value={row[name]} error={errors[`extra-${index}-${name}`]}
            onChange={value => set({ extras: draft.extras.map(other => (other.key === row.key ? { ...other, [name]: value } : other)) })} {...props} />
        );
        return (
          <div key={row.key} role="group" aria-label={`${what} line ${index + 1}`} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-body font-semibold">{what}</p>
              <Button type="button" size="control" variant="outline" aria-label={`Remove ${what} line ${index + 1}`}
                onClick={() => set({ extras: draft.extras.filter(other => other.key !== row.key) })}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
            </div>
            <div className={grid}>
              {row.kind === "hotel" ? (
                <HotelStayFields prefix={`extra-${index}`} value={row} errors={errors}
                  onChange={patch => set({ extras: draft.extras.map(other => (other.key === row.key ? { ...other, ...patch } : other)) })} />
              ) : row.kind === "visa" ? (
                <>
                  {field("country", "Country", { maxLength: 60 })}
                  {field("visa_type", "Visa type", { maxLength: 60 })}
                  {field("entries", "Entries", { maxLength: 30 })}
                  {field("processing_time", "Processing time", { maxLength: 60 })}
                  {field("count", "Passengers", { inputMode: "numeric" })}
                  {field("price", "Fee per passenger (Rs)", { inputMode: "decimal" })}
                </>
              ) : (
                <>
                  {field("name", "Service", { maxLength: 80, className: cn("sm:col-span-2") })}
                  {field("count", "Quantity", { inputMode: "numeric" })}
                  {field("price", "Rate (Rs)", { inputMode: "decimal" })}
                </>
              )}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="control" variant="outline" disabled={draft.extras.length >= 20} onClick={() => set({ extras: [...draft.extras, blankExtra("visa")] })}>Add visa</Button>
        <Button type="button" size="control" variant="outline" disabled={draft.extras.length >= 20} onClick={() => set({ extras: [...draft.extras, blankExtra("hotel")] })}>Add hotel</Button>
        <Button type="button" size="control" variant="outline" disabled={draft.extras.length >= 20} onClick={() => set({ extras: [...draft.extras, blankExtra("service")] })}>Add transport or service</Button>
      </div>
    </Section>
  );
}
