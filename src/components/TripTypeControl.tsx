import { cn } from "@/lib/utils";

export type TripType = "oneway" | "roundtrip" | "multicity";

const TRIP_TYPES: { id: TripType; label: string }[] = [
  { id: "oneway", label: "One-way" },
  { id: "roundtrip", label: "Round-trip" },
  { id: "multicity", label: "Multi-city" },
];

/** One-way | Round-trip | Multi-city, the same segmented control on every flight search (issue 548): three equal
 *  segments, the full width on phones and only as wide as three of the longest label from 640px. Callers set the
 *  height and text size; `radio` gives it radio-group semantics. */
export function TripTypeControl({ value, onChange, radio, buttonClassName }: {
  value: string; onChange: (trip: TripType) => void; radio?: boolean; buttonClassName?: string;
}) {
  return (
    <div role={radio ? "radiogroup" : "group"} aria-label="Trip type"
      className="grid w-full grid-cols-3 gap-0.5 rounded-md border border-border bg-muted p-0.5 sm:inline-grid sm:w-auto">
      {TRIP_TYPES.map(({ id, label }) => (
        <button key={id} type="button" role={radio ? "radio" : undefined} aria-checked={radio ? value === id : undefined}
          aria-pressed={radio ? undefined : value === id} onClick={() => onChange(id)}
          className={cn("flex items-center justify-center whitespace-nowrap rounded-sm px-3 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-card hover:text-foreground",
            buttonClassName)}>
          {label}
        </button>
      ))}
    </div>
  );
}
