import * as React from "react";
import { cn } from "@/lib/utils";
import { isoToDayFirst } from "@/lib/date-iso";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/field";

// A date and a time (issue 596): the date is the shared date field (typed 31-12-2026, calendar from its icon only), the time
// is the browser's own time box. The value is what a datetime-local input gave the forms: "YYYY-MM-DDTHH:mm" when both are
// filled in and within the limits, else "".

export interface DateTimeFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Accessible name of the time box; the field's <label> names the date box. */
  timeLabel: string;
  /** Earliest and latest allowed ("YYYY-MM-DDTHH:mm", inclusive). */
  min?: string;
  max?: string;
  invalid?: boolean;
  describedBy?: string;
}

const shown = (value: string) => `${isoToDayFirst(value.slice(0, 10))} ${value.slice(11, 16)}`;

export function DateTimeField({ id, value, onChange, timeLabel, min, max, invalid, describedBy }: DateTimeFieldProps) {
  const [date, setDate] = React.useState(() => value.slice(0, 10));
  const [time, setTime] = React.useState(() => value.slice(11, 16));
  const [judged, setJudged] = React.useState(false);
  // What the person's changes last gave the form, and whether there were any (a saved value is never judged).
  const sent = React.useRef(value);
  const touched = React.useRef(false);
  const box = React.useRef<HTMLDivElement>(null);
  const timeRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    touched.current = false;
    setDate(value.slice(0, 10));
    setTime(value.slice(11, 16));
    setJudged(false);
  }, [value]);

  const problemOf = (day: string, clock: string): string => {
    if (!day && !clock) return "";
    if (!clock) return timeRef.current?.validity.badInput ? "Enter the full time." : "Enter the time too.";
    if (!day) return "Enter the date too.";
    const both = `${day}T${clock}`;
    if (min && both < min) return `Choose ${shown(min)} or later.`;
    if (max && both > max) return `Choose ${shown(max)} or earlier.`;
    return "";
  };
  // A wrong date in the date box has its own message there.
  const dateBoxWrong = () => Boolean(box.current?.querySelector("[data-date-field] input[data-date-error]"));
  const problem = touched.current ? problemOf(date, time) : "";
  const message = judged && !dateBoxWrong() ? problem : "";

  const change = (day: string, clock: string) => {
    touched.current = true;
    setDate(day);
    setTime(clock);
    const next = day && clock && !problemOf(day, clock) ? `${day}T${clock}` : "";
    if (next === sent.current) return;
    sent.current = next;
    onChange(next);
  };

  // A limit that moves (departure changed after the return was typed) can make the typed value right again.
  React.useEffect(() => {
    if (touched.current && date && time && !sent.current) change(date, time);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the limits move
  }, [min, max]);

  // As the date field does: a form holding a wrong value is not submitted, and the cursor goes to it.
  const check = React.useRef<() => string>(() => "");
  check.current = () => (touched.current && !dateBoxWrong() ? problemOf(date, time) : "");
  React.useEffect(() => {
    const input = timeRef.current;
    const form = input?.form;
    if (!form) return;
    const stop = (event: Event) => {
      if (!check.current()) return;
      event.preventDefault();
      event.stopPropagation();
      setJudged(true);
      input.focus();
      // A form in steps opens the step that holds the field.
      if (input.closest("[hidden]")) input.dispatchEvent(new CustomEvent("date-error-hidden", { bubbles: true }));
    };
    form.addEventListener("submit", stop);
    return () => form.removeEventListener("submit", stop);
  }, []);

  const messageId = `${id}-typed-time`;
  return (
    <div
      ref={box}
      className="min-w-0"
      // Judged when the person leaves both boxes, not while moving between them or into the calendar.
      onBlur={event => {
        const next = event.relatedTarget as HTMLElement | null;
        if (next && (event.currentTarget.contains(next) || next.closest("[data-radix-popper-content-wrapper]"))) return;
        setJudged(true);
      }}
    >
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <div className="min-w-[7.75rem] flex-1">
          <DatePickerField id={id} appearance="admin" value={date} min={min?.slice(0, 10)} max={max?.slice(0, 10)}
            invalid={invalid} describedBy={describedBy} onChange={day => change(day ?? "", time)} />
        </div>
        <Input ref={timeRef} type="time" aria-label={timeLabel} value={time} className="w-[5.75rem] flex-none px-1.5 [&::-webkit-calendar-picker-indicator]:hidden"
          data-date-error={problem ? "" : undefined}
          aria-invalid={invalid || message ? true : undefined}
          aria-describedby={cn(describedBy, message && messageId) || undefined}
          onChange={event => change(date, event.target.value)} />
      </div>
      {message && <p id={messageId} role="alert" className="mt-1 text-helper text-status-critical-text">{message}</p>}
    </div>
  );
}
