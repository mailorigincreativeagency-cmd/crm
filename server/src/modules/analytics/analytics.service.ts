// src/modules/analytics/analytics.service.ts
import { db } from "../../db/drizzle";
import {
  tasks,
  users,
  workspaceMembers,
  teams,
  taskAssignees,
  attendance,
  leaves,
  leaveTypes,
} from "../../db/schema";
import {
  eq,
  and,
  gte,
  lte,
  count,
  sql,
  desc,
  inArray,
  ne,
  isNotNull,
  isNull,
} from "drizzle-orm";
import {
  buildTaskVisibilityConditions,
  type TaskAccessActor,
} from "../tasks/task.access";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getUTCFromLocal, getWorkspaceDateString } from "../../utils/timezone";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export class AnalyticsService {
  toDateString = (date: Date) => date.toISOString().split("T")[0];

  /**
   * Resolve start/end boundaries strictly in the workspace's IANA timezone.
   * - startDate = YYYY-MM-DD 00:00:00.000 in workspace TZ (converted to UTC Date)
   * - endDate   = YYYY-MM-DD 23:59:59.999 in workspace TZ (converted to UTC Date)
   */
  private async resolveDateBounds(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    now: Date = new Date(),
  ): Promise<{
    timeZone: string;
    startDateIso: string;
    endDateIso: string;
    startDate: Date;
    endDate: Date;
  }> {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const todayIso = getWorkspaceDateString(timeZone, now);
    const monthStartIso = `${todayIso.slice(0, 7)}-01`;

    const extractIso = (raw?: string): string | null => {
      if (!raw) return null;
      const trimmed = raw.trim();
      if (ISO_DATE_RE.test(trimmed)) return trimmed;
      const prefix = trimmed.slice(0, 10);
      if (ISO_DATE_RE.test(prefix)) return prefix;
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) return null;
      return getWorkspaceDateString(timeZone, parsed);
    };

    const startDateIso = extractIso(dateFrom) || monthStartIso;
    const endDateIso = extractIso(dateTo) || todayIso;

    const startDate = getUTCFromLocal(startDateIso, "00:00", timeZone);
    // getUTCFromLocal returns HH:mm:00.000 -> add 59.999s for end-of-day inclusive boundary
    const endDate = new Date(
      getUTCFromLocal(endDateIso, "23:59", timeZone).getTime() + 59_999,
    );

    return { timeZone, startDateIso, endDateIso, startDate, endDate };
  }

  /**
   * Get KPI metrics for Analytics Dashboard
   */
  async getKPIData(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    memberId?: string,
    teamId?: string,
    status?: string,
    priority?: string,
    actor?: TaskAccessActor,
  ) {
    const { startDate, endDate } = await this.resolveDateBounds(
      workspaceId,
      dateFrom,
      dateTo,
    );

    // Calculate previous period (same length as current period)
    const periodLength = endDate.getTime() - startDate.getTime();
    const prevEndDate = new Date(startDate.getTime() - 1);
    const prevStartDate = new Date(prevEndDate.getTime() - periodLength);

    // Build filters
    const filters = await this.buildFilters(
      workspaceId,
      memberId,
      teamId,
      status,
      priority,
      actor,
    );

    const currentPeriodFilters = [
      ...filters,
      gte(tasks.createdAt, startDate),
      lte(tasks.createdAt, endDate),
    ];

    const prevPeriodFilters = [
      ...filters,
      gte(tasks.createdAt, prevStartDate),
      lte(tasks.createdAt, prevEndDate),
    ];

    // ===== CURRENT PERIOD METRICS (MySQL Syntax) =====
    const [currentMetrics] = await db
      .select({
        total: count(),
        completed: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' THEN 1 ELSE 0 END) AS SIGNED)`,
        inProgress: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS SIGNED)`,
        overdue: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') AND ${tasks.dueDate} IS NOT NULL AND ${tasks.dueDate} < NOW() THEN 1 ELSE 0 END) AS SIGNED)`,
        onTimeCompleted: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' AND (${tasks.dueDate} IS NULL OR ${tasks.dueDate} >= ${tasks.updatedAt}) THEN 1 ELSE 0 END) AS SIGNED)`,
        avgCompletionDays: sql<number>`COALESCE(AVG(CASE WHEN ${tasks.status} = 'DONE' THEN TIMESTAMPDIFF(SECOND, ${tasks.createdAt}, ${tasks.updatedAt}) / 86400.0 END), 0)`,
      })
      .from(tasks)
      .where(and(...currentPeriodFilters));

    const totalTasks = currentMetrics?.total || 0;
    const completedTasks = currentMetrics?.completed || 0;
    const overdueTasks = currentMetrics?.overdue || 0;
    const inProgressTasks = currentMetrics?.inProgress || 0;

    // ===== ON-TIME COMPLETION RATE =====
    const onTimeRate =
      totalTasks > 0
        ? Math.round(
            ((currentMetrics?.onTimeCompleted || 0) / totalTasks) * 100,
          )
        : 0;

    // ===== AVERAGE COMPLETION TIME =====
    const avgCompletionDays =
      Math.round((currentMetrics?.avgCompletionDays || 0) * 10) / 10;

    // ===== PREVIOUS PERIOD METRICS (MySQL Syntax) =====
    const [prevMetrics] = await db
      .select({
        total: count(),
        completed: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' THEN 1 ELSE 0 END) AS SIGNED)`,
        overdue: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') AND ${tasks.dueDate} IS NOT NULL AND ${tasks.dueDate} < ${prevEndDate} THEN 1 ELSE 0 END) AS SIGNED)`,
        onTimeCompleted: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' AND (${tasks.dueDate} IS NULL OR ${tasks.dueDate} >= ${tasks.updatedAt}) THEN 1 ELSE 0 END) AS SIGNED)`,
        avgCompletionDays: sql<number>`COALESCE(AVG(CASE WHEN ${tasks.status} = 'DONE' THEN TIMESTAMPDIFF(SECOND, ${tasks.createdAt}, ${tasks.updatedAt}) / 86400.0 END), 0)`,
      })
      .from(tasks)
      .where(and(...prevPeriodFilters));

    const prevTotalTasks = prevMetrics?.total || 0;
    const prevCompletedTasks = prevMetrics?.completed || 0;
    const prevOverdueTasks = prevMetrics?.overdue || 0;

    const prevOnTimeRate =
      prevTotalTasks > 0
        ? Math.round(
            ((prevMetrics?.onTimeCompleted || 0) / prevTotalTasks) * 100,
          )
        : 0;

    const prevAvgCompletionDays =
      Math.round((prevMetrics?.avgCompletionDays || 0) * 10) / 10;

    // ===== CALCULATE PERCENTAGE CHANGES =====
    let tasksCreatedChange = 0;
    if (prevTotalTasks > 0) {
      tasksCreatedChange = Math.round(
        ((totalTasks - prevTotalTasks) / prevTotalTasks) * 100,
      );
    } else if (totalTasks > 0) {
      tasksCreatedChange = 100;
    }

    let tasksCompletedChange = 0;
    if (prevCompletedTasks > 0) {
      tasksCompletedChange = Math.round(
        ((completedTasks - prevCompletedTasks) / prevCompletedTasks) * 100,
      );
    } else if (completedTasks > 0) {
      tasksCompletedChange = 100;
    }

    let overdueChange = 0;
    if (prevOverdueTasks > 0) {
      overdueChange = Math.round(
        ((overdueTasks - prevOverdueTasks) / prevOverdueTasks) * 100,
      );
    } else if (overdueTasks > 0) {
      overdueChange = 100;
    }

    // ===== VALIDATION =====
    if (totalTasks === 0) {
      return {
        totalTasks: 0,
        completed: 0,
        overdue: 0,
        inProgress: 0,
        onTimeCompletion: 0,
        avgCompletionTime: 0,
        previousTotalTasks: prevTotalTasks,
        previousCompleted: prevCompletedTasks,
        previousOverdue: prevOverdueTasks,
        previousOnTime: prevOnTimeRate,
        previousAvgTime: prevAvgCompletionDays,
        tasksCreatedChange,
        tasksCompletedChange,
        overdueChange,
      };
    }

    const validatedCompleted = Math.min(completedTasks, totalTasks);
    const maxOverdue = totalTasks - validatedCompleted;
    const validatedOverdue = Math.min(overdueTasks, maxOverdue);
    const validatedInProgress = Math.min(inProgressTasks, maxOverdue);

    return {
      totalTasks,
      completed: validatedCompleted,
      overdue: validatedOverdue,
      inProgress: validatedInProgress,
      onTimeCompletion: onTimeRate,
      avgCompletionTime: avgCompletionDays,
      previousTotalTasks: prevTotalTasks,
      previousCompleted: prevCompletedTasks,
      previousOverdue: prevOverdueTasks,
      previousOnTime: prevOnTimeRate,
      previousAvgTime: prevAvgCompletionDays,
      tasksCreatedChange,
      tasksCompletedChange,
      overdueChange,
    };
  }

  /**
   * Get chart data for Analytics
   */
  async getChartData(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    memberId?: string,
    teamId?: string,
    status?: string,
    priority?: string,
    actor?: TaskAccessActor,
  ) {
    const { timeZone, startDateIso, endDateIso, startDate, endDate } =
      await this.resolveDateBounds(workspaceId, dateFrom, dateTo);

    const filters = await this.buildFilters(
      workspaceId,
      memberId,
      teamId,
      status,
      priority,
      actor,
    );

    const allFilters = [
      ...filters,
      gte(tasks.createdAt, startDate),
      lte(tasks.createdAt, endDate),
    ];

    // ===== 1. FETCH CREATED & COMPLETED TASKS IN WORKSPACE TIMEZONE =====
    const [createdRows, completedRows] = await Promise.all([
      db
        .select({ createdAt: tasks.createdAt })
        .from(tasks)
        .where(and(...allFilters)),
      db
        .select({ updatedAt: tasks.updatedAt })
        .from(tasks)
        .where(
          and(
            ...filters,
            eq(tasks.status, "DONE"),
            gte(tasks.updatedAt, startDate),
            lte(tasks.updatedAt, endDate),
          ),
        ),
    ]);

    const createdMap = new Map<string, number>();
    for (const row of createdRows) {
      if (!row.createdAt) continue;
      const key = getWorkspaceDateString(timeZone, new Date(row.createdAt));
      createdMap.set(key, (createdMap.get(key) || 0) + 1);
    }

    const completedMap = new Map<string, number>();
    for (const row of completedRows) {
      if (!row.updatedAt) continue;
      const key = getWorkspaceDateString(timeZone, new Date(row.updatedAt));
      completedMap.set(key, (completedMap.get(key) || 0) + 1);
    }

    // ===== 3. GENERATE CALENDAR TREND TIMELINE IN WORKSPACE TIMEZONE =====
    const [sy, sm, sd] = startDateIso.split("-").map(Number);
    const [ey, em, ed] = endDateIso.split("-").map(Number);
    const spanDays = Math.max(
      0,
      Math.round(
        (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000,
      ),
    );
    const daysDiff = Math.min(30, spanDays);

    const trendData = [];
    for (let i = daysDiff; i >= 0; i--) {
      const dateStr = shiftIsoDate(endDateIso, -i);
      const [yy, mm, dd] = dateStr.split("-").map(Number);
      const labelDate = new Date(Date.UTC(yy, mm - 1, dd));

      trendData.push({
        name: labelDate.toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          timeZone: "UTC",
        }),
        created: createdMap.get(dateStr) || 0,
        completed: completedMap.get(dateStr) || 0,
      });
    }

    // ===== 4. STATUS DISTRIBUTION =====
    const statusDistribution = await db
      .select({ status: tasks.status, count: count() })
      .from(tasks)
      .where(and(...allFilters))
      .groupBy(tasks.status);

    const statusMap: Record<string, string> = {
      TODO: "Todo",
      IN_PROGRESS: "In progress",
      DONE: "Done",
      REVIEW: "On Hold",
      CANCELLED: "Cancelled",
      ON_HOLD: "On Hold",
    };

    // ===== 5. PRIORITY BREAKDOWN =====
    const priorityBreakdown = await db
      .select({ priority: tasks.priority, count: count() })
      .from(tasks)
      .where(and(...allFilters))
      .groupBy(tasks.priority);

    const priorityMap: Record<string, string> = {
      LOW: "Low",
      MEDIUM: "Medium",
      HIGH: "High",
      URGENT: "Urgent",
    };

    const allPriorities = ["Low", "Medium", "High", "Urgent"];
    const priorityData = allPriorities.map((p) => {
      const found = priorityBreakdown.find(
        (pb) => priorityMap[pb.priority || ""] === p,
      );
      return { name: p, tasks: found?.count || 0 };
    });

    return {
      trendData,
      statusDistribution: statusDistribution.map((s) => ({
        name: statusMap[s.status || ""] || s.status,
        value: s.count,
      })),
      priorityBreakdown: priorityData,
    };
  }

  /**
   * Get team performance data
   */
  async getTeamPerformance(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    memberId?: string,
    teamId?: string,
    actor?: TaskAccessActor,
  ) {
    const { startDate, endDate } = await this.resolveDateBounds(
      workspaceId,
      dateFrom,
      dateTo,
    );

    // 1. Fetch filtered members
    const memberFilters: any[] = [
      eq(workspaceMembers.workspaceId, workspaceId),
      eq(users.isActive, 'Active'),
    ];
    if (teamId && teamId !== "all")
      memberFilters.push(eq(workspaceMembers.teamId, teamId));
    if (memberId && memberId !== "all")
      memberFilters.push(eq(users.id, memberId));

    const members = await db
      .select({
        id: users.id,
        name: users.name,
        team: teams.name,
        avatar: users.avatar,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(and(...memberFilters));

    // Guard close: If no members match filters, exit early to avoid query errors
    if (members.length === 0) return [];

    const memberIds = members.map((m) => m.id);

    // 2. BULK AGGREGATION QUERY (Pure MySQL Dialect)
    const taskFilters = [
      ...(actor
        ? buildTaskVisibilityConditions(actor)
        : [eq(tasks.workspaceId, workspaceId)]),
      gte(tasks.createdAt, startDate),
      lte(tasks.createdAt, endDate),
      inArray(taskAssignees.userId, memberIds),
    ];

    const aggregatedMetrics = await db
      .select({
        userId: taskAssignees.userId,
        totalAssigned: count(tasks.id),
        subtasksAssigned: sql<number>`CAST(SUM(CASE WHEN ${tasks.parentTaskId} IS NOT NULL THEN 1 ELSE 0 END) AS SIGNED)`,
        completed: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' THEN 1 ELSE 0 END) AS SIGNED)`,
        onTimeCompleted: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' AND ${tasks.dueDate} IS NOT NULL AND ${tasks.updatedAt} <= ${tasks.dueDate} THEN 1 ELSE 0 END) AS SIGNED)`,
        overdue: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') AND ${tasks.dueDate} IS NOT NULL AND ${tasks.dueDate} < NOW() THEN 1 ELSE 0 END) AS SIGNED)`,
        activeTasks: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') THEN 1 ELSE 0 END) AS SIGNED)`,
        avgCompletionDays: sql<number>`COALESCE(AVG(CASE WHEN ${tasks.status} = 'DONE' THEN TIMESTAMPDIFF(SECOND, ${tasks.createdAt}, ${tasks.updatedAt}) / 86400.0 END), 0)`,
      })
      .from(tasks)
      .innerJoin(taskAssignees, eq(tasks.id, taskAssignees.taskId))
      .where(and(...taskFilters))
      .groupBy(taskAssignees.userId);

    // Turn aggregated rows into an O(1) Lookup Map
    const metricsMap = new Map<string, (typeof aggregatedMetrics)[0]>();
    aggregatedMetrics.forEach((row) => {
      if (row.userId) metricsMap.set(row.userId, row);
    });

    // 3. MAP AGGREGATIONS BACK TO TARGET MEMBERS
    const performance = members.map((member) => {
      const metrics = metricsMap.get(member.id);

      const totalAssigned = metrics?.totalAssigned || 0;
      const subtasksAssigned = Number(metrics?.subtasksAssigned || 0);
      const completed = metrics?.completed || 0;
      const onTimeCompleted = metrics?.onTimeCompleted || 0;
      const overdueCount = metrics?.overdue || 0;
      const activeTasks = metrics?.activeTasks || 0;

      const avgTime = metrics?.avgCompletionDays
        ? Math.round(metrics.avgCompletionDays * 10) / 10
        : 0;

      // Business math logic calculations
      const completionRate =
        totalAssigned > 0 ? Math.round((completed / totalAssigned) * 100) : 0;

      const onTimeRate =
        completed > 0 ? Math.round((onTimeCompleted / completed) * 100) : 0;

      const workload =
        totalAssigned > 0
          ? Math.round((activeTasks / Math.max(totalAssigned, 10)) * 100)
          : 0;

      const initials =
        member.name
          ?.split(" ")
          .filter(Boolean)
          .map((n) => n[0])
          .join("")
          .toUpperCase()
          .slice(0, 2) || "?";

      return {
        id: member.id,
        name: member.name || "Unknown",
        initials,
        avatar: member.avatar || null,
        team: member.team || "N/A",
        tasksAssigned: totalAssigned,
        subtasksAssigned,
        includesSubtasks: true,
        tasksCompleted: completed,
        completionRate,
        onTimeRate,
        overdueCount,
        avgCompletionTime: avgTime,
        workload,
      };
    });

    // Sort by performance ranking
    performance.sort((a, b) => b.completionRate - a.completionRate);
    return performance;
  }

  /**
   * Get task details list
   */
  async getTaskDetails(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    memberId?: string,
    teamId?: string,
    status?: string,
    priority?: string,
    actor?: TaskAccessActor,
  ) {
    const now = new Date();
    const { timeZone, startDate, endDate } = await this.resolveDateBounds(
      workspaceId,
      dateFrom,
      dateTo,
      now,
    );

    const filters = await this.buildFilters(
      workspaceId,
      memberId,
      teamId,
      status,
      priority,
      actor,
    );

    // Fetching with explicit grouping to maintain efficiency
    const taskList = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        priority: tasks.priority,
        dueDate: tasks.dueDate,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
        teamName: teams.name,
        // Using MySQL GROUP_CONCAT to fetch all assignees in one round trip
        assigneeNames: sql<string>`GROUP_CONCAT(DISTINCT ${users.name} SEPARATOR '|||')`,
      })
      .from(tasks)
      .leftJoin(taskAssignees, eq(tasks.id, taskAssignees.taskId))
      .leftJoin(users, eq(taskAssignees.userId, users.id))
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .where(
        and(
          ...filters,
          gte(tasks.createdAt, startDate),
          lte(tasks.createdAt, endDate),
        ),
      )
      .groupBy(tasks.id)
      .orderBy(desc(tasks.createdAt))
      .limit(100);

    const statusMap: Record<string, string> = {
      TODO: "Todo",
      IN_PROGRESS: "In progress",
      DONE: "Done",
      REVIEW: "On Hold",
      CANCELLED: "Cancelled",
      ON_HOLD: "On Hold",
    };

    const priorityMap: Record<string, string> = {
      LOW: "Low",
      MEDIUM: "Medium",
      HIGH: "High",
      URGENT: "Urgent",
    };

    return taskList.map((task) => {
      const isCompleted = task.status === "DONE";

      // Time calculations
      const nowTs = now.getTime();
      const createdTs = new Date(task.createdAt || "").getTime();
      const updatedTs = task.updatedAt
        ? new Date(task.updatedAt).getTime()
        : nowTs;
      const dueTs = task.dueDate ? new Date(task.dueDate).getTime() : null;

      // Overdue Logic
      const isOverdue = !isCompleted && dueTs !== null && dueTs < nowTs;
      const daysOverdue = isOverdue
        ? Math.ceil((nowTs - dueTs!) / (1000 * 60 * 60 * 24))
        : 0;

      // Time Taken Logic
      const timeTaken = Math.ceil(
        ((isCompleted ? updatedTs : nowTs) - createdTs) / (1000 * 60 * 60 * 24),
      );

      // Assignee processing
      const assignees = task.assigneeNames
        ? task.assigneeNames.split("|||")
        : [];
      const initials = assignees.map((name) =>
        name
          .split(" ")
          .map((n) => n[0])
          .join("")
          .toUpperCase()
          .slice(0, 2),
      );

      return {
        id: task.id,
        title: task.title,
        assignee: assignees[0] || "Unassigned",
        assignees: assignees,
        team: task.teamName || "N/A",
        assigneeInitials: initials[0] || "?",
        assigneeInitialsList: initials,
        status: statusMap[task.status || ""] || task.status,
        priority: priorityMap[task.priority || ""] || task.priority,
        dueDate: task.dueDate
          ? new Date(task.dueDate).toLocaleDateString("en-GB", { timeZone })
          : "—",
        completedDate:
          isCompleted && task.updatedAt
            ? new Date(task.updatedAt).toLocaleDateString("en-GB", { timeZone })
            : undefined,
        daysOverdue,
        timeTaken,
      };
    });
  }

  //  Get leave trends by team - using dynamic leave types
  async getLeaveTrends(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
  ) {
    const { timeZone, startDateIso: startDateStr, endDateIso: endDateStr } =
      await this.resolveDateBounds(workspaceId, dateFrom, dateTo);

    // Get active leave types
    const activeLeaveTypes = await db
      .select()
      .from(leaveTypes)
      .where(
        and(
          eq(leaveTypes.workspaceId, workspaceId),
          eq(leaveTypes.isActive, true),
        ),
      );

    const leaveTypeKeyMap: Record<
      string,
      { key: string; color: string; label: string }
    > = {};
    const defaultColors = [
      "#3b82f6",
      "#ef4444",
      "#22c55e",
      "#f59e0b",
      "#8b5cf6",
      "#ec4899",
    ];

    activeLeaveTypes.forEach((lt, index) => {
      const key = lt.name.toLowerCase().replace(/\s+/g, "_");
      leaveTypeKeyMap[lt.id] = {
        key,
        color: lt.color || defaultColors[index % defaultColors.length],
        label: lt.name,
      };
    });

    // ===== TEAM WISE (Now correctly respects date boundaries) =====
    const leaveRecords = await db
      .select({
        teamName: teams.name,
        leaveTypeId: leaves.leaveTypeId,
        leaveTypeName: leaveTypes.name,
        count: count(),
      })
      .from(leaves)
      .innerJoin(users, eq(leaves.userId, users.id))
      .innerJoin(
        workspaceMembers,
        and(
          eq(users.id, workspaceMembers.userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
      .where(
        and(
          eq(leaves.workspaceId, workspaceId),
          eq(leaves.status, "APPROVED"),
          lte(leaves.startDate, endDateStr), // FIXED: Actually apply date ranges here
          gte(leaves.endDate, startDateStr),
        ),
      )
      .groupBy(teams.name, leaves.leaveTypeId, leaveTypes.name);

    const teamMap = new Map<string, any>();
    leaveRecords.forEach((r) => {
      const teamName = r.teamName || "No Team";
      const ltInfo = leaveTypeKeyMap[r.leaveTypeId] || {
        key: (r.leaveTypeName || "other").toLowerCase().replace(/\s+/g, "_"),
        color: "#94a3b8",
        label: r.leaveTypeName || "Other",
      };
      if (!teamMap.has(teamName))
        teamMap.set(teamName, { team: teamName, total: 0 });
      const entry = teamMap.get(teamName)!;
      if (!entry.hasOwnProperty(ltInfo.key)) entry[ltInfo.key] = 0;
      entry[ltInfo.key] += r.count;
      entry.total += r.count;
    });

    const teamData = Array.from(teamMap.values()).sort(
      (a, b) => b.total - a.total,
    );

    // ===== MONTHLY WISE (WORKSPACE TIMEZONE, PURE UTC CALENDAR MATH) =====
    const [curYear, curMonth] = getWorkspaceDateString(timeZone, new Date())
      .split("-")
      .map(Number);

    const formatMonthIso = (y: number, m0: number, d: number) => {
      const dt = new Date(Date.UTC(y, m0, d));
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
    };

    const globalMonthStartStr = formatMonthIso(curYear, curMonth - 1 - 5, 1);
    const globalMonthEndStr = formatMonthIso(curYear, curMonth, 0);

    // Pull ALL leaves covering the full 6-month window in 1 bulk query
    const allMonthLeaves = await db
      .select({
        leaveTypeId: leaves.leaveTypeId,
        leaveTypeName: leaveTypes.name,
        userId: leaves.userId,
        leaveStartDate: leaves.startDate,
        leaveEndDate: leaves.endDate,
      })
      .from(leaves)
      .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
      .where(
        and(
          eq(leaves.workspaceId, workspaceId),
          eq(leaves.status, "APPROVED"),
          lte(leaves.startDate, globalMonthEndStr),
          gte(leaves.endDate, globalMonthStartStr),
        ),
      );

    const monthlyData: any[] = [];

    // Process matching buckets completely in-memory
    for (let i = 5; i >= 0; i--) {
      const monthStart = new Date(Date.UTC(curYear, curMonth - 1 - i, 1));
      const mStartStr = formatMonthIso(curYear, curMonth - 1 - i, 1);
      const mEndStr = formatMonthIso(curYear, curMonth - i, 0);

      const typeUserMap = new Map<string, Set<string>>();

      allMonthLeaves.forEach((leave) => {
        // Overlap verification logic evaluated in memory
        if (
          leave.leaveStartDate <= mEndStr &&
          leave.leaveEndDate >= mStartStr
        ) {
          const ltInfo = leaveTypeKeyMap[leave.leaveTypeId] || {
            key: (leave.leaveTypeName || "other")
              .toLowerCase()
              .replace(/\s+/g, "_"),
            label: leave.leaveTypeName || "Other",
          };
          if (!typeUserMap.has(ltInfo.key))
            typeUserMap.set(ltInfo.key, new Set());
          typeUserMap.get(ltInfo.key)!.add(leave.userId);
        }
      });

      const monthEntry: any = {
        month: monthStart.toLocaleDateString("en-GB", {
          month: "short",
          year: "2-digit",
          timeZone: "UTC",
        }),
      };

      let totalForMonth = 0;
      activeLeaveTypes.forEach((lt) => {
        const key =
          leaveTypeKeyMap[lt.id]?.key ||
          lt.name.toLowerCase().replace(/\s+/g, "_");
        const count = (typeUserMap.get(key) || new Set()).size;
        monthEntry[key] = count;
        totalForMonth += count;
      });
      monthEntry.total = totalForMonth;
      monthlyData.push(monthEntry);
    }

    // Build labels and colors
    const leaveTypeLabels: Record<string, string> = {};
    const leaveTypeColors: Record<string, string> = {};
    const leaveTypeKeysList: string[] = [];
    Object.values(leaveTypeKeyMap).forEach((v) => {
      leaveTypeLabels[v.key] = v.label;
      leaveTypeColors[v.key] = v.color;
      leaveTypeKeysList.push(v.key);
    });

    return {
      data: teamData,
      monthlyData,
      leaveTypeKeys: leaveTypeKeysList,
      leaveTypeLabels,
      leaveTypeColors,
    };
  }

  /**
   * Get team workload graph data
   */
  async getTeamWorkload(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    actor?: TaskAccessActor,
  ) {
    const { startDate, endDate } = await this.resolveDateBounds(
      workspaceId,
      dateFrom,
      dateTo,
    );

    // Query 1: Fetch the core team directory
    const teamList = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.workspaceId, workspaceId));

    if (teamList.length === 0) return [];

    // Query 2: BULK AGGREGATE TASK STATUSES BY TEAM (Pure MySQL)
    const taskMetrics = await db
      .select({
        teamId: tasks.teamId,
        totalTasks: count(tasks.id),
        completedTasks: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' THEN 1 ELSE 0 END) AS SIGNED)`,
        activeTasks: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') THEN 1 ELSE 0 END) AS SIGNED)`,
        overdueTasks: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} NOT IN ('DONE', 'CANCELLED') AND ${tasks.dueDate} IS NOT NULL AND ${tasks.dueDate} < NOW() THEN 1 ELSE 0 END) AS SIGNED)`,
      })
      .from(tasks)
      .where(
        and(
          ...(actor
            ? buildTaskVisibilityConditions(actor)
            : [eq(tasks.workspaceId, workspaceId)]),
          isNull(tasks.parentTaskId),
          isNotNull(tasks.teamId),
          gte(tasks.createdAt, startDate),
          lte(tasks.createdAt, endDate),
        ),
      )
      .groupBy(tasks.teamId);

    // Query 3: BULK AGGREGATE MEMBER COUNTS BY TEAM
    const memberMetrics = await db
      .select({
        teamId: workspaceMembers.teamId,
        memberCount: count(workspaceMembers.id),
      })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          isNotNull(workspaceMembers.teamId),
        ),
      )
      .groupBy(workspaceMembers.teamId);

    // Convert aggregated query matrix results into O(1) in-memory lookup Maps
    const taskMap = new Map<string, (typeof taskMetrics)[0]>();
    taskMetrics.forEach((row) => {
      if (row.teamId) taskMap.set(row.teamId, row);
    });

    const memberMap = new Map<string, number>();
    memberMetrics.forEach((row) => {
      if (row.teamId) memberMap.set(row.teamId, row.memberCount);
    });

    // 2. Map structural metrics back to targets in-memory
    const workload = teamList.map((team) => {
      const stats = taskMap.get(team.id);
      const memberCount = memberMap.get(team.id) || 0;

      const totalTasks = stats?.totalTasks || 0;
      const completedTasks = stats?.completedTasks || 0;
      const activeTasks = stats?.activeTasks || 0;
      const overdueTasks = stats?.overdueTasks || 0;

      const completionRate =
        totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      return {
        name: team.name || "Unknown",
        totalTasks,
        completedTasks,
        activeTasks,
        overdueTasks,
        memberCount,
        completionRate,
      };
    });

    // Sort descending by volume weight
    return workload.sort((a, b) => b.totalTasks - a.totalTasks);
  }

  async getTeamCompletionRate(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    actor?: TaskAccessActor,
  ) {
    const { startDate, endDate } = await this.resolveDateBounds(
      workspaceId,
      dateFrom,
      dateTo,
    );

    // Query 1: Fetch core team directory
    const teamList = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.workspaceId, workspaceId));

    if (teamList.length === 0) return [];

    // Query 2: BULK AGGREGATE COMPLETION METRICS BY TEAM (Pure MySQL)
    const completionMetrics = await db
      .select({
        teamId: tasks.teamId,
        total: count(tasks.id),
        completed: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' THEN 1 ELSE 0 END) AS SIGNED)`,
        onTime: sql<number>`CAST(SUM(CASE WHEN ${tasks.status} = 'DONE' AND ${tasks.dueDate} IS NOT NULL AND ${tasks.updatedAt} <= ${tasks.dueDate} THEN 1 ELSE 0 END) AS SIGNED)`,
      })
      .from(tasks)
      .where(
        and(
          ...(actor
            ? buildTaskVisibilityConditions(actor)
            : [eq(tasks.workspaceId, workspaceId)]),
          isNull(tasks.parentTaskId),
          isNotNull(tasks.teamId),
          gte(tasks.createdAt, startDate),
          lte(tasks.createdAt, endDate),
        ),
      )
      .groupBy(tasks.teamId);

    // Convert aggregated database row results into an O(1) HashMap lookup
    const metricsMap = new Map<string, (typeof completionMetrics)[0]>();
    completionMetrics.forEach((row) => {
      if (row.teamId) metricsMap.set(row.teamId, row);
    });

    // 2. Map structural metrics back to targets in-memory
    const rates = teamList.map((team) => {
      const stats = metricsMap.get(team.id);

      const total = stats?.total || 0;
      const completed = stats?.completed || 0;
      const onTime = stats?.onTime || 0;

      // Rate Calculations
      const completionRate =
        total > 0 ? Math.round((completed / total) * 100) : 0;

      const onTimeRate =
        completed > 0 ? Math.round((onTime / completed) * 100) : 0;

      return {
        name: team.name || "Unknown",
        total,
        completed,
        onTime,
        completionRate,
        onTimeRate,
      };
    });

    // Sort descending by completion performance metrics
    return rates.sort((a, b) => b.completionRate - a.completionRate);
  }

  async getPriorityTrends(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
    actor?: TaskAccessActor,
  ) {
    const { startDate, endDate } = await this.resolveDateBounds(
      workspaceId,
      dateFrom,
      dateTo,
    );

    // 2. Fetch Teams and Priority Metrics in 2 clean, indexed queries
    const teamList = await db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.workspaceId, workspaceId));

    // BULK AGGREGATE: Group by Team AND Priority in the DB engine
    const priorityMetrics = await db
      .select({
        teamId: tasks.teamId,
        priority: tasks.priority,
        count: count(tasks.id),
      })
      .from(tasks)
      .where(
        and(
          ...(actor
            ? buildTaskVisibilityConditions(actor)
            : [eq(tasks.workspaceId, workspaceId)]),
          isNull(tasks.parentTaskId),
          gte(tasks.createdAt, startDate),
          lte(tasks.createdAt, endDate),
          ne(tasks.status, "CANCELLED"),
          isNotNull(tasks.teamId),
        ),
      )
      .groupBy(tasks.teamId, tasks.priority);

    // 3. Map aggregates to a fast-lookup object
    const priorityMap: Record<string, string> = {
      LOW: "Low",
      MEDIUM: "Medium",
      HIGH: "High",
      URGENT: "Urgent",
    };
    const allPriorities = ["LOW", "MEDIUM", "HIGH", "URGENT"];

    // Organize metrics for O(1) retrieval
    const metricsMap = new Map<string, Record<string, number>>();
    priorityMetrics.forEach((row) => {
      if (!metricsMap.has(row.teamId!)) {
        metricsMap.set(row.teamId!, {});
      }
      const teamMetrics = metricsMap.get(row.teamId!)!;
      teamMetrics[row.priority!] = row.count;
    });

    // 4. Return the formatted data structure
    return teamList.map((team) => {
      const teamStats = metricsMap.get(team.id) || {};

      return {
        team: team.name || "Unknown",
        priorities: allPriorities.map((priority) => ({
          name: priorityMap[priority] || priority,
          value: teamStats[priority] || 0,
        })),
      };
    });
  }

  async getAttendanceTrend(
    workspaceId: string,
    dateFrom?: string,
    dateTo?: string,
  ) {
    const { startDateIso, endDateIso } = await this.resolveDateBounds(
      workspaceId,
      dateFrom,
      dateTo,
    );

    // 2. BULK AGGREGATE: Group by Date AND Status directly in MySQL
    // This reduces the data payload from hundreds of rows to only the necessary aggregated counts
    const trends = await db
      .select({
        date: attendance.date,
        present: sql<number>`SUM(CASE WHEN ${attendance.status} IN ('PRESENT', 'OTHER') THEN 1 ELSE 0 END)`,
        absent: sql<number>`SUM(CASE WHEN ${attendance.status} = 'ABSENT' THEN 1 ELSE 0 END)`,
        late: sql<number>`SUM(CASE WHEN ${attendance.status} = 'LATE' THEN 1 ELSE 0 END)`,
        halfDay: sql<number>`SUM(CASE WHEN ${attendance.status} IN ('HALF_DAY', 'HALFDAY') THEN 1 ELSE 0 END)`,
        onLeave: sql<number>`SUM(CASE WHEN ${attendance.status} IN ('ON_LEAVE', 'ONLEAVE', 'LEAVE') THEN 1 ELSE 0 END)`,
      })
      .from(attendance)
      .where(
        and(
          eq(attendance.workspaceId, workspaceId),
          gte(attendance.date, startDateIso),
          lte(attendance.date, endDateIso),
        ),
      )
      .groupBy(attendance.date)
      .orderBy(attendance.date);

    // 3. Clean result mapping
    return trends.map((row) => ({
      date: row.date,
      present: Number(row.present) || 0,
      absent: Number(row.absent) || 0,
      late: Number(row.late) || 0,
      halfDay: Number(row.halfDay) || 0,
      onLeave: Number(row.onLeave) || 0,
    }));
  }

  async getEmployeeDistribution(workspaceId: string) {
    // Aggregating directly in the database engine via conditional sums
    const distribution = await db
      .select({
        department: sql<string>`COALESCE(${teams.name}, 'No Team')`,
        fullTime: sql<number>`CAST(SUM(CASE WHEN ${users.employmentType} = 'Full-time' THEN 1 ELSE 0 END) AS SIGNED)`,
        contract: sql<number>`CAST(SUM(CASE WHEN ${users.employmentType} = 'Contract' THEN 1 ELSE 0 END) AS SIGNED)`,
        remote: sql<number>`CAST(SUM(CASE WHEN ${users.employmentType} = 'Remote' THEN 1 ELSE 0 END) AS SIGNED)`,
        total: sql<number>`CAST(COUNT(${workspaceMembers.id}) AS SIGNED)`,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, 'Active'),
        ),
      )
      .groupBy(teams.name);

    // Sanitize database metrics safely back into native numbers
    return distribution.map((row) => ({
      department: row.department,
      fullTime: Number(row.fullTime) || 0,
      contract: Number(row.contract) || 0,
      remote: Number(row.remote) || 0,
      total: Number(row.total) || 0,
    }));
  }

  // ==================== HELPERS ====================

  private async buildFilters(
    workspaceId: string,
    memberId?: string,
    teamId?: string,
    status?: string,
    priority?: string,
    actor?: TaskAccessActor,
  ): Promise<any[]> {
    // Rule #3: Headline analytics counts & charts use top-level tasks only
    // (Per-member workload query in getMemberPerformance intentionally includes assigned sub-tasks)
    const filters: any[] = [
      ...(actor
        ? buildTaskVisibilityConditions(actor)
        : [eq(tasks.workspaceId, workspaceId)]),
      isNull(tasks.parentTaskId),
    ];

    if (teamId && teamId !== "all") {
      filters.push(eq(tasks.teamId, teamId));
    }

    // Optimization: If memberId is present, the calling function should
    // ideally handle a join. Since we are refactoring, we use a cleaner
    // subquery approach that remains readable and efficient.
    if (memberId && memberId !== "all") {
      filters.push(
        inArray(
          tasks.id,
          db
            .select({ taskId: taskAssignees.taskId })
            .from(taskAssignees)
            .where(eq(taskAssignees.userId, memberId)),
        ),
      );
    }

    if (status && status !== "all") {
      const statusMap: Record<string, string> = {
        Todo: "TODO",
        "In progress": "IN_PROGRESS",
        Done: "DONE",
        Review: "REVIEW",
        "On Hold": "ON_HOLD",
        Cancelled: "CANCELLED",
      };
      // Normalize input and apply filter
      const dbStatus = statusMap[status] || status.toUpperCase();
      filters.push(eq(tasks.status, dbStatus as any));
    }

    if (priority && priority !== "all") {
      const priorityMap: Record<string, string> = {
        Low: "LOW",
        Medium: "MEDIUM",
        High: "HIGH",
        Urgent: "URGENT",
      };
      // Normalize input and apply filter
      const dbPriority = priorityMap[priority] || priority.toUpperCase();
      filters.push(eq(tasks.priority, dbPriority as any));
    }

    return filters;
  }
}
