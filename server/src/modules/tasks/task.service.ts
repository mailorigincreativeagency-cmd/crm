// src/modules/tasks/task.service.ts
import { db } from "../../db/drizzle";
import {
  tasks,
  users,
  teams,
  workspaceMembers,
  taskAssignees,
  taskAttachments,
  workspaces,
  taskComments,
  activityLogs,
} from "../../db/schema";
import { eq, and, like, or, desc, asc, inArray, count, sql, lt, gte, isNull, isNotNull, ne } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { EmailService } from "../auth/email.service";
import { ActivityService } from "../activity/activity.service";
import { notificationService } from "../notifications/notification.service";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getUTCFromLocal, formatToWorkspaceTime, getWorkspaceDateString } from "../../utils/timezone";
import { AppError } from "../../utils/AppError";
import { stripLoneSurrogates, toAsciiJsonString, truncateSafe } from "../../utils/safeText";
import { toLatin1SafeLogText } from "../email/email-outbox.service";
import {
  MAX_COMMENT_LENGTH,
  buildMentionDictionariesForRecipients,
  buildMentionDictionaryForViewer,
  formatCommentForPlainText,
  getAuthorsEveryoneCapabilityMap,
  getCommentMentionSuggestions,
  parseCommentMentions,
  redactHiddenTaskTokens,
  resolveVerifiedMentionRecipients,
} from "./comment-mentions";
import { safeUnlinkStorageKeys } from "./task-attachment.service";
import {
  assertActiveAssigneesInWorkspace,
  assertAssigneesInWorkspace,
  assertTeamInWorkspace,
  batchCanActorViewTasks,
  buildAfterParentDueDateWarning,
  buildEarlierThanSubtasksWarning,
  buildTaskVisibilityConditions,
  canActorViewTask,
  computeSubtaskProgress,
  countOpenSubtasksAfterParentDate,
  formatWorkspaceDateDDMMYYYY,
  getAccessibleTask,
  getSubtaskProgressMap,
  isParentOwnerOrAdmin,
  isSubtaskDueDateAfterParent,
  toWorkspaceDateOnly,
  type TaskAccessActor,
} from "./task.access";
import {
  buildCreateTaskChanges,
  buildDeleteTaskChanges,
  buildTaskDiff,
  formatDueDateForHistory,
  formatTaskPriorityLabel,
  formatTaskStatusLabel,
  getTaskAssigneeIds,
  resolveTeamName,
  resolveUserNamesByIds,
  summarizeTaskUpdateTitle,
} from "./task.history";

export interface CreateTaskInput {
  title: string;
  description?: string;
  priority: string;
  status: string;
  teamId?: string;
  assigneeIds?: string[];
  dueDate?: string;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: string;
  status?: string;
  teamId?: string;
  assigneeIds?: string[];
  dueDate?: string;
  parentTaskId?: string | null;
}

export interface CreateSubtaskInput {
  title: string;
  description?: string;
  priority?: string;
  status?: string;
  assigneeIds?: string[];
  dueDate?: string;
}

const emailService = new EmailService();
const activityService = new ActivityService();

export class TaskService {
  /**
   * Get all tasks in a workspace with filters
   */
  async getTasks(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    filters?: {
      search?: string;
      teamId?: string;
      priority?: string;
      status?: string;
    },
  ) {
    // Resolve workspace timezone for date formatting
    // Resolve workspace timezone for date formatting
    const timeZone = await getWorkspaceTimezone(workspaceId);

    const conditions: any[] = buildTaskVisibilityConditions({
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    });

    // 2. Apply Sidebar & Header Grid Filters at Database Level
    if (filters?.teamId && filters.teamId !== "All") {
      conditions.push(eq(tasks.teamId, filters.teamId));
    }

    if (filters?.status && filters.status !== "All") {
      const statusMap: Record<
        string,
        "TODO" | "IN_PROGRESS" | "ON_HOLD" | "DONE" | "CANCELLED"
      > = {
        Todo: "TODO",
        "In progress": "IN_PROGRESS",
        Done: "DONE",
        "On Hold": "ON_HOLD",
        Cancelled: "CANCELLED",
      };
      const mappedStatus = statusMap[filters.status];
      if (mappedStatus) conditions.push(eq(tasks.status, mappedStatus));
    }

    if (filters?.priority && filters.priority !== "All") {
      const priorityMap: Record<string, "LOW" | "MEDIUM" | "HIGH" | "URGENT"> =
        {
          Urgent: "URGENT",
          High: "HIGH",
          Medium: "MEDIUM",
          Low: "LOW",
        };
      const mappedPriority = priorityMap[filters.priority];
      if (mappedPriority) conditions.push(eq(tasks.priority, mappedPriority));
    }

    if (filters?.search) {
      conditions.push(
        or(
          like(tasks.title, `%${filters.search}%`),
          like(tasks.description, `%${filters.search}%`),
        ),
      );
    }

    // Query 1: Fetch tasks and their respective structural relations
    const taskList = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        description: tasks.description,
        priority: tasks.priority,
        status: tasks.status,
        teamId: tasks.teamId,
        teamName: teams.name,
        assigneeId: tasks.assigneeId,
        createdById: tasks.createdById,
        creatorName: users.name,
        dueDate: tasks.dueDate,
        parentTaskId: tasks.parentTaskId,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .leftJoin(users, eq(tasks.createdById, users.id))
      .where(and(...conditions))
      .orderBy(desc(tasks.createdAt));

    if (taskList.length === 0) return [];

    const taskIds = taskList.map((t) => t.id);
    const actor: TaskAccessActor = {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    };

    const topLevelIds = taskList
      .filter((t) => !t.parentTaskId)
      .map((t) => t.id);
    const parentIds = Array.from(
      new Set(
        taskList
          .map((t) => t.parentTaskId)
          .filter((pid): pid is string => Boolean(pid)),
      ),
    );

    // Query 2: Batch fetch all assignees, subtask progress for top-level tasks, and parent titles
    const [allAssignees, progressMap, parentRows] = await Promise.all([
      db
        .select({
          taskId: taskAssignees.taskId,
          userId: users.id,
          userName: users.name,
          userAvatar: users.avatar,
        })
        .from(taskAssignees)
        .innerJoin(users, eq(taskAssignees.userId, users.id))
        .where(inArray(taskAssignees.taskId, taskIds)),
      getSubtaskProgressMap(topLevelIds, workspaceId),
      parentIds.length > 0
        ? db
            .select()
            .from(tasks)
            .where(
              and(
                eq(tasks.workspaceId, workspaceId),
                inArray(tasks.id, parentIds),
              ),
            )
        : Promise.resolve([]),
    ]);

    const parentMetaMap = new Map<
      string,
      { title: string; dueDate: Date | null; canView: boolean }
    >();
    const parentAccessMap = await batchCanActorViewTasks(parentRows, actor);
    for (const pRow of parentRows) {
      const access = parentAccessMap.get(pRow.id);
      parentMetaMap.set(pRow.id, {
        title: pRow.title,
        dueDate: pRow.dueDate ?? null,
        canView: Boolean(access?.canView),
      });
    }

    const assigneeMap = new Map<
      string,
      { id: string; name: string; avatar: string | null }[]
    >();
    allAssignees.forEach((row) => {
      if (!assigneeMap.has(row.taskId)) {
        assigneeMap.set(row.taskId, []);
      }
      assigneeMap.get(row.taskId)!.push({
        id: row.userId,
        name: row.userName || "Unknown",
        avatar: row.userAvatar || null,
      });
    });

    // 3. Map aggregates and format dates with workspace timezone
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

    return taskList.map((task) => {
      const assigneesForTask = assigneeMap.get(task.id) || [];
      let dueDateFormatted = null;
      if (task.dueDate) {
        dueDateFormatted = formatter.format(new Date(task.dueDate));
      }

      const isSubtask = Boolean(task.parentTaskId);
      const parentMeta = task.parentTaskId
        ? parentMetaMap.get(task.parentTaskId)
        : undefined;
      const canViewParent = Boolean(isSubtask && parentMeta?.canView);
      const parentDueDate =
        canViewParent && parentMeta?.dueDate
          ? formatWorkspaceDateDDMMYYYY(
              toWorkspaceDateOnly(parentMeta.dueDate, timeZone),
            )
          : null;
      const isAfterParentDueDate = canViewParent
        ? isSubtaskDueDateAfterParent(
            task.dueDate,
            task.status,
            parentMeta?.dueDate,
            timeZone,
          )
        : false;

      return {
        ...task,
        isSubtask,
        // Rule #1: Never leak parentTaskId link or parent due date when viewer cannot access parent
        parentTaskId: canViewParent ? task.parentTaskId : null,
        parentTitle: isSubtask ? (parentMeta?.title ?? null) : null,
        parentDueDate,
        isAfterParentDueDate,
        canViewParent,
        subtaskProgress: isSubtask
          ? null
          : (progressMap.get(task.id) ?? computeSubtaskProgress([])),
        assignees: assigneesForTask.map((a) => a.name),
        assigneeIds: assigneesForTask.map((a) => a.id),
        assigneeDetails: assigneesForTask.map((a) => ({
          id: a.id,
          name: a.name,
          avatar: a.avatar,
        })),
        dueDate: dueDateFormatted,
      };
    });
  }

  /**
   * Server-side paginated task list with grouped sub-tasks under their parent.
   *
   * Rules enforced:
   *  - Strict role/workspace visibility (buildTaskVisibilityConditions)
   *  - Sub-task whose parent is visible to actor NEVER appears as a duplicate root row.
   *  - If search/filters match a visible sub-task whose parent is visible, the parent is kept
   *    in the matched root set (and its matching visible children are returned inline so the UI
   *    can show/expand them without duplicates).
   *  - Sub-task whose parent is NOT visible to actor surfaces as its own root row with
   *    parentTaskId = null, parentDueDate = null, isAfterParentDueDate = false, canViewParent = false,
   *    and parentTitle as plain text only.
   *  - Exact totals computed before slicing to pageSize (default 25, max 100).
   */
  async getTasksPaginated(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId: string | null | undefined,
    options?: {
      search?: string;
      teamId?: string;
      priority?: string;
      status?: string;
      assigneeId?: string;
      due?: string;
      sortBy?: string;
      sortDir?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const todayStr = getWorkspaceDateString(timeZone, new Date());
    const shiftIso = (iso: string, delta: number) => {
      const [y, m, d] = iso.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + delta));
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
    };
    const startOfTodayUtc = getUTCFromLocal(todayStr, "00:00", timeZone);
    const startOfTomorrowUtc = getUTCFromLocal(shiftIso(todayStr, 1), "00:00", timeZone);

