import { Button } from "@/components/ui/button";

export type Trip = "one_way" | "return";

/** One-way or Return on the Ticket Sale Entry forms (issue 565). */
export function TripChoice({ value, onChange, className }: { value: Trip; onChange: (trip: Trip) => void; className?: string }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="text-label font-medium text-muted-foreground">Trip</legend>
      <div role="radiogroup" aria-label="Trip" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {(["one_way", "return"] as const).map(trip => (
          <Button key={trip} type="button" role="radio" aria-checked={value === trip} size="control-sm" variant={value === trip ? "secondary" : "outline"}
            className={className} onClick={() => onChange(trip)}>{trip === "return" ? "Return" : "One-way"}</Button>
        ))}
      </div>
    </fieldset>
  );
}
