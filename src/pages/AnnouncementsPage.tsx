import { useState } from "react";
import { Megaphone } from "lucide-react";
import { toast } from "sonner";
import { MoreActions } from "@/components/admin/MoreActions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { EmptyState, LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input, Textarea } from "@/components/ui/field";
import { DateTimeField } from "@/components/ui/date-time-field";
import { hasTypedDateError } from "@/components/ui/date-text-input";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Tag } from "@/components/ui/status-badge";
import { formatDateAndTime } from "@/lib/format-date";
import {
  ANNOUNCEMENT_MAX_LENGTH, isoToLocalInput, localInputToIso, useAllAnnouncements, useAnnouncementActions, type ManagedAnnouncement,
} from "@/lib/admin-announcements";

// Website & CMS > Announcements (#92, Super Admin): post, end and delete the short messages every staff member sees in
// the admin top bar. Stored in the gateway; the gateway checks the role and the text.

const STATUS_LABEL: Record<ManagedAnnouncement["status"], string> = { active: "In top bar", scheduled: "Scheduled", ended: "Ended" };
const STATUS_TONE: Record<ManagedAnnouncement["status"], "teal" | "navy" | "neutral"> = { active: "teal", scheduled: "navy", ended: "neutral" };

type Audience = ManagedAnnouncement["audience"];
const AUDIENCE_LABEL: Record<Audience, string> = { staff: "Staff", agencies: "Agencies", both: "Both" };

const when = (value?: string | null) => (value ? formatDateAndTime(value) : null);

