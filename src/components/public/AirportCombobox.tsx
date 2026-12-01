import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2, PlaneLanding, PlaneTakeoff } from "lucide-react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { AirportPickerSheet, type AirportPickerSection } from "@/components/ui/airport-picker-sheet";
import type { Airport } from "@/data/airports";
import { useIsMobile } from "@/hooks/use-mobile";
import { useOpenSignal } from "@/hooks/use-open-signal";
import { formatAirportSubtitle, getCountryName } from "@/lib/country-names";
import { loadedAirports, rankAirports, searchAirports, MIN_QUERY, type Airport as ListAirport } from "@/lib/admin-search/airports";
import { readRecentAirports, rememberRecentAirport } from "@/lib/recent-airports";
import { cn } from "@/lib/utils";

interface Props {
  id?: string;
  value: string;
  onChange: (code: string) => void;
  placeholder?: string;
  className?: string;
  invalid?: boolean;
  iconVariant?: "departure" | "arrival";
  /** Called after an airport is chosen (not when the list is just closed), so the form can open its next field
   *  (From → To → departure date), on phones and desktop. */
  onAdvance?: () => void;
  /** Opens the field (the picker on phones) each time this changes to a new non-zero number. */
  openSignal?: number;
}

const popularAirports: Airport[] = [
  { code: "LHE", city: "Lahore", name: "Allama Iqbal International Airport", country: "PK" },
  { code: "KHI", city: "Karachi", name: "Jinnah International Airport", country: "PK" },
  { code: "ISB", city: "Islamabad", name: "Islamabad International Airport", country: "PK" },
  { code: "SKT", city: "Sialkot", name: "Sialkot International Airport", country: "PK" },
  { code: "PEW", city: "Peshawar", name: "Bacha Khan International Airport", country: "PK" },
  { code: "MUX", city: "Multan", name: "Multan International Airport", country: "PK" },
  { code: "DXB", city: "Dubai", name: "Dubai International Airport", country: "AE" },
  { code: "JED", city: "Jeddah", name: "King Abdulaziz International Airport", country: "SA" },
  { code: "MED", city: "Madinah", name: "Prince Mohammad Bin Abdulaziz Airport", country: "SA" },
  { code: "RUH", city: "Riyadh", name: "King Khalid International Airport", country: "SA" },
  { code: "IST", city: "Istanbul", name: "Istanbul Airport", country: "TR" },
  { code: "ISL", city: "Istanbul", name: "Istanbul Atatürk Airport", country: "TR" },
  { code: "DOH", city: "Doha", name: "Hamad International Airport", country: "QA" },
  { code: "AUH", city: "Abu Dhabi", name: "Zayed International Airport", country: "AE" },
  { code: "ATH", city: "Athens", name: "Eleftherios Venizelos International Airport", country: "GR" },
  { code: "LHR", city: "London", name: "Heathrow Airport", country: "GB" },
  { code: "MAN", city: "Manchester", name: "Manchester Airport", country: "GB" },
  { code: "JFK", city: "New York", name: "John F Kennedy International Airport", country: "US" },
  { code: "YYZ", city: "Toronto", name: "Toronto Pearson International Airport", country: "CA" },
  { code: "KUL", city: "Kuala Lumpur", name: "Kuala Lumpur International Airport", country: "MY" },
  { code: "BKK", city: "Bangkok", name: "Suvarnabhumi Airport", country: "TH" },
  { code: "SIN", city: "Singapore", name: "Singapore Changi Airport", country: "SG" },
];

const popularAirportByCode = new Map(popularAirports.map(airport => [airport.code, airport]));
let airportCache: Airport[] | null = null;
let airportCachePromise: Promise<Airport[]> | null = null;

/** Prefer curated commercial city labels over geographic municipality names in the raw dataset. */
function resolveAirport(airport: Airport): Airport {
  return popularAirportByCode.get(airport.code) ?? airport;
}

function loadAirportDataset() {
  if (airportCache) return Promise.resolve(airportCache);
  if (!airportCachePromise) {
    airportCachePromise = import("@/data/airports").then(module => module.loadPublicAirports()).then(list => {
      airportCache = list.map(resolveAirport);
      return airportCache;
    });
  }
  return airportCachePromise;
}

// One ranking for every From / To field (#157): src/lib/admin-search/airports.ts. Before the full list has loaded (or
// for one letter), the popular airports are ranked the same way.
const asListAirport = (airport: Airport): ListAirport => ({
  iata: airport.code, name: airport.name, city: airport.city, country: getCountryName(airport.country), countryCode: airport.country, type: "large",
});
const popularForRanking = popularAirports.map(asListAirport);

