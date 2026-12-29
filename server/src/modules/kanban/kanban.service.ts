// src/modules/kanban/kanban.service.ts
import { db } from "../../db/drizzle";
import { tasks, users, teams, taskAssignees } from "../../db/schema";
import { eq, and, desc, or, inArray, isNull, count, like } from "drizzle-orm";
import { ActivityService } from "../activity/activity.service";
import { getWorkspaceTimezone } from "../../utils/workspace";
import {
  buildTaskVisibilityConditions,
  computeSubtaskProgress,
  getAccessibleTask,
  getSubtaskProgressMap,
  isParentOwnerOrAdmin,
  type TaskAccessActor,
} from "../tasks/task.access";
import { formatTaskStatusLabel } from "../tasks/task.history";
import { notificationService } from "../notifications/notification.service";
import { AppError } from "../../utils/AppError";

const activityService = new ActivityService();

export interface KanbanBoardMeta {
  perColumn: number;
  columnTotals: Record<string, Record<string, number>>;
  hasMore: Record<string, Record<string, boolean>>;
  teamTotals: Record<string, number>;
  teamIds: Record<string, string | null>;
  loadedTeams: string[];
  totalTasks: number;
}

export class KanbanService {
  private buildBaseConditions(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId: string | null | undefined,
    filters?: {
      search?: string;
      priority?: string;
      teamId?: string;
      assigneeId?: string;
    },
  ): any[] {
    // Rule #4: Kanban shows top-level tasks only (with progress chip on each card)
    const conditions: any[] = [
      ...buildTaskVisibilityConditions({
        id: userId,
        workspaceId,
        permissions: userPermissions,
        teamId: userTeamId,
      }),
      isNull(tasks.parentTaskId),
    ];

    if (filters?.search?.trim()) {
      const search = filters.search.trim();
      conditions.push(
        or(
          like(tasks.title, `%${search}%`),
          like(tasks.description, `%${search}%`),
        ),
      );
    }

    if (filters?.priority && filters.priority !== "All") {
      const priorityMap: Record<string, "LOW" | "MEDIUM" | "HIGH" | "URGENT"> =
        {
          Urgent: "URGENT",
          High: "HIGH",
          Medium: "MEDIUM",
          Low: "LOW",
          URGENT: "URGENT",
          HIGH: "HIGH",
          MEDIUM: "MEDIUM",
          LOW: "LOW",
        };
      const mappedPriority = priorityMap[filters.priority];
      if (mappedPriority) {
        conditions.push(eq(tasks.priority, mappedPriority));
      }
    }

    if (
      filters?.teamId &&
      filters.teamId !== "All" &&
      filters.teamId !== "All Teams"
    ) {
      if (filters.teamId === "__NO_TEAM__") {
        conditions.push(isNull(tasks.teamId));
      } else {
        conditions.push(eq(tasks.teamId, filters.teamId));
      }
    }

    if (filters?.assigneeId && filters.assigneeId !== "All") {
      conditions.push(
        or(
          eq(tasks.assigneeId, filters.assigneeId),
          inArray(
            tasks.id,
            db
              .select({ taskId: taskAssignees.taskId })
              .from(taskAssignees)
              .where(eq(taskAssignees.userId, filters.assigneeId)),
          ),
        ),
      );
    }

    return conditions;
  }

  private async hydrateKanbanTasks(
    taskList: Array<{
      id: string;
      title: string;
      description: string | null;
      priority: string | null;
      status: string | null;
      teamId: string | null;
      teamName: string | null;
      assigneeId: string | null;
      dueDate: Date | null;
      createdById: string | null;
      creatorName: string | null;
      createdAt: Date | null;
      updatedAt: Date | null;
    }>,
    workspaceId: string,
    timeZone: string,
  ) {
    if (taskList.length === 0) return [];

    const taskIds = taskList.map((task) => task.id);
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
        .where(inArray(taskAssignees.taskId, taskIds)),
      getSubtaskProgressMap(taskIds, workspaceId),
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

    return taskList.map((task) => {
      const assigneesForTask = assigneeMap.get(task.id) || [];
      const dueDateFormatted = task.dueDate
        ? formatter.format(new Date(task.dueDate))
        : null;

      return {
        ...task,
        subtaskProgress:
          progressMap.get(task.id) ?? computeSubtaskProgress([]),
        assignees: assigneesForTask.map((a) => a.name),
        assigneeIds: assigneesForTask.map((a) => a.id),
        assigneeDetails: assigneesForTask.map((a) => ({
          id: a.id,
          name: a.name,
          avatar: a.avatar,
        })),
        priority: this.formatPriority(task.priority || "MEDIUM"),
        status: this.formatStatus(task.status || "TODO"),
        dueDate: dueDateFormatted,
      };
    });
  }

