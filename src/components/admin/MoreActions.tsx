import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export interface MoreAction {
  label: string;
  onSelect?: () => void;
  /** A page to open instead of an action. */
  to?: string;
  disabled?: boolean;
  /** Shown in red, below a divider. */
  destructive?: boolean;
}

/** A row's less common actions behind "⋯", so the row keeps its main button. Nothing is shown when there are none. */
export function MoreActions({ name, actions, size = "control-sm", sheetOnPhone = false }: MoreActionsProps) {
  const shown = actions.filter((action): action is MoreAction => !!action);
  if (shown.length === 0) return null;
  const ordered = [...shown.filter(a => !a.destructive), ...shown.filter(a => a.destructive)];
  const menu = <ActionsMenu name={name} ordered={ordered} size={size} />;
  // Only a list that asks for it looks at the screen width; every other row renders the menu alone.
  return sheetOnPhone ? <PhoneSheet name={name} ordered={ordered} size={size} menu={menu} /> : menu;
}

interface MoreActionsProps {
  /** What the row is, for screen readers: "More actions for <name>". */
  name: string;
  actions: (MoreAction | false | null | undefined)[];
  size?: "control" | "control-sm";
  /** On a phone, show every action in a bottom sheet instead of the small menu that scrolls inside itself. */
  sheetOnPhone?: boolean;
}

type RowProps = { name: string; ordered: MoreAction[]; size: "control" | "control-sm" };

/** The bottom sheet on a phone; the same menu as everywhere else on wider screens. */
function PhoneSheet({ name, ordered, size, menu }: RowProps & { menu: JSX.Element }) {
  const phone = useIsMobile();
  const [open, setOpen] = useState(false);
  if (!phone) return menu;
  return (
    <>
      <Button type="button" size={size} variant="outline" className="w-11 shrink-0 px-0" aria-label={`More actions for ${name}`} title="More actions" aria-haspopup="dialog"
        onClick={() => setOpen(true)}>
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-xl px-3 pb-4">
          <SheetTitle className="text-body font-semibold">More actions</SheetTitle>
          <SheetDescription className="truncate">{name}</SheetDescription>
          <ul className="mt-2 flex flex-col">
            {ordered.map((action, index) => {
              const divider = action.destructive && index > 0 && !ordered[index - 1].destructive;
              const style = cn("flex min-h-11 w-full items-center rounded-md px-3 text-left text-body hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                action.destructive && "text-destructive");
              return (
                <li key={action.label} className={cn(divider && "mt-1 border-t border-border pt-1")}>
                  {action.to
                    ? <Link to={action.to} className={style} onClick={() => setOpen(false)}>{action.label}</Link>
                    : <button type="button" className={style} disabled={action.disabled} onClick={() => { setOpen(false); action.onSelect?.(); }}>{action.label}</button>}
                </li>
              );
            })}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}

function ActionsMenu({ name, ordered, size }: RowProps) {
  return (
    // Not modal: a dialog opened from the menu then takes focus and clicks normally.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" size={size} variant="outline" className="w-11 shrink-0 px-0" aria-label={`More actions for ${name}`} title="More actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {ordered.map((action, index) => {
          const divider = action.destructive && index > 0 && !ordered[index - 1].destructive;
          const style = `min-h-11 ${action.destructive ? "text-destructive focus:text-destructive" : ""}`;
          return (
            <Fragment key={action.label}>
              {divider && <DropdownMenuSeparator />}
              {action.to
                ? <DropdownMenuItem asChild className={style} disabled={action.disabled}><Link to={action.to}>{action.label}</Link></DropdownMenuItem>
                : <DropdownMenuItem className={style} disabled={action.disabled} onSelect={action.onSelect}>{action.label}</DropdownMenuItem>}
            </Fragment>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
