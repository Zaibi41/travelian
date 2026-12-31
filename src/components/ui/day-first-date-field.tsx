import { useState, type ReactNode } from "react";
import { useOpenSignal } from "@/hooks/use-open-signal";
import { parseISO } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateIconButton, DateTextInput } from "@/components/ui/date-text-input";
import { cn } from "@/lib/utils";
import { CalendarPopup, CalendarPopupContent, CalendarPopupTrigger } from "@/components/ui/calendar-popup";
import { GroupFareCalendar, type CalendarDay } from "@/components/GroupFareCalendar";

interface DayFirstDateFieldProps {
  id: string;
  /** ISO yyyy-MM-dd (what the form keeps and sends), or undefined. */
  value?: string;
  onChange: (iso?: string) => void;
  /** Earliest and latest allowed dates, ISO. */
  min?: string;
  max?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /** Calendar year range (date of birth needs older years). */
  fromYear?: number;
  toYear?: number;
  className?: string;
  /** Height override for the text field (the search form uses 40px / 44px on touch). */
  inputClassName?: string;
  /** "search": the public search-form look, with the calendar icon leading the field. */
  variant?: "default" | "search";
  placeholder?: string;
  /** Title of the search calendar popup, e.g. "Select departure date". */
  calendarTitle?: string;
  /** Search variant: the website's fare calendar in the popup (prices per date). anyDate: every future date can be
   *  picked (flights); otherwise only dates with fares (group). Without days the plain calendar shows. status: loading
   *  (the price slots shimmer) or error ("Prices unavailable"); either way every future date can be picked. */
  fares?: { days: CalendarDay[]; checking?: boolean; anyDate?: boolean; status?: "idle" | "loading" | "ready" | "error" };
  /** The popup opened or closed. */
  onOpenChange?: (open: boolean) => void;
  /** Opens the calendar each time this changes to a new non-zero number (phones: after the destination, issue 148). */
  openSignal?: number;
}

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** A date typed day first (31-12-2026; digits only, / and spaces work too) with an optional calendar that opens only from
 *  its icon (issue 596). The value stays ISO. */
export function DayFirstDateField({ id, value, onChange, min, max, disabled, invalid, describedBy, fromYear = 2024, toYear = 2035, className, inputClassName, variant = "default", placeholder, calendarTitle = "Select a date", fares, onOpenChange, openSignal }: DayFirstDateFieldProps) {
  const [open, setOpenState] = useState(false);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  };
  useOpenSignal(openSignal, () => setOpen(true));
  const search = variant === "search";
  const disabledDays = [...(min ? [{ before: parseISO(min) }] : []), ...(max ? [{ after: parseISO(max) }] : [])];
  const pick = (date?: Date) => {
    if (!date) return;
    onChange(iso(date));
    setOpen(false);
  };
  const fieldClass = cn(search ? "h-14 rounded-xl border-muted-foreground/80 bg-muted/30" : "h-control rounded-sm", inputClassName);
  const field = (trigger: ReactNode, anchored = false) => (
    <DateTextInput id={id} value={value} onChange={onChange} min={min} max={max} disabled={disabled} invalid={invalid} describedBy={describedBy}
      placeholder={placeholder} appearance={search ? "search" : "admin"} iconSide={search ? "left" : "right"} className={fieldClass} anchored={anchored}>
      {trigger}
    </DateTextInput>
  );

  if (search) {
    // The public site's calendar popup (shared src/components/ui/calendar-popup): centred, titled,
    // a close button, two large months (stacked on phones), scrolling inside on short screens.
    return (
      <div className={cn("flex min-w-0 flex-col gap-1", className)}>
        <CalendarPopup open={open} onOpenChange={setOpen}>
          {field(<CalendarPopupTrigger asChild><DateIconButton side="left" disabled={disabled} /></CalendarPopupTrigger>)}
          <CalendarPopupContent title={calendarTitle}>
            {fares && (fares.anyDate || fares.days.length > 0 || fares.status === "loading" || fares.status === "error") ? (
              // The website's fare calendar (src/components/GroupFareCalendar), sized as on the website's search.
              <div className="w-[min(46rem,calc(100vw-2.5rem))] overflow-y-auto p-3 sm:p-5">
                <GroupFareCalendar days={fares.days} anyDate={fares.anyDate} checking={fares.checking} selected={value}
                  status={fares.status === "loading" || fares.status === "error" ? fares.status : "ready"}
                  onPick={date => { if (!min || date >= min) { onChange(date); setOpen(false); } }} />
              </div>
            ) : (
            <Calendar
              size="large"
              mode="single"
              fromYear={fromYear}
              toYear={toYear}
              selected={value ? parseISO(value) : undefined}
              defaultMonth={value ? parseISO(value) : min ? parseISO(min) : undefined}
              disabled={disabledDays}
              onSelect={pick}
              initialFocus
              className="pointer-events-auto p-3 sm:p-5"
            />
            )}
          </CalendarPopupContent>
        </CalendarPopup>
      </div>
    );
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        {field(<PopoverTrigger asChild><DateIconButton disabled={disabled} /></PopoverTrigger>, true)}
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            numberOfMonths={1}
            fromYear={fromYear}
            toYear={toYear}
            selected={value ? parseISO(value) : undefined}
            defaultMonth={value ? parseISO(value) : min ? parseISO(min) : undefined}
            disabled={disabledDays}
            onSelect={pick}
            initialFocus
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
