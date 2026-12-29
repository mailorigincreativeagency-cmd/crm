// src/modules/tasks/task.access.ts
import { db } from "../../db/drizzle";
import {
  tasks,
  taskAssignees,
  teams,
  users,
  workspaceMembers,
} from "../../db/schema";
import { eq, and, inArray, or, type SQL } from "drizzle-orm";
import { AppError } from "../../utils/AppError";
import { getWorkspaceDateString } from "../../utils/timezone";

/**
 * Return YYYY-MM-DD in the given workspace timezone without UTC/local shift.
 */
export function toWorkspaceDateOnly(
  date: Date | string | null | undefined,
  timeZone: string,
): string | null {
  if (!date) return null;
  if (typeof date === "string") {
    const s = date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    // Treat naive MySQL DATETIME strings ("YYYY-MM-DD HH:mm:ss") as UTC
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) && !/[zZ]|[+-]\d{2}:\d{2}$/.test(s)) {
      const utcDate = new Date(s.replace(" ", "T") + "Z");
      return isNaN(utcDate.getTime()) ? null : getWorkspaceDateString(timeZone, utcDate);
    }
  }
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return null;
  return getWorkspaceDateString(timeZone, d);
}

/**
 * Format a pure YYYY-MM-DD string as DD/MM/YYYY with zero Date parsing / shift.
 */
export function formatWorkspaceDateDDMMYYYY(
  dateOnlyIso: string | null | undefined,
): string | null {
  if (!dateOnlyIso) return null;
  const parts = dateOnlyIso.split("-");
  if (parts.length !== 3) return dateOnlyIso;
  const [y, m, d] = parts;
  return `${d}/${m}/${y}`;
}

/**
 * True only when the sub-task is open (not DONE/CANCELLED), both have due dates,
 * and the sub-task's workspace-local YYYY-MM-DD is strictly after the parent's.
 */
export function isSubtaskDueDateAfterParent(
  subtaskDueDate: Date | string | null | undefined,
  subtaskStatus: string | null | undefined,
  parentDueDate: Date | string | null | undefined,
  timeZone: string,
): boolean {
  if (!subtaskDueDate || !parentDueDate) return false;
  if (subtaskStatus === "DONE" || subtaskStatus === "CANCELLED") return false;
  const subIso = toWorkspaceDateOnly(subtaskDueDate, timeZone);
  const parentIso = toWorkspaceDateOnly(parentDueDate, timeZone);
  if (!subIso || !parentIso) return false;
  return subIso > parentIso;
}

export function buildAfterParentDueDateWarning(
  parentDueDate: Date | string,
  timeZone: string,
): string {
  const formatted =
    formatWorkspaceDateDDMMYYYY(toWorkspaceDateOnly(parentDueDate, timeZone)) ||
    "";
  return `This is after the parent task's due date (${formatted}).`;
}

export function buildEarlierThanSubtasksWarning(count: number): string {
  return count === 1
    ? "This is earlier than 1 open sub-task's due date."
    : `This is earlier than ${count} open sub-tasks' due dates.`;
}

/**
 * Count open (not DONE/CANCELLED) sub-tasks whose due date falls strictly after
 * the given parent due date (pure YYYY-MM-DD comparison in workspace timezone).
 */
export async function countOpenSubtasksAfterParentDate(
  parentTaskId: string,
  parentDueDate: Date | string | null | undefined,
  workspaceId: string,
  timeZone: string,
): Promise<number> {
  const parentIso = toWorkspaceDateOnly(parentDueDate, timeZone);
  if (!parentIso) return 0;

  const children = await db
    .select({
      status: tasks.status,
      dueDate: tasks.dueDate,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, workspaceId),
        eq(tasks.parentTaskId, parentTaskId),
      ),
    );

  let lateCount = 0;
  for (const child of children) {
    if (child.status === "DONE" || child.status === "CANCELLED") continue;
    const subIso = toWorkspaceDateOnly(child.dueDate, timeZone);
    if (subIso && subIso > parentIso) {
      lateCount += 1;
    }
  }
  return lateCount;
}

export interface TaskAccessActor {
  id: string;
  workspaceId: string;
  permissions: string[];
  teamId?: string | null;
}

