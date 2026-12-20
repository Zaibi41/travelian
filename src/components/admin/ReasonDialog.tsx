import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { FieldShell, Textarea } from "@/components/ui/field";

/** Asks for a reason (saved in the audit log) before an action; a failure stays in the dialog. */
export function ReasonDialog({ title, description, confirm, danger = false, maxLength = 1000, onConfirm, onClose, children }: {
  title: string; description: string; confirm: string; danger?: boolean; maxLength?: number; onConfirm: (reason: string) => Promise<unknown>; onClose: () => void;
  /** Anything else to choose before confirming, shown above the reason. */
  children?: React.ReactNode;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const run = async () => {
    if (!reason.trim()) return setError("Write a reason. It is saved in the audit log.");
    setPending(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was changed. Try again.");
      setPending(false);
    }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle className="break-words">{title}</DialogTitle><DialogDescription className="break-words">{description}</DialogDescription></DialogHeader>
        {children}
        <FieldShell id="action-reason" label="Reason" hint="Saved in the audit log." error={error ?? undefined}>
          <Textarea id="action-reason" value={reason} maxLength={maxLength} onChange={event => setReason(event.target.value)}
            aria-invalid={error ? true : undefined} aria-describedby={error ? "action-reason-error" : "action-reason-hint"} />
        </FieldShell>
        <DialogFooter className="gap-2">
          <Button size="control" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button size="control" variant={danger ? "destructive" : "primary"} onClick={() => void run()} disabled={pending}>{pending ? "Saving…" : confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
