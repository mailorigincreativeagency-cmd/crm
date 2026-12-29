import { ListChecks } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatSubtaskProgressLabel, type SubtaskProgress } from "@/utils/subtask";

export const TASK_PRIORITY_STYLES: Record<string, string> = {
  Urgent:
    "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/80 dark:bg-rose-950/60 dark:text-rose-300",
  High: "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300",
  Medium:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300",
  Low: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300",
};

export const TASK_STATUS_STYLES: Record<string, string> = {
  Todo: "border-amber-200 bg-amber-50/80 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-300",
  "In progress":
    "border-blue-200 bg-blue-50/80 text-blue-700 dark:border-blue-800/80 dark:bg-blue-950/40 dark:text-blue-300",
  "On Hold":
    "border-slate-200 bg-slate-100/80 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300",
  Done: "border-emerald-200 bg-emerald-50/80 text-emerald-700 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-300",
  Cancelled:
    "border-rose-200 bg-rose-50/80 text-rose-700 dark:border-rose-800/80 dark:bg-rose-950/40 dark:text-rose-300",
};

export const TASK_STATUS_DOT_COLORS: Record<string, string> = {
  Todo: "bg-amber-500",
  "In progress": "bg-blue-500",
  "On Hold": "bg-slate-400",
  Done: "bg-emerald-500",
  Cancelled: "bg-rose-500",
};

export const TASK_STATUS_ACCENT_BORDERS: Record<string, string> = {
  Todo: "border-t-amber-500",
  "In progress": "border-t-blue-500",
  "On Hold": "border-t-slate-400",
  Done: "border-t-emerald-500",
  Cancelled: "border-t-rose-500",
};

export function PriorityBadge({
  priority,
  className,
}: {
  priority: string;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        TASK_PRIORITY_STYLES[priority] || "border-border bg-muted text-muted-foreground",
        className,
      )}
    >
      {priority}
    </Badge>
  );
}

export function StatusBadge({
  status,
  className,
  showDot = true,
}: {
  status: string;
  className?: string;
  showDot?: boolean;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
        TASK_STATUS_STYLES[status] || "border-border bg-muted text-muted-foreground",
        className,
      )}
    >
      {showDot && (
        <span
          className={cn(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            TASK_STATUS_DOT_COLORS[status] || "bg-muted-foreground",
          )}
        />
      )}
      <span>{status}</span>
    </Badge>
  );
}

export function SubtaskProgressPill({
  progress,
  compact = false,
  className,
}: {
  progress: SubtaskProgress;
  compact?: boolean;
  className?: string;
}) {
  const tone =
    progress.activeTotal === 0
      ? "bg-muted text-muted-foreground"
      : progress.open === 0
        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
        : "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums",
        tone,
        className,
      )}
      title={
        progress.cancelled > 0
          ? `${progress.done} done of ${progress.activeTotal} active (${progress.cancelled} cancelled)`
          : `${progress.done} of ${progress.activeTotal} sub-tasks done`
      }
    >
      <ListChecks className="h-3 w-3 shrink-0" />
      <span>
        {compact
          ? progress.activeTotal === 0
            ? `0/0 (${progress.cancelled} cancelled)`
            : `${progress.done}/${progress.activeTotal} done`
          : formatSubtaskProgressLabel(progress)}
      </span>
      {!compact && progress.cancelled > 0 && (
        <span className="opacity-75">· {progress.cancelled} cancelled</span>
      )}
    </span>
  );
}
