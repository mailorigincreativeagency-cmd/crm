import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { taskAssignees, teams, users } from "../../db/schema";
import { getWorkspaceDateString } from "../../utils/timezone";

export type TaskHistorySource = "tasks" | "kanban" | "calendar" | "comments";

export type TaskHistoryField =
  | "title"
  | "description"
  | "status"
  | "priority"
  | "dueDate"
  | "team"
  | "assignees";

export interface TaskHistoryChange {
  field: TaskHistoryField;
  label: string;
  oldValue: string | string[] | null;
  newValue: string | string[] | null;
}

export interface TaskSnapshot {
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
  team: string | null;
  assignees: string[];
}

export const TASK_STATUS_LABELS: Record<string, string> = {
  TODO: "Todo",
  IN_PROGRESS: "In progress",
  REVIEW: "Review",
  DONE: "Done",
  ON_HOLD: "On Hold",
  CANCELLED: "Cancelled",
};

export const TASK_PRIORITY_LABELS: Record<string, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

export function formatTaskStatusLabel(status?: string | null): string {
  if (!status) return "Todo";
  const upper = status.toUpperCase().replace(/\s+/g, "_");
  return TASK_STATUS_LABELS[upper] || status.replace(/_/g, " ");
}

export function formatTaskPriorityLabel(priority?: string | null): string {
  if (!priority) return "Medium";
  const upper = priority.toUpperCase();
  return TASK_PRIORITY_LABELS[upper] || priority;
}

export function formatDueDateForHistory(
  dueDate: Date | string | null | undefined,
  timeZone: string,
): string | null {
  if (!dueDate) return null;
  const dateObj = dueDate instanceof Date ? dueDate : new Date(dueDate);
  if (Number.isNaN(dateObj.getTime())) return null;
  return getWorkspaceDateString(timeZone, dateObj);
}

export function normalizeText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function resolveTeamName(
  executor: any,
  teamId: string | null | undefined,
  workspaceId: string,
): Promise<string | null> {
  if (!teamId) return null;
  const [team] = await executor
    .select({ name: teams.name })
    .from(teams)
    .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
    .limit(1);
  return team?.name ?? null;
}

export async function resolveUserNamesByIds(
  executor: any,
  userIds: string[],
): Promise<string[]> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  const rows = await executor
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, uniqueIds));
  return rows
    .map((r: { id: string; name: string }) => r.name)
    .filter(Boolean)
    .sort((a: string, b: string) => a.localeCompare(b));
}

export async function getTaskAssigneeIds(
  executor: any,
  taskId: string,
  primaryAssigneeId?: string | null,
): Promise<string[]> {
  const rows = await executor
    .select({ userId: taskAssignees.userId })
    .from(taskAssignees)
    .where(eq(taskAssignees.taskId, taskId));
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.userId) ids.add(row.userId);
  }
  if (ids.size === 0 && primaryAssigneeId) {
    ids.add(primaryAssigneeId);
  }
  return Array.from(ids);
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function buildTaskDiff(
  before: TaskSnapshot,
  after: TaskSnapshot,
): TaskHistoryChange[] {
  const changes: TaskHistoryChange[] = [];

  if (normalizeText(before.title) !== normalizeText(after.title)) {
    changes.push({
      field: "title",
      label: "Title",
      oldValue: normalizeText(before.title),
      newValue: normalizeText(after.title),
    });
  }

  if (normalizeText(before.description) !== normalizeText(after.description)) {
    changes.push({
      field: "description",
      label: "Description",
      oldValue: normalizeText(before.description),
      newValue: normalizeText(after.description),
    });
  }

  if (before.status !== after.status) {
    changes.push({
      field: "status",
      label: "Status",
      oldValue: before.status,
      newValue: after.status,
    });
  }

  if (before.priority !== after.priority) {
    changes.push({
      field: "priority",
      label: "Priority",
      oldValue: before.priority,
      newValue: after.priority,
    });
  }

  if (before.dueDate !== after.dueDate) {
    changes.push({
      field: "dueDate",
      label: "Due date",
      oldValue: before.dueDate,
      newValue: after.dueDate,
    });
  }

  if (normalizeText(before.team) !== normalizeText(after.team)) {
    changes.push({
      field: "team",
      label: "Team",
      oldValue: normalizeText(before.team),
      newValue: normalizeText(after.team),
    });
  }

  const sortedBefore = [...before.assignees].sort((a, b) => a.localeCompare(b));
  const sortedAfter = [...after.assignees].sort((a, b) => a.localeCompare(b));
  if (!areStringArraysEqual(sortedBefore, sortedAfter)) {
    changes.push({
      field: "assignees",
      label: "Assignees",
      oldValue: sortedBefore,
      newValue: sortedAfter,
    });
  }

  return changes;
}