    const pageSize = Math.min(100, Math.max(1, Number(options?.pageSize) || 25));
    const requestedPage = Math.max(1, Number(options?.page) || 1);
    const sortByRaw = String(options?.sortBy || "createdAt");
    const sortDir: "asc" | "desc" =
      String(options?.sortDir || "desc").toLowerCase() === "asc" ? "asc" : "desc";

    const actor: TaskAccessActor = {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    };

    const statusMap: Record<
      string,
      "TODO" | "IN_PROGRESS" | "ON_HOLD" | "DONE" | "CANCELLED"
    > = {
      Todo: "TODO",
      "In progress": "IN_PROGRESS",
      Done: "DONE",
      "On Hold": "ON_HOLD",
      Cancelled: "CANCELLED",
      TODO: "TODO",
      IN_PROGRESS: "IN_PROGRESS",
      DONE: "DONE",
      ON_HOLD: "ON_HOLD",
      CANCELLED: "CANCELLED",
    };
    const priorityMap: Record<string, "LOW" | "MEDIUM" | "HIGH" | "URGENT"> = {
      Urgent: "URGENT",
      High: "HIGH",
      Medium: "MEDIUM",
      Low: "LOW",
      URGENT: "URGENT",
      HIGH: "HIGH",
      MEDIUM: "MEDIUM",
      LOW: "LOW",
    };

    const mappedStatus =
      options?.status && options.status !== "All"
        ? statusMap[options.status]
        : undefined;
    const mappedPriority =
      options?.priority && options.priority !== "All"
        ? priorityMap[options.priority]
        : undefined;
    const teamFilter =
      options?.teamId && options.teamId !== "All" ? options.teamId : undefined;
    const searchTerm = (options?.search || "").trim();
    const assigneeFilter =
      options?.assigneeId && options.assigneeId !== "All"
        ? options.assigneeId
        : undefined;
    const dueFilter =
      options?.due && options.due !== "all" ? options.due.toLowerCase() : undefined;

    const hasActiveFilter = Boolean(
      mappedStatus ||
        mappedPriority ||
        teamFilter ||
        searchTerm ||
        assigneeFilter ||
        dueFilter,
    );

    const visibility = buildTaskVisibilityConditions(actor);

    const buildFilterConditions = (): any[] => {
      const conds: any[] = [];
      if (teamFilter) conds.push(eq(tasks.teamId, teamFilter));
      if (mappedStatus) conds.push(eq(tasks.status, mappedStatus));
      if (mappedPriority) conds.push(eq(tasks.priority, mappedPriority));
      if (searchTerm) {
        conds.push(
          or(
            like(tasks.title, `%${searchTerm}%`),
            like(tasks.description, `%${searchTerm}%`),
          ),
        );
      }
      if (assigneeFilter) {
        conds.push(
          or(
            eq(tasks.assigneeId, assigneeFilter),
            inArray(
              tasks.id,
              db
                .select({ taskId: taskAssignees.taskId })
                .from(taskAssignees)
                .where(eq(taskAssignees.userId, assigneeFilter)),
            ),
          ),
        );
      }
      if (dueFilter === "overdue") {
        conds.push(
          ne(tasks.status, "DONE"),
          ne(tasks.status, "CANCELLED"),
          isNotNull(tasks.dueDate),
          lt(tasks.dueDate, startOfTodayUtc),
        );
      } else if (dueFilter === "today") {
        conds.push(
          ne(tasks.status, "DONE"),
          ne(tasks.status, "CANCELLED"),
          isNotNull(tasks.dueDate),
          gte(tasks.dueDate, startOfTodayUtc),
          lt(tasks.dueDate, startOfTomorrowUtc),
        );
      } else if (dueFilter === "upcoming") {
        conds.push(
          ne(tasks.status, "DONE"),
          ne(tasks.status, "CANCELLED"),
          isNotNull(tasks.dueDate),
          gte(tasks.dueDate, startOfTomorrowUtc),
        );
      } else if (dueFilter === "none") {
        conds.push(isNull(tasks.dueDate));
      }
      return conds;
    };

    const filterConds = buildFilterConditions();

    // Helper: sort comparator for root candidate rows (used only when ordering mixed roots)
    const priorityRank: Record<string, number> = {
      URGENT: 4,
      HIGH: 3,
      MEDIUM: 2,
      LOW: 1,
    };
    const statusRank: Record<string, number> = {
      TODO: 1,
      IN_PROGRESS: 2,
      REVIEW: 3,
      ON_HOLD: 4,
      DONE: 5,
      CANCELLED: 6,
    };

    // Fast lightweight scan of matching visible tasks (IDs + sort keys + parent link)
    const matchedRows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        parentTaskId: tasks.parentTaskId,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .where(and(...visibility, ...filterConds));

    // Identify visible sub-tasks whose parents exist in this workspace
    const matchedParentIds = Array.from(
      new Set(
        matchedRows
          .map((r) => r.parentTaskId)
          .filter((pid): pid is string => Boolean(pid)),
      ),
    );

    const parentRowMap = new Map<string, typeof tasks.$inferSelect>();
    const parentAccessMap = new Map<string, { canView: boolean }>();

