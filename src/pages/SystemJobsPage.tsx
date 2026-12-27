import { toast } from "sonner";
import { PageHeading } from "@/components/admin/TabbedAdminPage";
import { Button } from "@/components/ui/button";
import { LoadingCards, Notice } from "@/components/ui/feedback";
import { StatusBadge, Tag } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/admin-bookings/format";
import { useRunJob, useSystemJobs, type SystemJob } from "@/lib/system";

// System > Logs > Jobs: the gateway's background jobs.
export default function SystemJobsPage() {
  const jobs = useSystemJobs();
  const run = useRunJob();
  const start = (job: SystemJob) => run.mutate(job.id, {
    onSuccess: list => {
      const result = list.jobs.find(item => item.id === job.id);
      if (result?.ok) toast.success(`${job.name}: done.`); else toast.error(`${job.name}: ${result?.message ?? "failed"}`);
    },
    onError: error => toast.error(error.message),
  });
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <PageHeading className="text-page-title font-bold font-display">Jobs</PageHeading>
        <p className="text-body text-muted-foreground">Background jobs, with their last result.</p>
      </div>
      {jobs.isPending && <LoadingCards count={4} label="Loading jobs" itemClassName="h-14" />}
      {jobs.error && <Notice tone="critical">{jobs.error.message}</Notice>}
      {jobs.data && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card" aria-label="Jobs">
          {jobs.data.jobs.map(job => (
            <li key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-body">
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-semibold text-foreground">{job.name}</p>
                {job.message && <p className="break-words text-helper text-muted-foreground">{job.message}</p>}
              </div>
              <Time label="Last run" value={job.last_run_at} empty="Not yet" />
              <span className="w-20">{job.ok == null ? <Tag>Not run</Tag> : <StatusBadge severity={job.ok ? "fine" : "critical"}>{job.ok ? "OK" : "Failed"}</StatusBadge>}</span>
              <Time label="Next run" value={job.next_run_at} empty="—" />
              <Button size="control" variant="outline" className="ml-auto max-sm:mt-2 max-sm:w-full" disabled={run.isPending} onClick={() => start(job)} aria-label={`Run ${job.name} now`}>
                {run.isPending && run.variables === job.id ? "Running…" : "Run now"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Time({ label, value, empty }: { label: string; value?: string | null; empty: string }) {
  return <div className="w-40"><p className="text-helper text-muted-foreground">{label}</p><p className="tabular-nums text-foreground">{value ? formatDateTime(value) : empty}</p></div>;
}
