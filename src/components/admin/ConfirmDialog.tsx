import { useState } from "react";
import { Button } from "@/components/admin/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/admin/ui/dialog";

/** Asks before doing something; a failure is shown in the dialog, which stays open. */
export function ConfirmDialog({ title, description, confirm, onConfirm, onClose }: {
  title: string; description: string; confirm: string; onConfirm: () => Promise<unknown>; onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Nothing was changed. Try again.");
      setPending(false);
    }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className="break-words">{description}</DialogDescription></DialogHeader>
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button variant="primary" onClick={() => void run()} disabled={pending}>{pending ? "Saving…" : confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