    if (matchedParentIds.length > 0) {
      const pRows = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.workspaceId, workspaceId),
            inArray(tasks.id, matchedParentIds),
          ),
        );
      for (const p of pRows) parentRowMap.set(p.id, p);
      const access = await batchCanActorViewTasks(pRows, actor);
      for (const [id, info] of access.entries()) {
        parentAccessMap.set(id, { canView: info.canView });
      }
    }

    // Build deduplicated root set:
    //  - top-level task matching filter
    //  - parent task promoted because a visible child matched filter (when hasActiveFilter)
    //  - orphan sub-task (whose parent is NOT visible to actor) matching filter
    type RootMeta = {
      id: string;
      title: string;
      status: string | null;
      priority: string | null;
      dueDate: Date | null;
      parentTaskId: string | null;
      createdAt: Date | null;
      updatedAt: Date | null;
      isOrphanSubtask: boolean;
      matchedByChildOnly: boolean;
    };

    const rootMap = new Map<string, RootMeta>();
    const matchedChildIdsByParent = new Map<string, string[]>();
    let matchedGroupedSubtaskTotal = 0;

    // Track non-root (grouped under a visible parent) matched sub-tasks
    for (const row of matchedRows) {
      if (!row.parentTaskId) {
        rootMap.set(row.id, {
          ...row,
          isOrphanSubtask: false,
          matchedByChildOnly: false,
        });
      }
    }

    for (const row of matchedRows) {
      if (!row.parentTaskId) continue;
      const canViewParent = Boolean(parentAccessMap.get(row.parentTaskId)?.canView);
      const pRow = parentRowMap.get(row.parentTaskId);

      if (canViewParent && pRow) {
        // Group strictly under parent (NO duplicate standalone row!)
        matchedGroupedSubtaskTotal += 1;
        const arr = matchedChildIdsByParent.get(row.parentTaskId) || [];
        arr.push(row.id);
        matchedChildIdsByParent.set(row.parentTaskId, arr);

        if (!rootMap.has(pRow.id)) {
          // Promote visible parent so search/filter still surfaces the matching child
          rootMap.set(pRow.id, {
            id: pRow.id,
            title: pRow.title,
            status: pRow.status,
            priority: pRow.priority,
            dueDate: pRow.dueDate ?? null,
            parentTaskId: null,
            createdAt: pRow.createdAt ?? null,
            updatedAt: pRow.updatedAt ?? null,
            isOrphanSubtask: false,
            matchedByChildOnly: hasActiveFilter,
          });
        }
      } else {
        // Parent is hidden (or deleted): surface sub-task as its own root row
        rootMap.set(row.id, {
          ...row,
          isOrphanSubtask: true,
          matchedByChildOnly: false,
        });
      }
    }

    const roots = Array.from(rootMap.values());
    const dirMul = sortDir === "asc" ? 1 : -1;
    roots.sort((a, b) => {
      let cmp = 0;
      switch (sortByRaw) {
        case "title":
          cmp = a.title.localeCompare(b.title);
          break;
        case "priority":
          cmp =
            (priorityRank[a.priority || "MEDIUM"] || 0) -
            (priorityRank[b.priority || "MEDIUM"] || 0);
          break;
        case "status":
          cmp =
            (statusRank[a.status || "TODO"] || 0) -
            (statusRank[b.status || "TODO"] || 0);
          break;
        case "dueDate": {
          const aHas = Boolean(a.dueDate);
          const bHas = Boolean(b.dueDate);
          if (aHas && !bHas) return -1; // keep tasks without due date last
          if (!aHas && bHas) return 1;
          const aIso = toWorkspaceDateOnly(a.dueDate, timeZone) || "";
          const bIso = toWorkspaceDateOnly(b.dueDate, timeZone) || "";
          cmp = aIso.localeCompare(bIso);
          break;
        }
        case "updatedAt": {
          const aT = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
          const bT = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
          cmp = aT - bT;
          break;
        }
        case "createdAt":
        default: {
          const aT = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const bT = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          cmp = aT - bT;
          break;
        }
      }
      if (cmp !== 0) return cmp * dirMul;
      const aT = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bT = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bT - aT;
    });

    const total = roots.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const startIdx = (page - 1) * pageSize;
    const pageRoots = roots.slice(startIdx, startIdx + pageSize);
    const pageRootIds = pageRoots.map((r) => r.id);

    const topLevelTotal = roots.filter((r) => !r.isOrphanSubtask).length;
    const orphanSubtaskTotal = roots.length - topLevelTotal;

    if (pageRootIds.length === 0) {
      return {
        data: [],
        pagination: {
          page,
          pageSize,
          total,
          totalPages,
          hasNextPage: false,
          hasPrevPage: page > 1,
          topLevelTotal,
          orphanSubtaskTotal,
          matchedSubtaskTotal: matchedGroupedSubtaskTotal,
          timezone: timeZone,
        },
      };
    }

    // Hydrate ONLY the current page's rows (<= 25 tasks!)
    const fullPageRows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        description: tasks.description,
        priority: tasks.priority,
        status: tasks.status,
        teamId: tasks.teamId,
        teamName: teams.name,
        assigneeId: tasks.assigneeId,
        createdById: tasks.createdById,
        creatorName: users.name,
        dueDate: tasks.dueDate,
        parentTaskId: tasks.parentTaskId,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .leftJoin(users, eq(tasks.createdById, users.id))
      .where(
        and(eq(tasks.workspaceId, workspaceId), inArray(tasks.id, pageRootIds)),
      );

    const fullRowById = new Map(fullPageRows.map((r) => [r.id, r]));
    const pageTopLevelIds = pageRoots
      .filter((r) => !r.isOrphanSubtask)
      .map((r) => r.id);

    const [allAssignees, progressMap] = await Promise.all([
      db
        .select({
          taskId: taskAssignees.taskId,
          userId: users.id,
          userName: users.name,
          userAvatar: users.avatar,
        })
        .from(taskAssignees)
        .innerJoin(users, eq(taskAssignees.userId, users.id))
        .where(inArray(taskAssignees.taskId, pageRootIds)),
      getSubtaskProgressMap(pageTopLevelIds, workspaceId),
    ]);

    const assigneeMap = new Map<
      string,
      { id: string; name: string; avatar: string | null }[]
    >();
    allAssignees.forEach((row) => {
      if (!assigneeMap.has(row.taskId)) assigneeMap.set(row.taskId, []);
      assigneeMap.get(row.taskId)!.push({
        id: row.userId,
        name: row.userName || "Unknown",
        avatar: row.userAvatar || null,
      });
    });

    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

    const formatted = pageRoots
      .map((meta) => {
        const task = fullRowById.get(meta.id);
        if (!task) return null;
        const assigneesForTask = assigneeMap.get(task.id) || [];
        const dueDateFormatted = task.dueDate
          ? formatter.format(new Date(task.dueDate))
          : null;

        const isSubtask = Boolean(task.parentTaskId);
        const parentRow = task.parentTaskId
          ? parentRowMap.get(task.parentTaskId)
          : undefined;
        const canViewParent = Boolean(
          isSubtask &&
            task.parentTaskId &&
            parentAccessMap.get(task.parentTaskId)?.canView,
        );
        const parentDueDate =
          canViewParent && parentRow?.dueDate
            ? formatWorkspaceDateDDMMYYYY(
                toWorkspaceDateOnly(parentRow.dueDate, timeZone),
              )
            : null;
        const isAfterParentDueDate = canViewParent
          ? isSubtaskDueDateAfterParent(
              task.dueDate,
              task.status,
              parentRow?.dueDate,
              timeZone,
            )
          : false;

        const matchedChildIds = !isSubtask
          ? matchedChildIdsByParent.get(task.id) || []
          : [];

        return {
          ...task,
          isSubtask,
          parentTaskId: canViewParent ? task.parentTaskId : null,
          parentTitle: isSubtask ? (parentRow?.title ?? null) : null,
          parentDueDate,
          isAfterParentDueDate,
          canViewParent,
          matchedByChildOnly: meta.matchedByChildOnly,
          matchedSubtaskCount: hasActiveFilter ? matchedChildIds.length : 0,
          subtaskProgress: isSubtask
            ? null
            : (progressMap.get(task.id) ?? computeSubtaskProgress([])),
          assignees: assigneesForTask.map((a) => a.name),
          assigneeIds: assigneesForTask.map((a) => a.id),
          assigneeDetails: assigneesForTask.map((a) => ({
            id: a.id,
            name: a.name,
            avatar: a.avatar,
          })),
          dueDate: dueDateFormatted,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return {
      data: formatted,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
        topLevelTotal,
        orphanSubtaskTotal,
        matchedSubtaskTotal: matchedGroupedSubtaskTotal,
        timezone: timeZone,
      },
    };
  }

  /**
   * Fetch a single task by ID within the actor's verified workspace,
   * strictly enforcing task visibility (404 if missing/deleted/wrong workspace, 403 if forbidden).
   */
  async getTaskById(taskId: string, actor: TaskAccessActor) {
    const {
      task,
      canManageAll,
      isTeamManagerOfTask,
      isCreator,
      isAssignee,
    } = await getAccessibleTask(taskId, actor);
    const timeZone = await getWorkspaceTimezone(actor.workspaceId);
    const isSubtask = Boolean(task.parentTaskId);

    const [teamRow, creatorRow, assigneeRows, parentRows, childRows] =
      await Promise.all([
        task.teamId
          ? db
              .select({ name: teams.name })
              .from(teams)
              .where(
                and(
                  eq(teams.id, task.teamId),
                  eq(teams.workspaceId, actor.workspaceId),
                ),
              )
              .limit(1)
          : Promise.resolve([]),
        task.createdById
          ? db
              .select({ name: users.name })
              .from(users)
              .where(eq(users.id, task.createdById))
              .limit(1)
          : Promise.resolve([]),
        db
          .select({
            userId: users.id,
            userName: users.name,
            userAvatar: users.avatar,
          })
          .from(taskAssignees)
          .innerJoin(users, eq(taskAssignees.userId, users.id))
          .where(eq(taskAssignees.taskId, task.id)),
        task.parentTaskId
          ? db
              .select()
              .from(tasks)
              .where(
                and(
                  eq(tasks.id, task.parentTaskId),
                  eq(tasks.workspaceId, actor.workspaceId),
                ),
              )
              .limit(1)
          : Promise.resolve([]),
        !isSubtask
          ? db
              .select({
                id: tasks.id,
                title: tasks.title,
                description: tasks.description,
                priority: tasks.priority,
                status: tasks.status,
                dueDate: tasks.dueDate,
                createdById: tasks.createdById,
                assigneeId: tasks.assigneeId,
                createdAt: tasks.createdAt,
                updatedAt: tasks.updatedAt,
              })
              .from(tasks)
              .where(
                and(
                  eq(tasks.workspaceId, actor.workspaceId),
                  eq(tasks.parentTaskId, task.id),
                ),
              )
              .orderBy(asc(tasks.createdAt))
          : Promise.resolve([]),
      ]);

    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

    // Parent context for sub-tasks (strict Rule #1: never leak parent due date or flag if !canViewParent)
    let parentTitle: string | null = null;
    let parentDueDateRaw: Date | null = null;
    let canViewParent = false;
    let parentOwnerAdmin = false;
    let isParentCreator = false;
    if (isSubtask && parentRows[0]) {
      const parent = parentRows[0];
      parentTitle = parent.title;
      parentDueDateRaw = parent.dueDate ?? null;
      const pAccess = await canActorViewTask(parent, actor);
      canViewParent = pAccess.canView;
      const pOwner = await isParentOwnerOrAdmin(parent, actor);
      parentOwnerAdmin = pOwner.allowed;
      isParentCreator = pOwner.isParentCreator;
    }

    const parentDueDate =
      canViewParent && parentDueDateRaw
        ? formatWorkspaceDateDDMMYYYY(
            toWorkspaceDateOnly(parentDueDateRaw, timeZone),
          )
        : null;
    const isAfterParentDueDate = canViewParent
      ? isSubtaskDueDateAfterParent(
          task.dueDate,
          task.status,
          parentDueDateRaw,
          timeZone,
        )
      : false;

    // Batch fetch child assignees for top-level tasks
    let formattedSubtasks: any[] = [];
    if (!isSubtask && childRows.length > 0) {
      const childIds = childRows.map((c) => c.id);
      const childAssignees = await db
        .select({
          taskId: taskAssignees.taskId,
          userId: users.id,
          userName: users.name,
          userAvatar: users.avatar,
        })
        .from(taskAssignees)
        .innerJoin(users, eq(taskAssignees.userId, users.id))
        .where(inArray(taskAssignees.taskId, childIds));

      const cMap = new Map<
        string,
        { id: string; name: string; avatar: string | null }[]
      >();
      for (const row of childAssignees) {
        if (!cMap.has(row.taskId)) cMap.set(row.taskId, []);
        cMap.get(row.taskId)!.push({
          id: row.userId,
          name: row.userName || "Unknown",
          avatar: row.userAvatar || null,
        });
      }

      formattedSubtasks = childRows.map((c) => {
        const list = cMap.get(c.id) || [];
        return {
          ...c,
          dueDate: c.dueDate ? formatter.format(new Date(c.dueDate)) : null,
          isAfterParentDueDate: isSubtaskDueDateAfterParent(
            c.dueDate,
            c.status,
            task.dueDate,
            timeZone,
          ),
          assignees: list.map((a) => a.name),
          assigneeIds: list.map((a) => a.id),
          assigneeDetails: list,
        };
      });
    }

    const canAddSubtask = !isSubtask
      ? (await isParentOwnerOrAdmin(task, actor)).allowed
      : false;

    // Rule #2: For sub-tasks, NO separate Team Manager rule — only Admin, sub-task creator/assignee, or parent creator/assignee
    const canEditTask = isSubtask
      ? canManageAll || isCreator || isAssignee || parentOwnerAdmin
      : canManageAll || isTeamManagerOfTask || isCreator || isAssignee;

    const isTaskAdmin = actor.permissions.includes("user_management");
    const canDeleteTask = isSubtask
      ? isTaskAdmin || isCreator || isParentCreator
      : isTaskAdmin || isCreator;

    return {
      id: task.id,
      title: task.title,
      description: task.description,
      priority: task.priority,
      status: task.status,
      teamId: task.teamId,
      teamName: teamRow[0]?.name || null,
      assigneeId: task.assigneeId,
      createdById: task.createdById,
      creatorName: creatorRow[0]?.name || "Unknown",
      dueDate: task.dueDate ? formatter.format(new Date(task.dueDate)) : null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      isSubtask,
      // Rule #1: Omit parentTaskId and parentDueDate when viewer cannot access parent
      parentTaskId: canViewParent ? task.parentTaskId : null,
      parentTitle,
      parentDueDate,
      isAfterParentDueDate,
      canViewParent,
      canAddSubtask,
      canEditTask,
      canDeleteTask,
      subtaskProgress: isSubtask
        ? null
        : computeSubtaskProgress(childRows.map((c) => c.status)),
      subtasks: isSubtask ? [] : formattedSubtasks,
      assignees: assigneeRows.map((a) => a.userName || "Unknown"),
      assigneeIds: assigneeRows.map((a) => a.userId),
      assigneeDetails: assigneeRows.map((a) => ({
        id: a.userId,
        name: a.userName || "Unknown",
        avatar: a.userAvatar || null,
      })),
    };
  }

  /**
   * List active members in the caller's workspace (for assigning sub-tasks — Rule #2).
   */
  async getAssignableMembers(workspaceId: string) {
    return db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
        teamId: workspaceMembers.teamId,
        teamName: teams.name,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, "Active"),
        ),
      )
      .orderBy(asc(users.name));
  }

  /**
   * Create a one-level sub-task under a top-level parent task.
   * Allowed: parent creator, parent assignees, or Admin (user_management).
   * Assignees may be any active workspace member.
   */
  async createSubtask(
    parentTaskId: string,
    input: CreateSubtaskInput,
    actor: TaskAccessActor,
    ipAddress?: string,
  ) {
    const title = String(input.title || "").trim();
    if (!title) {
      throw new AppError("Sub-task title is required", 400, "INVALID_TITLE");
    }

    const statusMap: Record<
      string,
      "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE" | "CANCELLED" | "ON_HOLD"
    > = {
      Todo: "TODO",
      TODO: "TODO",
      "In progress": "IN_PROGRESS",
      "In Progress": "IN_PROGRESS",
      IN_PROGRESS: "IN_PROGRESS",
      Review: "REVIEW",
      REVIEW: "REVIEW",
      Done: "DONE",
      DONE: "DONE",
      "On Hold": "ON_HOLD",
      "On hold": "ON_HOLD",
      ON_HOLD: "ON_HOLD",
      Cancelled: "CANCELLED",
      CANCELLED: "CANCELLED",
    };

    const priorityMap: Record<string, "LOW" | "MEDIUM" | "HIGH" | "URGENT"> = {
      Low: "LOW",
      LOW: "LOW",
      Medium: "MEDIUM",
      MEDIUM: "MEDIUM",
      High: "HIGH",
      HIGH: "HIGH",
      Urgent: "URGENT",
      URGENT: "URGENT",
    };

    const uniqueAssigneeIds = Array.from(
      new Set((input.assigneeIds || []).filter(Boolean)),
    );
    if (uniqueAssigneeIds.length > 0) {
      await assertActiveAssigneesInWorkspace(
        uniqueAssigneeIds,
        actor.workspaceId,
      );
    }

    const timeZone = await getWorkspaceTimezone(actor.workspaceId);
    let parsedDueDate: Date | null = null;
    if (input.dueDate) {
      let dateStr = input.dueDate;
      if (input.dueDate.includes("/")) {
        const parts = input.dueDate.split("/");
        if (parts.length === 3) {
          const [day, month, yearRaw] = parts.map(Number);
          const year = yearRaw < 100 ? yearRaw + 2000 : yearRaw;
          dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        }
      }
      const dt = getUTCFromLocal(dateStr, "00:00", timeZone);
      if (dt && !isNaN(dt.getTime())) parsedDueDate = dt;
    }

    const subtaskId = uuidv4();
    const mappedStatus = statusMap[input.status || "TODO"] || "TODO";
    const mappedPriority = priorityMap[input.priority || "MEDIUM"] || "MEDIUM";
    let parentTitle = "";
    let parentDueDateForCheck: Date | null = null;

    await db.transaction(async (tx) => {
      // Lock parent row to prevent concurrent 2-level races
      const [parentLockRows] = (await tx.execute(
        sql`SELECT id, title, team_id, created_by_id, assignee_id, parent_task_id, workspace_id, due_date FROM tasks WHERE id = ${parentTaskId} AND workspace_id = ${actor.workspaceId} FOR UPDATE`,
      )) as any;
      const parentRaw = parentLockRows?.[0];
      if (!parentRaw) {
        throw new AppError("Parent task not found", 404, "TASK_NOT_FOUND");
      }
      if (parentRaw.parent_task_id) {
        throw new AppError(
          "Sub-tasks can only be one level deep (cannot add a sub-task under another sub-task)",
          400,
          "ONE_LEVEL_ONLY",
        );
      }

      const rawParentDue = parentRaw.due_date;
      let parsedParentDue: Date | null = null;
      if (rawParentDue instanceof Date) {
        parsedParentDue = isNaN(rawParentDue.getTime()) ? null : rawParentDue;
      } else if (typeof rawParentDue === "string" && rawParentDue.trim()) {
        const s = rawParentDue.trim();
        const iso =
          /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) &&
          !/[zZ]|[+-]\d{2}:\d{2}$/.test(s)
            ? s.replace(" ", "T") + "Z"
            : s;
        const dt = new Date(iso);
        parsedParentDue = isNaN(dt.getTime()) ? null : dt;
      }

      const parentTask = {
        id: parentRaw.id,
        title: parentRaw.title,
        teamId: parentRaw.team_id,
        createdById: parentRaw.created_by_id,
        assigneeId: parentRaw.assignee_id,
        parentTaskId: parentRaw.parent_task_id,
        workspaceId: parentRaw.workspace_id,
        dueDate: parsedParentDue,
      } as typeof tasks.$inferSelect;
      parentTitle = parentTask.title;
      parentDueDateForCheck = parentTask.dueDate ?? null;

      // Rule #2: ONLY parent creator, parent assignees, or Admin (no Team Manager rule)
      const ownerCheck = await isParentOwnerOrAdmin(parentTask, actor, tx);
      if (!ownerCheck.allowed) {
        throw new AppError(
          "Only the parent task creator, parent assignees, or an Admin can add sub-tasks",
          403,
          "FORBIDDEN",
        );
      }

      await tx.insert(tasks).values({
        id: subtaskId,
        title,
        description: input.description || null,
        priority: mappedPriority,
        status: mappedStatus,
        dueDate: parsedDueDate,
        workspaceId: actor.workspaceId,
        teamId: parentTask.teamId,
        assigneeId: uniqueAssigneeIds[0] || null,
        createdById: actor.id,
        parentTaskId: parentTask.id,
      });

      if (uniqueAssigneeIds.length > 0) {
        await tx.insert(taskAssignees).values(
          uniqueAssigneeIds.map((uId) => ({
            taskId: subtaskId,
            userId: uId,
          })),
        );
      }

      const teamName = await resolveTeamName(
        tx,
        parentTask.teamId,
        actor.workspaceId,
      );
      const assigneeNames = await resolveUserNamesByIds(tx, uniqueAssigneeIds);

      // History on the sub-task itself
      await activityService.logActivity(
        {
          userId: actor.id,
          workspaceId: actor.workspaceId,
          action: "Create",
          actionTitle: `created sub-task "${title}" under "${parentTitle}"`,
          entityType: "task",
          entityId: subtaskId,
          details: {
            taskTitle: title,
            parentTaskId: parentTask.id,
            parentTitle,
            source: "subtasks",
            changes: buildCreateTaskChanges({
              title,
              description: input.description ?? null,
              status: formatTaskStatusLabel(mappedStatus),
              priority: formatTaskPriorityLabel(mappedPriority),
              dueDate: formatDueDateForHistory(parsedDueDate, timeZone),
              team: teamName,
              assignees: assigneeNames,
            }),
          },
          ipAddress,
        },
        tx,
      );

      // Summary history on the parent task
      await activityService.logActivity(
        {
          userId: actor.id,
          workspaceId: actor.workspaceId,
          action: "Update",
          actionTitle: `added sub-task "${title}"`,
          entityType: "task",
          entityId: parentTask.id,
          details: {
            taskTitle: parentTitle,
            subtaskId,
            subtaskTitle: title,
            source: "subtasks",
          },
          ipAddress,
        },
        tx,
      );
    });

    // Rule #6: Reuse existing task.assigned notification
    const notifyIds = uniqueAssigneeIds.filter((id) => id !== actor.id);
    if (notifyIds.length > 0) {
      void notificationService
        .dispatch({
          workspaceId: actor.workspaceId,
          recipientIds: notifyIds,
          actorId: actor.id,
          type: "task.assigned",
          title: `Sub-task assigned: ${title}`,
          body: `Sub-task of "${parentTitle}" · Priority: ${formatTaskPriorityLabel(mappedPriority)}`,
          entityType: "task",
          entityId: subtaskId,
          linkUrl: `/dashboard/tasks?taskId=${subtaskId}`,
          ctaLabel: "Open Sub-task",
        })
        .catch((err) =>
          console.error(
            "Sub-task assign notification failed:",
            err?.message || err,
          ),
        );
    }

    const warnings: string[] = [];
    if (
      isSubtaskDueDateAfterParent(
        parsedDueDate,
        mappedStatus,
        parentDueDateForCheck,
        timeZone,
      ) &&
      parentDueDateForCheck
    ) {
      warnings.push(
        buildAfterParentDueDateWarning(parentDueDateForCheck, timeZone),
      );
    }

    const created = await this.getTaskById(subtaskId, actor);
    return {
      success: true,
      data: created,
      ...(warnings.length > 0 ? { warning: warnings.join(" "), warnings } : {}),
    };
  }

  /**
   * Preview how many sub-tasks and comments will be deleted with a task.
   */
  async getDeletePreview(taskId: string, actor: TaskAccessActor) {
    const { task, canManageAll, isCreator } = await getAccessibleTask(
      taskId,
      actor,
    );

    let isParentCreator = false;
    if (task.parentTaskId) {
      const [p] = await db
        .select({ createdById: tasks.createdById })
        .from(tasks)
        .where(
          and(
            eq(tasks.id, task.parentTaskId),
            eq(tasks.workspaceId, actor.workspaceId),
          ),
        )
        .limit(1);
      isParentCreator = p?.createdById === actor.id;
    }

    const canDelete =
      canManageAll || isCreator || (Boolean(task.parentTaskId) && isParentCreator);
    if (!canDelete) {
      throw new AppError(
        "You don't have permission to delete this task",
        403,
        "FORBIDDEN",
      );
    }

    const childRows = task.parentTaskId
      ? []
      : await db
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(
              eq(tasks.workspaceId, actor.workspaceId),
              eq(tasks.parentTaskId, taskId),
            ),
          );
    const childIds = childRows.map((c) => c.id);

    const [parentCommentRow] = await db
      .select({ cnt: count() })
      .from(taskComments)
      .where(eq(taskComments.taskId, taskId));

    let subtaskCommentCount = 0;
    if (childIds.length > 0) {
      const [childCommentRow] = await db
        .select({ cnt: count() })
        .from(taskComments)
        .where(inArray(taskComments.taskId, childIds));
      subtaskCommentCount = Number(childCommentRow?.cnt ?? 0);
    }

    const parentCommentCount = Number(parentCommentRow?.cnt ?? 0);

    const affectedIds = [taskId, ...childIds];
    const [attUsageRow] = await db
      .select({
        cnt: count(),
        bytes: sql<number>`COALESCE(SUM(${taskAttachments.sizeBytes}), 0)`,
      })
      .from(taskAttachments)
      .where(
        and(
          eq(taskAttachments.workspaceId, actor.workspaceId),
          inArray(taskAttachments.taskId, affectedIds),
        ),
      );

    return {
      isSubtask: Boolean(task.parentTaskId),
      subtaskCount: childIds.length,
      parentCommentCount,
      subtaskCommentCount,
      totalCommentsLost: parentCommentCount + subtaskCommentCount,
      attachmentCount: Number(attUsageRow?.cnt ?? 0),
      attachmentBytes: Number(attUsageRow?.bytes ?? 0),
    };
  }

  /**
   * Create a new task
   */
  async createTask(
    input: CreateTaskInput,
    workspaceId: string,
    createdById: string,
    userPermissions: string[],
    ipAddress?: string,
  ) {
    const {
      title,
      description,
      priority,
      status,
      teamId,
      assigneeIds,
      dueDate,
    } = input;

    const canManageAll = userPermissions.includes("user_management");
    const canManageTeam = userPermissions.includes("team_management");

    // 1. Fetch member context
    const [memberData] = await db
      .select({ teamId: workspaceMembers.teamId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, createdById),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    const userTeamId = memberData?.teamId || null;
    let finalAssigneeIds = assigneeIds;
    let finalTeamId = teamId;

    if (!canManageAll) {
      if (canManageTeam && userTeamId) {
        finalTeamId = teamId && teamId === userTeamId ? teamId : userTeamId;
      } else {
        finalAssigneeIds = [createdById];
        finalTeamId = userTeamId || teamId;
      }
    }

    if (finalTeamId) {
      await assertTeamInWorkspace(finalTeamId, workspaceId);
    }

    if (finalAssigneeIds?.length) {
      finalAssigneeIds = Array.from(new Set(finalAssigneeIds));
      await assertAssigneesInWorkspace(finalAssigneeIds, workspaceId);
    }

    const taskId = uuidv4();

    // 2. Resolve workspace timezone for date parsing
    const timeZone = await getWorkspaceTimezone(workspaceId);
    let parsedDueDate: Date | null = null;
    if (dueDate) {
      // Try to parse as DD/MM/YYYY or YYYY-MM-DD
      let dateStr = dueDate;
      if (dueDate.includes("/")) {
        const parts = dueDate.split("/");
        if (parts.length === 3) {
          // Format: DD/MM/YYYY or DD/MM/YY
          let [day, month, year] = parts.map(Number);
          if (year < 100) year += 2000;
          // Rebuild as YYYY-MM-DD
          dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        }
      }
      // Now convert workspace-local date to UTC at midnight
      parsedDueDate = getUTCFromLocal(dateStr, "00:00", timeZone);
    }

    // 3. Map status and priority to enum values
    const statusMap: Record<
      string,
      "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE" | "CANCELLED" | "ON_HOLD"
    > = {
      Todo: "TODO",
      TODO: "TODO",
      "In progress": "IN_PROGRESS",
      "In Progress": "IN_PROGRESS",
      IN_PROGRESS: "IN_PROGRESS",
      Review: "REVIEW",
      REVIEW: "REVIEW",
      Done: "DONE",
      DONE: "DONE",
      "On Hold": "ON_HOLD",
      "On hold": "ON_HOLD",
      ON_HOLD: "ON_HOLD",
      Cancelled: "CANCELLED",
      CANCELLED: "CANCELLED",
    };

    const priorityMap: Record<string, "LOW" | "MEDIUM" | "HIGH" | "URGENT"> = {
      Low: "LOW",
      LOW: "LOW",
      Medium: "MEDIUM",
      MEDIUM: "MEDIUM",
      High: "HIGH",
      HIGH: "HIGH",
      Urgent: "URGENT",
      URGENT: "URGENT",
    };

    const mappedPriority = priorityMap[priority] || "MEDIUM";
    const mappedStatus = statusMap[status] || "TODO";

    // 4. Insert task, assignees, and initial history entry inside ONE transaction
    await db.transaction(async (tx) => {
      await tx.insert(tasks).values({
        id: taskId,
        title,
        description: description || null,
        priority: mappedPriority,
        status: mappedStatus,
        teamId: finalTeamId || null,
        assigneeId: finalAssigneeIds?.[0] || null,
        createdById,
        workspaceId,
        dueDate: parsedDueDate,
      });

      if (finalAssigneeIds?.length) {
        await tx
          .insert(taskAssignees)
          .values(finalAssigneeIds.map((userId) => ({ taskId, userId })));
      }

      const teamName = await resolveTeamName(tx, finalTeamId, workspaceId);
      const assigneeNames = await resolveUserNamesByIds(
        tx,
        finalAssigneeIds || [],
      );
      const statusLabel = formatTaskStatusLabel(mappedStatus);
      const priorityLabel = formatTaskPriorityLabel(mappedPriority);
      const dueDateLabel = formatDueDateForHistory(parsedDueDate, timeZone);

      const snapshot = {
        title,
        description: description || null,
        status: statusLabel,
        priority: priorityLabel,
        dueDate: dueDateLabel,
        team: teamName,
        assignees: assigneeNames,
      };

      await activityService.logActivity(
        {
          userId: createdById,
          workspaceId,
          action: "Create",
          actionTitle: `created task "${title}"`,
          entityType: "task",
          entityId: taskId,
          details: {
            taskTitle: title,
            source: "tasks",
            priority: priorityLabel,
            status: statusLabel,
            teamId: finalTeamId || null,
            team: teamName,
            dueDate: dueDateLabel,
            assignees: assigneeNames,
            changes: buildCreateTaskChanges(snapshot),
          },
          ipAddress,
        },
        tx,
      );
    });

    // 6. Dispatch unified task.assigned notification (in-app + branded email_outbox; no duplicate email)
    const notifyAssignees = (finalAssigneeIds || []).filter(
      (id) => id && id !== createdById,
    );
    if (notifyAssignees.length > 0) {
      const dueLabel = dueDate ? ` (due ${dueDate})` : "";
      void notificationService
        .dispatch({
          workspaceId,
          recipientIds: notifyAssignees,
          actorId: createdById,
          type: "task.assigned",
          priority: mappedPriority === "URGENT" ? "high" : "normal",
          title: `New task assigned: ${title}`,
          body: description
            ? `${description.slice(0, 220)}${dueLabel}`
            : `You were assigned this task${dueLabel}.`,
          entityType: "task",
          entityId: taskId,
          linkUrl: `/dashboard/tasks?taskId=${taskId}`,
          dedupeKeyPrefix: `task_assigned:${taskId}`,
          ctaLabel: "Open Task",
        })
        .catch((err) =>
          console.error(
            "Task assigned notification failed:",
            err?.message || err,
          ),
        );
    }

    return { success: true, taskId };
  }

  // Refactored helper to send emails with timezone-aware date formatting
  private async sendAssignmentEmails(
    userIds: string[] | undefined,
    creatorId: string,
    workspaceId: string,
    title: string,
    desc?: string,
    dueDate?: string,
  ) {
    if (!userIds?.length) return;

    // Resolve workspace timezone once for all emails
    const timeZone = await getWorkspaceTimezone(workspaceId);

    // 1. Fetch relational data
    const [assignees, creator, workspace] = await Promise.all([
      db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(users)
        .where(inArray(users.id, userIds)),
      db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, creatorId))
        .limit(1),
      db
        .select({ name: workspaces.name })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1),
    ]);

    const creatorName = creator[0]?.name || "A team member";
    const workspaceName = workspace[0]?.name || "Workspace";

    // 2. Format due date using workspace timezone
    let formattedDueDate = "Not set";
    if (dueDate) {
      // Try to parse the dueDate string (which may be DD/MM/YYYY or YYYY-MM-DD)
      let dateStr = dueDate;
      if (dueDate.includes("/")) {
        const parts = dueDate.split("/");
        if (parts.length === 3) {
          let [day, month, year] = parts.map(Number);
          if (year < 100) year += 2000;
          dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        }
      }
      // Convert to Date object using workspace timezone? For email, we just want a readable string.
      // Use Intl.DateTimeFormat with workspace timezone.
      const parsedDate = new Date(dateStr + "T00:00:00Z"); // Treat as UTC midnight, but we want workspace timezone display
      // Actually we want to display the date as it appears in the workspace.
      // We can just format the date string directly without timezone conversion, since the date is already local.
      // But to be safe, we'll use Intl.DateTimeFormat with the workspace timezone.
      // However, the dueDate we have is just a string; we don't know the original timezone.
      // The best approach: we stored the dueDate in DB as UTC, but we don't have the DB value here.
      // We'll just use the given string and format it in a clean DD/MM/YYYY format.
      // This will be consistent with what the user sees.
      // So we can simply do: format the string as DD/MM/YYYY if it's not already.
      // But we need to handle both formats.
      if (dueDate.includes("/")) {
        // Already in DD/MM/YYYY format, keep as is.
        formattedDueDate = dueDate;
      } else {
        // Assume YYYY-MM-DD, convert to DD/MM/YYYY
        const parts = dueDate.split("-");
        if (parts.length === 3) {
          const [year, month, day] = parts;
          formattedDueDate = `${day}/${month}/${year}`;
        } else {
          formattedDueDate = dueDate;
        }
      }
    }

    // 3. Queue task assignment emails in persistent email_outbox (non-blocking)
    for (const assignee of assignees) {
      void emailService
        .sendTaskAssignmentEmail(
          assignee.email,
          assignee.name,
          title,
          desc || "",
          creatorName,
          formattedDueDate,
          workspaceName,
          {
            workspaceId,
            senderId: creatorId,
            recipientUserId: assignee.id,
          },
        )
        .catch((error) => {
          console.error(
            `🔴 Email queue failed for user ${assignee.email}:`,
            error?.message || error,
          );
        });
    }
  }

  /**
   * Update a task
   */
  async updateTask(
    taskId: string,
    input: UpdateTaskInput,
    userId: string,
    userPermissions: string[],
    workspaceId: string,
    userTeamId?: string | null,
    ipAddress?: string,
  ) {
    // 1. Verify task belongs to workspace and actor can view/edit it
    const {
      task,
      canManageAll,
      isTeamManagerOfTask,
      isCreator,
      isAssignee,
    } = await getAccessibleTask(taskId, {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    });

    // Disallow changing parentTaskId via generic update (keeps one-level hierarchy intact)
    if (
      input.parentTaskId !== undefined &&
      input.parentTaskId !== task.parentTaskId
    ) {
      throw new AppError(
        "Changing a task's parent is not allowed",
        400,
        "INVALID_REPARENT",
      );
    }

    const isSubtask = Boolean(task.parentTaskId);
    let parentOwnerAllowed = false;
    let parentTitle: string | null = null;
    let parentRowForCheck: typeof tasks.$inferSelect | null = null;
    let canViewParentForWarning = false;
    if (isSubtask && task.parentTaskId) {
      const [pRow] = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.id, task.parentTaskId),
            eq(tasks.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      if (pRow) {
        parentRowForCheck = pRow;
        parentTitle = pRow.title;
        const actorCtx = {
          id: userId,
          workspaceId,
          permissions: userPermissions,
          teamId: userTeamId,
        };
        parentOwnerAllowed = (await isParentOwnerOrAdmin(pRow, actorCtx))
          .allowed;
        canViewParentForWarning = (await canActorViewTask(pRow, actorCtx))
          .canView;
      }
    }

    // Rule #2: For sub-tasks, NO separate Team Manager rule — only Admin, sub-task creator/assignee, or parent creator/assignee
    const canEdit = isSubtask
      ? canManageAll || isCreator || isAssignee || parentOwnerAllowed
      : canManageAll || isTeamManagerOfTask || isCreator || isAssignee;
    if (!canEdit) {
      throw new AppError(
        "You don't have permission to edit this task",
        403,
        "FORBIDDEN",
      );
    }

    // 2. Validate teamId and assigneeIds belong to this workspace
    if (input.teamId) {
      await assertTeamInWorkspace(input.teamId, workspaceId);
    }
    if (input.assigneeIds?.length) {
      if (isSubtask) {
        await assertActiveAssigneesInWorkspace(input.assigneeIds, workspaceId);
      } else {
        await assertAssigneesInWorkspace(input.assigneeIds, workspaceId);
      }
    }

    // 3. Role-Based Access Controls
    if (input.teamId && !canManageAll) {
      if (isTeamManagerOfTask && input.teamId !== userTeamId) {
        delete input.teamId;
      } else if (!isTeamManagerOfTask && input.teamId !== task.teamId) {
        delete input.teamId;
      }
    }

    if (input.assigneeIds && !isSubtask && !canManageAll && !isTeamManagerOfTask) {
      input.assigneeIds = [userId];
    }

    // 3. Schema-Aligned Mapping
    const statusMap: Record<
      string,
      "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE" | "CANCELLED" | "ON_HOLD"
    > = {
      Todo: "TODO",
      TODO: "TODO",
      "In progress": "IN_PROGRESS",
      "In Progress": "IN_PROGRESS",
      IN_PROGRESS: "IN_PROGRESS",
      Review: "REVIEW",
      REVIEW: "REVIEW",
      Done: "DONE",
      DONE: "DONE",
      "On Hold": "ON_HOLD",
      "On hold": "ON_HOLD",
      ON_HOLD: "ON_HOLD",
      Cancelled: "CANCELLED",
      CANCELLED: "CANCELLED",
    };

    const priorityMap: Record<string, "LOW" | "MEDIUM" | "HIGH" | "URGENT"> = {
      Low: "LOW",
      LOW: "LOW",
      Medium: "MEDIUM",
      MEDIUM: "MEDIUM",
      High: "HIGH",
      HIGH: "HIGH",
      Urgent: "URGENT",
      URGENT: "URGENT",
    };

    // 4. Construct update payload
    const updateData: any = {};
    if (input.title) updateData.title = input.title;
    if (input.description !== undefined)
      updateData.description = input.description;
    if (input.priority)
      updateData.priority = priorityMap[input.priority] || "MEDIUM";

    if (input.status)
      updateData.status = statusMap[input.status] || task.status;

    if (input.teamId !== undefined) updateData.teamId = input.teamId;

    const timeZone = await getWorkspaceTimezone(workspaceId);

    // 6. Parse dueDate with workspace timezone
    if (input.dueDate !== undefined) {
      if (!input.dueDate) {
        updateData.dueDate = null;
      } else {
        let dateStr = input.dueDate;
        if (input.dueDate.includes("/")) {
          const parts = input.dueDate.split("/");
          if (parts.length === 3) {
            const [day, month, yearRaw] = parts.map(Number);
            const year = yearRaw < 100 ? yearRaw + 2000 : yearRaw;
            dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          }
        }
        const parsedDueDate = getUTCFromLocal(dateStr, "00:00", timeZone);
        updateData.dueDate =
          parsedDueDate && !isNaN(parsedDueDate.getTime())
            ? parsedDueDate
            : null;
      }
    }

    // 5 & 7. Update task, assignees, and record exact old -> new history inside ONE transaction
    const canUpdateAssignees =
      input.assigneeIds !== undefined &&
      (isSubtask
        ? canManageAll || isCreator || parentOwnerAllowed
        : canManageAll || isTeamManagerOfTask || isCreator);
    const nextUniqueAssigneeIds = canUpdateAssignees
      ? Array.from(new Set(input.assigneeIds))
      : null;
    if (nextUniqueAssigneeIds !== null) {
      updateData.assigneeId =
        nextUniqueAssigneeIds.length > 0 ? nextUniqueAssigneeIds[0] : null;
    }

    let capturedChanges: ReturnType<typeof buildTaskDiff> = [];
    let capturedOldAssigneeIds: string[] = [];
    let capturedTitle = task.title;

    await db.transaction(async (tx) => {
      const oldAssigneeIds = await getTaskAssigneeIds(
        tx,
        taskId,
        task.assigneeId,
      );
      capturedOldAssigneeIds = oldAssigneeIds;
      const oldTeamName = await resolveTeamName(tx, task.teamId, workspaceId);
      const oldAssigneeNames = await resolveUserNamesByIds(tx, oldAssigneeIds);

      if (nextUniqueAssigneeIds !== null) {
        await tx
          .delete(taskAssignees)
          .where(eq(taskAssignees.taskId, taskId));
        if (nextUniqueAssigneeIds.length > 0) {
          await tx
            .insert(taskAssignees)
            .values(
              nextUniqueAssigneeIds.map((uId) => ({ taskId, userId: uId })),
            );
        }
      }

      if (Object.keys(updateData).length > 0) {
        await tx
          .update(tasks)
          .set(updateData)
          .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)));
      }

      const finalTeamId =
        updateData.teamId !== undefined ? updateData.teamId : task.teamId;
      const newTeamName =
        finalTeamId === task.teamId
          ? oldTeamName
          : await resolveTeamName(tx, finalTeamId, workspaceId);
      const newAssigneeNames =
        nextUniqueAssigneeIds !== null
          ? await resolveUserNamesByIds(tx, nextUniqueAssigneeIds)
          : oldAssigneeNames;

      const beforeSnapshot = {
        title: task.title,
        description: task.description ?? null,
        status: formatTaskStatusLabel(task.status),
        priority: formatTaskPriorityLabel(task.priority),
        dueDate: formatDueDateForHistory(task.dueDate, timeZone),
        team: oldTeamName,
        assignees: oldAssigneeNames,
      };
      const afterSnapshot = {
        title: updateData.title ?? task.title,
        description:
          updateData.description !== undefined
            ? updateData.description
            : (task.description ?? null),
        status: formatTaskStatusLabel(updateData.status ?? task.status),
        priority: formatTaskPriorityLabel(updateData.priority ?? task.priority),
        dueDate:
          updateData.dueDate !== undefined
            ? formatDueDateForHistory(updateData.dueDate, timeZone)
            : formatDueDateForHistory(task.dueDate, timeZone),
        team: newTeamName,
        assignees: newAssigneeNames,
      };

      const changes = buildTaskDiff(beforeSnapshot, afterSnapshot);
      capturedChanges = changes;
      capturedTitle = afterSnapshot.title;
      if (changes.length > 0) {
        const taskTitle = afterSnapshot.title;
        const { action, actionTitle } = summarizeTaskUpdateTitle(
          taskTitle,
          changes,
        );
        const statusChange = changes.find((c) => c.field === "status");
        const dueDateChange = changes.find((c) => c.field === "dueDate");

        await activityService.logActivity(
          {
            userId,
            workspaceId,
            action,
            actionTitle,
            entityType: "task",
            entityId: taskId,
            details: {
              taskTitle,
              source: "tasks",
              changes,
              ...(statusChange
                ? {
                    oldStatus: statusChange.oldValue,
                    newStatus: statusChange.newValue,
                  }
                : {}),
              ...(dueDateChange
                ? {
                    oldDueDate: dueDateChange.oldValue,
                    newDueDate: dueDateChange.newValue,
                  }
                : {}),
            },
            ipAddress,
          },
          tx,
        );
      }
    });

    // Notify assignees + creator (excluding actor; team managers excluded unless participant)
    if (capturedChanges.length > 0) {
      const oldSet = new Set(capturedOldAssigneeIds);
      const addedAssignees =
        nextUniqueAssigneeIds !== null
          ? nextUniqueAssigneeIds.filter(
              (id) => !oldSet.has(id) && id !== userId,
            )
          : [];

      if (addedAssignees.length > 0) {
        void notificationService
          .dispatch({
            workspaceId,
            recipientIds: addedAssignees,
            actorId: userId,
            type: "task.assigned",
            title: `Task assigned to you: ${capturedTitle}`,
            body: `You were added as an assignee on this task.`,
            entityType: "task",
            entityId: taskId,
            linkUrl: `/dashboard/tasks?taskId=${taskId}`,
            ctaLabel: "Open Task",
          })
          .catch((err) =>
            console.error(
              "Task re-assign notification failed:",
              err?.message || err,
            ),
          );
      }

      const addedSet = new Set(addedAssignees);
      const participantIds = (
        await notificationService.getTaskParticipantIds(
          taskId,
          workspaceId,
          userId,
        )
      ).filter((id) => !addedSet.has(id));

      if (participantIds.length > 0) {
        const statusChange = capturedChanges.find((c) => c.field === "status");
        const isOnlyOrIncludesStatus = Boolean(statusChange);
        const notifType = isOnlyOrIncludesStatus
          ? "task.status_changed"
          : "task.updated";
        const summary =
          capturedChanges.length === 1 && statusChange
            ? `Moved from ${statusChange.oldValue} to ${statusChange.newValue}`
            : capturedChanges.length === 1
              ? `Updated ${capturedChanges[0].label.toLowerCase()}`
              : `Updated ${capturedChanges.length} fields`;

        void notificationService
          .dispatch({
            workspaceId,
            recipientIds: participantIds,
            actorId: userId,
            type: notifType,
            title: statusChange
              ? `Status changed: ${capturedTitle}`
              : `Task updated: ${capturedTitle}`,
            body: summary,
            entityType: "task",
            entityId: taskId,
            linkUrl: `/dashboard/tasks?taskId=${taskId}`,
            ctaLabel: "Open Task",
          })
          .catch((err) =>
            console.error(
              "Task update notification failed:",
              err?.message || err,
            ),
          );
      }
    }

    // Log concise summary on parent when a sub-task status changes
    const statusChangeForParent = capturedChanges.find(
      (c) => c.field === "status",
    );
    if (isSubtask && task.parentTaskId && statusChangeForParent) {
      const actionText =
        updateData.status === "DONE"
          ? `completed sub-task "${capturedTitle}"`
          : `moved sub-task "${capturedTitle}" to ${statusChangeForParent.newValue}`;
      await activityService.logActivity({
        userId,
        workspaceId,
        action: "Status",
        actionTitle: actionText,
        entityType: "task",
        entityId: task.parentTaskId,
        details: {
          taskTitle: parentTitle || "",
          subtaskId: taskId,
          subtaskTitle: capturedTitle,
          oldStatus: statusChangeForParent.oldValue,
          newStatus: statusChangeForParent.newValue,
          source: "subtasks",
        },
        ipAddress,
      });
    }

    // Rule #5 & due-date warnings (never block; never leak parent due date if viewer cannot access parent)
    let openSubtasks = 0;
    let lateSubtaskCount = 0;
    const warnings: string[] = [];

    if (!isSubtask && updateData.status === "DONE") {
      const pMap = await getSubtaskProgressMap([taskId], workspaceId);
      const prog = pMap.get(taskId);
      if (prog && prog.open > 0) {
        openSubtasks = prog.open;
        warnings.push(
          `Marked as Done with ${prog.open} open sub-task${prog.open === 1 ? "" : "s"} remaining.`,
        );
      }
    }

    const nextDueDate =
      updateData.dueDate !== undefined ? updateData.dueDate : task.dueDate;
    const nextStatus = updateData.status ?? task.status;

    if (
      !isSubtask &&
      updateData.dueDate !== undefined &&
      nextDueDate
    ) {
      lateSubtaskCount = await countOpenSubtasksAfterParentDate(
        taskId,
        nextDueDate,
        workspaceId,
        timeZone,
      );
      if (lateSubtaskCount > 0) {
        warnings.push(buildEarlierThanSubtasksWarning(lateSubtaskCount));
      }
    }

    if (
      isSubtask &&
      canViewParentForWarning &&
      parentRowForCheck?.dueDate &&
      (updateData.dueDate !== undefined || updateData.status !== undefined) &&
      isSubtaskDueDateAfterParent(
        nextDueDate,
        nextStatus,
        parentRowForCheck.dueDate,
        timeZone,
      )
    ) {
      warnings.push(
        buildAfterParentDueDateWarning(parentRowForCheck.dueDate, timeZone),
      );
    }

    return {
      success: true,
      ...(openSubtasks > 0 ? { openSubtasks } : {}),
      ...(lateSubtaskCount > 0 ? { lateSubtaskCount } : {}),
      ...(warnings.length > 0 ? { warning: warnings.join(" "), warnings } : {}),
    };
  }

  /**
   * Delete a task
   */
  async deleteTask(
    taskId: string,
    userId: string,
    userPermissions: string[],
    workspaceId: string,
    userTeamId?: string | null,
    ipAddress?: string,
  ) {
    const { task, canManageAll, isCreator } = await getAccessibleTask(taskId, {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    });

    const isSubtask = Boolean(task.parentTaskId);
    let parentCreatorId: string | null = null;
    let parentTitle: string | null = null;
    if (isSubtask && task.parentTaskId) {
      const [p] = await db
        .select({ createdById: tasks.createdById, title: tasks.title })
        .from(tasks)
        .where(
          and(
            eq(tasks.id, task.parentTaskId),
            eq(tasks.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      parentCreatorId = p?.createdById ?? null;
      parentTitle = p?.title ?? null;
    }

    const isTaskAdmin = userPermissions.includes("user_management");
    const canDelete =
      isTaskAdmin ||
      isCreator ||
      (isSubtask && parentCreatorId === userId);

    if (!canDelete) {
      throw new AppError(
        "You don't have permission to delete this task",
        403,
        "FORBIDDEN",
      );
    }

    const timeZone = await getWorkspaceTimezone(workspaceId);
    const attachmentKeysToDelete: string[] = [];

    await db.transaction(async (tx) => {
      const teamName = await resolveTeamName(tx, task.teamId, workspaceId);
      const assigneeIds = await getTaskAssigneeIds(tx, taskId, task.assigneeId);
      const assigneeNames = await resolveUserNamesByIds(tx, assigneeIds);

      // Capture child count/titles and comments lost BEFORE cascade delete
      const childRows = !isSubtask
        ? await tx
            .select({ id: tasks.id, title: tasks.title })
            .from(tasks)
            .where(
              and(
                eq(tasks.workspaceId, workspaceId),
                eq(tasks.parentTaskId, taskId),
              ),
            )
        : [];
      const affectedTaskIds = [taskId, ...childRows.map((c) => c.id)];
      const attRows = await tx
        .select({ storageKey: taskAttachments.storageKey })
        .from(taskAttachments)
        .where(
          and(
            eq(taskAttachments.workspaceId, workspaceId),
            inArray(taskAttachments.taskId, affectedTaskIds),
          ),
        );
      for (const a of attRows) {
        if (a.storageKey) attachmentKeysToDelete.push(a.storageKey);
      }

      const [pCommentRow] = await tx
        .select({ cnt: count() })
        .from(taskComments)
        .where(eq(taskComments.taskId, taskId));
      let childComments = 0;
      if (childRows.length > 0) {
        const [cRow] = await tx
          .select({ cnt: count() })
          .from(taskComments)
          .where(inArray(taskComments.taskId, childRows.map((c) => c.id)));
        childComments = Number(cRow?.cnt ?? 0);
      }

      const childIds = childRows.map((c) => c.id);
      if (childIds.length > 0) {
        await tx
          .delete(taskAssignees)
          .where(inArray(taskAssignees.taskId, childIds));
        await tx
          .delete(tasks)
          .where(
            and(
              eq(tasks.workspaceId, workspaceId),
              inArray(tasks.id, childIds),
            ),
          );
      }

      await tx.delete(taskAssignees).where(eq(taskAssignees.taskId, taskId));
      await tx
        .delete(tasks)
        .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)));

      // Save Delete history in the exact same transaction as task deletion
      const snapshot = {
        title: task.title,
        description: task.description ?? null,
        status: formatTaskStatusLabel(task.status),
        priority: formatTaskPriorityLabel(task.priority),
        dueDate: formatDueDateForHistory(task.dueDate, timeZone),
        team: teamName,
        assignees: assigneeNames,
      };

      await activityService.logActivity(
        {
          userId,
          workspaceId,
          action: "Delete",
          actionTitle: isSubtask
            ? `deleted sub-task "${task.title}"`
            : childRows.length > 0
              ? `deleted task "${task.title}" (${childRows.length} sub-task${childRows.length === 1 ? "" : "s"})`
              : `deleted task "${task.title}"`,
          entityType: "task",
          entityId: taskId,
          details: {
            taskTitle: task.title,
            source: "tasks",
            deletedSubtaskCount: childRows.length,
            deletedSubtaskTitles: childRows.map((c) => c.title).slice(0, 20),
            deletedCommentsCount: Number(pCommentRow?.cnt ?? 0) + childComments,
            deletedAttachmentsCount: attRows.length,
            changes: buildDeleteTaskChanges(snapshot),
          },
          ipAddress,
        },
        tx,
      );

      if (isSubtask && task.parentTaskId) {
        await activityService.logActivity(
          {
            userId,
            workspaceId,
            action: "Delete",
            actionTitle: `deleted sub-task "${task.title}"`,
            entityType: "task",
            entityId: task.parentTaskId,
            details: {
              taskTitle: parentTitle || "",
              subtaskId: taskId,
              subtaskTitle: task.title,
              source: "subtasks",
            },
            ipAddress,
          },
          tx,
        );
      }
    });

    // Remove attachment files from disk ONLY after the DB transaction commits
    if (attachmentKeysToDelete.length > 0) {
      await safeUnlinkStorageKeys(attachmentKeysToDelete);
    }

    return { success: true };
  }

  /**
   * Get teams for a workspace (for dropdown)
   */
  async getTeams(workspaceId: string) {
    return db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.workspaceId, workspaceId));
  }

  /**
   * Autocomplete suggestions for @mentions (users, teams, @everyone) and #task links.
   */
  async getCommentMentionSuggestions(
    taskId: string,
    actor: TaskAccessActor,
    trigger: "@" | "#",
    query: string,
  ) {
    const { task } = await getAccessibleTask(taskId, actor);
    return getCommentMentionSuggestions(task, actor, trigger, query);
  }

  /**
   * Get all comments for a task enriched with viewer-safe mention labels.
   * Hidden #task titles and UUIDs are strictly redacted.
   */
  async getTaskComments(taskId: string, actor: TaskAccessActor) {
    await getAccessibleTask(taskId, actor);

    const comments = await db
      .select({
        id: taskComments.id,
        content: taskComments.content,
        createdAt: taskComments.createdAt,
        updatedAt: taskComments.updatedAt,
        userId: users.id,
        userName: users.name,
        userAvatar: users.avatar,
      })
      .from(taskComments)
      .innerJoin(users, eq(taskComments.userId, users.id))
      .where(eq(taskComments.taskId, taskId))
      .orderBy(taskComments.createdAt);

    if (comments.length === 0) return [];

    const [dict, everyoneMap] = await Promise.all([
      buildMentionDictionaryForViewer(
        comments.map((c) => c.content),
        actor,
      ),
      getAuthorsEveryoneCapabilityMap(
        actor.workspaceId,
        comments.map((c) => c.userId),
      ),
    ]);

    return comments.map((c) => ({
      ...c,
      content: redactHiddenTaskTokens(c.content, dict.tasks),
      plainContent: formatCommentForPlainText(c.content, dict),
      canUseEveryone: Boolean(everyoneMap.get(c.userId)),
      mentions: dict,
    }));
  }

  /**
   * Read-only per-task activity history (newest first, stable tie-breaker).
   * Strictly gated by getAccessibleTask(taskId, actor) within the verified workspace.
   */
  async getTaskActivity(
    taskId: string,
    actor: TaskAccessActor,
    options: {
      limit?: number;
      offset?: number;
      search?: string;
      action?: string;
      userId?: string;
      dateFrom?: string;
      dateTo?: string;
      includeFilters?: boolean;
    } = {},
  ) {
    await getAccessibleTask(taskId, actor);

    const limit = Math.min(100, Math.max(1, options.limit ?? 25));
    const offset = Math.max(0, options.offset ?? 0);
    const timeZone = await getWorkspaceTimezone(actor.workspaceId);

    const baseFilter = and(
      eq(activityLogs.workspaceId, actor.workspaceId),
      eq(activityLogs.entityType, "task"),
      eq(activityLogs.entityId, taskId),
    );

    const conditions: any[] = [baseFilter];

    if (options.action && options.action !== "all") {
      conditions.push(eq(activityLogs.action, options.action));
    }

    if (options.userId && options.userId !== "all") {
      conditions.push(eq(activityLogs.userId, options.userId));
    }

    const isoRe = /^\d{4}-\d{2}-\d{2}$/;
    const isValidIso = (raw?: string): string | null => {
      if (!raw) return null;
      const t = raw.trim();
      if (!isoRe.test(t)) return null;
      const [y, m, d] = t.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === m - 1 &&
        dt.getUTCDate() === d
        ? t
        : null;
    };

    const validFrom = isValidIso(options.dateFrom);
    if (validFrom) {
      conditions.push(
        gte(activityLogs.createdAt, getUTCFromLocal(validFrom, "00:00", timeZone)),
      );
    }

    const validTo = isValidIso(options.dateTo);
    if (validTo) {
      const [y, m, d] = validTo.split("-").map(Number);
      const next = new Date(Date.UTC(y, m - 1, d + 1));
      const nextIso = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
      conditions.push(
        lt(activityLogs.createdAt, getUTCFromLocal(nextIso, "00:00", timeZone)),
      );
    }

    // Never search raw details JSON because comments may contain hidden #[task](id) tokens
    const trimmedSearch = options.search?.trim();
    if (trimmedSearch) {
      const pattern = `%${trimmedSearch}%`;
      conditions.push(
        or(
          like(users.name, pattern),
          like(users.email, pattern),
          like(activityLogs.action, pattern),
          like(activityLogs.actionTitle, pattern),
        ),
      );
    }

    const whereClause = and(...conditions);

    const [totalRow] = await db
      .select({ total: count() })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.userId, users.id))
      .where(whereClause);

    const rows = await db
      .select({
        id: activityLogs.id,
        action: activityLogs.action,
        actionTitle: activityLogs.actionTitle,
        details: activityLogs.details,
        createdAt: activityLogs.createdAt,
        actorId: users.id,
        actorName: users.name,
        actorAvatar: users.avatar,
      })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.userId, users.id))
      .where(whereClause)
      .orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
      .limit(limit)
      .offset(offset);

    let filterOptions:
      | {
          actions: string[];
          users: Array<{ id: string; name: string; avatar: string | null }>;
        }
      | undefined;

    if (options.includeFilters) {
      const [actionRows, userRows] = await Promise.all([
        db
          .selectDistinct({ action: activityLogs.action })
          .from(activityLogs)
          .where(baseFilter)
          .orderBy(asc(activityLogs.action)),
        db
          .selectDistinct({
            id: users.id,
            name: users.name,
            avatar: users.avatar,
          })
          .from(activityLogs)
          .innerJoin(users, eq(activityLogs.userId, users.id))
          .where(and(baseFilter, sql`${activityLogs.userId} IS NOT NULL`))
          .orderBy(asc(users.name)),
      ]);
      filterOptions = {
        actions: actionRows
          .map((r) => r.action)
          .filter((a): a is string => Boolean(a && a.trim())),
        users: userRows.map((u) => ({
          id: u.id,
          name: u.name || "Unknown User",
          avatar: u.avatar || null,
        })),
      };
    }

    const commentTexts = rows
      .filter((r) => r.action === "Comment" && typeof (r.details as any)?.comment === "string")
      .map((r) => String((r.details as any).comment));
    const commentDict =
      commentTexts.length > 0
        ? await buildMentionDictionaryForViewer(commentTexts, actor)
        : null;

    return {
      total: Number(totalRow?.total ?? 0),
      timezone: timeZone,
      ...(filterOptions ? { filterOptions } : {}),
      items: rows.map((row) => {
        let safeDetails: any = row.details ?? {};
        if (
          row.action === "Comment" &&
          commentDict &&
          typeof safeDetails?.comment === "string"
        ) {
          const rawComment = safeDetails.comment;
          safeDetails = {
            ...safeDetails,
            comment: formatCommentForPlainText(rawComment, commentDict),
            commentRaw: redactHiddenTaskTokens(rawComment, commentDict.tasks),
            mentions: commentDict,
          };
        }
        return {
          id: String(row.id),
          action: row.action,
          actionTitle: row.actionTitle,
          details: safeDetails,
          // ISO UTC string serialized from Date (mode: "date")
          createdAt: row.createdAt,
          actor: {
            id: row.actorId || "",
            name: row.actorName || "Unknown User",
            avatar: row.actorAvatar || null,
          },
        };
      }),
    };
  }

  /**
   * Create a new comment on a task with safe emoji handling, latin1-safe activity
   * logging, and deduplicated @user / @team / @everyone / #task notifications.
   */
  async createComment(
    taskId: string,
    actor: TaskAccessActor,
    content: string,
    ipAddress?: string,
  ) {
    const { task } = await getAccessibleTask(taskId, actor);
    const cleanContent = stripLoneSurrogates(String(content ?? "")).trim();
    if (!cleanContent) {
      throw new AppError("Comment content is required", 400, "EMPTY_COMMENT");
    }
    if (cleanContent.length > MAX_COMMENT_LENGTH) {
      throw new AppError(
        `Comment cannot exceed ${MAX_COMMENT_LENGTH} characters`,
        400,
        "COMMENT_TOO_LONG",
      );
    }

    const commentId = uuidv4();
    const safeActionTitle =
      toLatin1SafeLogText(`commented on "${task.title}"`, 500) ||
      "commented on a task";
    const activityDetails = {
      taskTitle: task.title,
      source: "comments",
      commentId,
      comment: cleanContent,
    };

    const isCharsetError = (err: any): boolean => {
      const code = err?.code || err?.cause?.code;
      const errno = err?.errno ?? err?.cause?.errno;
      return (
        code === "ER_TRUNCATED_WRONG_VALUE_FOR_FIELD" ||
        code === "ER_INVALID_CHARACTER_STRING" ||
        errno === 1366
      );
    };

    await db.transaction(async (tx) => {
      await tx.insert(taskComments).values({
        id: commentId,
        taskId,
        userId: actor.id,
        content: cleanContent,
      });

      // Keep atomic rollback for real DB failures; only fall back / swallow on
      // charset encoding errors so emoji/Hindi/₹ can never make a save fail.
      try {
        await activityService.logActivity(
          {
            userId: actor.id,
            workspaceId: actor.workspaceId,
            action: "Comment",
            actionTitle: safeActionTitle,
            entityType: "task",
            entityId: taskId,
            details: activityDetails,
            ipAddress,
          },
          tx,
        );
      } catch (logErr: any) {
        if (!isCharsetError(logErr)) {
          throw logErr;
        }
        try {
          await tx.insert(activityLogs).values({
            userId: actor.id,
            workspaceId: actor.workspaceId,
            action: "Comment",
            actionTitle: safeActionTitle,
            entityType: "task",
            entityId: taskId,
            details: sql`${toAsciiJsonString(activityDetails)}`,
            ipAddress: ipAddress || null,
          });
        } catch (fallbackErr: any) {
          if (!isCharsetError(fallbackErr)) {
            throw fallbackErr;
          }
          console.error(
            "[COMMENT_ACTIVITY_LOG_ERROR]",
            fallbackErr?.message || fallbackErr,
          );
        }
      }
    });

    const [newComment] = await db
      .select({
        id: taskComments.id,
        content: taskComments.content,
        createdAt: taskComments.createdAt,
        updatedAt: taskComments.updatedAt,
        userId: users.id,
        userName: users.name,
        userAvatar: users.avatar,
      })
      .from(taskComments)
      .innerJoin(users, eq(taskComments.userId, users.id))
      .where(eq(taskComments.id, commentId));

    // Resolve notifications strictly without granting access or duplicating per person
    const parsed = parseCommentMentions(cleanContent);
    const actorName = newComment?.userName || "Someone";
    const linkUrl = `/dashboard/tasks?taskId=${taskId}&tab=comments`;

    void (async () => {
      const [participantIds, mentionIds] = await Promise.all([
        notificationService.getTaskParticipantIds(
          taskId,
          actor.workspaceId,
          actor.id,
        ),
        resolveVerifiedMentionRecipients(task, actor, parsed),
      ]);

      const mentionSet = new Set(mentionIds);
      const participantOnlyIds = participantIds.filter((id) => !mentionSet.has(id));
      const allRecipientIds = Array.from(new Set([...mentionIds, ...participantOnlyIds]));
      if (allRecipientIds.length === 0) return;

      const { baseDict, taskRows, recipientTaskAccess } =
        await buildMentionDictionariesForRecipients(
          cleanContent,
          actor.workspaceId,
          allRecipientIds,
        );

      const buildSnippetForRecipient = (recipientId: string): string => {
        const allowedSet = recipientTaskAccess.get(recipientId) || new Set<string>();
        const tasksMap: Record<string, { title: string; status: string | null }> = {};
        for (const tRow of taskRows) {
          if (allowedSet.has(tRow.id.toLowerCase())) {
            tasksMap[tRow.id.toLowerCase()] = {
              title: tRow.title,
              status: tRow.status || null,
            };
          }
        }
        const plain = formatCommentForPlainText(cleanContent, {
          users: baseDict.users,
          teams: baseDict.teams,
          tasks: tasksMap,
        });
        return truncateSafe(plain, 180, "...");
      };

      // Group recipients with identical redacted snippet to avoid redundant calls
      const dispatchGrouped = async (
        ids: string[],
        type: "task.mention" | "task.comment",
        title: string,
      ) => {
        const groups = new Map<string, string[]>();
        for (const uid of ids) {
          const snippet = buildSnippetForRecipient(uid);
          if (!groups.has(snippet)) groups.set(snippet, []);
          groups.get(snippet)!.push(uid);
        }
        for (const [body, groupIds] of groups.entries()) {
          await notificationService.dispatch({
            workspaceId: actor.workspaceId,
            recipientIds: groupIds,
            actorId: actor.id,
            type,
            title,
            body,
            entityType: "task",
            entityId: taskId,
            linkUrl,
            ctaLabel: "View Comment",
            linkifyBody: true,
            // Shared prefix guarantees at most 1 notification per recipient per comment
            dedupeKeyPrefix: `comment:${commentId}`,
          });
        }
      };

      if (mentionIds.length > 0) {
        await dispatchGrouped(
          mentionIds,
          "task.mention",
          `${actorName} mentioned you on ${task.title}`,
        );
      }
      if (participantOnlyIds.length > 0) {
        await dispatchGrouped(
          participantOnlyIds,
          "task.comment",
          `${actorName} commented on ${task.title}`,
        );
      }
    })().catch((err) =>
      console.error("Task comment notification failed:", err?.message || err),
    );

    const [dict, everyoneMap] = await Promise.all([
      buildMentionDictionaryForViewer([cleanContent], actor),
      getAuthorsEveryoneCapabilityMap(actor.workspaceId, [actor.id]),
    ]);

    return {
      ...newComment,
      content: redactHiddenTaskTokens(newComment.content, dict.tasks),
      plainContent: formatCommentForPlainText(newComment.content, dict),
      canUseEveryone: Boolean(everyoneMap.get(actor.id)),
      mentions: dict,
    };
  }
}