export interface AccessibleTaskContext {
  task: typeof tasks.$inferSelect;
  canManageAll: boolean;
  canManageTeam: boolean;
  isTeamManagerOfTask: boolean;
  isCreator: boolean;
  isAssignee: boolean;
}

export interface SubtaskProgress {
  total: number;
  done: number;
  cancelled: number;
  open: number;
  activeTotal: number; // total - cancelled
}

/**
 * Pure helper: compute progress as done / (total - cancelled).
 * Cancelled sub-tasks are excluded from activeTotal and open warning count.
 */
export function computeSubtaskProgress(
  statuses: Array<string | null | undefined>,
): SubtaskProgress {
  let done = 0;
  let cancelled = 0;
  for (const st of statuses) {
    if (st === "DONE") done += 1;
    else if (st === "CANCELLED") cancelled += 1;
  }
  const total = statuses.length;
  const activeTotal = total - cancelled;
  const open = activeTotal - done;
  return { total, done, cancelled, open, activeTotal };
}

/**
 * Batch-compute subtask progress for a list of top-level parent task IDs.
 */
export async function getSubtaskProgressMap(
  parentIds: string[],
  workspaceId: string,
): Promise<Map<string, SubtaskProgress>> {
  const map = new Map<string, SubtaskProgress>();
  const uniqueIds = Array.from(new Set(parentIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  const rows = await db
    .select({
      parentTaskId: tasks.parentTaskId,
      status: tasks.status,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, workspaceId),
        inArray(tasks.parentTaskId, uniqueIds),
      ),
    );

  const grouped = new Map<string, Array<string | null>>();
  for (const row of rows) {
    if (!row.parentTaskId) continue;
    if (!grouped.has(row.parentTaskId)) grouped.set(row.parentTaskId, []);
    grouped.get(row.parentTaskId)!.push(row.status);
  }
  for (const [parentId, statuses] of grouped.entries()) {
    map.set(parentId, computeSubtaskProgress(statuses));
  }
  return map;
}

/**
 * True if actor has workspace-wide visibility (Admin/Manager).
 * Note: user_management grants admin user-editing; crm_scope_all grants
 * read/visibility scope across CRM, tasks, and dashboard without granting
 * admin user-management powers.
 */
export function hasAllVisibilityScope(permissions: string[]): boolean {
  return (
    permissions.includes("user_management") ||
    permissions.includes("crm_scope_all")
  );
}

/**
 * Check if actor can view a task (without throwing).
 * Uses the exact same rules as getAccessibleTask.
 */
export async function canActorViewTask(
  task: typeof tasks.$inferSelect,
  actor: TaskAccessActor,
  txClient: any = db,
): Promise<{
  canView: boolean;
  canManageAll: boolean;
  isCreator: boolean;
  isAssignee: boolean;
  isTeamManagerOfTask: boolean;
}> {
  const canManageAll = hasAllVisibilityScope(actor.permissions);
  const canManageTeam = actor.permissions.includes("team_management");
  const isTeamManagerOfTask =
    canManageTeam && !!actor.teamId && task.teamId === actor.teamId;
  const isCreator = task.createdById === actor.id;
  const isPrimaryAssignee = task.assigneeId === actor.id;

  let isAdditionalAssignee = false;
  if (!isPrimaryAssignee) {
    const [extra] = await txClient
      .select({ id: taskAssignees.id })
      .from(taskAssignees)
      .where(
        and(
          eq(taskAssignees.taskId, task.id),
          eq(taskAssignees.userId, actor.id),
        ),
      )
      .limit(1);
    isAdditionalAssignee = !!extra;
  }

  const isAssignee = isPrimaryAssignee || isAdditionalAssignee;
  const canView =
    canManageAll || isTeamManagerOfTask || isCreator || isAssignee;

  return {
    canView,
    canManageAll,
    isCreator,
    isAssignee,
    isTeamManagerOfTask,
  };
}

/**
 * Batch version of canActorViewTask() to eliminate N+1 task_assignees queries.
 * Executes AT MOST 1 query against task_assignees for the entire batch (0 queries for Admins).
 */
export async function batchCanActorViewTasks(
  taskRows: Array<typeof tasks.$inferSelect>,
  actor: TaskAccessActor,
  txClient: any = db,
): Promise<
  Map<
    string,
    {
      canView: boolean;
      canManageAll: boolean;
      isCreator: boolean;
      isAssignee: boolean;
      isTeamManagerOfTask: boolean;
    }
  >
> {
  const result = new Map<
    string,
    {
      canView: boolean;
      canManageAll: boolean;
      isCreator: boolean;
      isAssignee: boolean;
      isTeamManagerOfTask: boolean;
    }
  >();
  if (taskRows.length === 0) return result;

  const canManageAll = hasAllVisibilityScope(actor.permissions);
  const canManageTeam = actor.permissions.includes("team_management");

  const needExtraLookup: string[] = [];
  for (const task of taskRows) {
    const isTeamManagerOfTask =
      canManageTeam && !!actor.teamId && task.teamId === actor.teamId;
    const isCreator = task.createdById === actor.id;
    const isPrimaryAssignee = task.assigneeId === actor.id;
    if (!canManageAll && !isTeamManagerOfTask && !isCreator && !isPrimaryAssignee) {
      needExtraLookup.push(task.id);
    }
  }

  const extraAssigneeTaskIds = new Set<string>();
  if (needExtraLookup.length > 0) {
    const extraRows: Array<{ taskId: string }> = await txClient
      .select({ taskId: taskAssignees.taskId })
      .from(taskAssignees)
      .where(
        and(
          inArray(taskAssignees.taskId, needExtraLookup),
          eq(taskAssignees.userId, actor.id),
        ),
      );
    for (const r of extraRows) {
      extraAssigneeTaskIds.add(r.taskId);
    }
  }

  for (const task of taskRows) {
    const isTeamManagerOfTask =
      canManageTeam && !!actor.teamId && task.teamId === actor.teamId;
    const isCreator = task.createdById === actor.id;
    const isPrimaryAssignee = task.assigneeId === actor.id;
    const isAssignee = isPrimaryAssignee || extraAssigneeTaskIds.has(task.id);
    const canView =
      canManageAll || isTeamManagerOfTask || isCreator || isAssignee;

    result.set(task.id, {
      canView,
      canManageAll,
      isCreator,
      isAssignee,
      isTeamManagerOfTask,
    });
  }

  return result;
}

/**
 * Check if actor is parent creator, parent assignee, or Admin (user_management).
 * NOTE: Team Manager alone does NOT grant sub-task add/edit authority.
 */
export async function isParentOwnerOrAdmin(
  parentTask: typeof tasks.$inferSelect,
  actor: TaskAccessActor,
  txClient: any = db,
): Promise<{
  allowed: boolean;
  isAdmin: boolean;
  isParentCreator: boolean;
  isParentAssignee: boolean;
}> {
  const isAdmin = actor.permissions.includes("user_management");
  const isParentCreator = parentTask.createdById === actor.id;
  let isParentAssignee = parentTask.assigneeId === actor.id;

  if (!isParentAssignee) {
    const [extra] = await txClient
      .select({ id: taskAssignees.id })
      .from(taskAssignees)
      .where(
        and(
          eq(taskAssignees.taskId, parentTask.id),
          eq(taskAssignees.userId, actor.id),
        ),
      )
      .limit(1);
    isParentAssignee = !!extra;
  }

  return {
    allowed: isAdmin || isParentCreator || isParentAssignee,
    isAdmin,
    isParentCreator,
    isParentAssignee,
  };
}

/**
 * Build the single source-of-truth Drizzle WHERE conditions for task visibility.
 *   - Always scoped to actor.workspaceId
 *   - user_management -> all tasks in workspace
 *   - team_management + teamId -> all tasks belonging to actor's team
 *   - otherwise -> tasks the actor created, is primary assignee of, or is in task_assignees for
 *
 * Team membership alone NEVER grants visibility.
 */
export function buildTaskVisibilityConditions(actor: TaskAccessActor): SQL[] {
  const conditions: SQL[] = [eq(tasks.workspaceId, actor.workspaceId)];

  const canManageAll = hasAllVisibilityScope(actor.permissions);
  const canManageTeam = actor.permissions.includes("team_management");

  if (canManageAll) {
    return conditions;
  }

  if (canManageTeam && actor.teamId) {
    conditions.push(eq(tasks.teamId, actor.teamId));
    return conditions;
  }

  const personalVisibility = or(
    eq(tasks.createdById, actor.id),
    eq(tasks.assigneeId, actor.id),
    inArray(
      tasks.id,
      db
        .select({ taskId: taskAssignees.taskId })
        .from(taskAssignees)
        .where(eq(taskAssignees.userId, actor.id)),
    ),
  );

  if (personalVisibility) {
    conditions.push(personalVisibility);
  }

  return conditions;
}

/**
 * Fetch a task by ID restricted to the actor's verified workspace,
 * and enforce the shared task visibility rule.
 */
export async function getAccessibleTask(
  taskId: string,
  actor: TaskAccessActor,
): Promise<AccessibleTaskContext> {
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, actor.workspaceId)))
    .limit(1);

  if (!task) {
    throw new AppError("Task not found", 404, "TASK_NOT_FOUND");
  }

  const canManageAll = hasAllVisibilityScope(actor.permissions);
  const canManageTeam = actor.permissions.includes("team_management");
  const isTeamManagerOfTask =
    canManageTeam && !!actor.teamId && task.teamId === actor.teamId;
  const isCreator = task.createdById === actor.id;
  const isPrimaryAssignee = task.assigneeId === actor.id;

  const [additionalAssignee] = await db
    .select({ id: taskAssignees.id })
    .from(taskAssignees)
    .where(
      and(
        eq(taskAssignees.taskId, taskId),
        eq(taskAssignees.userId, actor.id),
      ),
    )
    .limit(1);

  const isAssignee = isPrimaryAssignee || !!additionalAssignee;
  const canView =
    canManageAll || isTeamManagerOfTask || isCreator || isAssignee;

  if (!canView) {
    throw new AppError(
      "You don't have permission to access this task",
      403,
      "FORBIDDEN",
    );
  }

  return {
    task,
    canManageAll,
    canManageTeam,
    isTeamManagerOfTask,
    isCreator,
    isAssignee,
  };
}

