import { cn } from "@/lib/utils";

/** The highlighted expiry time in the admin: amber while time is left, red once it has passed. Always with its text. */
export const expiryPill = (over: boolean, className?: string) => cn(
  "inline-flex min-h-badge max-w-full items-center gap-1.5 rounded-pill px-badge-x text-table font-semibold tabular-nums",
  over ? "bg-status-critical-soft text-status-critical-text" : "bg-status-action-soft text-status-action-text", className);
