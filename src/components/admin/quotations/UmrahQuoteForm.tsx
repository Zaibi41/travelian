import { Check, Field, FlightRows, Section, type FormProps } from "./ManualFields";
import { INCLUSIONS, ROOMS, type HotelDraft } from "./manualQuoteForm";

const grid = "grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2";

/** The Umrah package: name, travel dates, flights (optional), both hotels, inclusions and the price per person. */
export function UmrahQuoteForm({ draft, set, errors }: FormProps) {
  const text = (name: "name" | "departure_city" | "departure_date" | "return_date" | "transport_note", label: string, props: Partial<React.ComponentProps<typeof Field>> = {}) => (
    <Field id={name} label={label} value={draft[name]} error={errors[name]} onChange={value => set({ [name]: value })} {...props} />
  );
  const hotel = (key: "makkah" | "madinah", city: string, place: string) => {
    const field = (name: keyof HotelDraft, label: string, props: Partial<React.ComponentProps<typeof Field>> = {}) => (
      <Field id={`${key}-${name}`} label={label} value={draft[key][name]} error={errors[`${key}-${name}`]}
        onChange={value => set({ [key]: { ...draft[key], [name]: value } })} {...props} />
    );
    return (
      <Section title={`${city} hotel`}>
        <div className={grid}>
          {field("name", `${city} hotel name`, { maxLength: 80, className: "sm:col-span-2" })}
          {field("check_in", `${city} check-in (optional)`, { type: "date" })}
          {field("check_out", `${city} check-out (optional)`, { type: "date" })}
          {field("distance_m", `Metres to ${place} (optional)`, { inputMode: "numeric" })}
          {field("meals", `${city} meals (optional)`, { maxLength: 60 })}
        </div>
      </Section>
    );
  };
  const price = (kind: (typeof ROOMS)[number][0] | "child" | "infant", label: string) => (
    <div key={kind} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,7rem)] gap-3">
      <Field id={`price-${kind}`} label={`${label} cost per person (Rs)`} inputMode="decimal" value={draft.prices[kind].cost} error={errors[`price-${kind}`]}
        onChange={cost => set({ prices: { ...draft.prices, [kind]: { ...draft.prices[kind], cost } } })} />
      <Field id={`count-${kind}`} label={`${label} travelers`} inputMode="numeric" value={draft.prices[kind].count} error={errors[`count-${kind}`]}
        onChange={count => set({ prices: { ...draft.prices, [kind]: { ...draft.prices[kind], count } } })} />
    </div>
  );
  return (
    <>
      <Section title="Package">
        <div className={grid}>
          {text("name", "Package name and length", { maxLength: 120, placeholder: "15-day Standard", className: "sm:col-span-2" })}
          {text("departure_city", "Departure city (optional)", { maxLength: 60, className: "sm:col-span-2" })}
          {text("departure_date", "Departure date (optional)", { type: "date" })}
          {text("return_date", "Return date (optional)", { type: "date" })}
        </div>
      </Section>
      <Section title="Flights (optional)">
        {draft.flights.length === 0 && <p className="text-body text-muted-foreground">No flights added. The quote says "Ticket not included" unless Ticket is ticked.</p>}
        <FlightRows draft={draft} set={set} errors={errors} direction />
      </Section>
      {hotel("makkah", "Makkah", "the Haram")}
      {hotel("madinah", "Madinah", "Masjid an-Nabawi")}
      <Section title="Inclusions" error={errors.inclusions}>
        <div className="flex flex-wrap gap-x-5">
          {INCLUSIONS.map(([key, label]) => <Check key={key} label={label} checked={draft.inclusions[key]}
            onChange={checked => set({ inclusions: { ...draft.inclusions, [key]: checked } })} />)}
        </div>
        {text("transport_note", "Transport note (optional)", { maxLength: 120, placeholder: "Private car, airport to hotel and between cities" })}
      </Section>
      <Section title="Price per person" error={errors.rooms}>
        <p className="text-helper text-muted-foreground">Fill the room types you quote. With 0 travelers a rate is shown but not added to the total.</p>
        {ROOMS.map(([kind, label]) => price(kind, label))}
        {price("child", "Child")}
        {price("infant", "Infant")}
      </Section>
    </>
  );
}
