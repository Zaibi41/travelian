import { useEffect, useState } from "react";

import { Compass } from "lucide-react";

import { Dialog, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { PanelDialogContent } from "@/components/ui/panel-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { loadAirports, loadedAirports } from "@/lib/admin-search/airports";
import type { AvailableSector, GroupTripTab, SectorGroups } from "@/lib/group-ticketing";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { key: "umrah", title: "Umrah groups" },
  { key: "oneway", title: "Other groups" },
] as const;

/** City names for the route's codes; the code itself until the airport list has loaded (or for an unlisted one). */
function useCityName(open: boolean) {
  const [index, setIndex] = useState(loadedAirports);
  useEffect(() => {
    if (open && !index) void loadAirports().then(setIndex).catch(() => undefined);
  }, [open, index]);
  return (code: string) => index?.byCode.get(code)?.city || code;
}

/** "All available sectors" (travelian#553): every live sector, Umrah (return) groups first. The trigger is the caller's
 *  button, so it takes the look of the search form it sits in. */
export function SectorPickerDialog({ children, sectors, status, selected, onPick }: {
  children: React.ReactNode;
  sectors: SectorGroups;
  status: "loading" | "error" | "ready";
  /** The chosen sector, as flown ("LHE-JED-LHE"). */
  selected?: string;
  onPick: (sector: AvailableSector, tab: GroupTripTab) => void;
}) {
  const [open, setOpen] = useState(false);
  const city = useCityName(open);
  const empty = sectors.umrah.length === 0 && sectors.oneway.length === 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <PanelDialogContent className="max-w-3xl overflow-hidden p-4 sm:p-6 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-full max-sm:rounded-none">
        <DialogHeader className="shrink-0 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2"><Compass className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />All available sectors</DialogTitle>
          <DialogDescription className="text-sm">Choose a sector to see its group fares.</DialogDescription>
        </DialogHeader>
        <div data-sector-list className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 py-1">
          {status === "loading" && empty ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading sectors">
              {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-14 rounded-lg" />)}
            </div>
          ) : status === "error" && empty ? (
            <p role="alert" className="text-sm text-destructive">Sectors couldn't be loaded. Close this and try again in a few minutes.</p>
          ) : empty ? (
            <p className="text-sm text-muted-foreground">No group sectors are available right now.</p>
          ) : (
            <div className="space-y-4">
              {SECTIONS.filter(section => sectors[section.key].length > 0).map(section => (
                <section key={section.key} aria-label={section.title}>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">{section.title}</h3>
                  <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {sectors[section.key].map(sector => {
                      const codes = sector.sector.split("-");
                      return (
                        <li key={sector.sector} className="min-w-0">
                          <button type="button" aria-pressed={sector.sector === selected}
                            onClick={() => { setOpen(false); onPick(sector, section.key); }}
                            className={cn("flex h-full min-h-14 w-full flex-col justify-center rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              sector.sector === selected ? "border-2 border-primary bg-primary/5" : "border-border bg-card hover:border-primary/40 active:bg-primary/5")}>
                            <span className="break-words text-sm font-semibold text-foreground">{codes.map(city).join(" → ")}</span>
                            <span className="text-xs text-muted-foreground">{codes.join(" → ")}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </PanelDialogContent>
    </Dialog>
  );
}