export default function AnnouncementsPage() {
  const list = useAllAnnouncements();
  const { create, update, end, remove } = useAnnouncementActions();
  const [message, setMessage] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [audience, setAudience] = useState<Audience>("staff");
  const [editing, setEditing] = useState<ManagedAnnouncement | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ManagedAnnouncement | null>(null);
  const trimmed = message.trim();

  const post = () => {
    if (!trimmed || hasTypedDateError()) return;
    setFormError(null);
    const body = { message: trimmed, starts_at: localInputToIso(startsAt), ends_at: localInputToIso(endsAt), audience };
    const onError = (problem: Error) => setFormError(problem.message);
    if (editing) update.mutate({ id: editing.id, body }, { onSuccess: () => { clear(); toast.success("Announcement changed."); }, onError });
    else create.mutate(body, { onSuccess: () => { clear(); toast.success("Announcement posted. It shows in the top bar within a minute."); }, onError });
  };

  const clear = () => {
    setEditing(null); setMessage(""); setStartsAt(""); setEndsAt(""); setAudience("staff"); setFormError(null);
  };

  const startEdit = (item: ManagedAnnouncement) => {
    setEditing(item); setMessage(item.message); setStartsAt(isoToLocalInput(item.starts_at)); setEndsAt(isoToLocalInput(item.ends_at));
    setAudience(item.audience); setFormError(null);
    document.getElementById("announcement-message")?.focus();
  };

  const endNow = (item: ManagedAnnouncement) => end.mutate(item.id, {
    onSuccess: () => { if (editing?.id === item.id) clear(); toast.success("Announcement ended. It's no longer in the top bar."); },
    onError: problem => toast.error(problem.message),
  });

  const deleteNow = (item: ManagedAnnouncement) => remove.mutate(item.id, {
    onSuccess: () => {
      setConfirmDelete(null);
      toast.success("Announcement deleted.");
    },
    onError: problem => toast.error(problem.message),
  });

  const items = list.data?.items ?? [];
  return (
    <div className="mx-auto flex max-w-3xl min-w-0 flex-col gap-section-gap">
      <div>
        <h1 className="flex items-center gap-2 font-display text-page-title font-bold text-foreground"><Megaphone aria-hidden="true" className="h-6 w-6 shrink-0 text-primary" /> Announcements</h1>
        <p className="mt-1 text-body text-muted-foreground">Short messages in the top bar of staff, agencies or both, on any device.</p>
      </div>

      <Panel as="section" aria-labelledby="announcement-new" className="flex flex-col gap-3">
        <PanelHeader id="announcement-new" title={editing ? "Edit announcement" : "New announcement"} />
        <FieldShell id="announcement-message" label="Announcement text" error={formError ?? undefined}
          hint={`${message.length}/${ANNOUNCEMENT_MAX_LENGTH} characters. Plain text only.`}>
          <Textarea id="announcement-message" value={message} maxLength={ANNOUNCEMENT_MAX_LENGTH} rows={3}
            aria-describedby={formError ? "announcement-message-error" : "announcement-message-hint"} aria-invalid={formError ? true : undefined}
            onChange={event => { setMessage(event.target.value); setFormError(null); }} placeholder="Airblue tickets are Rs 200 less today" />
        </FieldShell>
        <div className="grid gap-3 sm:grid-cols-3">
          <LabeledSelect id="announcement-audience" label="Audience" value={audience} onChange={value => setAudience(value as Audience)}
            options={(Object.keys(AUDIENCE_LABEL) as Audience[]).map(value => ({ value, label: AUDIENCE_LABEL[value] }))} />
          <FieldShell id="announcement-start" label="Start (optional)" hint="Leave empty to show it now.">
            <DateTimeField id="announcement-start" timeLabel="Start time" value={startsAt} describedBy="announcement-start-hint"
              onChange={value => { setStartsAt(value); setFormError(null); }} />
          </FieldShell>
          <FieldShell id="announcement-end" label="End (optional)" hint="Leave empty to show it until you end it.">
            <DateTimeField id="announcement-end" timeLabel="End time" value={endsAt} describedBy="announcement-end-hint"
              onChange={value => { setEndsAt(value); setFormError(null); }} />
          </FieldShell>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {editing && <Button size="control" variant="outline" onClick={clear} disabled={update.isPending} className="w-full sm:w-auto">Cancel</Button>}
          <Button size="control" variant="primary" onClick={post} disabled={!trimmed || create.isPending || update.isPending} className="w-full sm:w-auto">
            {create.isPending ? "Posting…" : update.isPending ? "Saving…" : editing ? "Save changes" : "Post announcement"}
          </Button>
        </div>
      </Panel>

      <section aria-labelledby="announcements-list" className="flex flex-col gap-3">
        <h2 id="announcements-list" className="text-section font-semibold text-foreground">Posted announcements</h2>
        {list.isLoading && <LoadingCards count={2} label="Loading announcements" />}
        {list.error && <Notice tone="critical" title="Announcements couldn't be loaded">{list.error.message}</Notice>}
        {list.isSuccess && items.length === 0 && (
          <EmptyState title="No announcements yet">Post one above. It shows in the top bar.</EmptyState>
        )}
        {items.map(item => (
          <Panel key={item.id} as="article" className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="break-words text-body font-medium text-foreground">{item.message}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-helper text-muted-foreground">
                <Tag tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</Tag>
                <Tag>{AUDIENCE_LABEL[item.audience]}</Tag>
                <span>Posted {when(item.created_at)}</span>
                {item.starts_at && <span>Starts {when(item.starts_at)}</span>}
                {item.status === "ended" && (item.ended_at || item.ends_at)
                  ? <span>Ended {when(item.ended_at ?? item.ends_at)}</span>
                  : item.ends_at && <span>Ends {when(item.ends_at)}</span>}
              </div>
            </div>
            <div className="flex shrink-0 justify-end gap-2">
              {item.status !== "ended" && (
                <Button size="control" variant="outline" onClick={() => startEdit(item)} aria-label={`Edit announcement: ${item.message}`} className="flex-1 sm:flex-none">Edit</Button>
              )}
              <MoreActions size="control" name={`announcement: ${item.message}`} actions={[
                item.status !== "ended" && { label: "End now", disabled: end.isPending && end.variables === item.id, onSelect: () => endNow(item) },
                { label: "Delete", destructive: true, onSelect: () => setConfirmDelete(item) },
              ]} />
            </div>
          </Panel>
        ))}
      </section>

      <Dialog open={!!confirmDelete} onOpenChange={open => { if (!open && !remove.isPending) setConfirmDelete(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this announcement?</DialogTitle>
            <DialogDescription className="break-words">{confirmDelete?.message}</DialogDescription>
          </DialogHeader>
          <p className="text-body text-muted-foreground">It is removed from the top bar and from this list.</p>
          <DialogFooter className="gap-2">
            <Button size="control" variant="outline" onClick={() => setConfirmDelete(null)} disabled={remove.isPending}>Cancel</Button>
            <Button size="control" variant="danger" onClick={() => confirmDelete && deleteNow(confirmDelete)} disabled={remove.isPending}>
              {remove.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
