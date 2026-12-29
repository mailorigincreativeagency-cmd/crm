// src/modules/dashboard/dashboard.service.ts
import { db } from "../../db/drizzle";
import {
  tasks,
  users,
  workspaceMembers,
  teams,
  activityLogs,
  roles,
  taskAssignees,
  userEvents,
  userEventInvitees,
  attendance,
  attendanceSettings,
  workspaceHolidays,
  leaves,
  leaveTypes,
  reimbursements,
  notifications,
} from "../../db/schema";
import {
  eq,
  and,
  count,
  ne,
  or,
  desc,
  asc,
  inArray,
  isNull,
  isNotNull,
  gte,
  lte,
  lt,
  exists,
  sql,
} from "drizzle-orm";
import { getWorkspaceTimezone } from "../../utils/workspace";
import {
  getWorkspaceDateString,
  formatToWorkspaceTime,
  getUTCFromLocal,
} from "../../utils/timezone";
import { AppError } from "../../utils/AppError";
import { parseWeeklyOffDays } from "../attendance/attendance-settings.service";
import {
  batchCanActorViewTasks,
  buildTaskVisibilityConditions,
  formatWorkspaceDateDDMMYYYY,
  toWorkspaceDateOnly,
  type TaskAccessActor,
} from "../tasks/task.access";