export function buildCreateTaskChanges(
  snapshot: TaskSnapshot,
): TaskHistoryChange[] {
  const changes: TaskHistoryChange[] = [
    { field: "title", label: "Title", oldValue: null, newValue: snapshot.title },
    { field: "status", label: "Status", oldValue: null, newValue: snapshot.status },
    { field: "priority", label: "Priority", oldValue: null, newValue: snapshot.priority },
  ];
  if (snapshot.description) {
    changes.push({
      field: "description",
      label: "Description",
      oldValue: null,
      newValue: snapshot.description,
    });
  }
  if (snapshot.dueDate) {
    changes.push({
      field: "dueDate",
      label: "Due date",
      oldValue: null,
      newValue: snapshot.dueDate,
    });
  }
  if (snapshot.team) {
    changes.push({
      field: "team",
      label: "Team",
      oldValue: null,
      newValue: snapshot.team,
    });
  }
  if (snapshot.assignees.length > 0) {
    changes.push({
      field: "assignees",
      label: "Assignees",
      oldValue: [],
      newValue: [...snapshot.assignees].sort((a, b) => a.localeCompare(b)),
    });
  }
  return changes;
}

export function buildDeleteTaskChanges(
  snapshot: TaskSnapshot,
): TaskHistoryChange[] {
  const changes: TaskHistoryChange[] = [
    { field: "title", label: "Title", oldValue: snapshot.title, newValue: null },
    { field: "status", label: "Status", oldValue: snapshot.status, newValue: null },
    { field: "priority", label: "Priority", oldValue: snapshot.priority, newValue: null },
  ];
  if (snapshot.dueDate) {
    changes.push({
      field: "dueDate",
      label: "Due date",
      oldValue: snapshot.dueDate,
      newValue: null,
    });
  }
  if (snapshot.team) {
    changes.push({
      field: "team",
      label: "Team",
      oldValue: snapshot.team,
      newValue: null,
    });
  }
  if (snapshot.assignees.length > 0) {
    changes.push({
      field: "assignees",
      label: "Assignees",
      oldValue: [...snapshot.assignees].sort((a, b) => a.localeCompare(b)),
      newValue: [],
    });
  }
  return changes;
}

export function summarizeTaskUpdateTitle(
  taskTitle: string,
  changes: TaskHistoryChange[],
): { action: "Status" | "Update"; actionTitle: string } {
  const statusChange = changes.find((c) => c.field === "status");
  if (changes.length === 1 && statusChange) {
    return {
      action: "Status",
      actionTitle: `moved "${taskTitle}" to ${statusChange.newValue}`,
    };
  }
  if (changes.length === 1) {
    const only = changes[0];
    if (only.field === "dueDate") {
      return {
        action: "Update",
        actionTitle: only.newValue
          ? `changed due date of "${taskTitle}" to ${only.newValue}`
          : `cleared due date of "${taskTitle}"`,
      };
    }
    if (only.field === "priority") {
      return {
        action: "Update",
        actionTitle: `changed priority of "${taskTitle}" to ${only.newValue}`,
      };
    }
    return {
      action: "Update",
      actionTitle: `updated ${only.label.toLowerCase()} of "${taskTitle}"`,
    };
  }
  return {
    action: statusChange ? "Status" : "Update",
    actionTitle: statusChange
      ? `moved "${taskTitle}" to ${statusChange.newValue} (+${changes.length - 1} more)`
      : `updated ${changes.length} fields on "${taskTitle}"`,
  };
}

export { db };