function rankedAirports(query: string, loaded: boolean): Airport[] {
  const index = loaded ? loadedAirports() : null;
  const found = index && query.length >= MIN_QUERY ? searchAirports(index, query, 80) : rankAirports(popularForRanking, query, 24);
  return found.map(airport => resolveAirport({ code: airport.iata, name: airport.name, city: airport.city, country: airport.countryCode }));
}

export function AirportCombobox({ id, value, onChange, placeholder = "Select airport", className, invalid, iconVariant = "departure", onAdvance, openSignal }: Props) {
  // Phones (below 768px) get the full-screen picker (issue #148); tablets and desktops keep the dropdown.
  const isPhone = useIsMobile();
  const [open, setOpen] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const pointerFocus = useRef(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();
  const fieldRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [allAirports, setAllAirports] = useState<Airport[] | null>(airportCache);
  const [isLoadingAirports, setIsLoadingAirports] = useState(false);
  const [loadError, setLoadError] = useState("");
  const matchedAirport = allAirports?.find(airport => airport.code === value);
  const selected = (matchedAirport ? resolveAirport(matchedAirport) : undefined) || popularAirportByCode.get(value);
  const FieldIcon = iconVariant === "departure" ? PlaneTakeoff : PlaneLanding;
  const label = selected ? `${selected.code} ${selected.city}` : value;

  const loadFullAirports = () => {
    if (allAirports || isLoadingAirports) return;
    setIsLoadingAirports(true);
    setLoadError("");
    loadAirportDataset()
      .then(setAllAirports)
      .catch(() => setLoadError("Airport list could not load. Try searching again."))
      .finally(() => setIsLoadingAirports(false));
  };

  const shownAirports = useMemo(() => {
    const trimmedQuery = query.trim();
    const matches = trimmedQuery ? rankedAirports(trimmedQuery, Boolean(allAirports)) : [];
    const popularMatches = trimmedQuery
      ? []
      : popularAirports;
    const seen = new Set<string>();

    return [...popularMatches, ...matches]
      .filter(airport => {
        if (seen.has(airport.code)) return false;
        seen.add(airport.code);
        return true;
      })
      .slice(0, trimmedQuery ? 80 : 24);
  }, [allAirports, query]);

  useEffect(() => { setActiveIndex(0); }, [query, open]);
  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>(`[data-active="true"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  const selectAirport = (airport: Airport) => {
    onChange(airport.code);
    rememberRecentAirport("public", airport);
    setOpen(false);
    setQuery("");
    // From → To → departure date, on phones (#148) and on desktop (#157): the next field opens, so typing the
    // destination never lands in From.
    onAdvance?.();
  };

  useOpenSignal(openSignal, () => {
    setQuery("");
    setOpen(true);
    if (!isPhone) inputRef.current?.focus();
  });

  // Phone picker: before typing, the airports chosen before, then the popular airports; typing lists the matches
  // (the same matching and airport directory as the dropdown).
  const recentAirports = useMemo<Airport[]>(
    () => (isPhone && open ? readRecentAirports("public").map(item => popularAirportByCode.get(item.code) ?? { code: item.code, city: item.city, name: item.name, country: item.country ?? "" }) : []),
    [isPhone, open],
  );
  const pickerSections = useMemo<AirportPickerSection[]>(() => {
    const toOption = (airport: Airport) => ({ code: airport.code, city: airport.city, detail: formatAirportSubtitle(airport.name, airport.country) });
    if (query.trim()) return [{ id: "matches", label: "Airports", options: shownAirports.map(toOption) }];
    const recentCodes = new Set(recentAirports.map(airport => airport.code));
    return [
      { id: "recent", label: "Recent searches", options: recentAirports.map(toOption) },
      { id: "popular", label: "Popular airports", options: popularAirports.filter(airport => !recentCodes.has(airport.code)).map(toOption) },
    ];
  }, [query, shownAirports, recentAirports]);
  const pickAirport = (code: string) => {
    const airport = [...recentAirports, ...popularAirports, ...shownAirports].find(item => item.code === code);
    if (airport) selectAirport(airport);
  };

  return (
    <>
    <Popover open={open && !isPhone} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={fieldRef} className={cn(
          "flex h-12 min-w-0 w-full items-center gap-1.5 rounded-xl border border-muted-foreground/80 bg-muted/30 px-2.5 text-sm sm:gap-2 sm:px-3",
          keyboardFocus && "ring-2 ring-ring ring-offset-2",
          invalid && "border-destructive", className,
        )}>
          <FieldIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            id={id}
            role="combobox"
            aria-label={placeholder}
            aria-autocomplete="list"
            aria-haspopup={isPhone ? "dialog" : "listbox"}
            aria-expanded={open}
            aria-controls={isPhone ? undefined : listId}
            aria-activedescendant={open && !isPhone && shownAirports[activeIndex] ? `${listId}-${shownAirports[activeIndex].code}` : undefined}
            aria-invalid={invalid || undefined}
            autoComplete="off"
            style={{ outline: "none" }}
            placeholder={placeholder}
            // Phones: the field only opens the full-screen picker, whose own search box takes the typing, so the
            // keyboard never opens under the field itself.
            readOnly={isPhone}
            value={open && !isPhone ? query : label}
            onPointerDown={() => { pointerFocus.current = true; setKeyboardFocus(false); }}
            onFocus={() => {
              setKeyboardFocus(!pointerFocus.current);
              pointerFocus.current = false;
              if (isPhone) return;
              setQuery("");
              setOpen(true);
            }}
            onBlur={() => { setKeyboardFocus(false); pointerFocus.current = false; }}
            onClick={() => setOpen(true)}
            onChange={event => {
              setQuery(event.target.value);
              setOpen(true);
              if (event.target.value.trim().length >= 2) loadFullAirports();
            }}
            onKeyDown={event => {
              if (isPhone) {
                if (event.key === "Enter" || event.key === " " || event.key === "ArrowDown") {
                  event.preventDefault();
                  setQuery("");
                  setOpen(true);
                }
                return;
              }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!open) { setOpen(true); return; }
                setActiveIndex(current => Math.max(0, Math.min(shownAirports.length - 1, current + (event.key === "ArrowDown" ? 1 : -1))));
              } else if (event.key === "Enter" && open) {
                event.preventDefault();
                if (shownAirports[activeIndex]) selectAirport(shownAirports[activeIndex]);
              } else if (event.key === "Escape" && open) {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
              } else if (event.key === "Tab") setOpen(false);
            }}
            className="h-full min-w-0 flex-1 truncate !border-0 !bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
          />
          <ChevronsUpDown aria-hidden="true" className="pointer-events-none h-4 w-4 shrink-0 opacity-50" />
        </div>
      </PopoverAnchor>
      <PopoverContent data-scroll-into-view=""
        onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()}
        onInteractOutside={event => { if (fieldRef.current?.contains(event.target as Node)) event.preventDefault(); }}
        style={{ overflowY: "hidden" }}
        className="flex flex-col w-[var(--radix-popover-trigger-width)] min-w-[min(20rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] p-0"
        align="start"
        sideOffset={8}
      >
        <div ref={listRef} id={listId} role="listbox" aria-label="Airports" className="min-h-0 max-h-80 flex-1 overflow-y-auto p-1">
          <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Airports</p>
          {!isLoadingAirports && !loadError && shownAirports.length === 0 && <p className="py-6 text-center text-sm">No airport found.</p>}
          {shownAirports.map((airport, index) => (
            <button
              key={airport.code}
              id={`${listId}-${airport.code}`}
              type="button"
              role="option"
              aria-selected={activeIndex === index}
              data-active={activeIndex === index}
              tabIndex={-1}
              onMouseDown={event => event.preventDefault()}
              onClick={() => selectAirport(airport)}
              onPointerMove={() => setActiveIndex(index)}
              className={cn("flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm", activeIndex === index && "bg-accent text-accent-foreground")}
            >
              <Check aria-hidden="true" className={cn("h-4 w-4 shrink-0", value === airport.code ? "opacity-100" : "opacity-0")} />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2"><span className="shrink-0 font-semibold">{airport.code}</span><span className="truncate">{airport.city}</span></span>
                <span className="block truncate text-xs text-muted-foreground">{formatAirportSubtitle(airport.name, airport.country)}</span>
              </span>
            </button>
          ))}
          {isLoadingAirports && <div role="status" className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />Loading full airport directory...</div>}
          {loadError && <p role="status" className="px-3 py-3 text-sm text-destructive">{loadError}</p>}
        </div>
      </PopoverContent>
    </Popover>
    {isPhone && (
      <AirportPickerSheet
        open={open}
        title={iconVariant === "arrival" ? "Where to?" : "Where from?"}
        query={query}
        onQueryChange={next => {
          setQuery(next);
          if (next.trim().length >= 2) loadFullAirports();
        }}
        sections={pickerSections}
        selectedCode={value}
        onSelect={pickAirport}
        onClose={() => { setOpen(false); setQuery(""); }}
        status={isLoadingAirports
          ? <div role="status" className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />Loading full airport directory...</div>
          : loadError ? <p role="status" className="px-3 py-3 text-sm text-destructive">{loadError}</p> : undefined}
      />
    )}
    </>
  );
}

export function getAirportDisplay(code: string) {
  const matched = airportCache?.find(item => item.code === code);
  const airport = (matched ? resolveAirport(matched) : undefined) || popularAirportByCode.get(code);
  return airport ? `${airport.code} ${airport.city}` : code;
}
