import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LoadingCards, Notice, Panel, PanelHeader } from "@/components/ui/feedback";
import { FieldShell, Input } from "@/components/ui/field";
import { useRole } from "@/contexts/RoleContext";
import { useRoleAccess, useSaveRoleAccess, type AccessLevel, type RoleAccess } from "@/lib/admin-users";
import { cn } from "@/lib/utils";

// Users > Roles. Roles on the left (Super Admin locked to full access), the 11 admin menu modules on the right, each
// No access, View or Edit. The gateway stores the levels, enforces them on its admin endpoints and writes every
// change to the audit log; only a Super Admin can change them.

const LEVELS: { value: AccessLevel; label: string }[] = [
  { value: "none", label: "No access" },
  { value: "view", label: "View" },
  { value: "edit", label: "Edit" },
];

export default function RBACPage() {
  const { currentRole } = useRole();
  const query = useRoleAccess();
  const [params, setParams] = useSearchParams();
  const roles = query.data ?? [];
  const selectedId = roles.find(r => r.role === params.get("role"))?.role ?? roles.find(r => !r.locked)?.role ?? roles[0]?.role;
  const selected = roles.find(r => r.role === selectedId);

  const choose = (role: string) => {
    const next = new URLSearchParams(params);
    next.set("role", role);
    setParams(next, { replace: true });
  };

  if (query.isLoading) return <LoadingCards count={3} label="Loading roles" />;
  if (query.error) {
    return (
      <Notice tone="critical" title="Roles couldn't be loaded" role="alert">
        {query.error.message} <button type="button" className="font-semibold underline" onClick={() => void query.refetch()}>Try again</button>
      </Notice>
    );
  }
  return (
    <div className="grid min-w-0 gap-section-gap lg:grid-cols-[minmax(14rem,18rem)_1fr]">
      <Panel as="section" aria-labelledby="roles-list" className="flex flex-col gap-2 self-start">
        <h2 id="roles-list" className="text-section font-semibold text-foreground">Roles</h2>
        <ul className="flex flex-col gap-1">
          {roles.map(role => (
            <li key={role.role}>
              <button type="button" onClick={() => choose(role.role)} aria-current={role.role === selectedId ? "true" : undefined}
                className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-body transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  role.role === selectedId ? "bg-accent font-semibold text-brand-navy" : "text-foreground hover:bg-muted")}>
                <span className="truncate">{role.label}</span>
                {role.locked && <span className="flex shrink-0 items-center gap-1 text-helper text-muted-foreground"><Lock className="h-3.5 w-3.5" aria-hidden="true" />Full access</span>}
              </button>
            </li>
          ))}
        </ul>
      </Panel>
      {selected && <ModuleAccess key={selected.role} role={selected} canEdit={currentRole === "super_admin" && !selected.locked} />}
    </div>
  );
}

function ModuleAccess({ role, canEdit }: { role: RoleAccess; canEdit: boolean }) {
  const saved = useMemo(() => Object.fromEntries(role.modules.map(m => [m.module, m.level])) as Record<string, AccessLevel>, [role]);
  const [levels, setLevels] = useState(saved);
  const [reason, setReason] = useState("");
  const save = useSaveRoleAccess();
  useEffect(() => setLevels(saved), [saved]);
  const changed = role.modules.some(m => levels[m.module] !== saved[m.module]);

  const submit = async () => {
    try {
      await save.mutateAsync({ role: role.role, modules: levels, reason: reason.trim() });
      setReason("");
      toast.success(`${role.label} permissions saved. The change is in the audit log.`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Permissions weren't saved. Try again.");
    }
  };

  return (
    <Panel as="section" aria-labelledby="module-access-title" className="flex min-w-0 flex-col gap-3">
      <PanelHeader id="module-access-title" title={`Module Access - ${role.label}`} />
      <p className="text-body text-muted-foreground">
        {role.locked ? "Super Admin has full access to every module. It can't be changed."
          : canEdit ? "View lets this role open a module; Edit also lets it make changes there."
            : "Only a Super Admin can change role permissions."}
      </p>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {role.modules.map(module => (
          <li key={module.module} className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <span id={`module-${module.module}`} className="min-w-0 truncate text-body font-medium text-foreground">{module.label}</span>
            <div role="radiogroup" aria-labelledby={`module-${module.module}`} className="grid w-full shrink-0 grid-cols-3 overflow-hidden rounded-md border border-border sm:w-[19.5rem]">
              {LEVELS.map(level => {
                const checked = levels[module.module] === level.value;
                return (
                  <button key={level.value} type="button" role="radio" aria-checked={checked} disabled={!canEdit}
                    onClick={() => setLevels(current => ({ ...current, [module.module]: level.value }))}
                    className={cn("min-h-11 min-w-0 border-l border-border px-3 text-body transition-colors duration-150 first:border-l-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed",
                      checked ? "bg-brand-navy font-semibold text-white" : "bg-card text-foreground hover:bg-muted disabled:hover:bg-card",
                      !canEdit && !checked && "text-muted-foreground")}>
                    {level.label}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <FieldShell id="role-access-reason" label="Reason (optional)" className="sm:max-w-md sm:flex-1">
            <Input id="role-access-reason" value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} />
          </FieldShell>
          <div className="flex gap-2">
            <Button size="control" variant="outline" disabled={!changed || save.isPending} onClick={() => setLevels(saved)}>Undo changes</Button>
            <Button size="control" variant="primary" disabled={!changed || save.isPending} onClick={() => void submit()}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}
