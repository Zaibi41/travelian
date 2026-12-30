import { useEffect, useState } from "react";

import { ArrowLeftRight, CalendarIcon, Compass, Search } from "lucide-react";

import { TripTypeControl } from "@/components/TripTypeControl";
import { SectorPickerDialog } from "@/components/group-ticketing/SectorPickerDialog";

import { format, startOfDay } from "date-fns";

import { Button } from "@/components/ui/button";

import { CalendarPopup, CalendarPopupContent, CalendarPopupTrigger } from "@/components/ui/calendar-popup";

import { Calendar } from "@/components/ui/calendar";

import {

  Select,

  SelectContent,

  SelectItem,

  SelectTrigger,

  SelectValue,

} from "@/components/ui/select";

import { cn } from "@/lib/utils";

import { AirportCombobox } from "@/components/public/AirportCombobox";

import { formatDateOnly, parseDateOnly } from "@/lib/date-only";

import { GroupFareCalendar } from "@/components/GroupFareCalendar";
import { useCalendarFares, type FareState } from "@/hooks/use-flight-fares";
import { useOpenSignal } from "@/hooks/use-open-signal";
import { TravelersClassPicker, type TravelersValue } from "@/components/public/TravelersClassPicker";

import { publicGroupCalendar, searchPublicGroups } from "@/lib/public-booking";

import {

  extractAvailableSectors,

  GROUP_TRIP_TABS,
  sectorsByTab,
  type GroupTicket,
  type GroupTripTab,

  type AvailableSector,

} from "@/lib/group-ticketing";



// Search shortcuts only; these do not represent available inventory.
const SUGGESTED_SECTORS: AvailableSector[] = ["LHE-JED", "ISB-JED", "KHI-JED", "LHE-MED"].map(sector => {
  const [from, to] = sector.split("-");
  return { sector, from, to, label: `${from} → ${to}`, count: 0 };
});

export interface GroupTicketingSearchValues {

  from?: string;

  to?: string;

  dateFrom?: string;

  /** The sector picked from the list, as flown (e.g. "ISB-MCT-RUH"): the results show that route's fares only. */
  route?: string;

  /** The public search's tab (travelian#553): the results show its groups only. */
  type?: GroupTripTab;

  /** Travelers (issue 330): 1 adult by default; the same dropdown as the Flights tab. */
  adults?: number;
  children?: number;
  infants?: number;

}



function DatePickerField({

  date,

  onSelect,

  placeholder,

  fares,

  openSignal,

}: {

  date: Date | undefined;

  onSelect: (date: Date | undefined) => void;

  placeholder: string;

  /** B7: the sector's fare calendar from the gateway (real prices only, D33), loaded in the background once From and
   *  To are set (#55). Without a sector (or with no dates in it), the plain calendar. */

  fares?: FareState;

  /** Phones: opens the calendar when the destination is chosen (#148). */
  openSignal?: number;

}) {

  const [open, setOpen] = useState(false);
  useOpenSignal(openSignal, () => setOpen(true));

  const today = startOfDay(new Date());

  const selectDate = (nextDate: Date | undefined) => {

    onSelect(nextDate);

    if (nextDate) setOpen(false);

  };



  return (

    <CalendarPopup open={open} onOpenChange={setOpen}>

      <CalendarPopupTrigger asChild>

        <button

          type="button"

          className={cn(

            "flex h-12 w-full items-center gap-2 rounded-xl border border-muted bg-muted/30 px-3 text-left text-sm transition-colors hover:border-primary/30",

            !date && "text-muted-foreground",

          )}

        >

          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />

          {date ? format(date, "EEE, d MMM yyyy") : placeholder}

        </button>

      </CalendarPopupTrigger>

      <CalendarPopupContent title="Select departure date">

        {fares && (fares.days.length > 0 || fares.status === "loading" || fares.status === "error") ? (

          <div className="w-[min(46rem,calc(100vw-2.5rem))] overflow-y-auto p-3 sm:p-5">

            <GroupFareCalendar days={fares.days} selected={date ? formatDateOnly(date) : undefined}
              status={fares.status === "loading" || fares.status === "error" ? fares.status : "ready"}

              onPick={(picked) => selectDate(parseDateOnly(picked))} />

          </div>

        ) : (

        <Calendar size="large"

          mode="single"

          selected={date}

          onSelect={selectDate}

          disabled={(day) => startOfDay(day) < today}

          initialFocus

          className="pointer-events-auto p-3 sm:p-5"

        />

        )}

      </CalendarPopupContent>

    </CalendarPopup>

  );

}



