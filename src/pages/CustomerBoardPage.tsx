import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Mail, MessageCircle, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BoardCardDialog } from "@/components/admin/agent-tools/BoardCardDialog";
import { TimeLimitList } from "@/components/admin/agent-tools/TimeLimitList";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { formatMoney } from "@/lib/admin-bookings/format";
import { formatDay } from "@/lib/admin-search/date-display";
import {
  BOARD_KEY, BOARD_STAGES, deleteBoardCard, fetchBoard, followUpState, updateBoardCard, whatsappDigits, type BoardCard, type BoardStage,
} from "@/lib/customer-board";
import { whatsappUrlFor } from "@/lib/site-config";

const ACTION = "h-11 w-11 shrink-0 p-0";

/** Customers > Customer board (travelian#474): enquiries by stage, each with its next follow-up date. */
export default function CustomerBoardPage() {
  const queryClient = useQueryClient();
  const board = useQuery({ queryKey: BOARD_KEY, queryFn: ({ signal }) => fetchBoard(signal), retry: 1 });
  const [editing, setEditing] = useState<BoardCard | "new" | null>(null);
  const [removing, setRemoving] = useState<BoardCard | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: BOARD_KEY });

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      await refresh();
      toast.success(done);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Nothing was saved. Try again.");
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  const cards = board.data?.cards ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-section-gap animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link to="/admin/customers" className="inline-flex min-h-11 items-center gap-1 text-label font-medium text-teal hover:underline">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Customers
          </Link>
          <h1 className="font-display text-page-title font-bold text-foreground">Customer board</h1>
        </div>
        <Button size="control" variant="primary" className="min-h-11" onClick={() => setEditing("new")}>Add enquiry</Button>
      </div>

      {board.error && <Notice tone="critical" title="The board couldn't be loaded">{board.error.message}</Notice>}
      {board.isPending && <LoadingCards count={5} label="Loading the board" className="md:grid-cols-3 xl:grid-cols-5" itemClassName="h-32" />}
      {board.data && cards.length === 0 && (
        <p className="text-body text-muted-foreground">No enquiries yet. Add one to follow it up on a date.</p>
      )}
      {board.data && <TimeLimitList cards={cards} onChanged={() => void refresh()} />}
      {board.data && cards.length > 0 && (
        <div className="grid min-w-0 items-start gap-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          {BOARD_STAGES.map(stage => {
            const inStage = cards.filter(card => card.stage === stage.value);
            return (
              <section key={stage.value} aria-label={stage.label} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-muted/40 p-3">
                <h2 className="text-body font-semibold text-foreground">{stage.label} <span className="text-muted-foreground">({inStage.length})</span></h2>
                {inStage.length === 0 && <p className="text-helper text-muted-foreground">Nothing here.</p>}
                {inStage.map(card => {
                  const state = followUpState(card, board.data.today);
                  const phone = card.phone ?? "";
                  const contact = [phone, card.email].filter(Boolean).join(" · ");
                  return (
                    <article key={card.id} aria-label={card.customer_name} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-3 shadow-card">
                      <h3 className="truncate text-body font-semibold text-foreground" title={card.customer_name}>{card.customer_name}</h3>
                      {card.follow_up_on && (
                        <p className="flex flex-wrap items-center gap-x-2 text-table text-foreground">
                          Follow up {formatDay(card.follow_up_on)}
                          {state && (
                            <span className={state === "overdue" ? "inline-flex items-center gap-1 font-semibold text-destructive" : "inline-flex items-center gap-1 font-semibold text-foreground"}>
                              <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" /> {state === "overdue" ? "Overdue" : "Due today"}
                            </span>
                          )}
                        </p>
                      )}
                      {card.quotation && (
                        <Link to="/admin/bookings/quotations" className="truncate text-table font-medium text-teal hover:underline"
                          title={`Quotation ${card.quotation.origin} → ${card.quotation.destination}`}>
                          {card.quotation.origin} → {card.quotation.destination} · {formatMoney(card.quotation.total)} · <span className="capitalize">{card.quotation.status}</span>
                        </Link>
                      )}
                      {card.note && <p className="line-clamp-3 break-words text-table text-muted-foreground" title={card.note}>{card.note}</p>}
                      {contact && <p className="truncate text-label text-muted-foreground" title={contact}>{contact}</p>}
                      <LabeledSelect id={`stage-${card.id}`} label="Stage" value={card.stage} options={BOARD_STAGES} disabled={busy} triggerClassName="h-11"
                        onChange={value => void run(() => updateBoardCard(card.id, { stage: value as BoardStage }), "Stage saved.")} />
                      <div className="flex flex-wrap justify-end gap-1">
                        {phone && (
                          <Button asChild size="control" variant="outline" className={ACTION}>
                            <a href={whatsappUrlFor(whatsappDigits(phone))} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${card.customer_name}`} title="WhatsApp">
                              <MessageCircle aria-hidden="true" className="h-4 w-4" />
                            </a>
                          </Button>
                        )}
                        {card.email && (
                          <Button asChild size="control" variant="outline" className={ACTION}>
                            <a href={`mailto:${card.email}`} aria-label={`Email ${card.customer_name}`} title="Email"><Mail aria-hidden="true" className="h-4 w-4" /></a>
                          </Button>
                        )}
                        <Button size="control" variant="outline" className={ACTION} aria-label={`Edit ${card.customer_name}`} title="Edit" onClick={() => setEditing(card)}>
                          <Pencil aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button size="control" variant="outline" className={ACTION} aria-label={`Delete ${card.customer_name}`} title="Delete" onClick={() => setRemoving(card)}>
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}

      {editing && (
        <BoardCardDialog card={editing === "new" ? undefined : editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast.success("Saved."); void refresh(); }} />
      )}
      <Dialog open={!!removing} onOpenChange={open => { if (!open && !busy) setRemoving(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this enquiry?</DialogTitle>
            <DialogDescription className="break-words">{removing?.customer_name}. The saved customer and the quotation are kept.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button size="control" variant="outline" onClick={() => setRemoving(null)} disabled={busy}>Cancel</Button>
            <Button size="control" variant="danger" disabled={busy}
              onClick={() => removing && void run(() => deleteBoardCard(removing.id), "Enquiry deleted.")}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