export type DashboardRange = "7d" | "30d" | "90d";
export type DashboardScope = "self" | "team" | "workspace";

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function weekdayOfIsoDate(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function formatShortIsoLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function parseDashboardRange(raw?: string): { range: DashboardRange; days: number } {
  if (raw === "7d") return { range: "7d", days: 7 };
  if (raw === "90d") return { range: "90d", days: 90 };
  return { range: "30d", days: 30 };
}

function parseDashboardScope(raw?: string): DashboardScope {
  if (raw === "team") return "team";
  if (raw === "workspace") return "workspace";
  return "self";
}

function diffDaysUtc(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split("-").map(Number);
  const [y2, m2, d2] = toIso.split("-").map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000,
  );
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const STATUS_LABEL_MAP: Record<string, string> = {
  TODO: "Todo",
  IN_PROGRESS: "In progress",
  REVIEW: "In Review",
  ON_HOLD: "On Hold",
  DONE: "Done",
  CANCELLED: "Cancelled",
};

const PRIORITY_RANK: Record<string, number> = {
  URGENT: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export class DashboardService {
  /**
   * Get dashboard overview stats for a workspace
   * Filtered by user permissions
   */
  async getOverviewStats(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
  ) {
    const taskFilter = this.getTaskFilter(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
    );
    const peopleFilter = this.getPeopleFilter(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
    );

    const [totalTasks] = await db
      .select({ count: count() })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, workspaceId), ...taskFilter));

    const taskStatuses = await db
      .select({ status: tasks.status, count: count() })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, workspaceId), ...taskFilter))
      .groupBy(tasks.status);

    const taskPriorities = await db
      .select({ priority: tasks.priority, count: count() })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, workspaceId), ...taskFilter))
      .groupBy(tasks.priority);

    const departmentHeadcount = await db
      .select({ team: teams.name, count: count() })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), ...peopleFilter),
      )
      .groupBy(teams.name);

    const [totalWorkforce] = await db
      .select({ count: count() })
      .from(workspaceMembers)
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), ...peopleFilter),
      );

    const priorityOrder: Record<string, number> = {
      URGENT: 4,
      HIGH: 3,
      MEDIUM: 2,
      LOW: 1,
    };
    let highestPriority = "Medium";
    let highestCount = 0;

    taskPriorities.forEach((p: any) => {
      const pName = p.priority
        ? p.priority.charAt(0).toUpperCase() + p.priority.slice(1).toLowerCase()
        : "Medium";
      if (
        p.count > highestCount ||
        (p.count === highestCount &&
          priorityOrder[p.priority] >
            priorityOrder[highestPriority.toUpperCase()])
      ) {
        highestCount = p.count;
        highestPriority = pName;
      }
    });

    return {
      totalTasks: totalTasks?.count || 0,
      taskStatuses: taskStatuses.map((s: any) => ({
        status: s.status ? s.status.replace("_", " ") : "Unknown",
        count: s.count,
      })),
      taskPriorities: taskPriorities.map((p: any) => ({
        priority: p.priority
          ? p.priority.charAt(0).toUpperCase() +
            p.priority.slice(1).toLowerCase()
          : "Medium",
        count: p.count,
      })),
      departmentHeadcount: departmentHeadcount.map((d: any) => ({
        department: d.team || "No Team",
        count: d.count,
      })),
      totalWorkforce: totalWorkforce?.count || 0,
      highestPriority,
      highestPriorityCount: highestCount,
    };
  }

  /**
   * Get active tasks for the queue
   */
  async getActiveTasks(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    limit: number = 5,
    offset: number = 0,
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const filter = this.getTaskFilter(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
    );

    // Active statuses: not Done, not Cancelled
    const activeFilter = [
      ne(tasks.status, "DONE"),
      ne(tasks.status, "CANCELLED"),
    ];

    // Get total count
    const [totalCount] = await db
      .select({ count: count() })
      .from(tasks)
      .where(
        and(eq(tasks.workspaceId, workspaceId), ...activeFilter, ...filter),
      );

    // Get tasks
    const activeTasks = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        teamName: teams.name,
        priority: tasks.priority,
        status: tasks.status,
        dueDate: tasks.dueDate,
        createdBy: users.name,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .leftJoin(users, eq(tasks.createdById, users.id))
      .where(
        and(eq(tasks.workspaceId, workspaceId), ...activeFilter, ...filter),
      )
      .orderBy(desc(tasks.createdAt))
      .limit(limit)
      .offset(offset);

    // Format dueDate with workspace timezone
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

    return {
      tasks: activeTasks.map((task) => ({
        id: task.id,
        name: task.title,
        assignedTeam: task.teamName || "No Team",
        priority: task.priority
          ? task.priority.charAt(0).toUpperCase() +
            task.priority.slice(1).toLowerCase()
          : "Medium",
        dueDate: task.dueDate
          ? formatter.format(new Date(task.dueDate))
          : "No date",
        status: task.status
          ? task.status.charAt(0).toUpperCase() +
            task.status.slice(1).toLowerCase().replace("_", " ")
          : "Todo",
        createdBy: {
          id: "",
          name: task.createdBy || "Unknown",
        },
      })),
      total: totalCount?.count || 0,
      showing: activeTasks.length,
    };
  }

  /**
   * Get team workload for a workspace (filtered)
   */
  async getTeamWorkload(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    options?: { myTeamOnly?: boolean },
  ) {
    // Rule #3: Per-member team workload INCLUDES assigned sub-tasks (clearly labelled in UI)
    let filter: any[];
    if (options?.myTeamOnly) {
      if (!userPermissions.includes("team_management")) {
        throw new AppError(
          "You do not have permission to view team workload.",
          403,
          "FORBIDDEN",
        );
      }
      if (!userTeamId) {
        return [];
      }
      filter = [eq(tasks.workspaceId, workspaceId), eq(tasks.teamId, userTeamId)];
    } else {
      filter = buildTaskVisibilityConditions({
        id: userId,
        workspaceId,
        permissions: userPermissions,
        teamId: userTeamId,
      });
    }

    const allTasks = await db
      .select({
        teamName: teams.name,
        status: tasks.status,
        parentTaskId: tasks.parentTaskId,
        assigneeName: users.name,
        assigneeId: users.id,
        assigneeAvatar: users.avatar,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .innerJoin(users, eq(tasks.assigneeId, users.id))
      .where(and(eq(tasks.workspaceId, workspaceId), ...filter));

    const teamMap = new Map<
      string,
      Map<
        string,
        {
          id: string;
          name: string;
          avatar: string | null;
          completed: number;
          total: number;
          subtasks: number;
        }
      >
    >();
    allTasks.forEach((task) => {
      const teamName = task.teamName || "No Team";
      const memberKey = task.assigneeId || task.assigneeName || "unassigned";
      const memberName = task.assigneeName || "Unassigned";
      if (!teamMap.has(teamName)) teamMap.set(teamName, new Map());
      const memberMap = teamMap.get(teamName)!;
      if (!memberMap.has(memberKey)) {
        memberMap.set(memberKey, {
          id: task.assigneeId,
          name: memberName,
          avatar: task.assigneeAvatar || null,
          completed: 0,
          total: 0,
          subtasks: 0,
        });
      }
      const stats = memberMap.get(memberKey)!;
      stats.total++;
      if (task.parentTaskId) stats.subtasks++;
      if (task.status === "DONE") stats.completed++;
    });

    const result: {
      name: string;
      members: {
        id: string;
        name: string;
        avatar: string | null;
        completed: number;
        total: number;
        subtasks?: number;
        includesSubtasks?: boolean;
      }[];
    }[] = [];
    teamMap.forEach((memberMap, teamName) => {
      const members: {
        id: string;
        name: string;
        avatar: string | null;
        completed: number;
        total: number;
        subtasks?: number;
        includesSubtasks?: boolean;
      }[] = [];
      memberMap.forEach((stats) =>
        members.push({
          id: stats.id,
          name: stats.name,
          avatar: stats.avatar,
          completed: stats.completed,
          total: stats.total,
          subtasks: stats.subtasks,
          includesSubtasks: true,
        }),
      );
      members.sort((a, b) => b.total - a.total);
      result.push({ name: teamName, members });
    });
    result.sort((a, b) => b.members.length - a.members.length);
    return result;
  }

  /**
   * Get all overdue tasks (and visible overdue sub-tasks) for a workspace,
   * strictly enforcing the same role/permission rules as GET /api/tasks.
   * Overdue = due date strictly before today in the workspace timezone,
   * and status not DONE or CANCELLED. Sorted oldest first (no silent limit).
   * Never includes user events or hidden parent task details.
   */
  async getOverdueTasks(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    now: Date = new Date(),
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const actor: TaskAccessActor = {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    };

    // Reuse exact GET /api/tasks visibility rules WITHOUT excluding sub-tasks
    const visibility = buildTaskVisibilityConditions(actor);

    // Today's calendar date in the workspace timezone (YYYY-MM-DD)
    const todayStr = getWorkspaceDateString(timeZone, now);
    const startOfTodayUtc = getUTCFromLocal(todayStr, "00:00", timeZone);
    const [tY, tM, tD] = todayStr.split("-").map(Number);
    const todayUtcMs = Date.UTC(tY, tM - 1, tD);

    const candidateTasks = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        teamName: teams.name,
        priority: tasks.priority,
        status: tasks.status,
        dueDate: tasks.dueDate,
        assigneeId: tasks.assigneeId,
        parentTaskId: tasks.parentTaskId,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .where(
        and(
          ...visibility,
          ne(tasks.status, "DONE"),
          ne(tasks.status, "CANCELLED"),
          isNotNull(tasks.dueDate),
          lt(tasks.dueDate, startOfTodayUtc),
        ),
      );

    // Compare purely by calendar date (YYYY-MM-DD) in workspace timezone
    const overdueRows: {
      task: (typeof candidateTasks)[number];
      dueDateIso: string;
      daysOverdue: number;
    }[] = [];

    for (const task of candidateTasks) {
      const dueDateIso = toWorkspaceDateOnly(task.dueDate, timeZone);
      if (!dueDateIso || dueDateIso >= todayStr) continue;
      const [dY, dM, dD] = dueDateIso.split("-").map(Number);
      const dueUtcMs = Date.UTC(dY, dM - 1, dD);
      const daysOverdue = Math.max(
        1,
        Math.round((todayUtcMs - dueUtcMs) / 86_400_000),
      );
      overdueRows.push({ task, dueDateIso, daysOverdue });
    }

    if (overdueRows.length === 0) return [];

    const priorityRank: Record<string, number> = {
      URGENT: 4,
      HIGH: 3,
      MEDIUM: 2,
      LOW: 1,
    };

    // Oldest due date first; tie-break by priority desc, then createdAt asc
    overdueRows.sort((a, b) => {
      if (a.dueDateIso !== b.dueDateIso) {
        return a.dueDateIso.localeCompare(b.dueDateIso);
      }
      const pDiff =
        (priorityRank[b.task.priority || "MEDIUM"] || 0) -
        (priorityRank[a.task.priority || "MEDIUM"] || 0);
      if (pDiff !== 0) return pDiff;
      const aTime = a.task.createdAt ? new Date(a.task.createdAt).getTime() : 0;
      const bTime = b.task.createdAt ? new Date(b.task.createdAt).getTime() : 0;
      return aTime - bTime;
    });

    const overdueIds = overdueRows.map((r) => r.task.id);
    const parentIds = Array.from(
      new Set(
        overdueRows
          .map((r) => r.task.parentTaskId)
          .filter((pid): pid is string => Boolean(pid)),
      ),
    );
    const legacyAssigneeIds = Array.from(
      new Set(
        overdueRows
          .map((r) => r.task.assigneeId)
          .filter((aid): aid is string => Boolean(aid)),
      ),
    );

    const [assigneeRows, legacyUsers, parentRows] = await Promise.all([
      db
        .select({
          taskId: taskAssignees.taskId,
          userId: users.id,
          userName: users.name,
          userAvatar: users.avatar,
        })
        .from(taskAssignees)
        .innerJoin(users, eq(taskAssignees.userId, users.id))
        .where(inArray(taskAssignees.taskId, overdueIds)),
      legacyAssigneeIds.length > 0
        ? db
            .select({
              id: users.id,
              name: users.name,
              avatar: users.avatar,
            })
            .from(users)
            .where(inArray(users.id, legacyAssigneeIds))
        : Promise.resolve([]),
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

    const assigneeMap = new Map<
      string,
      { id: string; name: string; avatar: string | null }[]
    >();
    for (const row of assigneeRows) {
      const list = assigneeMap.get(row.taskId) || [];
      list.push({
        id: row.userId,
        name: row.userName || "Unknown",
        avatar: row.userAvatar || null,
      });
      assigneeMap.set(row.taskId, list);
    }

    const legacyUserMap = new Map(
      legacyUsers.map((u) => [
        u.id,
        { id: u.id, name: u.name || "Unknown", avatar: u.avatar || null },
      ]),
    );

    // Strictly hide parent ID and parent title if actor cannot view parent (batched!)
    const parentMetaMap = new Map<string, { title: string; canView: boolean }>();
    const parentAccessMap = await batchCanActorViewTasks(parentRows, actor);
    for (const pRow of parentRows) {
      const access = parentAccessMap.get(pRow.id);
      parentMetaMap.set(pRow.id, {
        title: pRow.title,
        canView: Boolean(access?.canView),
      });
    }

    const statusLabelMap: Record<string, string> = {
      TODO: "Todo",
      IN_PROGRESS: "In progress",
      ON_HOLD: "On Hold",
      DONE: "Done",
      CANCELLED: "Cancelled",
    };

    return overdueRows.map(({ task, dueDateIso, daysOverdue }) => {
      let assigneesForTask = assigneeMap.get(task.id) || [];
      if (assigneesForTask.length === 0 && task.assigneeId) {
        const legacy = legacyUserMap.get(task.assigneeId);
        if (legacy) assigneesForTask = [legacy];
      }

      const isSubtask = Boolean(task.parentTaskId);
      const parentMeta = task.parentTaskId
        ? parentMetaMap.get(task.parentTaskId)
        : undefined;
      const canViewParent = Boolean(isSubtask && parentMeta?.canView);

      return {
        id: task.id,
        title: task.title,
        teamName: task.teamName || "No Team",
        priority: task.priority
          ? task.priority.charAt(0).toUpperCase() +
            task.priority.slice(1).toLowerCase()
          : "Medium",
        status: statusLabelMap[task.status || "TODO"] || "Todo",
        dueDate: formatWorkspaceDateDDMMYYYY(dueDateIso) || "N/A",
        dueDateIso,
        daysOverdue,
        isSubtask,
        canViewParent,
        parentTaskId: canViewParent ? task.parentTaskId : null,
        parentTitle: canViewParent ? (parentMeta?.title ?? null) : null,
        assignees: assigneesForTask.map((a) => a.name),
        assigneeDetails: assigneesForTask,
        workspaceTimezone: timeZone,
      };
    });
  }

  // ==================== FILTER HELPERS ====================

  private getTaskFilter(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
  ): any[] {
    // Rule #3: Headline dashboard counts use top-level tasks only
    return [
      ...buildTaskVisibilityConditions({
        id: userId,
        workspaceId,
        permissions: userPermissions,
        teamId: userTeamId,
      }),
      isNull(tasks.parentTaskId),
    ];
  }

  private getPeopleFilter(
    _workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
  ): any[] {
    const canManageAll = userPermissions.includes("user_management");

    if (canManageAll) {
      return [];
    }

    if (userTeamId) {
      return [eq(workspaceMembers.teamId, userTeamId)];
    }

    return [eq(workspaceMembers.userId, userId)];
  }

  async getLiveActivity(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    limit: number = 10,
  ) {
    const canManageAll = userPermissions.includes("user_management");

    const canManageTeam = userPermissions.includes("team_management");

    const activityFilter: any[] = [eq(activityLogs.workspaceId, workspaceId)];

    // =====================================================
    // 1. ADMIN / FULL ACCESS
    // =====================================================
    if (canManageAll) {
      // No additional restriction.
    }

    // =====================================================
    // 2. TEAM MANAGER
    // =====================================================
    else if (canManageTeam && userTeamId) {
      activityFilter.push(
        inArray(
          activityLogs.userId,
          db
            .select({
              userId: workspaceMembers.userId,
            })
            .from(workspaceMembers)
            .where(
              and(
                eq(workspaceMembers.workspaceId, workspaceId),
                eq(workspaceMembers.teamId, userTeamId),
              ),
            ),
        ),
      );
    }

    // =====================================================
    // 3. NORMAL EMPLOYEE
    // =====================================================
    else {
      activityFilter.push(eq(activityLogs.userId, userId));
    }

    // Never expose task activity (titles/actions) for tasks the viewer cannot currently open
    if (!canManageAll) {
      const visibleTaskIdsSubquery = db
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            ...buildTaskVisibilityConditions({
              id: userId,
              workspaceId,
              permissions: userPermissions,
              teamId: userTeamId,
            }),
          ),
        );
      activityFilter.push(
        or(
          ne(activityLogs.entityType, "task"),
          inArray(activityLogs.entityId, visibleTaskIdsSubquery),
        ),
      );
    }

    // =====================================================
    // TOTAL COUNT
    // =====================================================

    const [totalResult] = await db
      .select({
        count: count(),
      })
      .from(activityLogs)
      .where(and(...activityFilter));

    const totalCount = Number(totalResult?.count ?? 0);

    // =====================================================
    // FETCH ACTIVITIES
    // =====================================================

    const activities = await db
      .select({
        id: activityLogs.id,
        userId: activityLogs.userId,
        action: activityLogs.action,
        actionTitle: activityLogs.actionTitle,
        entityType: activityLogs.entityType,
        entityId: activityLogs.entityId,
        createdAt: activityLogs.createdAt,
      })
      .from(activityLogs)
      .where(and(...activityFilter))
      .orderBy(desc(activityLogs.createdAt))
      .limit(limit);

    // =====================================================
    // BUILD RESPONSE (batched lookups — replaces per-row N+1 queries)
    // =====================================================

    const actorIds = Array.from(
      new Set(activities.map((a) => a.userId).filter(Boolean)),
    );
    const taskEntityIds = Array.from(
      new Set(
        activities
          .filter((a) => a.entityType === "task" && a.entityId)
          .map((a) => a.entityId!),
      ),
    );
    const userEntityIds = Array.from(
      new Set(
        activities
          .filter((a) => a.entityType === "user" && a.entityId)
          .map((a) => a.entityId!),
      ),
    );
    const teamEntityIds = Array.from(
      new Set(
        activities
          .filter((a) => a.entityType === "team" && a.entityId)
          .map((a) => a.entityId!),
      ),
    );
    const roleEntityIds = Array.from(
      new Set(
        activities
          .filter((a) => a.entityType === "role" && a.entityId)
          .map((a) => a.entityId!),
      ),
    );

    const [actorRows, taskRows, userRows, teamRows, roleRows] =
      await Promise.all([
        actorIds.length > 0
          ? db
              .select({ id: users.id, name: users.name })
              .from(users)
              .where(inArray(users.id, actorIds))
          : Promise.resolve([]),
        taskEntityIds.length > 0
          ? db
              .select({ id: tasks.id, title: tasks.title })
              .from(tasks)
              .where(
                and(
                  eq(tasks.workspaceId, workspaceId),
                  inArray(tasks.id, taskEntityIds),
                ),
              )
          : Promise.resolve([]),
        userEntityIds.length > 0
          ? db
              .select({ id: users.id, name: users.name })
              .from(users)
              .innerJoin(
                workspaceMembers,
                eq(users.id, workspaceMembers.userId),
              )
              .where(
                and(
                  eq(workspaceMembers.workspaceId, workspaceId),
                  inArray(users.id, userEntityIds),
                ),
              )
          : Promise.resolve([]),
        teamEntityIds.length > 0
          ? db
              .select({ id: teams.id, name: teams.name })
              .from(teams)
              .where(
                and(
                  eq(teams.workspaceId, workspaceId),
                  inArray(teams.id, teamEntityIds),
                ),
              )
          : Promise.resolve([]),
        roleEntityIds.length > 0
          ? db
              .select({ id: roles.id, name: roles.name })
              .from(roles)
              .where(inArray(roles.id, roleEntityIds))
          : Promise.resolve([]),
      ]);

    const actorMap = new Map(actorRows.map((r) => [r.id, r.name]));
    const taskTitleMap = new Map(taskRows.map((r) => [r.id, r.title]));
    const userNameMap = new Map(userRows.map((r) => [r.id, r.name]));
    const teamNameMap = new Map(teamRows.map((r) => [r.id, r.name]));
    const roleNameMap = new Map(roleRows.map((r) => [r.id, r.name]));

    const activitiesWithDetails = activities.map((activity) => {
      let targetName = "";

      if (activity.entityType === "task" && activity.entityId) {
        targetName = taskTitleMap.get(activity.entityId) || "a task";
      } else if (activity.entityType === "user" && activity.entityId) {
        targetName = userNameMap.get(activity.entityId) || "a user";
      } else if (activity.entityType === "team" && activity.entityId) {
        targetName = teamNameMap.get(activity.entityId) || "a team";
      } else if (activity.entityType === "role" && activity.entityId) {
        targetName = roleNameMap.get(activity.entityId) || "a role";
      } else if (activity.entityType === "workspace") {
        targetName = "workspace";
      } else if (activity.entityType === "leave") {
        targetName = "leave";
      } else if (activity.entityType === "attendance") {
        targetName = "attendance";
      } else {
        targetName = activity.entityType || "item";
      }

      return {
        id: String(activity.id),
        user: actorMap.get(activity.userId) || "Unknown User",
        action: activity.action,
        actionTitle: activity.actionTitle,
        target: targetName,

        // Return the original instant.
        // JSON serialization will send this as ISO UTC.
        createdAt: activity.createdAt,

        status: "success",
      };
    });

    return {
      activities: activitiesWithDetails,
      total: totalCount,
    };
  }

  private formatAction(action: string): string {
    if (action && action.includes(" ")) {
      return action;
    }

    const actionMap: Record<string, string> = {
      task_created: "created",
      task_updated: "updated",
      task_status_changed: "changed status of",
      task_deleted: "deleted",
      user_created: "added user",
      user_updated: "updated user",
      user_deleted: "removed user",
      team_created: "created team",
      workspace_created: "created workspace",
      attendance_marked: "marked attendance for",
      leave_applied: "applied for leave",
      leave_approved: "approved leave for",
      leave_rejected: "rejected leave for",
    };
    return actionMap[action] || "modified";
  }

  // ==================== REDESIGNED DASHBOARD ENDPOINTS ====================

  /**
   * Hydrate task rows with multi-assignees and strict parent privacy.
   */
  private async hydrateTaskRowsForActor(
    rows: Array<{
      id: string;
      title: string;
      teamName: string | null;
      priority: string | null;
      status: string | null;
      dueDate: Date | null;
      assigneeId: string | null;
      parentTaskId: string | null;
      createdAt: Date | null;
    }>,
    actor: TaskAccessActor,
    timeZone: string,
    todayStr: string,
  ) {
    if (rows.length === 0) return [];
    const taskIds = rows.map((r) => r.id);
    const parentIds = Array.from(
      new Set(
        rows.map((r) => r.parentTaskId).filter((pid): pid is string => Boolean(pid)),
      ),
    );
    const legacyAssigneeIds = Array.from(
      new Set(
        rows.map((r) => r.assigneeId).filter((aid): aid is string => Boolean(aid)),
      ),
    );

    const [assigneeRows, legacyUsers, parentRows] = await Promise.all([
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
      legacyAssigneeIds.length > 0
        ? db
            .select({ id: users.id, name: users.name, avatar: users.avatar })
            .from(users)
            .where(inArray(users.id, legacyAssigneeIds))
        : Promise.resolve([]),
      parentIds.length > 0
        ? db
            .select()
            .from(tasks)
            .where(
              and(
                eq(tasks.workspaceId, actor.workspaceId),
                inArray(tasks.id, parentIds),
              ),
            )
        : Promise.resolve([]),
    ]);

    const assigneeMap = new Map<
      string,
      { id: string; name: string; avatar: string | null }[]
    >();
    for (const row of assigneeRows) {
      const list = assigneeMap.get(row.taskId) || [];
      list.push({
        id: row.userId,
        name: row.userName || "Unknown",
        avatar: row.userAvatar || null,
      });
      assigneeMap.set(row.taskId, list);
    }
    const legacyUserMap = new Map(
      legacyUsers.map((u) => [
        u.id,
        { id: u.id, name: u.name || "Unknown", avatar: u.avatar || null },
      ]),
    );
    const parentMetaMap = new Map<string, { title: string; canView: boolean }>();
    const parentAccessMap = await batchCanActorViewTasks(parentRows, actor);
    for (const pRow of parentRows) {
      const access = parentAccessMap.get(pRow.id);
      parentMetaMap.set(pRow.id, {
        title: pRow.title,
        canView: Boolean(access?.canView),
      });
    }

    const [tY, tM, tD] = todayStr.split("-").map(Number);
    const todayUtcMs = Date.UTC(tY, tM - 1, tD);

    return rows.map((task) => {
      let assigneesForTask = assigneeMap.get(task.id) || [];
      if (assigneesForTask.length === 0 && task.assigneeId) {
        const legacy = legacyUserMap.get(task.assigneeId);
        if (legacy) assigneesForTask = [legacy];
      }
      const dueDateIso = toWorkspaceDateOnly(task.dueDate, timeZone);
      let daysOverdue = 0;
      if (dueDateIso && dueDateIso < todayStr) {
        const [dY, dM, dD] = dueDateIso.split("-").map(Number);
        daysOverdue = Math.max(
          1,
          Math.round((todayUtcMs - Date.UTC(dY, dM - 1, dD)) / 86_400_000),
        );
      }
      const isSubtask = Boolean(task.parentTaskId);
      const parentMeta = task.parentTaskId
        ? parentMetaMap.get(task.parentTaskId)
        : undefined;
      const canViewParent = Boolean(isSubtask && parentMeta?.canView);
      const priorityLabel = task.priority
        ? task.priority.charAt(0).toUpperCase() + task.priority.slice(1).toLowerCase()
        : "Medium";

      return {
        id: task.id,
        title: task.title,
        teamName: task.teamName || "No Team",
        priority: priorityLabel,
        status: STATUS_LABEL_MAP[task.status || "TODO"] || "Todo",
        dueDate: formatWorkspaceDateDDMMYYYY(dueDateIso) || "N/A",
        dueDateIso,
        daysOverdue,
        isSubtask,
        canViewParent,
        parentTaskId: canViewParent ? task.parentTaskId : null,
        parentTitle: canViewParent ? (parentMeta?.title ?? null) : null,
        assignees: assigneesForTask.map((a) => a.name),
        assigneeDetails: assigneesForTask,
        workspaceTimezone: timeZone,
      };
    });
  }

  /**
   * GET /api/dashboard/my-day
   * Reuses exact getOverdueTasks() logic so overdue counts match /api/dashboard/overdue.
   * Returns overdue items, due-today tasks/visible sub-tasks, and today's private user events.
   */
  async getMyDay(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    now: Date = new Date(),
    overdueLimit: number = 20,
  ) {
    const safeLimit = Math.min(100, Math.max(1, Number(overdueLimit) || 20));
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const todayStr = getWorkspaceDateString(timeZone, now);
    const actor: TaskAccessActor = {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    };

    // 1. Reuse exact overdue logic so counts & privacy match /api/dashboard/overdue,
    //    but cap the list payload returned in My Day (with hasMoreOverdue flag).
    const overdueAll = await this.getOverdueTasks(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
      now,
    );
    const overdue = overdueAll.slice(0, safeLimit);
    const hasMoreOverdue = overdueAll.length > safeLimit;

    // 2. Due-today open tasks & visible sub-tasks
    const visibility = buildTaskVisibilityConditions(actor);
    const candidateDueToday = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        teamName: teams.name,
        priority: tasks.priority,
        status: tasks.status,
        dueDate: tasks.dueDate,
        assigneeId: tasks.assigneeId,
        parentTaskId: tasks.parentTaskId,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .where(
        and(
          ...visibility,
          ne(tasks.status, "DONE"),
          ne(tasks.status, "CANCELLED"),
          isNotNull(tasks.dueDate),
        ),
      );

    const dueTodayRows = candidateDueToday
      .filter((t) => toWorkspaceDateOnly(t.dueDate, timeZone) === todayStr)
      .sort((a, b) => {
        const pDiff =
          (PRIORITY_RANK[b.priority || "MEDIUM"] || 0) -
          (PRIORITY_RANK[a.priority || "MEDIUM"] || 0);
        if (pDiff !== 0) return pDiff;
        return a.title.localeCompare(b.title);
      });

    const dueToday = await this.hydrateTaskRowsForActor(
      dueTodayRows,
      actor,
      timeZone,
      todayStr,
    );

    // 3. Today's private user events (strict privacy: creator or invitee ONLY, even for Admin)
    const eventRows = await db
      .select({
        id: userEvents.id,
        title: userEvents.title,
        eventDate: userEvents.eventDate,
        isAllDay: userEvents.isAllDay,
        startTime: userEvents.startTime,
        endTime: userEvents.endTime,
        createdById: userEvents.createdById,
      })
      .from(userEvents)
      .where(
        and(
          eq(userEvents.workspaceId, workspaceId),
          eq(userEvents.eventDate, todayStr),
          or(
            eq(userEvents.createdById, userId),
            exists(
              db
                .select({ id: userEventInvitees.id })
                .from(userEventInvitees)
                .where(
                  and(
                    eq(userEventInvitees.eventId, userEvents.id),
                    eq(userEventInvitees.userId, userId),
                  ),
                ),
            ),
          ),
        ),
      )
      .orderBy(asc(userEvents.startTime), asc(userEvents.createdAt));

    const eventIds = eventRows.map((e) => e.id);
    const inviteeCountMap = new Map<string, number>();
    if (eventIds.length > 0) {
      const invRows = await db
        .select({ eventId: userEventInvitees.eventId, cnt: count() })
        .from(userEventInvitees)
        .where(inArray(userEventInvitees.eventId, eventIds))
        .groupBy(userEventInvitees.eventId);
      for (const r of invRows) inviteeCountMap.set(r.eventId, Number(r.cnt));
    }

    const events = eventRows.map((ev) => ({
      id: ev.id,
      itemType: "event" as const,
      title: ev.title,
      eventDate: ev.eventDate,
      isAllDay: Boolean(ev.isAllDay),
      startTime: ev.isAllDay ? null : ev.startTime || null,
      endTime: ev.isAllDay ? null : ev.endTime || null,
      isCreator: ev.createdById === userId,
      inviteeCount: inviteeCountMap.get(ev.id) || 0,
    }));

    return {
      timezone: timeZone,
      todayIso: todayStr,
      overdue,
      dueToday,
      events,
      hasMoreOverdue,
      overdueLimit: safeLimit,
      counts: {
        overdue: overdueAll.length,
        dueToday: dueToday.length,
        events: events.length,
        subtasksInOverdue: overdueAll.filter((t) => t.isSubtask).length,
        subtasksInDueToday: dueToday.filter((t) => t.isSubtask).length,
      },
    };
  }

  /**
   * GET /api/dashboard/summary?range=7d|30d|90d&scope=self|team|workspace
   * - scope=self: strictly tasks created by or assigned to caller (never leaks others' tasks)
   * - scope=team: requires team_management, strictly actor's teamId (never whole workspace)
   * - scope=workspace: requires hr_dashboard ONLY
   */
  async getSummary(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId: string | null | undefined,
    rawRange?: string,
    rawScope?: string,
    now: Date = new Date(),
  ) {
    const { range, days } = parseDashboardRange(rawRange);
    const scope = parseDashboardScope(rawScope);

    if (scope === "workspace" && !userPermissions.includes("hr_dashboard")) {
      throw new AppError(
        "You do not have permission to view workspace-wide trends.",
        403,
        "FORBIDDEN",
      );
    }

    if (scope === "team" && !userPermissions.includes("team_management")) {
      throw new AppError(
        "You do not have permission to view team progress.",
        403,
        "FORBIDDEN",
      );
    }

    const timeZone = await getWorkspaceTimezone(workspaceId);
    const todayStr = getWorkspaceDateString(timeZone, now);
    const startDateIso = shiftIsoDate(todayStr, -(days - 1));
    const prevStartIso = shiftIsoDate(startDateIso, -days);
    const prevEndIso = shiftIsoDate(startDateIso, -1);

    // Build strict scope condition
    if (scope === "team" && !userTeamId) {
      return {
        range,
        scope,
        hasTeam: false,
        timezone: timeZone,
        todayIso: todayStr,
        startDateIso,
        endDateIso: todayStr,
        kpis: {
          openTasks: 0,
          dueToday: 0,
          overdue: 0,
          visibleOverdueTotal: 0,
          completedInRange: 0,
          completedPrevRange: 0,
          completedDeltaPct: null as number | null,
          assignedSubtasksOpen: 0,
          hoursLogged: 0,
          hoursSparkline: [] as { label: string; value: number }[],
          completedSparkline: [] as { label: string; value: number }[],
          openSparkline: [] as { label: string; value: number }[],
          dueTodaySparkline: [] as { label: string; value: number }[],
        },
        statusDistribution: [] as { key: string; label: string; count: number }[],
        completedTrend: [] as { label: string; count: number }[],
        meta: {
          dateFilterAffects: ["completedInRange", "completedTrend", "hoursLogged"],
          completedTrendBasis: "Completion date from activity history (falls back to last-updated if no history)",
          completedFromHistoryCount: 0,
          completedFallbackCount: 0,
          excludesEvents: true,
        },
      };
    }

    const scopeConditions: any[] = [eq(tasks.workspaceId, workspaceId)];
    if (scope === "team") {
      scopeConditions.push(eq(tasks.teamId, userTeamId!));
    } else if (scope === "self") {
      scopeConditions.push(
        or(
          eq(tasks.createdById, userId),
          eq(tasks.assigneeId, userId),
          inArray(
            tasks.id,
            db
              .select({ taskId: taskAssignees.taskId })
              .from(taskAssignees)
              .where(eq(taskAssignees.userId, userId)),
          ),
        ),
      );
    }

    // Fetch all tasks in scope (top-level + subtasks counted separately)
    // Replace getOverdueTasks() with a single fast SQL aggregate matching exact workspace-TZ bounds
    const startOfTodayUtc = getUTCFromLocal(todayStr, "00:00", timeZone);
    const actor: TaskAccessActor = {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    };
    const visibility = buildTaskVisibilityConditions(actor);

    const [scopedTasks, [visibleOverdueRow], myAttendanceRows] = await Promise.all([
      db
        .select({
          id: tasks.id,
          status: tasks.status,
          priority: tasks.priority,
          dueDate: tasks.dueDate,
          parentTaskId: tasks.parentTaskId,
          teamId: tasks.teamId,
          createdAt: tasks.createdAt,
          updatedAt: tasks.updatedAt,
        })
        .from(tasks)
        .where(and(...scopeConditions)),
      db
        .select({ cnt: count() })
        .from(tasks)
        .where(
          and(
            ...visibility,
            ne(tasks.status, "DONE"),
            ne(tasks.status, "CANCELLED"),
            isNotNull(tasks.dueDate),
            lt(tasks.dueDate, startOfTodayUtc),
          ),
        ),
      db
        .select({
          date: attendance.date,
          totalMinutes: attendance.totalMinutes,
        })
        .from(attendance)
        .where(
          and(
            eq(attendance.workspaceId, workspaceId),
            eq(attendance.userId, userId),
            gte(attendance.date, startDateIso),
            lte(attendance.date, todayStr),
          ),
        ),
    ]);
    const visibleOverdueTotal = Number(visibleOverdueRow?.cnt || 0);

    const topLevelTasks = scopedTasks.filter((t) => !t.parentTaskId);
    const assignedSubtasksOpen = scopedTasks.filter(
      (t) =>
        Boolean(t.parentTaskId) &&
        t.status !== "DONE" &&
        t.status !== "CANCELLED",
    ).length;

    // Status distribution (top-level tasks; excludes CANCELLED from donut total)
    const statusCounts: Record<string, number> = {
      TODO: 0,
      IN_PROGRESS: 0,
      REVIEW: 0,
      ON_HOLD: 0,
      DONE: 0,
      CANCELLED: 0,
    };
    let openTasks = 0;
    let dueToday = 0;

    for (const t of topLevelTasks) {
      const st = t.status || "TODO";
      statusCounts[st] = (statusCounts[st] || 0) + 1;
      if (st !== "DONE" && st !== "CANCELLED") {
        openTasks++;
        const dueIso = toWorkspaceDateOnly(t.dueDate, timeZone);
        if (dueIso === todayStr) dueToday++;
      }
    }

    const statusDistribution = [
      { key: "TODO", label: "Todo", count: statusCounts.TODO || 0 },
      { key: "IN_PROGRESS", label: "In progress", count: statusCounts.IN_PROGRESS || 0 },
      ...(statusCounts.REVIEW > 0
        ? [{ key: "REVIEW", label: "In Review", count: statusCounts.REVIEW }]
        : []),
      { key: "ON_HOLD", label: "On Hold", count: statusCounts.ON_HOLD || 0 },
      { key: "DONE", label: "Done", count: statusCounts.DONE || 0 },
      ...(statusCounts.CANCELLED > 0
        ? [{ key: "CANCELLED", label: "Cancelled", count: statusCounts.CANCELLED }]
        : []),
    ];

    // Bucket builder: daily for 7d, 5-day/daily for 30d (we'll use daily for 7d & 30d), weekly for 90d
    const bucketCount = range === "7d" ? 7 : range === "30d" ? 30 : 13;
    const bucketSizeDays = range === "90d" ? 7 : 1;
    const buckets: { startIso: string; endIso: string; label: string; count: number }[] = [];

    if (range === "90d") {
      for (let i = 0; i < bucketCount; i++) {
        const bStart = shiftIsoDate(startDateIso, i * bucketSizeDays);
        const bEnd = i === bucketCount - 1 ? todayStr : shiftIsoDate(bStart, bucketSizeDays - 1);
        buckets.push({
          startIso: bStart,
          endIso: bEnd > todayStr ? todayStr : bEnd,
          label: formatShortIsoLabel(bStart),
          count: 0,
        });
      }
    } else {
      for (let i = 0; i < days; i++) {
        const iso = shiftIsoDate(startDateIso, i);
        buckets.push({
          startIso: iso,
          endIso: iso,
          label: formatShortIsoLabel(iso),
          count: 0,
        });
      }
    }

    // Look up actual "marked Done" date from activity_logs for currently-DONE top-level tasks
    const doneTopLevelIds = topLevelTasks
      .filter((t) => t.status === "DONE")
      .map((t) => t.id);

    const doneTimestampByTaskId = new Map<string, Date>();
    if (doneTopLevelIds.length > 0) {
      const doneLogs = await db
        .select({
          entityId: activityLogs.entityId,
          action: activityLogs.action,
          actionTitle: activityLogs.actionTitle,
          details: activityLogs.details,
          createdAt: activityLogs.createdAt,
        })
        .from(activityLogs)
        .where(
          and(
            eq(activityLogs.workspaceId, workspaceId),
            eq(activityLogs.entityType, "task"),
            inArray(activityLogs.entityId, doneTopLevelIds),
          ),
        )
        .orderBy(desc(activityLogs.createdAt));

      for (const log of doneLogs) {
        const taskId = log.entityId;
        if (!taskId || doneTimestampByTaskId.has(taskId)) continue;
        if (this.isTaskMarkedDoneActivity(log)) {
          doneTimestampByTaskId.set(taskId, log.createdAt);
        }
      }
    }

    let completedInRange = 0;
    let completedPrevRange = 0;
    let completedFromHistoryCount = 0;
    let completedFallbackCount = 0;
    const completedByDay = new Map<string, number>();

    const resolveDoneDateIso = (t: (typeof topLevelTasks)[number]): { iso: string | null; fromHistory: boolean } => {
      const histDate = doneTimestampByTaskId.get(t.id);
      if (histDate) {
        return { iso: toWorkspaceDateOnly(histDate, timeZone), fromHistory: true };
      }
      return { iso: toWorkspaceDateOnly(t.updatedAt || t.createdAt, timeZone), fromHistory: false };
    };

    for (const t of topLevelTasks) {
      if (t.status !== "DONE") continue;
      const { iso: doneIso, fromHistory } = resolveDoneDateIso(t);
      if (!doneIso) continue;
      if (fromHistory) completedFromHistoryCount++;
      else completedFallbackCount++;

      if (doneIso >= startDateIso && doneIso <= todayStr) {
        completedInRange++;
        completedByDay.set(doneIso, (completedByDay.get(doneIso) || 0) + 1);
        const idx =
          range === "90d"
            ? Math.min(
                buckets.length - 1,
                Math.floor(diffDaysUtc(startDateIso, doneIso) / bucketSizeDays),
              )
            : diffDaysUtc(startDateIso, doneIso);
        if (idx >= 0 && idx < buckets.length) {
          buckets[idx].count++;
        }
      } else if (doneIso >= prevStartIso && doneIso <= prevEndIso) {
        completedPrevRange++;
      }
    }

    const completedTrendBasis =
      completedFallbackCount > 0
        ? `Completion date from activity history (fallback to last-updated for ${completedFallbackCount} task${completedFallbackCount === 1 ? "" : "s"} without history)`
        : completedFromHistoryCount > 0
          ? "Completion date from activity history"
          : "Completion date from activity history (falls back to last-updated if no history)";

    const completedDeltaPct =
      completedPrevRange > 0
        ? Math.round(((completedInRange - completedPrevRange) / completedPrevRange) * 100)
        : completedInRange > 0
          ? 100
          : 0;

    // Precompute workspace-TZ dates ONCE per top-level task (avoids repeated Intl.DateTimeFormat calls)
    const precomputed = topLevelTasks.map((t) => {
      const done = t.status === "DONE" ? resolveDoneDateIso(t) : { iso: null, fromHistory: false };
      return {
        status: t.status,
        createdIso: toWorkspaceDateOnly(t.createdAt, timeZone),
        dueIso: toWorkspaceDateOnly(t.dueDate, timeZone),
        doneIso: done.iso,
      };
    });

    // Sparkline for open/due-today over last 7 buckets (created vs completed or daily due counts)
    const sparkDays = Math.min(days, 8);
    const sparkStart = shiftIsoDate(todayStr, -(sparkDays - 1));
    const openSparkline: { label: string; value: number }[] = [];
    const dueTodaySparkline: { label: string; value: number }[] = [];
    for (let i = 0; i < sparkDays; i++) {
      const iso = shiftIsoDate(sparkStart, i);
      let createdByIso = 0;
      let dueOnIso = 0;
      for (const p of precomputed) {
        if (p.createdIso && p.createdIso <= iso && p.status !== "CANCELLED") {
          if (p.status !== "DONE" || (p.doneIso && p.doneIso > iso)) {
            createdByIso++;
          }
        }
        if (p.status !== "DONE" && p.status !== "CANCELLED" && p.dueIso === iso) {
          dueOnIso++;
        }
      }
      openSparkline.push({ label: formatShortIsoLabel(iso), value: createdByIso });
      dueTodaySparkline.push({ label: formatShortIsoLabel(iso), value: dueOnIso });
    }

    // Hours logged (always the authenticated user's own attendance)
    const minutesByDate = new Map<string, number>();
    let totalMinutes = 0;
    for (const row of myAttendanceRows) {
      const mins = Number(row.totalMinutes || 0);
      totalMinutes += mins;
      minutesByDate.set(row.date, (minutesByDate.get(row.date) || 0) + mins);
    }
    const hoursLogged = Math.round((totalMinutes / 60) * 10) / 10;
    const hoursSparkline: { label: string; value: number }[] = [];
    for (let i = Math.max(0, days - 8); i < days; i++) {
      const iso = shiftIsoDate(startDateIso, i);
      hoursSparkline.push({
        label: formatShortIsoLabel(iso),
        value: Math.round(((minutesByDate.get(iso) || 0) / 60) * 10) / 10,
      });
    }

    // Reuse exact workspace-TZ overdue definition via SQL aggregate / scoped rows
    let scopedOverdueCount = visibleOverdueTotal;
    if (scope === "team" || scope === "workspace") {
      scopedOverdueCount = scopedTasks.filter((t) => {
        if (t.status === "DONE" || t.status === "CANCELLED") return false;
        const dueIso = toWorkspaceDateOnly(t.dueDate, timeZone);
        return Boolean(dueIso && dueIso < todayStr);
      }).length;
    }

    // Also compute completed sparkline (up to last 8 buckets for crisp mini line)
    const completedSparkline = buckets.slice(-8).map((b) => ({
      label: b.label,
      value: b.count,
    }));

    return {
      range,
      scope,
      hasTeam: scope === "team" ? Boolean(userTeamId) : true,
      timezone: timeZone,
      todayIso: todayStr,
      startDateIso,
      endDateIso: todayStr,
      kpis: {
        openTasks,
        dueToday,
        overdue: scopedOverdueCount,
        visibleOverdueTotal,
        completedInRange,
        completedPrevRange,
        completedDeltaPct,
        assignedSubtasksOpen,
        hoursLogged,
        hoursSparkline,
        completedSparkline,
        openSparkline,
        dueTodaySparkline,
      },
      statusDistribution,
      completedTrend: buckets.map((b) => ({
        label: b.label,
        startIso: b.startIso,
        endIso: b.endIso,
        count: b.count,
      })),
      meta: {
        dateFilterAffects: ["completedInRange", "completedTrend", "hoursLogged"],
        completedTrendBasis,
        completedFromHistoryCount,
        completedFallbackCount,
        excludesEvents: true,
      },
    };
  }

  /**
   * Pure helper: true when an activity_logs row represents THIS task being
   * marked Done (via Kanban move, Task update, or Create as Done).
   * Explicitly ignores sub-task summary rows logged on a parent task.
   */
  private isTaskMarkedDoneActivity(log: {
    action: string | null;
    actionTitle: string | null;
    details: unknown;
  }): boolean {
    let details: Record<string, any> | null = null;
    if (log.details && typeof log.details === "object") {
      details = log.details as Record<string, any>;
    } else if (typeof log.details === "string") {
      try {
        const parsed = JSON.parse(log.details);
        if (parsed && typeof parsed === "object") details = parsed;
      } catch {
        details = null;
      }
    }

    // Never treat a sub-task completion summary logged on the parent as parent Done
    if (details?.source === "subtasks" || details?.subtaskId) {
      return false;
    }

    const isDoneStr = (v: unknown) =>
      typeof v === "string" && v.trim().toUpperCase() === "DONE";

    if (details) {
      if (isDoneStr(details.newStatus)) return true;
      const actionLower = String(log.action || "").trim().toLowerCase();
      if (actionLower === "create" && isDoneStr(details.status)) return true;
      if (Array.isArray(details.changes)) {
        for (const ch of details.changes) {
          if (ch && ch.field === "status" && isDoneStr(ch.newValue)) {
            return true;
          }
        }
      }
      // If details explicitly records a different newStatus or status change, do not fall back to title regex
      if (details.newStatus !== undefined) return false;
      if (Array.isArray(details.changes) && details.changes.some((c: any) => c?.field === "status")) {
        return false;
      }
    }

    // Legacy fallback for rows written before structured details existed
    const title = String(log.actionTitle || "");
    if (/sub-task/i.test(title)) return false;
    return /\bto\s+done\b/i.test(title);
  }

  /**
   * GET /api/dashboard/team-status
   * Requires team_management. Strictly scoped to actor's own teamId (NEVER whole workspace).
   * Tasks at Risk rule (user decision #1):
   *   - Overdue (due date strictly before today in workspace TZ), OR
   *   - Due within 24 hours, OR
   *   - Urgent or High priority due within 3 days.
   */
  async getTeamStatus(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    now: Date = new Date(),
  ) {
    if (!userPermissions.includes("team_management")) {
      throw new AppError(
        "You do not have permission to view team status.",
        403,
        "FORBIDDEN",
      );
    }

    const timeZone = await getWorkspaceTimezone(workspaceId);
    const todayStr = getWorkspaceDateString(timeZone, now);
    const plus3DaysStr = shiftIsoDate(todayStr, 3);

    const [[settings], [todayHoliday]] = await Promise.all([
      db
        .select({ weeklyOffDays: attendanceSettings.weeklyOffDays })
        .from(attendanceSettings)
        .where(eq(attendanceSettings.workspaceId, workspaceId))
        .limit(1),
      db
        .select({ name: workspaceHolidays.name })
        .from(workspaceHolidays)
        .where(
          and(
            eq(workspaceHolidays.workspaceId, workspaceId),
            eq(workspaceHolidays.holidayDate, todayStr),
          ),
        )
        .limit(1),
    ]);
    const weeklyOffDays = parseWeeklyOffDays(settings?.weeklyOffDays);
    const isWeeklyOff = weeklyOffDays.includes(weekdayOfIsoDate(todayStr));
    const isHoliday = Boolean(todayHoliday);

    if (!userTeamId) {
      return {
        hasTeam: false,
        teamId: null,
        teamName: null,
        timezone: timeZone,
        todayIso: todayStr,
        isWeeklyOff,
        isHoliday,
        holidayName: todayHoliday?.name || null,
        memberCount: 0,
        punchedInCount: 0,
        onLeave: [],
        notPunchedIn: [],
        tasksAtRisk: [],
        progress: {
          total: 0,
          done: 0,
          inProgress: 0,
          review: 0,
          todo: 0,
          onHold: 0,
          cancelled: 0,
          activeTotal: 0,
          completionRate: 0,
        },
      };
    }

    const [[teamRow], memberRows, teamTasks] = await Promise.all([
      db
        .select({ id: teams.id, name: teams.name })
        .from(teams)
        .where(and(eq(teams.id, userTeamId), eq(teams.workspaceId, workspaceId)))
        .limit(1),
      db
        .select({
          id: users.id,
          name: users.name,
          avatar: users.avatar,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.teamId, userTeamId),
            eq(users.isActive, "Active"),
          ),
        )
        .orderBy(asc(users.name)),
      db
        .select({
          id: tasks.id,
          title: tasks.title,
          teamName: teams.name,
          priority: tasks.priority,
          status: tasks.status,
          dueDate: tasks.dueDate,
          assigneeId: tasks.assigneeId,
          parentTaskId: tasks.parentTaskId,
          createdAt: tasks.createdAt,
        })
        .from(tasks)
        .leftJoin(teams, eq(tasks.teamId, teams.id))
        .where(
          and(eq(tasks.workspaceId, workspaceId), eq(tasks.teamId, userTeamId)),
        ),
    ]);

    const memberIds = memberRows.map((m) => m.id);
    const [leaveRows, attRows] = memberIds.length
      ? await Promise.all([
          db
            .select({
              userId: leaves.userId,
              leaveTypeName: leaveTypes.name,
              endDate: leaves.endDate,
            })
            .from(leaves)
            .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
            .where(
              and(
                eq(leaves.workspaceId, workspaceId),
                inArray(leaves.userId, memberIds),
                eq(leaves.status, "APPROVED"),
                lte(leaves.startDate, todayStr),
                gte(leaves.endDate, todayStr),
              ),
            ),
          db
            .select({
              userId: attendance.userId,
              status: attendance.status,
              checkInTime: attendance.checkInTime,
            })
            .from(attendance)
            .where(
              and(
                eq(attendance.workspaceId, workspaceId),
                inArray(attendance.userId, memberIds),
                eq(attendance.date, todayStr),
              ),
            ),
        ])
      : [[], []];

    const leaveMap = new Map<string, { leaveType: string; endDate: string }>();
    for (const lv of leaveRows) {
      leaveMap.set(lv.userId, {
        leaveType: lv.leaveTypeName || "Approved Leave",
        endDate: lv.endDate,
      });
    }
    const attMap = new Map<string, { status: string; checkInTime: Date | null }>();
    for (const a of attRows) {
      attMap.set(a.userId, { status: a.status, checkInTime: a.checkInTime });
    }

    const onLeave: { id: string; name: string; avatar: string | null; reason: string }[] = [];
    const notPunchedIn: { id: string; name: string; avatar: string | null }[] = [];
    let punchedInCount = 0;

    for (const m of memberRows) {
      const lv = leaveMap.get(m.id);
      const att = attMap.get(m.id);
      if (lv || att?.status === "ON_LEAVE") {
        onLeave.push({
          id: m.id,
          name: m.name,
          avatar: m.avatar || null,
          reason: lv ? lv.leaveType : "On Leave",
        });
      } else if (att?.checkInTime) {
        punchedInCount++;
      } else {
        notPunchedIn.push({
          id: m.id,
          name: m.name,
          avatar: m.avatar || null,
        });
      }
    }

    // Team Progress (top-level tasks in actor's team)
    const progress = {
      total: 0,
      done: 0,
      inProgress: 0,
      review: 0,
      todo: 0,
      onHold: 0,
      cancelled: 0,
      activeTotal: 0,
      completionRate: 0,
    };
    for (const t of teamTasks) {
      if (t.parentTaskId) continue;
      progress.total++;
      if (t.status === "DONE") progress.done++;
      else if (t.status === "IN_PROGRESS") progress.inProgress++;
      else if (t.status === "REVIEW") progress.review++;
      else if (t.status === "ON_HOLD") progress.onHold++;
      else if (t.status === "CANCELLED") progress.cancelled++;
      else progress.todo++;
    }
    progress.activeTotal = Math.max(0, progress.total - progress.cancelled);
    progress.completionRate =
      progress.activeTotal > 0
        ? Math.round((progress.done / progress.activeTotal) * 100)
        : 0;

    // Tasks at Risk: overdue, due within 24 hours, or Urgent/High due within 3 days
    const actor: TaskAccessActor = {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    };
    const nowMs = now.getTime();
    const riskRaw: {
      row: (typeof teamTasks)[number];
      riskReason: "overdue" | "due_24h" | "high_priority_soon";
      dueDateIso: string;
      severity: number;
    }[] = [];

    for (const t of teamTasks) {
      if (t.status === "DONE" || t.status === "CANCELLED") continue;
      if (!t.dueDate) continue;
      const dueDateIso = toWorkspaceDateOnly(t.dueDate, timeZone);
      if (!dueDateIso) continue;
      const dueMs = new Date(t.dueDate).getTime();
      const isUrgentOrHigh = t.priority === "URGENT" || t.priority === "HIGH";

      if (dueDateIso < todayStr) {
        riskRaw.push({ row: t, riskReason: "overdue", dueDateIso, severity: 1 });
      } else if (
        dueDateIso === todayStr ||
        (!isNaN(dueMs) && dueMs >= nowMs && dueMs - nowMs <= 86_400_000)
      ) {
        riskRaw.push({ row: t, riskReason: "due_24h", dueDateIso, severity: 2 });
      } else if (isUrgentOrHigh && dueDateIso <= plus3DaysStr) {
        riskRaw.push({
          row: t,
          riskReason: "high_priority_soon",
          dueDateIso,
          severity: 3,
        });
      }
    }

    riskRaw.sort((a, b) => {
      if (a.severity !== b.severity) return a.severity - b.severity;
      if (a.dueDateIso !== b.dueDateIso) {
        return a.dueDateIso.localeCompare(b.dueDateIso);
      }
      return (
        (PRIORITY_RANK[b.row.priority || "MEDIUM"] || 0) -
        (PRIORITY_RANK[a.row.priority || "MEDIUM"] || 0)
      );
    });

    const hydratedRisk = await this.hydrateTaskRowsForActor(
      riskRaw.map((r) => r.row),
      actor,
      timeZone,
      todayStr,
    );
    const tasksAtRisk = hydratedRisk.map((item, idx) => ({
      ...item,
      riskReason: riskRaw[idx].riskReason,
    }));

    return {
      hasTeam: true,
      teamId: userTeamId,
      teamName: teamRow?.name || "My Team",
      timezone: timeZone,
      todayIso: todayStr,
      isWeeklyOff,
      isHoliday,
      holidayName: todayHoliday?.name || null,
      memberCount: memberRows.length,
      punchedInCount,
      onLeave,
      notPunchedIn,
      tasksAtRisk,
      progress,
    };
  }

  /**
   * GET /api/dashboard/pending-approvals
   * Gates leaves and reimbursements independently by their exact permissions.
   */
  async getPendingApprovals(workspaceId: string, userPermissions: string[]) {
    const canLeaves = userPermissions.includes("leave_management");
    const canApproveReimb =
      userPermissions.includes("reimbursements.approve") ||
      userPermissions.includes("reimbursements.reject");
    const canPayReimb = userPermissions.includes("reimbursements.pay");
    const canReimb = canApproveReimb || canPayReimb;

    if (!canLeaves && !canReimb) {
      throw new AppError(
        "You do not have permission to view pending approvals.",
        403,
        "FORBIDDEN",
      );
    }

    let leaveSummary: {
      pendingCount: number;
      items: {
        id: string;
        employeeName: string;
        employeeAvatar: string | null;
        leaveType: string;
        startDate: string;
        endDate: string;
        createdAt: string;
      }[];
    } | null = null;

    if (canLeaves) {
      const [[leaveCnt], leaveItems] = await Promise.all([
        db
          .select({ count: count() })
          .from(leaves)
          .where(
            and(eq(leaves.workspaceId, workspaceId), eq(leaves.status, "PENDING")),
          ),
        db
          .select({
            id: leaves.id,
            employeeName: users.name,
            employeeAvatar: users.avatar,
            leaveType: leaveTypes.name,
            startDate: leaves.startDate,
            endDate: leaves.endDate,
            createdAt: leaves.createdAt,
          })
          .from(leaves)
          .innerJoin(users, eq(leaves.userId, users.id))
          .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
          .where(
            and(eq(leaves.workspaceId, workspaceId), eq(leaves.status, "PENDING")),
          )
          .orderBy(desc(leaves.createdAt))
          .limit(5),
      ]);

      leaveSummary = {
        pendingCount: Number(leaveCnt?.count || 0),
        items: leaveItems.map((l) => ({
          id: l.id,
          employeeName: l.employeeName || "Unknown",
          employeeAvatar: l.employeeAvatar || null,
          leaveType: l.leaveType || "Leave",
          startDate: l.startDate,
          endDate: l.endDate,
          createdAt: l.createdAt.toISOString(),
        })),
      };
    }

    let reimbSummary: {
      pendingCount: number;
      awaitingPaymentCount: number;
      totalActionable: number;
      items: {
        id: string;
        claimNumber: string;
        title: string;
        employeeName: string;
        employeeAvatar: string | null;
        amount: number;
        currency: string;
        status: string;
        submittedAt: string;
      }[];
    } | null = null;

    if (canReimb) {
      const allowedStatuses: Array<"PENDING" | "APPROVED"> = [];
      if (canApproveReimb) allowedStatuses.push("PENDING");
      if (canPayReimb) allowedStatuses.push("APPROVED");

      const [pendingCntRes, payCntRes, reimbItems] = await Promise.all([
        canApproveReimb
          ? db
              .select({ count: count() })
              .from(reimbursements)
              .where(
                and(
                  eq(reimbursements.workspaceId, workspaceId),
                  eq(reimbursements.status, "PENDING"),
                ),
              )
          : Promise.resolve([{ count: 0 }]),
        canPayReimb
          ? db
              .select({ count: count() })
              .from(reimbursements)
              .where(
                and(
                  eq(reimbursements.workspaceId, workspaceId),
                  eq(reimbursements.status, "APPROVED"),
                ),
              )
          : Promise.resolve([{ count: 0 }]),
        db
          .select({
            id: reimbursements.id,
            claimNumber: reimbursements.claimNumber,
            title: reimbursements.title,
            employeeName: users.name,
            employeeAvatar: users.avatar,
            amount: reimbursements.amount,
            currency: reimbursements.currency,
            status: reimbursements.status,
            submittedAt: reimbursements.submittedAt,
          })
          .from(reimbursements)
          .innerJoin(users, eq(reimbursements.employeeId, users.id))
          .where(
            and(
              eq(reimbursements.workspaceId, workspaceId),
              inArray(reimbursements.status, allowedStatuses),
            ),
          )
          .orderBy(desc(reimbursements.submittedAt))
          .limit(5),
      ]);

      const pendingCount = Number(pendingCntRes[0]?.count || 0);
      const awaitingPaymentCount = Number(payCntRes[0]?.count || 0);

      reimbSummary = {
        pendingCount,
        awaitingPaymentCount,
        totalActionable: pendingCount + awaitingPaymentCount,
        items: reimbItems.map((r) => ({
          id: r.id,
          claimNumber: r.claimNumber,
          title: r.title,
          employeeName: r.employeeName || "Unknown",
          employeeAvatar: r.employeeAvatar || null,
          amount: Number(r.amount),
          currency: r.currency || "INR",
          status: r.status,
          submittedAt: r.submittedAt.toISOString(),
        })),
      };
    }

    return {
      leaves: leaveSummary,
      reimbursements: reimbSummary,
    };
  }

  /**
   * GET /api/dashboard/upcoming-highlights
   * Returns upcoming workspace holidays, next weekly offs, and the caller's latest
   * visible announcements (strictly scoped to notifications.recipientId = userId).
   */
  async getUpcomingHighlights(
    workspaceId: string,
    userId: string,
    now: Date = new Date(),
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const todayStr = getWorkspaceDateString(timeZone, now);

    const [[settings], holidays, announcementNotifs] = await Promise.all([
      db
        .select({ weeklyOffDays: attendanceSettings.weeklyOffDays })
        .from(attendanceSettings)
        .where(eq(attendanceSettings.workspaceId, workspaceId))
        .limit(1),
      db
        .select({
          id: workspaceHolidays.id,
          name: workspaceHolidays.name,
          holidayDate: workspaceHolidays.holidayDate,
        })
        .from(workspaceHolidays)
        .where(
          and(
            eq(workspaceHolidays.workspaceId, workspaceId),
            gte(workspaceHolidays.holidayDate, todayStr),
          ),
        )
        .orderBy(asc(workspaceHolidays.holidayDate))
        .limit(5),
      db
        .select({
          id: notifications.id,
          type: notifications.type,
          priority: notifications.priority,
          title: notifications.title,
          body: notifications.body,
          entityId: notifications.entityId,
          linkUrl: notifications.linkUrl,
          readAt: notifications.readAt,
          createdAt: notifications.createdAt,
        })
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, workspaceId),
            eq(notifications.recipientId, userId),
            eq(notifications.category, "company"),
          ),
        )
        .orderBy(desc(notifications.createdAt))
        .limit(5),
    ]);

    const weeklyOffDays = parseWeeklyOffDays(settings?.weeklyOffDays);
    const weeklyOffSet = new Set(weeklyOffDays);
    const upcomingWeekOffs: { date: string; weekday: string; isToday: boolean }[] = [];
    if (weeklyOffSet.size > 0) {
      for (let i = 0; i < 21 && upcomingWeekOffs.length < 2; i++) {
        const candidate = shiftIsoDate(todayStr, i);
        const wd = weekdayOfIsoDate(candidate);
        if (weeklyOffSet.has(wd)) {
          upcomingWeekOffs.push({
            date: candidate,
            weekday: WEEKDAY_NAMES[wd] || "Day off",
            isToday: i === 0,
          });
        }
      }
    }

    return {
      timezone: timeZone,
      todayIso: todayStr,
      weeklyOffDays,
      upcomingWeekOffs,
      holidays: holidays.map((h) => ({
        id: h.id,
        name: h.name,
        holidayDate: h.holidayDate,
        formattedDate: formatWorkspaceDateDDMMYYYY(h.holidayDate) || h.holidayDate,
        daysAway: diffDaysUtc(todayStr, h.holidayDate),
      })),
      announcements: announcementNotifs.map((n) => ({
        id: n.id,
        announcementId: n.entityId || null,
        type: n.type,
        priority: n.priority,
        title: n.title,
        body: n.body || "",
        linkUrl: n.linkUrl || (n.entityId ? `/dashboard/announcements/${n.entityId}` : "/dashboard/notifications"),
        isUnread: !n.readAt,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  }
}
