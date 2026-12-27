import { useId, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { FieldShell, Input } from "@/components/ui/field";
import { LabeledSelect } from "@/components/ui/labeled-select";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PanelDialogContent as DialogContent } from "@/components/ui/panel-dialog";
import { Switch } from "@/components/ui/switch";
import { StatusBadge, Tag } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { ENVIRONMENT_LABEL, HEALTH, STATUS_LABEL, useSupplierActions, type Supplier } from "@/lib/integrations";
import { cn } from "@/lib/utils";

/** The Travelian Test provider has no Testing or Live status: its switches are on the Test flight card (issue 432). */
const TEST_PROVIDER = "travelian_test";

export function HealthBadge({ health }: { health: Supplier["health"] }) {
  const { label, severity } = HEALTH[health];
  return severity ? <StatusBadge severity={severity}>{label}</StatusBadge> : <Tag>{label}</Tag>;
}

/** Compact rows, one per supplier or payment gateway; each opens to its details. */
export function SupplierRows({ suppliers, ordered }: { suppliers: Supplier[]; ordered: boolean }) {
  const { change, reorder } = useSupplierActions();
  const [turningOff, setTurningOff] = useState<Supplier | null>(null);
  const [switching, setSwitching] = useState<Supplier | null>(null);
  const isPayment = suppliers[0]?.product === "payments";

  const move = (index: number, by: -1 | 1) => {
    const expected = suppliers.map(s => s.code);
    const codes = [...expected];
    [codes[index], codes[index + by]] = [codes[index + by], codes[index]];
    reorder.mutate({ product: suppliers[0].product, codes, expected }, { onError: error => toast.error(error.message) });
  };
  const turnOn = (supplier: Supplier) => change.mutate({ code: supplier.code, body: { enabled: true } }, {
    onSuccess: () => toast.success(`${supplier.name} is on.`), onError: error => toast.error(error.message),
  });

  return (
    <>
      <ul className="divide-y divide-border rounded-lg border border-border bg-card">
        {suppliers.map((supplier, index) => (
          <SupplierItem key={supplier.code} supplier={supplier} busy={change.isPending || reorder.isPending}
            onSwitch={on => on ? turnOn(supplier) : setTurningOff(supplier)}
            onSwitchStatus={isPayment || supplier.code === TEST_PROVIDER ? undefined : () => setSwitching(supplier)}
            order={ordered && suppliers.length > 1 ? { first: index === 0, last: index === suppliers.length - 1, move: by => move(index, by) } : undefined} />
        ))}
      </ul>
      {turningOff && (
        <ConfirmDialog title={`Turn off ${turningOff.name}?`} confirm="Turn off"
          description={isPayment
            ? "Customers can't choose it at checkout. Payments already started are still recorded, and refunds still work."
            : "It is left out of every new search. Bookings already made with it keep working."}
          onConfirm={async () => { await change.mutateAsync({ code: turningOff.code, body: { enabled: false } }); toast.success(`${turningOff.name} is off.`); }}
          onClose={() => setTurningOff(null)} />
      )}
      {switching && (() => {
        const status = switching.status === "live" ? "testing" : "live";
        return (
          <ConfirmDialog title={`Switch ${switching.name} to ${STATUS_LABEL[status]}?`} confirm={`Switch to ${STATUS_LABEL[status]}`}
            description={status === "live"
              ? "Agencies and the website can see its results."
              : "Only Super Admin and Admin can see its results, labelled Testing. Agencies and the website no longer see them."}
            onConfirm={async () => { await change.mutateAsync({ code: switching.code, body: { status } }); toast.success(`${switching.name} is ${STATUS_LABEL[status]}.`); }}
            onClose={() => setSwitching(null)} />
        );
      })()}
    </>
  );
}

