import { useId, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useAirports } from "@/hooks/use-airports";
import type { Airport } from "@/lib/admin-search/airports";
import { cn } from "@/lib/utils";
import {
  AIRPORT_FIELD, AIRPORT_LIST_PANEL, AirportIcon, AirportLines, FieldLabel, SelectedAirportCard, airportOptionClass, type AirportIconKind,
} from "./search-form";

interface SectorAirportSelectProps {
  id: string;
  label: string;
  placeholder: string;
  /** Only these airports can be chosen (the origins or destinations of the available sectors). */
  codes: string[];
  value?: string;
  onChange: (code?: string) => void;
  icon?: AirportIconKind;
}

/** How well a code matches the typed text: lower is better, null = no match. Code, then city, then airport name or country. */
function rank(code: string, airport: Airport | undefined, query: string): number | null {
  const lowerCode = code.toLowerCase();
  if (lowerCode === query) return 0;
  if (lowerCode.startsWith(query)) return 1;
  const city = airport?.city.toLowerCase() ?? "";
  if (city.startsWith(query)) return 2;
  if (city.includes(query)) return 3;
  if (airport && `${airport.name} ${airport.country}`.toLowerCase().includes(query)) return 4;
  return null;
}

/** From or To limited to the available sectors. Opening the field lists all of them; typing a code, city, airport or
 *  country narrows that list (never other airports). The field and the rows show the two-line airport card, with names
 *  from the airport list; a code that isn't in the list shows alone. Arrow keys, Enter and Escape work; Tab leaves. */
export function SectorAirportSelect({ id, label, placeholder, codes, value, onChange, icon = "departure" }: SectorAirportSelectProps) {
  const index = useAirports();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const query = text.trim().toLowerCase();
    if (!query) return codes;
    return codes
      .map((code, position) => ({ code, position, score: rank(code, index?.byCode.get(code), query) }))
      .filter((item): item is { code: string; position: number; score: number } => item.score !== null)
      .sort((a, b) => a.score - b.score || a.position - b.position)
      .map(item => item.code);
  }, [codes, index, text]);

  const openList = () => {
    const current = value ? codes.indexOf(value) : -1;
    setText("");
    setActive(current >= 0 ? current : 0);
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const close = () => {
    setOpen(false);
    setText("");
  };
  const choose = (code: string) => {
    onChange(code);
    close();
  };

  if (value && !open) {
    return <SelectedAirportCard id={id} label={label} code={value} airport={index?.byCode.get(value)} icon={icon} onOpen={openList}
      onClear={() => onChange(undefined)} />;
  }

  const activeId = open && results[active] ? `${listId}-${results[active]}` : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Popover open={open} onOpenChange={next => (next ? setOpen(true) : close())}>
        <PopoverAnchor asChild>
          <div className="relative min-w-0">
            <AirportIcon kind={icon} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              ref={inputRef}
              id={id}
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              value={text}
              maxLength={64}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
              disabled={codes.length === 0}
              onFocus={() => { if (!open) { setActive(0); setOpen(true); } }}
              onClick={() => { if (!open) { setActive(0); setOpen(true); } }}
              onChange={event => {
                setOpen(true);
                setText(event.target.value);
                setActive(0);
              }}
              onBlur={() => {
                // An exact available code typed, then Tab, still chooses it.
                const code = text.trim().toUpperCase();
                if (code && codes.includes(code)) onChange(code);
                close();
              }}
              onKeyDown={event => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (!open) return openList();
                  if (!results.length) return;
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setActive(current => (current + step + results.length) % results.length);
                } else if (event.key === "Enter" && open) {
                  event.preventDefault();
                  if (results[active]) choose(results[active]);
                } else if (event.key === "Escape" && open) {
                  event.preventDefault();
                  close();
                }
              }}
              className={cn(AIRPORT_FIELD, "flex h-14 w-full min-w-0 pl-10 pr-9 text-body placeholder:text-muted-foreground",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60")}
            />
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-60" aria-hidden="true" />
          </div>
        </PopoverAnchor>
        <PopoverContent data-scroll-into-view="" align="start" className={AIRPORT_LIST_PANEL}
          onOpenAutoFocus={event => event.preventDefault()}
          onCloseAutoFocus={event => event.preventDefault()}
          onInteractOutside={event => {
            if (event.target === inputRef.current) event.preventDefault();
          }}>
          <ul id={listId} role="listbox" aria-label={`${label} airports`} className="flex flex-col gap-0.5">
            {results.length === 0 && (
              <li role="option" aria-selected={false} aria-disabled className="px-3 py-3 text-body text-muted-foreground">No matching airports</li>
            )}
            {results.map((code, position) => (
              <li
                key={code}
                id={`${listId}-${code}`}
                role="option"
                aria-selected={position === active}
                onPointerDown={event => event.preventDefault()}
                onPointerEnter={() => setActive(position)}
                onClick={() => choose(code)}
                className={airportOptionClass(position === active)}
              >
                <AirportLines code={code} airport={index?.byCode.get(code)} />
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  );
}
