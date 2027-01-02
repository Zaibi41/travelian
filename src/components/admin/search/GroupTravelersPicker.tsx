import { useState } from "react";
import { ChevronDown, Minus, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MAX_GROUP_TRAVELERS, groupTravelerCount, type GroupSearch } from "@/lib/admin-search/group-ticketing";

type Party = Pick<GroupSearch, "adults" | "children" | "infants">;

const ROWS = [
  { key: "adults", label: "Adults", hint: "12+ years", min: 1 },
  { key: "children", label: "Children", hint: "2–11 years", min: 0 },
  { key: "infants", label: "Infants", hint: "Under 2 years", min: 0 },
] as const;

/** "1 adult", "2 adults, 1 child, 1 infant". */
export function groupTravelersLabel({ adults, children = 0, infants = 0 }: Party) {
  const parts = [`${adults} ${adults === 1 ? "adult" : "adults"}`];
  if (children) parts.push(`${children} ${children === 1 ? "child" : "children"}`);
  if (infants) parts.push(`${infants} ${infants === 1 ? "infant" : "infants"}`);
  return parts.join(", ");
}

/** Group Ticketing's Travelers dropdown (issue 330), in the Flights Travelers design: Adults (12+), Children (2–11) and
 *  Infants (under 2) with minus and plus, then Done. At least 1 adult, at most one infant per adult, 9 travelers in all. */
export function GroupTravelersPicker({ value, onChange }: { value: Party; onChange: (next: Party) => void }) {
  const [open, setOpen] = useState(false);
  const counts = { adults: value.adults, children: value.children ?? 0, infants: value.infants ?? 0 };
  const total = groupTravelerCount(value);
  const set = (next: typeof counts) => onChange({
    adults: next.adults, children: next.children || undefined, infants: next.infants || undefined,
  } as Party);
  const change = (key: keyof typeof counts, delta: number) => {
    const next = { ...counts, [key]: counts[key] + delta };
    if (key === "adults") next.infants = Math.min(next.infants, next.adults);
    set(next);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="control-sm" aria-label={`Travelers: ${groupTravelersLabel(value)}`} className="max-w-full gap-1.5">
          <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {/* Phones: only the number, so the button shares its row with All available sectors. */}
          <span className="sm:hidden">{total}</span>
          <span className="truncate max-sm:hidden">{groupTravelersLabel(value)}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)] p-3">
        <div className="flex flex-col gap-2.5">
          {ROWS.map(row => {
            const current = counts[row.key];
            const atMax = total >= MAX_GROUP_TRAVELERS || (row.key === "infants" && current >= counts.adults);
            return (
              <div key={row.key} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-body font-medium text-foreground">{row.label}</p>
                  <p className="text-label text-muted-foreground">{row.hint}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" size="control-icon" variant="outline" className="h-9 w-9" aria-label={`Fewer ${row.label.toLowerCase()}`}
                    disabled={current <= row.min} onClick={() => change(row.key, -1)}>
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <span className="w-5 text-center text-body tabular-nums" aria-live="polite">{current}</span>
                  <Button type="button" size="control-icon" variant="outline" className="h-9 w-9" aria-label={`More ${row.label.toLowerCase()}`}
                    disabled={atMax} onClick={() => change(row.key, 1)}>
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
          <div className="flex items-center justify-between border-t border-border pt-2 text-label text-muted-foreground">
            <span>Total travelers</span>
            <span role="status" aria-label="Traveler count" aria-live="polite" className="font-semibold tabular-nums text-foreground">{total}/{MAX_GROUP_TRAVELERS}</span>
          </div>
          <Button type="button" size="control-sm" className="mt-1" onClick={() => setOpen(false)}>Done</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