  /**
   * Get tasks for kanban board grouped by team and status.
   * Supports server-side search/priority/teamId/assigneeId filters and per-column pagination.
   */
  async getBoardPaginated(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    filters?: {
      search?: string;
      priority?: string;
      teamId?: string;
      assigneeId?: string;
      perColumn?: number;
      lazyTeams?: boolean;
      statuses?: string[];
    },
  ): Promise<{
    board: Record<string, Record<string, any[]>>;
    meta: KanbanBoardMeta;
  }> {
    const perColumn = Math.min(100, Math.max(1, Number(filters?.perColumn) || 25));
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const conditions = this.buildBaseConditions(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
      filters,
    );

    const statusToDb: Record<string, string> = {
      Todo: "TODO",
      "In progress": "IN_PROGRESS",
      "On Hold": "ON_HOLD",
      Done: "DONE",
      Review: "REVIEW",
      Cancelled: "CANCELLED",
      TODO: "TODO",
      IN_PROGRESS: "IN_PROGRESS",
      ON_HOLD: "ON_HOLD",
      DONE: "DONE",
      REVIEW: "REVIEW",
      CANCELLED: "CANCELLED",
    };
    const allowedDbStatuses =
      filters?.statuses && filters.statuses.length > 0
        ? new Set(
            filters.statuses
              .map((s) => statusToDb[s.trim()])
              .filter((v): v is string => Boolean(v)),
          )
        : null;

    // Query 1: exact count per (teamId, teamName, status) across ALL matching teams/statuses
    const countRows = await db
      .select({
        teamId: tasks.teamId,
        teamName: teams.name,
        status: tasks.status,
        cnt: count(),
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .where(and(...conditions))
      .groupBy(tasks.teamId, teams.name, tasks.status);

    if (countRows.length === 0) {
      return {
        board: {},
        meta: {
          perColumn,
          columnTotals: {},
          hasMore: {},
          teamTotals: {},
          teamIds: {},
          loadedTeams: [],
          totalTasks: 0,
        },
      };
    }

    const columnTotals: Record<string, Record<string, number>> = {};
    const hasMore: Record<string, Record<string, boolean>> = {};
    const teamTotals: Record<string, number> = {};
    const teamIds: Record<string, string | null> = {};
    let totalTasks = 0;

    for (const row of countRows) {
      const teamName = row.teamName || "No Team";
      const statusLabel = this.formatStatus(row.status || "TODO");
      const cnt = Number(row.cnt || 0);
      if (!columnTotals[teamName]) columnTotals[teamName] = {};
      if (!hasMore[teamName]) hasMore[teamName] = {};
      columnTotals[teamName][statusLabel] =
        (columnTotals[teamName][statusLabel] || 0) + cnt;
      teamTotals[teamName] = (teamTotals[teamName] || 0) + cnt;
      teamIds[teamName] = row.teamId ?? null;
      totalTasks += cnt;
    }

    const sortedTeamNames = Object.keys(teamTotals).sort((a, b) =>
      a.localeCompare(b),
    );
    const useLazyTeams =
      Boolean(filters?.lazyTeams) &&
      !(
        filters?.teamId &&
        filters.teamId !== "All" &&
        filters.teamId !== "All Teams"
      );
    const targetTeamNames = new Set(
      useLazyTeams ? sortedTeamNames.slice(0, 1) : sortedTeamNames,
    );

    const bucketsToFetch = countRows.filter((bucket) => {
      const tName = bucket.teamName || "No Team";
      if (!targetTeamNames.has(tName)) return false;
      if (allowedDbStatuses && !allowedDbStatuses.has(String(bucket.status))) {
        return false;
      }
      return true;
    });

    // Query 2: fetch first `perColumn` rows ONLY for open team(s) & visible column(s)
    const bucketResults = await Promise.all(
      bucketsToFetch.map((bucket) => {
        const bucketConds = [
          ...conditions,
          bucket.teamId
            ? eq(tasks.teamId, bucket.teamId)
            : isNull(tasks.teamId),
          eq(tasks.status, bucket.status as any),
        ];
        return db
          .select({
            id: tasks.id,
            title: tasks.title,
            description: tasks.description,
            priority: tasks.priority,
            status: tasks.status,
            teamId: tasks.teamId,
            teamName: teams.name,
            assigneeId: tasks.assigneeId,
            dueDate: tasks.dueDate,
            createdById: tasks.createdById,
            creatorName: users.name,
            createdAt: tasks.createdAt,
            updatedAt: tasks.updatedAt,
          })
          .from(tasks)
          .leftJoin(teams, eq(tasks.teamId, teams.id))
          .leftJoin(users, eq(tasks.createdById, users.id))
          .where(and(...bucketConds))
          .orderBy(desc(tasks.createdAt))
          .limit(perColumn);
      }),
    );

    const flatRows = bucketResults.flat();
    const formattedTasks = await this.hydrateKanbanTasks(
      flatRows,
      workspaceId,
      timeZone,
    );

    const board: Record<string, Record<string, any[]>> = {};
    for (const task of formattedTasks) {
      const teamName = task.teamName || "No Team";
      const statusLabel = task.status;
      if (!board[teamName]) board[teamName] = {};
      if (!board[teamName][statusLabel]) board[teamName][statusLabel] = [];
      board[teamName][statusLabel].push(task);
    }

    for (const teamName of Object.keys(columnTotals)) {
      for (const statusLabel of Object.keys(columnTotals[teamName])) {
        const loaded = board[teamName]?.[statusLabel]?.length || 0;
        hasMore[teamName][statusLabel] =
          loaded < (columnTotals[teamName][statusLabel] || 0);
      }
    }

    return {
      board,
      meta: {
        perColumn,
        columnTotals,
        hasMore,
        teamTotals,
        teamIds,
        loadedTeams: Array.from(targetTeamNames),
        totalTasks,
      },
    };
  }

  /**
   * Load the next slice of cards for a single Kanban (team, status) column.
   */
  async getColumnTasks(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId: string | null | undefined,
    params: {
      team?: string;
      teamId?: string;
      status: string;
      search?: string;
      priority?: string;
      assigneeId?: string;
      offset?: number;
      limit?: number;
    },
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 25));
    const offset = Math.max(0, Number(params.offset) || 0);

    const statusToDb: Record<string, string> = {
      Todo: "TODO",
      "In progress": "IN_PROGRESS",
      "On Hold": "ON_HOLD",
      Done: "DONE",
      Review: "REVIEW",
      Cancelled: "CANCELLED",
      TODO: "TODO",
      IN_PROGRESS: "IN_PROGRESS",
      ON_HOLD: "ON_HOLD",
      DONE: "DONE",
      REVIEW: "REVIEW",
      CANCELLED: "CANCELLED",
    };
    const dbStatus = statusToDb[params.status];
    if (!dbStatus) {
      throw new AppError("Invalid status column", 400, "INVALID_STATUS");
    }

    const conditions = this.buildBaseConditions(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
      {
        search: params.search,
        priority: params.priority,
        teamId: params.teamId,
        assigneeId: params.assigneeId,
      },
    );
    conditions.push(eq(tasks.status, dbStatus as any));

    if (!params.teamId && params.team) {
      if (params.team === "No Team") {
        conditions.push(isNull(tasks.teamId));
      } else {
        conditions.push(eq(teams.name, params.team));
      }
    }

    const [totalRow] = await db
      .select({ cnt: count() })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .where(and(...conditions));
    const total = Number(totalRow?.cnt || 0);

    const rows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        description: tasks.description,
        priority: tasks.priority,
        status: tasks.status,
        teamId: tasks.teamId,
        teamName: teams.name,
        assigneeId: tasks.assigneeId,
        dueDate: tasks.dueDate,
        createdById: tasks.createdById,
        creatorName: users.name,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .leftJoin(users, eq(tasks.createdById, users.id))
      .where(and(...conditions))
      .orderBy(desc(tasks.createdAt))
      .limit(limit)
      .offset(offset);

    const hydrated = await this.hydrateKanbanTasks(rows, workspaceId, timeZone);

    return {
      tasks: hydrated,
      total,
      offset,
      limit,
      nextOffset: offset + hydrated.length,
      hasMore: offset + hydrated.length < total,
    };
  }

