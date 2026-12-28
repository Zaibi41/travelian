import { useState } from "react";
import { AlertTriangle, Pencil } from "lucide-react";
import { toast } from "sonner";
import { TimeLimitDialog } from "@/components/admin/agent-tools/TimeLimitDialog";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/feedback";
import { formatTimeLimit, openTimeLimits, pakistanParts, type BoardCard } from "@/lib/customer-board";

const SHORT = 5;

/** The open ticketing time limits, nearest first. Hidden when there are none. */
export function TimeLimitList({ cards, onChanged }: { cards: BoardCard[]; onChanged: () => void }) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<(BoardCard & { ticket_by: string }) | null>(null);
  const limits = openTimeLimits(cards);
  if (!limits.length) return null;
  return (
    <Panel as="section" aria-labelledby="time-limits" className="flex min-w-0 flex-col gap-2">
      <PanelHeader id="time-limits" title="Ticketing time limits" />
      <p className="text-helper text-muted-foreground">Pakistan time.</p>
      <ul className="flex flex-col divide-y divide-border">
        {(all ? limits : limits.slice(0, SHORT)).map(card => (
          <li key={card.id} className="flex min-w-0 items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-body font-semibold text-foreground" title={card.customer_name}>{card.customer_name}</p>
              <p className="flex flex-wrap items-center gap-x-2 text-table text-foreground">
                {formatTimeLimit(card.ticket_by)}
                {card.pnr && <span className="text-muted-foreground">PNR {card.pnr}</span>}
                {Date.parse(card.ticket_by) <= Date.now() && (
                  <span className="inline-flex items-center gap-1 font-semibold text-destructive">
                    <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" /> Passed
                  </span>
                )}
              </p>
            </div>
            <Button type="button" size="control" variant="outline" className="h-11 w-11 shrink-0 p-0" title="Edit reminder"
              aria-label={`Edit reminder for ${card.customer_name}`} onClick={() => setEditing(card)}>
              <Pencil aria-hidden="true" className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ul>
      {limits.length > SHORT && (
        <Button type="button" size="control" variant="outline" className="self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all (${limits.length})`}
        </Button>
      )}
      {editing && (
        <TimeLimitDialog cardId={editing.id} onClose={() => setEditing(null)}
          initial={{ name: editing.customer_name, pnr: editing.pnr ?? "", hours: editing.ticket_remind_hours, ...pakistanParts(editing.ticket_by) }}
          onSaved={removed => { setEditing(null); toast.success(removed ? "Reminder removed." : "Saved."); onChanged(); }} />
      )}
    </Panel>
  );
}
