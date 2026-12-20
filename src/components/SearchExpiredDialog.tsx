import { useRef } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent } from "@/components/ui/panel-dialog";

/** issue 394: the one thing to do with expired results. Above every other window, and it closes only with its
 *  two buttons (no X, Escape or outside click), so nobody is left on a page whose fares can't be booked. */
export function SearchExpiredDialog({ open, onSearchAgain, onHome }: { open: boolean; onSearchAgain: () => void; onHome: () => void }) {
  const searchAgain = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open}>
      <PanelDialogContent
        role="alertdialog"
        showCloseButton={false}
        overlayClassName="z-[1290] motion-reduce:animate-none"
        className="z-[1300] max-w-md items-center text-center motion-reduce:animate-none motion-reduce:transition-none"
        onEscapeKeyDown={event => event.preventDefault()}
        onInteractOutside={event => event.preventDefault()}
        onOpenAutoFocus={event => { event.preventDefault(); searchAgain.current?.focus(); }}
      >
        <p className="inline-flex items-center gap-1.5 rounded-full bg-status-action-soft px-3 py-1 text-xs font-medium text-status-action-text">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Prices may have changed
        </p>
        <DialogTitle className="font-display text-xl font-bold leading-snug text-foreground">Your search has expired</DialogTitle>
        <DialogDescription className="text-body text-muted-foreground">
          Fares and rooms change often. Search again to see current prices for the same trip.
        </DialogDescription>
        <div className="flex w-full flex-col items-center gap-1 pt-1">
          <Button ref={searchAgain} type="button" className="h-11 w-full font-semibold" onClick={onSearchAgain}>Search again</Button>
          <Button type="button" variant="ghost" className="h-11 px-6 font-medium text-primary" onClick={onHome}>Back to home</Button>
        </div>
      </PanelDialogContent>
    </Dialog>
  );
}