  /**
   * Get all tasks for kanban board grouped by team and status
   */
  async getBoard(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    filters?: {
      search?: string;
      priority?: string;
      teamId?: string;
      assigneeId?: string;
    },
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const conditions = this.buildBaseConditions(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
      filters,
    );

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
        dueDate: tasks.dueDate,
        createdById: tasks.createdById,
        creatorName: users.name,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .leftJoin(users, eq(tasks.createdById, users.id))
      .where(and(...conditions))
      .orderBy(desc(tasks.createdAt));

    if (taskList.length === 0) {
      return {};
    }

    const formattedTasks = await this.hydrateKanbanTasks(
      taskList,
      workspaceId,
      timeZone,
    );

    const board: Record<string, Record<string, typeof formattedTasks>> = {};
    formattedTasks.forEach((task) => {
      const teamName = task.teamName || "No Team";
      const status = task.status;
      if (!board[teamName]) board[teamName] = {};
      if (!board[teamName][status]) board[teamName][status] = [];
      board[teamName][status].push(task);
    });

    return board;
  }

  /**
   * Move task to new status (drag & drop)
   */
  async moveTask(
    taskId: string,
    newStatus: string,
    actor: TaskAccessActor,
    ipAddress?: string,
  ) {
    const { task, canManageAll, isCreator, isAssignee } = await getAccessibleTask(
      taskId,
      actor,
    );

    // Rule #2: For sub-tasks, NO separate Team Manager rule — only Admin, sub-task creator/assignee, or parent creator/assignee
    if (task.parentTaskId) {
      let parentAllowed = false;
      const [pRow] = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.id, task.parentTaskId),
            eq(tasks.workspaceId, actor.workspaceId),
          ),
        )
        .limit(1);
      if (pRow) {
        parentAllowed = (await isParentOwnerOrAdmin(pRow, actor)).allowed;
      }
      if (!canManageAll && !isCreator && !isAssignee && !parentAllowed) {
        throw new AppError(
          "You don't have permission to move this sub-task",
          403,
          "FORBIDDEN",
        );
      }
    }

    const statusMap: Record<string, string> = {
      Todo: "TODO",
      "In progress": "IN_PROGRESS",
      "On Hold": "ON_HOLD",
      Done: "DONE",
      Review: "REVIEW",
      Cancelled: "CANCELLED",
    };

    const dbStatus = statusMap[newStatus] || newStatus.toUpperCase();
    const oldStatus = formatTaskStatusLabel(task.status || "TODO");
    const nextStatusLabel = formatTaskStatusLabel(dbStatus);

    if (dbStatus === task.status) {
      return { success: true, taskId, oldStatus, newStatus: nextStatusLabel };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ status: dbStatus as any })
        .where(
          and(eq(tasks.id, taskId), eq(tasks.workspaceId, actor.workspaceId)),
        );

      // Save history entry in the exact same transaction as the task status move
      await activityService.logActivity(
        {
          userId: actor.id,
          workspaceId: actor.workspaceId,
          action: "Status",
          actionTitle: `moved "${task.title}" to ${nextStatusLabel}`,
          entityType: "task",
          entityId: taskId,
          details: {
            taskTitle: task.title,
            source: "kanban",
            oldStatus,
            newStatus: nextStatusLabel,
            changes: [
              {
                field: "status",
                label: "Status",
                oldValue: oldStatus,
                newValue: nextStatusLabel,
              },
            ],
          },
          ipAddress: ipAddress,
        },
        tx,
      );
    });

    const recipients = await notificationService.getTaskParticipantIds(
      taskId,
      actor.workspaceId,
      actor.id,
    );
    if (recipients.length > 0) {
      void notificationService
        .dispatch({
          workspaceId: actor.workspaceId,
          recipientIds: recipients,
          actorId: actor.id,
          type: "task.status_changed",
          title: `Status changed: ${task.title}`,
          body: `Moved from ${oldStatus} to ${nextStatusLabel}`,
          entityType: "task",
          entityId: taskId,
          linkUrl: `/dashboard/tasks?taskId=${taskId}`,
          ctaLabel: "Open Task",
        })
        .catch((err) =>
          console.error("Kanban move notification failed:", err?.message || err),
        );
    }

    // Rule #5: Warn (never block) when moving a parent task to Done with open sub-tasks
    let openSubtasks = 0;
    let warning: string | undefined;
    if (!task.parentTaskId && dbStatus === "DONE") {
      const pMap = await getSubtaskProgressMap([taskId], actor.workspaceId);
      const prog = pMap.get(taskId);
      if (prog && prog.open > 0) {
        openSubtasks = prog.open;
        warning = `Moved to Done with ${prog.open} open sub-task${prog.open === 1 ? "" : "s"} remaining.`;
      }
    }

    return {
      success: true,
      taskId,
      oldStatus,
      newStatus: nextStatusLabel,
      ...(warning ? { warning, openSubtasks } : {}),
    };
  }

  // ==================== HELPERS ====================

  private formatPriority(priority: string): string {
    return priority.charAt(0).toUpperCase() + priority.slice(1).toLowerCase();
  }

  private formatStatus(status: string): string {
    const statusMap: Record<string, string> = {
      TODO: "Todo",
      IN_PROGRESS: "In progress",
      REVIEW: "Review",
      DONE: "Done",
      CANCELLED: "Cancelled",
      ON_HOLD: "On Hold",
    };
    return statusMap[status] || status.replace("_", " ");
  }
}