export function GroupTicketingSearchBar({

  initialValues,

  onSearch,

  showLabels = false,

  availableSectors: initialSectors,

  premium = false,

}: {

  initialValues?: GroupTicketingSearchValues;

  onSearch: (values: GroupTicketingSearchValues) => void;

  showLabels?: boolean;

  availableSectors?: AvailableSector[];

  /** Public website search, laid out as the Flights search (travelian#553): tabs, Travelers and "All available sectors",
   *  then the fields. Off (the customer account's old search page): the earlier sector chips and list. */
  premium?: boolean;

}) {

  const [fromValue, setFromValue] = useState(initialValues?.from || "");

  const [toValue, setToValue] = useState(initialValues?.to || "");

  const [dateFrom, setDateFrom] = useState<Date | undefined>(parseDateOnly(initialValues?.dateFrom));
  // Phones (#148): choosing From opens To, choosing To opens the date.
  const [toSignal, setToSignal] = useState(0);
  const [dateSignal, setDateSignal] = useState(0);

  const [travelers, setTravelers] = useState<TravelersValue>({
    adults: initialValues?.adults ?? 1, children: initialValues?.children ?? 0, infants: initialValues?.infants ?? 0, cabin: "Economy",
  });
  const travelerCount = travelers.adults + travelers.children + travelers.infants;
  const partyValues = { adults: travelers.adults, children: travelers.children, infants: travelers.infants };

  const [sectors, setSectors] = useState<AvailableSector[]>(initialSectors || []);
  // The sector picked from the list (its route as flown); it applies while From and To are still its own.
  const [picked, setPicked] = useState<{ sector: string; from: string; to: string } | null>(() =>
    initialValues?.route && initialValues.from && initialValues.to ? { sector: initialValues.route, from: initialValues.from, to: initialValues.to } : null);



  useEffect(() => {

    setFromValue(initialValues?.from || "");

    setToValue(initialValues?.to || "");

    setDateFrom(parseDateOnly(initialValues?.dateFrom));

  }, [initialValues?.from, initialValues?.to, initialValues?.dateFrom]);

  const initialTab = (): GroupTripTab => {
    const route = initialValues?.route?.split("-") ?? [];
    return initialValues?.type ?? (route.length > 2 && route[0] === route[route.length - 1] ? "umrah" : "oneway");
  };
  const [tab, setTab] = useState<GroupTripTab>(initialTab);
  useEffect(() => setTab(initialTab()), [initialValues?.type, initialValues?.route]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tickets, setTickets] = useState<GroupTicket[]>([]);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");

  useEffect(() => {
    setTravelers((current) => ({ ...current, adults: initialValues?.adults ?? 1, children: initialValues?.children ?? 0, infants: initialValues?.infants ?? 0 }));
  }, [initialValues?.adults, initialValues?.children, initialValues?.infants]);



  useEffect(() => {

    if (initialSectors && initialSectors.length > 0) {

      setSectors(initialSectors);

      return;

    }

    const controller = new AbortController();

    searchPublicGroups({}, controller.signal)

      .then((items) => {

        setSectors(extractAvailableSectors(items));
        setTickets(items);
        setStatus("ready");

      })

      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });

    return () => controller.abort();

  }, [initialSectors]);



  // B7: the fare calendar for the chosen sector, shown in the date picker (real supplier prices only, D33).

  // #55: starts once From and To are both set (debounced; a change aborts the old request); kept only for this route.
  const fares = useCalendarFares(/^[A-Z]{3}$/.test(fromValue) && /^[A-Z]{3}$/.test(toValue) ? `${fromValue}-${toValue}-${travelerCount}` : null,
    (signal) => publicGroupCalendar(fromValue, toValue, travelerCount, signal));



  const pickedRoute = picked && picked.from === fromValue && picked.to === toValue ? picked.sector : undefined;

  const handleSearch = () => {

    onSearch({

      ...partyValues,

      ...(pickedRoute ? { route: pickedRoute } : {}),

      ...(premium ? { type: tab } : {}),

      from: /^[A-Z]{3}$/.test(fromValue) ? fromValue : undefined,

      to: /^[A-Z]{3}$/.test(toValue) ? toValue : undefined,

      dateFrom: dateFrom ? formatDateOnly(dateFrom) : undefined,

    });

  };



  const hasAvailableSectors = sectors.length > 0;
  const displayedSectors = hasAvailableSectors ? sectors : SUGGESTED_SECTORS;

  const handleSectorSelect = (secKey: string) => {

    if (!secKey || secKey === "all") {

      setFromValue("");

      setToValue("");

      setPicked(null);

      if (!hasAvailableSectors) return;

      onSearch({

        ...partyValues,

        from: undefined,

        to: undefined,

        dateFrom: dateFrom ? formatDateOnly(dateFrom) : undefined,

      });

      return;

    }

    const found = displayedSectors.find((s) => s.sector === secKey);

    if (found) {

      setFromValue(found.from);

      setToValue(found.to);

      // Only a live sector narrows the results to its route; a suggested route is just From and To.
      setPicked(hasAvailableSectors ? { sector: found.sector, from: found.from, to: found.to } : null);

      if (!hasAvailableSectors) return;

      onSearch({

        ...partyValues,

        from: found.from,

        to: found.to,

        route: found.sector,

        dateFrom: dateFrom ? formatDateOnly(dateFrom) : undefined,

      });

    }

  };



  const currentSectorKey = pickedRoute || (fromValue && toValue ? `${fromValue}-${toValue}` : "");



  const label = (text: string) => showLabels ? (

    <label className="mb-1 block text-xs font-medium text-muted-foreground">{text}</label>

  ) : null;



  if (premium) {
    const pickSector = (sector: AvailableSector, sectorTab: GroupTripTab) => {
      setTab(sectorTab);
      setFromValue(sector.from);
      setToValue(sector.to);
      setPicked({ sector: sector.sector, from: sector.from, to: sector.to });
      onSearch({ ...partyValues, type: sectorTab, from: sector.from, to: sector.to, route: sector.sector,
        dateFrom: dateFrom ? formatDateOnly(dateFrom) : undefined });
    };
    const swap = () => { setFromValue(toValue); setToValue(fromValue); };
    const fieldLabel = "mb-1 block text-xs font-medium text-muted-foreground";

    // The same two rows and classes as the Flights search (SearchTabs, one-way), so both boxes are one size.
    return (
      <>
        <div className="flex items-center gap-3 flex-wrap">
          <TripTypeControl<GroupTripTab> options={GROUP_TRIP_TABS} value={tab} onChange={setTab} buttonClassName="h-11 text-xs" />
          <div className="flex items-center gap-3">
            <TravelersClassPicker value={travelers} onChange={setTravelers} variant="segmented" mode="travelers" className="w-auto" />
            <SectorPickerDialog sectors={sectorsByTab(tickets)} status={status} selected={pickedRoute} onPick={pickSector}>
              <button type="button" className="flex h-9 sm:h-[30px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-medium rounded-md border border-border/70 bg-card text-foreground shadow-sm transition-all hover:border-primary/25 hover:text-primary">
                <Compass className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />All available sectors
              </button>
            </SectorPickerDialog>
          </div>
          <button type="button" onClick={swap} aria-label="Swap origin and destination"
            className="ml-auto hidden h-9 w-9 items-center justify-center rounded-lg border border-primary/25 bg-card text-primary transition-colors hover:bg-primary hover:text-primary-foreground sm:inline-flex md:hidden">
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div>
          <div className="unified-search-flight-grid grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_1fr_auto] gap-3 items-end">
            <div className="relative">
              <span className={fieldLabel}>From</span>
              <AirportCombobox value={fromValue} onChange={setFromValue} placeholder="Origin" onAdvance={() => setToSignal(n => n + 1)} />
            </div>
            <div className="unified-search-swap hidden md:flex items-center justify-center pb-0.5">
              <button type="button" onClick={swap} aria-label="Swap origin and destination"
                className="h-11 w-11 rounded-full border-2 border-primary/30 flex items-center justify-center text-primary hover:bg-primary hover:text-primary-foreground transition-colors">
                <ArrowLeftRight className="h-4 w-4" />
              </button>
            </div>
            <div className="relative">
              <span className={fieldLabel}>To</span>
              <AirportCombobox value={toValue} onChange={setToValue} placeholder="Destination" iconVariant="arrival" openSignal={toSignal} onAdvance={() => setDateSignal(n => n + 1)} />
            </div>
            <div className="min-w-0">
              <span className={cn(fieldLabel, "truncate")}>Departure Date<span className="font-normal"> · optional</span></span>
              <DatePickerField date={dateFrom} onSelect={setDateFrom} placeholder="All departure dates" fares={fares} openSignal={dateSignal} />
            </div>
            <Button type="button" onClick={handleSearch}
              className="unified-search-submit h-12 px-6 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold rounded-xl whitespace-nowrap">
              <Search className="h-4 w-4 mr-2" /> Search
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (

    <div className="w-full space-y-3">

      {/* Available Sector Dropdown & Popular Sector Badges */}

      {displayedSectors.length > 0 && (

        <div className="grid grid-cols-1 items-center gap-x-2 gap-y-1.5 sm:flex sm:flex-wrap">

          <div className="contents">

            <span className={cn("order-1 flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground",
              "font-medium")}>

              <Compass className="h-3.5 w-3.5" /> {hasAvailableSectors ? "Available Sectors:" : "Suggested routes:"}

            </span>

            <div className={cn("order-2 col-span-full flex min-w-0 overflow-x-auto pb-0.5 pr-1 scrollbar-hide sm:order-2 sm:flex-1 sm:flex-wrap sm:pb-0 sm:pr-0",
              "gap-1.5")}>

              {/* Desktop: the first 4 sectors, the rest in the list beside them. Phones (#161): every sector here, scrolling
                  sideways, and no list, so the same sector isn't offered twice. */}
              {displayedSectors.map((sec, index) => {

                const isSelected = sec.sector === currentSectorKey;

                return (

                  <button

                    key={sec.sector}

                    type="button"

                    aria-pressed={isSelected}

                    onClick={() => handleSectorSelect(sec.sector)}

                    className={cn(

                      index >= 4 && "sm:hidden",
                      "min-h-11 shrink-0 whitespace-nowrap rounded-md border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7 sm:px-2",

                      isSelected

                        ? "border-primary bg-primary text-primary-foreground"

                        : "border-border bg-muted/30 text-muted-foreground hover:border-primary/30 hover:bg-muted hover:text-primary",

                    )}

                  >

                    {/* The route only: how many fares a sector has is not shown. */}
                    {sec.label}

                  </button>

                );

              })}

            </div>

          </div>



          <div className="order-3 hidden w-full sm:ml-auto sm:block sm:w-auto">

            <Select value={displayedSectors.some(sector => sector.sector === currentSectorKey) ? currentSectorKey : "select-sector-placeholder"} onValueChange={handleSectorSelect}>

              <SelectTrigger aria-label={`Select available sector${currentSectorKey ? `, ${currentSectorKey}` : ""}`} className={"h-11 w-full min-w-[11rem] justify-between gap-2 rounded-md border-border bg-transparent px-2 text-xs sm:h-8 sm:w-auto hover:bg-muted"}>

                <SelectValue placeholder="Select available sector" />

              </SelectTrigger>

              <SelectContent className="z-[1120] max-h-60">

                <SelectItem value="select-sector-placeholder" disabled className="text-xs">Select available sector</SelectItem>

                <SelectItem value="all" className="text-xs font-semibold">

                  {hasAvailableSectors ? "All Available Sectors" : "All routes"}

                </SelectItem>

                {displayedSectors.map((sec) => (

                  <SelectItem key={sec.sector} value={sec.sector} className="text-xs">

                    {sec.label}

                  </SelectItem>

                ))}

              </SelectContent>

            </Select>

          </div>

        </div>

      )}



      {/* Travelers: the Flights tab's dropdown (Adults, Children, Infants), on its own line above the fields (issue 330). */}
      <div className="flex">
        <TravelersClassPicker value={travelers} onChange={setTravelers} variant="segmented" mode="travelers" className="w-auto" />
      </div>

      {/* Main Search Inputs */}

      <div className="group-search-fields grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_auto_1fr_1fr_auto]">

        <div>

          {label("From")}

          <AirportCombobox value={fromValue} onChange={setFromValue} placeholder="Origin" onAdvance={() => setToSignal(n => n + 1)} />

        </div>

        <div className="hidden items-center justify-center pb-1 md:flex">

          <button

            type="button"

            onClick={() => {

              const previousFrom = fromValue;

              setFromValue(toValue);

              setToValue(previousFrom);

            }}

            aria-label="Swap origin and destination"

            className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-primary/30 text-primary transition-colors hover:bg-primary hover:text-primary-foreground"

          >

            <ArrowLeftRight className="h-4 w-4" />

          </button>

        </div>

        <div>

          {label("To")}

          <AirportCombobox value={toValue} onChange={setToValue} placeholder="Destination" iconVariant="arrival" openSignal={toSignal} onAdvance={() => setDateSignal(n => n + 1)} />

        </div>

        <div>

          {label("Departure Date (Optional)")}

          <DatePickerField date={dateFrom} onSelect={setDateFrom} placeholder="All departure dates" fares={fares} openSignal={dateSignal} />

        </div>

        <Button

          type="button"

          onClick={handleSearch}

          className="unified-search-submit h-12 whitespace-nowrap rounded-xl px-6 font-semibold gradient-primary text-primary-foreground"

        >

          <Search className="mr-2 h-4 w-4" /> Search

        </Button>

      </div>

      
    </div>

  );

}

