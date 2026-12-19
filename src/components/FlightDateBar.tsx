import { useEffect, useRef } from "react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";

const dayKey = (date: Date) => format(date, "yyyy-MM-dd");

interface FlightDateBarProps {
  days: { date: Date }[];
  /** The searched date; no date is highlighted when null (e.g. "any date" group searches). */
  selected: Date | null;
  /** The text under a date: its lowest fare, or the page's own fallback. */
  label: (date: Date) => string;
  onPick: (date: Date) => void;
  /** Admin: dates before this day cannot be picked. */
  today?: Date;
  /** Admin: shown instead of the label as a skeleton while fares are being fetched (only for dates with no label yet). */
  loading?: boolean;
  /** A date with no label yet while loading shows a skeleton instead of this text. */
  hasLabel?: (date: Date) => boolean;
}

/** The row of nearby dates with the lowest fare for each (one button per date). The page puts it inside its own
 *  container (website: results header, admin: a card above the results). */
export function FlightDateBar({ days, selected, label, onPick, today, loading = false, hasLabel }: FlightDateBarProps) {
  const todayKey = today ? dayKey(today) : null;
  // A narrow screen scrolls the row sideways: bring the searched date into view.
  const row = useRef<HTMLDivElement>(null);
  const selectedKey = selected ? dayKey(selected) : "";
  useEffect(() => {
    const button = row.current?.querySelector<HTMLElement>("[data-selected='true']");
    if (!button || !row.current) return;
    const box = row.current;
    box.scrollLeft = Math.max(0, button.offsetLeft - (box.clientWidth - button.offsetWidth) / 2);
  }, [selectedKey]);
  return (
    <div ref={row} className="relative flex items-center [justify-content:safe_center] gap-1.5 py-3 overflow-x-auto scrollbar-hide" aria-busy={loading || undefined}>
      {days.map((day, i) => {
        const isSelected = Boolean(selected) && dayKey(day.date) === dayKey(selected!);
        const past = todayKey !== null && dayKey(day.date) < todayKey;
        const waiting = loading && hasLabel ? !hasLabel(day.date) : false;
        return (
          <button
            key={i}
            type="button"
            disabled={past}
            data-selected={isSelected}
            aria-pressed={todayKey !== null ? isSelected : undefined}
            onClick={() => onPick(day.date)}
            className={cn(
              "flex flex-col items-center px-4 py-2 rounded-xl text-xs font-medium transition-all min-w-[100px] shrink-0",
              isSelected ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted/50",
              past && "pointer-events-none opacity-50",
              todayKey !== null && "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
            )}
          >
            <span>{format(day.date, "EEE, MMM d")}</span>
            {waiting ? (
              <>
                <span className="mt-1 h-3 w-14 animate-pulse rounded bg-current opacity-20 motion-reduce:animate-none" aria-hidden="true" />
                <span className="sr-only">Loading fare</span>
              </>
            ) : (
              <span className={cn("text-xs mt-0.5", isSelected ? "text-primary-foreground" : "text-muted-foreground")}>{label(day.date)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