function SupplierItem({ supplier, busy, onSwitch, onSwitchStatus, order }: {
  supplier: Supplier; busy: boolean; onSwitch: (on: boolean) => void;
  /** Testing / Live; not passed for payment gateways. */
  onSwitchStatus?: () => void;
  order?: { first: boolean; last: boolean; move: (by: -1 | 1) => void };
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<"environment" | "label" | null>(null);
  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3 p-3 sm:gap-y-2">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}
          className="flex min-h-11 min-w-0 flex-1 basis-48 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} />
          <span className="truncate text-body font-semibold text-foreground" title={supplier.name}>{supplier.name}</span>
        </button>
        <Tag tone={supplier.environment === "live" ? "teal" : "neutral"}>{ENVIRONMENT_LABEL[supplier.environment]}</Tag>
        <HealthBadge health={supplier.health} />
        {order && (
          <span className="flex items-center gap-1">
            <span className="w-8 text-right text-body tabular-nums text-muted-foreground"><span className="sr-only">Priority </span>#{supplier.priority}</span>
            <Button variant="ghost" size="control-icon" className="h-11 w-11" disabled={busy || order.first} onClick={() => order.move(-1)} aria-label={`Move ${supplier.name} up`}><ArrowUp aria-hidden="true" /></Button>
            <Button variant="ghost" size="control-icon" className="h-11 w-11" disabled={busy || order.last} onClick={() => order.move(1)} aria-label={`Move ${supplier.name} down`}><ArrowDown aria-hidden="true" /></Button>
          </span>
        )}
        {/* The switches wrap together on narrow screens. */}
        <span className="ml-auto flex items-center gap-x-3">
          {onSwitchStatus && (
            <label className="flex min-h-11 items-center gap-2 text-body text-foreground">
              <Switch checked={supplier.status === "live"} disabled={busy} onCheckedChange={onSwitchStatus} aria-label={`${supplier.name} Testing or Live`} />
              <span aria-hidden="true" className="w-[4.5rem]">
                {supplier.status === "testing" ? <StatusBadge severity="action">{STATUS_LABEL.testing}</StatusBadge> : STATUS_LABEL.live}
              </span>
            </label>
          )}
          <label className="flex min-h-11 items-center gap-2 text-body text-foreground">
            <Switch checked={supplier.enabled} disabled={busy} onCheckedChange={onSwitch} aria-label={`${supplier.name} on or off`} />
            <span aria-hidden="true" className="w-7">{supplier.enabled ? "On" : "Off"}</span>
          </label>
        </span>
      </div>
      {open && (
        <div id={id} className="space-y-3 border-t border-border bg-muted/30 p-4">
          <dl className="grid gap-3 text-body sm:grid-cols-3">
            <Detail label="Secret ID"><span className="break-all font-mono text-helper">{supplier.secret}</span></Detail>
            <Detail label="Environment">
              <span className="flex flex-wrap items-center gap-2">{ENVIRONMENT_LABEL[supplier.environment]}
                <Button variant="outline" size="control-sm" onClick={() => setEditing("environment")} aria-label={`Edit environment of ${supplier.name}`}>Edit</Button></span>
            </Detail>
            <Detail label="Last check">{supplier.checked_at ? formatDateTime(supplier.checked_at) : "No answer recorded yet"}</Detail>
            {supplier.health === "failing" && <Detail label="Failing since">{formatDateTime(supplier.failing_since)}{supplier.error ? ` (${supplier.error.replace(/_/g, " ")})` : ""}</Detail>}
            {supplier.health === "failing" && <Detail label="Last answered">{supplier.last_ok_at ? formatDateTime(supplier.last_ok_at) : "Never"}</Detail>}
          </dl>
          {supplier.product === "groups" && (
            <dl className="grid gap-3 border-t border-border pt-3 text-body sm:grid-cols-3">
              <Detail label="Public label">{supplier.public_label ?? "Not set"}</Detail>
              <Detail label="Category">{supplier.category ?? "Not set"}</Detail>
              <div className="sm:self-end"><Button variant="outline" size="control-sm" onClick={() => setEditing("label")} aria-label={`Edit group ticketing of ${supplier.name}`}>Edit</Button></div>
            </dl>
          )}
        </div>
      )}
      {editing === "environment" && <EnvironmentDialog supplier={supplier} onClose={() => setEditing(null)} />}
      {editing === "label" && <LabelDialog supplier={supplier} onClose={() => setEditing(null)} />}
    </li>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-helper text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-foreground">{children}</dd></div>;
}

function EnvironmentDialog({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const id = useId();
  const { change } = useSupplierActions();
  const [value, setValue] = useState<string>(supplier.environment);
  const save = () => change.mutate({ code: supplier.code, body: { environment: value as Supplier["environment"] } }, {
    onSuccess: () => { toast.success(`${supplier.name}: environment saved.`); onClose(); },
  });
  return (
    <EditDialog title={`Environment of ${supplier.name}`} error={change.error?.message} pending={change.isPending} onClose={onClose} onSave={save}
      description="This records which environment the credentials on the server are for. It doesn't change the credentials.">
      <LabeledSelect id={`${id}-env`} label="Environment" value={value} onChange={setValue}
        options={[{ value: "live", label: "Live" }, { value: "test", label: "Test" }]} />
    </EditDialog>
  );
}

function LabelDialog({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const id = useId();
  const { change } = useSupplierActions();
  const [label, setLabel] = useState(supplier.public_label ?? "");
  const [category, setCategory] = useState(supplier.category ?? "");
  const save = () => change.mutate({ code: supplier.code, body: { public_label: label, category } }, {
    onSuccess: () => { toast.success(`${supplier.name}: group ticketing saved.`); onClose(); },
  });
  return (
    <EditDialog title={`Group ticketing: ${supplier.name}`} error={change.error?.message} pending={change.isPending} onClose={onClose} onSave={save}
      description="Never put the supplier's name in the public label.">
      <FieldShell id={`${id}-label`} label="Public label">
        <Input id={`${id}-label`} value={label} maxLength={60} placeholder="Umrah Groups" onChange={event => setLabel(event.target.value)} />
      </FieldShell>
      <FieldShell id={`${id}-category`} label="Category">
        <Input id={`${id}-category`} value={category} maxLength={60} placeholder="Umrah" onChange={event => setCategory(event.target.value)} />
      </FieldShell>
    </EditDialog>
  );
}

function EditDialog({ title, description, error, pending, onSave, onClose, children }: {
  title: string; description: string; error?: string; pending: boolean; onSave: () => void; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); onSave(); }}>
          {children}
          {error && <p role="alert" className="text-body text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button size="control" type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
            <Button size="control" type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
