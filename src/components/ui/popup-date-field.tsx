import { useState, type ReactNode } from "react";
import { parseISO, startOfDay } from "date-fns";
import { CalendarPopup, CalendarPopupContent, CalendarPopupTrigger } from "@/components/ui/calendar-popup";
import { DateIconButton, DateTextInput } from "@/components/ui/date-text-input";
import { dateToIso } from "@/lib/date-iso";

// A date field of the public search bars and the Modify Search form (issue 596): the date is typed as 31-12-2026 and the
// website's calendar popup (fare prices included, passed as children) opens only from the calendar icon.

export interface PopupDateFieldProps {
  id?: string;
  /** The date as shown, or undefined while empty. */
  date: Date | undefined;
  /** The date was typed (picks from the calendar go through the calendar's own handler). */
  onTyped: (date: Date | undefined) => void;
  /** Earliest date that can be typed (the calendar itself is limited by its own children). Default: today. */
  min?: Date;
  max?: Date;
  /** Controlled open state (phones open the next calendar by signal). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  /** Shown while the field is empty, e.g. "Return date". */
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  /** Look of the field: the search bar's muted field (default) or the Modify Search form's plain one. */
  appearance?: "search" | "public";
  className?: string;
  /** The calendar shown in the popup. */
  children: ReactNode;
}

export function PopupDateField({ id, date, onTyped, min, max, open: controlledOpen, onOpenChange, title, placeholder, invalid, describedBy, ariaLabel, appearance = "search", className, children }: PopupDateFieldProps) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const setOpen = (next: boolean) => { setOwnOpen(next); onOpenChange?.(next); };
  const floor = dateToIso(startOfDay(min && startOfDay(min) > startOfDay(new Date()) ? min : new Date()));
  return (
    <CalendarPopup open={open} onOpenChange={setOpen}>
      <DateTextInput
        id={id} value={date ? dateToIso(date) : undefined} min={floor} max={max ? dateToIso(max) : undefined}
        onChange={iso => onTyped(iso ? parseISO(iso) : undefined)} placeholder={placeholder} invalid={invalid} describedBy={describedBy}
        ariaLabel={ariaLabel} appearance={appearance} className={className} iconSide="left"
      >
        <CalendarPopupTrigger asChild><DateIconButton side="left" /></CalendarPopupTrigger>
      </DateTextInput>
      <CalendarPopupContent title={title}>{children}</CalendarPopupContent>
    </CalendarPopup>
  );
}

