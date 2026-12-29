// utils/subtask.ts
export interface SubtaskProgress {
  total: number;
  done: number;
  cancelled: number;
  activeTotal: number;
  open: number;
}

export interface SubtaskAssigneeDetail {
  id: string;
  name: string;
  avatar: string | null;
}

export interface SubtaskItem {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  createdById: string;
  assignees: string[];
  assigneeIds: string[];
  assigneeDetails: SubtaskAssigneeDetail[];
  isAfterParentDueDate?: boolean;
}

export const SUBTASK_STATUS_OPTIONS = [
  "Todo",
  "In progress",
  "Done",
  "On Hold",
  "Cancelled",
] as const;

export const SUBTASK_PRIORITY_OPTIONS = [
  "Low",
  "Medium",
  "High",
  "Urgent",
] as const;

export const STATUS_LABELS: Record<string, string> = {
  TODO: "Todo",
  IN_PROGRESS: "In progress",
  DONE: "Done",
  ON_HOLD: "On Hold",
  CANCELLED: "Cancelled",
  REVIEW: "Review",
};

export const PRIORITY_LABELS: Record<string, string> = {
  URGENT: "Urgent",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

export function formatStatusLabel(s?: string | null): string {
  return (s && STATUS_LABELS[s]) || s || "Todo";
}

export function formatPriorityLabel(p?: string | null): string {
  return (p && PRIORITY_LABELS[p]) || p || "Medium";
}

export function isCompletedStatus(s?: string | null): boolean {
  return s === "DONE" || s === "Done";
}

export function isCancelledStatus(s?: string | null): boolean {
  return s === "CANCELLED" || s === "Cancelled";
}

/**
 * Parse dd/mm/yyyy, dd/mm/yy, or yyyy-mm-dd into pure YYYY-MM-DD with zero Date shift.
 */
export function parseDueDateToIso(dueDate?: string | null): string | null {
  if (!dueDate || dueDate === "Not set") return null;
  const clean = dueDate.trim().split("T")[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  if (clean.includes("/")) {
    const parts = clean.split("/").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    const [d, m, yRaw] = parts;
    const y = yRaw < 100 ? 2000 + yRaw : yRaw;
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  return null;
}

/**
 * Returns true when a due date string (dd/mm/yyyy, dd/mm/yy, or yyyy-mm-dd)
 * is strictly before today's local date AND the task is still open (not Done/Cancelled).
 */
export function isDueDateOverdue(
  dueDate?: string | null,
  status?: string | null,
): boolean {
  if (!dueDate || dueDate === "Not set") return false;
  if (isCompletedStatus(status) || isCancelledStatus(status)) return false;

  const isoDate = parseDueDateToIso(dueDate);
  if (!isoDate) return false;

  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return isoDate < todayIso;
}

/**
 * Format YYYY-MM-DD as DD/MM/YYYY without Date parsing / timezone shift.
 */
export function formatIsoToDDMMYYYY(iso?: string | null): string | null {
  if (!iso) return null;
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatSubtaskProgressLabel(
  progress?: SubtaskProgress | null,
): string {
  if (!progress || progress.total === 0) return "0 of 0 done";
  return `${progress.done} of ${progress.activeTotal} done`;
}

export const SUBTASK_STATUS_SELECT_CLASSES: Record<string, string> = {
  Todo: "text-amber-700 border-amber-300/80 dark:text-amber-400 dark:border-amber-700/70",
  "In progress":
    "text-blue-700 border-blue-300/80 dark:text-blue-400 dark:border-blue-700/70",
  Done: "text-emerald-700 border-emerald-300/80 dark:text-emerald-400 dark:border-emerald-700/70",
  Cancelled:
    "text-rose-700 border-rose-300/80 dark:text-rose-400 dark:border-rose-700/70",
  "On Hold":
    "text-slate-600 border-slate-300 dark:text-muted-foreground dark:border-border",
  Review:
    "text-slate-600 border-slate-300 dark:text-muted-foreground dark:border-border",
};
