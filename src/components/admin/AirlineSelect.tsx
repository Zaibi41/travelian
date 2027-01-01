import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AIRLINE_OPTIONS, airlineName } from "@/lib/flight-pricing";
import { cn } from "@/lib/utils";

/** The value for "no particular airline". */
export const ANY_AIRLINE = "any";
const ANY = ANY_AIRLINE;

/** Searchable airline picker of the pricing rule forms (Flight Pricing & Rules, and an agency's Pricing tab). */
export function AirlineSelect({ id, value, onChange, anyLabel = "Any airline" }: {
  id: string; value: string; onChange: (code: string) => void; anyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = value === ANY ? anyLabel : `${airlineName(value)} (${value})`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button id={id} type="button" role="combobox" aria-expanded={open} aria-haspopup="listbox"
          className="flex h-control w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-card px-3 text-left text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className="truncate" title={label}>{label}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[16rem] max-w-[calc(100vw-2rem)] p-0" collisionPadding={16}>
        <Command label="Search airline" filter={(itemValue, search) => (itemValue.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}>
          <CommandInput placeholder="Search airline or code" aria-label="Search airline" className="text-body" />
          <CommandList className="max-h-64">
            <CommandEmpty className="py-4 text-center text-body text-muted-foreground">No airline found.</CommandEmpty>
            {[{ code: ANY, name: anyLabel }, ...AIRLINE_OPTIONS].map(option => (
              <CommandItem key={option.code} value={`${option.name} ${option.code === ANY ? "" : option.code}`}
                onSelect={() => { onChange(option.code); setOpen(false); }} className="gap-2 text-body">
                <Check className={cn("h-4 w-4 shrink-0", value === option.code ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                <span className="truncate">{option.name}</span>
                {option.code !== ANY && <span className="ml-auto shrink-0 text-helper text-muted-foreground">{option.code}</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