/**
 * Verify that a teamId belongs to the given workspace.
 */
export async function assertTeamInWorkspace(
  teamId: string,
  workspaceId: string,
): Promise<void> {
  const [team] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(and(eq(teams.id, teamId), eq(teams.workspaceId, workspaceId)))
    .limit(1);

  if (!team) {
    throw new AppError(
      "Team does not belong to this workspace",
      400,
      "INVALID_TEAM",
    );
  }
}

/**
 * Verify that every user ID in assigneeIds is a member of the given workspace.
 */
export async function assertAssigneesInWorkspace(
  assigneeIds: string[],
  workspaceId: string,
): Promise<void> {
  const uniqueIds = Array.from(new Set(assigneeIds));
  if (uniqueIds.length === 0) return;

  const members = await db
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        inArray(workspaceMembers.userId, uniqueIds),
      ),
    );

  if (members.length !== uniqueIds.length) {
    throw new AppError(
      "One or more assignees do not belong to this workspace",
      400,
      "INVALID_ASSIGNEE",
    );
  }
}

/**
 * Verify that every user ID in assigneeIds is an ACTIVE member of the given workspace.
 * Used when assigning sub-tasks (Rule #2).
 */
export async function assertActiveAssigneesInWorkspace(
  assigneeIds: string[],
  workspaceId: string,
): Promise<void> {
  const uniqueIds = Array.from(new Set(assigneeIds));
  if (uniqueIds.length === 0) return;

  const members = await db
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .innerJoin(users, eq(workspaceMembers.userId, users.id))
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(users.isActive, "Active"),
        inArray(workspaceMembers.userId, uniqueIds),
      ),
    );

  if (members.length !== uniqueIds.length) {
    throw new AppError(
      "One or more assignees are inactive or do not belong to this workspace",
      400,
      "INVALID_ASSIGNEE",
    );
  }
}
