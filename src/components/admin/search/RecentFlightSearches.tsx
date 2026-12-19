import { describeFlightSearch } from "@/lib/admin-search/recent-flight-searches";
import type { FlightSearch } from "@/lib/admin-search/flights";

/** "Your recent searches" under the flight search form: one tile per earlier search; choosing a tile runs it again. */
export function RecentFlightSearches({ searches, onPick }: { searches: FlightSearch[]; onPick: (search: FlightSearch) => void }) {
  if (!searches.length) return null;
  return (
    <section aria-labelledby="recent-flight-searches" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-card py-3.5 shadow-card">
      <h2 id="recent-flight-searches" className="font-display text-section font-bold text-foreground">Your recent searches</h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {searches.map((search, index) => {
          const view = describeFlightSearch(search);
          return (
            <li key={`${view.route}-${view.dates}-${index}`} className="min-w-0">
              <button
                type="button"
                onClick={() => onPick(search)}
                aria-label={`Search again: ${view.route}, ${view.dates}, ${view.details.join(", ")}`}
                className="flex min-h-11 w-full min-w-0 flex-col gap-0.5 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition-colors duration-150 hover:border-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted/70"
              >
                <span className="truncate text-body font-bold text-foreground">{view.route}</span>
                <span className="truncate text-label text-muted-foreground">{view.dates}</span>
                <span className="truncate text-label text-muted-foreground">{view.details.join(" • ")}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
