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

/** For a Save or Search button that isn't a form's submit: true when a typed date is wrong, after putting the cursor on it,
 *  so nothing is sent. Looks in the open dialog, else on the page. Forms' own submit is stopped by the field itself. */
export function hasTypedDateError() {
  // A calendar is a "dialog" too and can stay in the page after it closes; only real dialogs count (popovers carry data-side).
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]:not([data-side])');
  const input = (dialogs[dialogs.length - 1] ?? document).querySelector<HTMLInputElement>("input[data-date-error]");
  input?.focus();
  return Boolean(input);
}

export function DateTextInput({
  id, value, onChange, min, max, placeholder = DATE_PLACEHOLDER, disabled, invalid, describedBy, ariaLabel, appearance = "public",
  iconSide = "right", className, children, anchored, fieldRef,
}: DateTextInputProps) {
  const [text, setText] = React.useState(() => isoToDayFirst(value));
  const [wrong, setWrong] = React.useState("");
  // What typing last sent to the form, and whether the text on screen was typed (a saved date is never judged).
  const sent = React.useRef(value || undefined);
  const typedByHand = React.useRef(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const show = (iso?: string) => {
    sent.current = iso;
    typedByHand.current = false;
    setText(isoToDayFirst(iso));
    setWrong("");
  };
  // The text follows the value when it changes from outside (the calendar, a saved draft, a reset), never while the
  // change is the one typing made: the wrong date stays on screen with its message.
  React.useEffect(() => {
    if ((value || undefined) !== sent.current) show(value || undefined);
  }, [value]);

  const problem = (typed: string): string => {
    if (!typed) return "";
    const iso = dayFirstToIso(typed);
    if (!iso) {
      // 8 digits that are not a real day (31-02-2026) read differently from an unfinished date.
      return /^\d{2}-\d{2}-\d{4}$/.test(typed) ? "This date does not exist. Check the day and month." : "Enter the date as DD-MM-YYYY, for example 31-12-2026.";
    }
    if (min && iso < min) return `Choose ${isoToDayFirst(min)} or later.`;
    if (max && iso > max) return `Choose ${isoToDayFirst(max)} or earlier.`;
    return "";
  };
  const send = (iso: string | undefined) => {
    sent.current = iso;
    onChange(iso);
  };
  const typed = (raw: string, atEnd: boolean) => {
    // Correcting a digit in the middle is left as typed, so the cursor doesn't jump; it is tidied on leaving the field.
    const next = atEnd ? maskDayFirst(raw) : raw;
    typedByHand.current = true;
    setText(next);
    const iso = dayFirstToIso(next);
    const message = problem(next);
    // A complete date is judged at once; an unfinished one only when the person leaves the field.
    setWrong(next.length === 10 ? message : "");
    if (iso && !message) send(iso);
    else if (value) send(undefined);
  };
  const left = () => {
    if (!typedByHand.current) return;
    // A field the form won't empty (the date of a sale) shows that date again rather than looking blank.
    if (!text && value) return show(value);
    const tidy = maskDayFirst(text).replace(/-$/, "");
    if (tidy !== text) typed(tidy, true);
    setWrong(problem(tidy));
  };
  const typedProblem = typedByHand.current ? problem(text) : "";
  // A limit that moves (departure changed after the return was typed) can make the typed date right again.
  React.useEffect(() => {
    if (!typedByHand.current) return;
    const iso = dayFirstToIso(text);
    if (wrong) setWrong(problem(text));
    if (iso && !problem(text) && !value) send(iso);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the limits move
  }, [min, max]);
  // A form holding a wrong date is not submitted: the cursor goes to the field, with its message.
  const check = React.useRef<() => string>(() => "");
  check.current = () => (typedByHand.current && inputRef.current ? problem(inputRef.current.value) : "");
  React.useEffect(() => {
    const input = inputRef.current;
    const form = input?.form;
    if (!form) return;
    const stop = (event: Event) => {
      const message = check.current();
      if (!message) return;
      event.preventDefault();
      event.stopPropagation();
      setWrong(message);
      input.focus();
      // A form in steps opens the step that holds the field.
      if (input.closest("[hidden]")) input.dispatchEvent(new CustomEvent("date-error-hidden", { bubbles: true }));
    };
    form.addEventListener("submit", stop);
    return () => form.removeEventListener("submit", stop);
  }, []);
  const wrongId = id ? `${id}-typed` : undefined;
  const field = (
    <div
      ref={fieldRef}
      data-date-field=""
      // Opening the calendar shows the date the form still holds, not a wrong one typed over it.
      onClickCapture={event => { if (value && value !== dayFirstToIso(text) && (event.target as HTMLElement).closest("button")) show(value); }}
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
        ref={inputRef}
        data-date-error={typedProblem ? "" : undefined}
        id={id}
        type="text"
        inputMode="numeric"
        // About the natural width of the date box this replaced; in a wider space the field still fills it.
        size={8}
        autoComplete="off"
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || Boolean(wrong) || undefined}
        aria-describedby={[describedBy, wrong ? wrongId : null].filter(Boolean).join(" ") || undefined}
        value={text}
        onChange={event => typed(event.target.value, event.target.selectionStart === event.target.value.length)}
        onBlur={left}
        className={cn(
          "h-full w-full min-w-0 flex-1 text-ellipsis rounded-[inherit] bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
          // Little padding beside the icon: a typed date must read whole in the narrowest search and filter fields.
          iconSide === "left" ? "pl-0 pr-0.5" : cn("pr-0", appearance === "admin" ? "pl-2" : "pl-3"),
        )}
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

