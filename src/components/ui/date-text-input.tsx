import * as React from "react";
import { CalendarIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { dayFirstToIso, isoToDayFirst, maskDayFirst } from "@/lib/date-iso";
import { PopoverAnchor } from "@/components/ui/popover";

// The one date field for the public site, the admin and the agency screens (issue 596): the date is typed day first as
// 31-12-2026 (digits only, / and spaces are accepted and turned into dashes; never month first). The calendar is
// optional and opens only from its icon button, never from the text, so a phone shows the number keyboard on a tap.
// The value is ISO yyyy-MM-dd (what forms keep and send). The callers supply the calendar and its trigger as `children`
// (the icon button), so the same field serves the popover calendar, the search popups and the fare calendars.

export const DATE_PLACEHOLDER = "DD-MM-YYYY";

/** The calendar icon button of a date field. The calendar's trigger wrappers (PopoverTrigger, CalendarPopupTrigger) take it as `asChild`. */
export const DateIconButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { side?: "left" | "right" }>(
  ({ side = "right", className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label="Open calendar"
      aria-haspopup="dialog"
      {...props}
      className={cn(
        "flex h-full w-11 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed",
        side === "left" ? "rounded-l-[inherit]" : "rounded-r-[inherit]",
        className,
      )}
    >
      <CalendarIcon className="h-4 w-4" aria-hidden="true" />
    </button>
  ),
);
DateIconButton.displayName = "DateIconButton";

export interface DateTextInputProps {
  id?: string;
  /** ISO yyyy-MM-dd, or undefined / "" when empty. */
  value?: string | null;
  onChange: (iso: string | undefined) => void;
  /** Earliest and latest dates allowed (ISO, inclusive). */
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  appearance?: "public" | "admin" | "search";
  /** Which side the calendar icon sits on. */
  iconSide?: "left" | "right";
  className?: string;
  /** The calendar's icon button (a DateIconButton, usually inside the calendar's trigger). */
  children?: React.ReactNode;
  /** Inside a Popover: the field is the calendar's anchor. */
  anchored?: boolean;
  fieldRef?: React.Ref<HTMLDivElement>;
}

const formatShown = isoToDayFirst;

export function DateTextInput({
  id, value, onChange, min, max, placeholder = DATE_PLACEHOLDER, disabled, invalid, describedBy, ariaLabel, appearance = "public",
  iconSide = "right", className, children, anchored, fieldRef,
}: DateTextInputProps) {
  const [text, setText] = React.useState(() => isoToDayFirst(value));
  const [wrong, setWrong] = React.useState("");
  // The text follows the value when it changes from outside (the calendar, a saved draft, a reset).
  React.useEffect(() => {
    setText(current => (dayFirstToIso(current) === (value || undefined) ? current : isoToDayFirst(value)));
    if (value) setWrong("");
  }, [value]);

  const problem = (typed: string): string => {
    if (!typed) return "";
    const iso = dayFirstToIso(typed);
    if (!iso) {
      // 8 digits that are not a real day (31-02-2026) read differently from an unfinished date.
      return /^\d{2}-\d{2}-\d{4}$/.test(typed) ? "This date does not exist. Check the day and month." : "Enter the date as DD-MM-YYYY, for example 31-12-2026.";
    }
    if (min && iso < min) return `Choose ${formatShown(min)} or later.`;
    if (max && iso > max) return `Choose ${formatShown(max)} or earlier.`;
    return "";
  };
  const typed = (raw: string) => {
    const next = maskDayFirst(raw);
    setText(next);
    const iso = dayFirstToIso(next);
    const message = problem(next);
    // A complete date is judged at once; an unfinished one only when the person leaves the field.
    setWrong(next.length === 10 ? message : "");
    if (iso && !message) onChange(iso);
    else if (value) onChange(undefined);
  };
  const wrongId = id ? `${id}-typed` : undefined;
  const field = (
    <div
      ref={fieldRef}
      data-date-field=""
      className={cn(
        "flex w-full min-w-0 items-center border bg-background transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 hover:border-primary/50",
        appearance === "admin" ? "h-control rounded-md border-input text-body" : "h-11 rounded-xl border-input text-sm",
        appearance === "search" && "h-12 border-muted bg-muted/30",
        (invalid || Boolean(wrong)) && "border-destructive",
        disabled && "cursor-not-allowed opacity-50",
        iconSide === "left" && "flex-row-reverse",
        className,
      )}
    >
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || Boolean(wrong) || undefined}
        aria-describedby={[describedBy, wrong ? wrongId : null].filter(Boolean).join(" ") || undefined}
        value={text}
        onChange={event => typed(event.target.value)}
        onBlur={() => setWrong(problem(text))}
        className="h-full min-w-0 flex-1 rounded-[inherit] bg-transparent px-3 text-foreground outline-none placeholder:text-muted-foreground"
      />
      {children}
    </div>
  );
  return (
    <>
      {anchored ? <PopoverAnchor asChild>{field}</PopoverAnchor> : field}
      {wrong && (
        <p id={wrongId} role="alert" className={appearance === "admin" ? "mt-1 text-helper text-status-critical-text" : "mt-1 text-xs text-destructive"}>
          {wrong}
        </p>
      )}
    </>
  );
}

