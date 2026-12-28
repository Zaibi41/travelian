import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** #450: phone and tablet checkout. The flight in a few lines, with "Details" to open the full itinerary. */
export function CollapsedFlight({ logo, airline, route, date, stops, total, children }: {
  logo: ReactNode; airline: string; route: string; date: string; stops: string; total: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  return (
    <div className="space-y-3">
      <section aria-label="Flight summary" className="rounded-2xl border bg-card p-3 shadow-card">
        <div className="flex min-w-0 items-center gap-3">
          {logo}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-foreground" title={route}>{route}</p>
            <p className="truncate text-xs text-muted-foreground" title={airline}>{airline}</p>
            <p className="text-xs text-muted-foreground">{date} · {stops}</p>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 border-t pt-2">
          <p className="min-w-0 truncate text-sm text-muted-foreground">Total <span className="font-black tabular-nums text-primary">{total}</span></p>
          <button type="button" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(value => !value)}
            className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-primary transition-colors duration-150 hover:bg-primary/5 active:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
            Details <ChevronDown className={cn("h-4 w-4 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
          </button>
        </div>
      </section>
      <div id={detailsId} hidden={!open}>{children}</div>
    </div>
  );
}
