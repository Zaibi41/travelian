import { Fragment } from "react";
import { Link } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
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
export function MoreActions({ name, actions, size = "control-sm" }: {
  /** What the row is, for screen readers: "More actions for <name>". */
  name: string;
  actions: (MoreAction | false | null | undefined)[];
  size?: "control" | "control-sm";
}) {
  const shown = actions.filter((action): action is MoreAction => !!action);
  if (shown.length === 0) return null;
  const ordered = [...shown.filter(a => !a.destructive), ...shown.filter(a => a.destructive)];
  return (
    // Not modal: a dialog opened from the menu then takes focus and clicks normally.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" size={size} variant="outline" className="w-11 shrink-0 px-0" aria-label={`More actions for ${name}`} title="More actions">
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48" data-scroll-into-view>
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
