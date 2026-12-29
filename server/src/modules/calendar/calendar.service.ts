// src/modules/calendar/calendar.service.ts
import { db } from "../../db/drizzle";
import {
  tasks,
  users,
  teams,
  taskAssignees,
  leaves,
  attendance,
  attendanceSettings,
  workspaceHolidays,
  workspaceMembers,
  leaveTypes,
} from "../../db/schema";
import { eq, and, or, asc, isNotNull, gte, lte, inArray, exists } from "drizzle-orm";
import { ActivityService } from "../activity/activity.service";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getWorkspaceDateString, getUTCFromLocal } from "../../utils/timezone";
import { AppError } from "../../utils/AppError";
import {
  DEFAULT_MISSED_PUNCH_IN_TIME,
  isValidIsoDate,
  parseWeeklyOffDays,
} from "../attendance/attendance-settings.service";
import { getWorkspaceScheduleData } from "./work-schedule.helper";
import {
  batchCanActorViewTasks,
  buildAfterParentDueDateWarning,
  buildEarlierThanSubtasksWarning,
  buildTaskVisibilityConditions,
  canActorViewTask,
  countOpenSubtasksAfterParentDate,
  formatWorkspaceDateDDMMYYYY,
  getAccessibleTask,
  isParentOwnerOrAdmin,
  isSubtaskDueDateAfterParent,
  toWorkspaceDateOnly,
  type TaskAccessActor,
} from "../tasks/task.access";
import { formatDueDateForHistory } from "../tasks/task.history";
import { notificationService } from "../notifications/notification.service";

const activityService = new ActivityService();

function shiftIsoCalendarDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export class CalendarService {
  /**
   * Get tasks with due dates for calendar view.
   * When valid YYYY-MM-DD `range.start` and `range.end` are provided,
   * filters in SQL using workspace-timezone UTC bounds.
   */
  async getCalendarTasks(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    range?: { start?: string; end?: string },
  ) {
    // =====================================================
    // 1. WORKSPACE TIMEZONE
    // =====================================================

    const timeZone = await getWorkspaceTimezone(workspaceId);

    const conditions: any[] = [
      ...buildTaskVisibilityConditions({
        id: userId,
        workspaceId,
        permissions: userPermissions,
        teamId: userTeamId,
      }),
      isNotNull(tasks.dueDate),
    ];

    if (range?.start && isValidIsoDate(range.start)) {
      const startUtc = getUTCFromLocal(range.start, "00:00", timeZone);
      conditions.push(gte(tasks.dueDate, startUtc));
    }
    if (range?.end && isValidIsoDate(range.end)) {
      const nextDayUtc = getUTCFromLocal(
        shiftIsoCalendarDate(range.end, 1),
        "00:00",
        timeZone,
      );
      conditions.push(lte(tasks.dueDate, new Date(nextDayUtc.getTime() - 1)));
    }

    // =====================================================
    // 3. QUERY TASKS
    // =====================================================

    const taskList = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        description: tasks.description,
        priority: tasks.priority,
        status: tasks.status,
        teamId: tasks.teamId,
        teamName: teams.name,
        dueDate: tasks.dueDate,
        parentTaskId: tasks.parentTaskId,
        createdById: tasks.createdById,
        creatorName: users.name,
      })
      .from(tasks)
      .leftJoin(teams, eq(tasks.teamId, teams.id))
      .leftJoin(users, eq(tasks.createdById, users.id))
      .where(and(...conditions))
      .orderBy(tasks.dueDate);

    if (taskList.length === 0) {
      return [];
    }

    // =====================================================
    // 4. BATCH FETCH ASSIGNEES & PARENT TITLES (for sub-tasks)
    // =====================================================

    const taskIds = taskList.map((task) => task.id);
    const parentIds = Array.from(
      new Set(
        taskList
          .map((t) => t.parentTaskId)
          .filter((pid): pid is string => Boolean(pid)),
      ),
    );
    const actor: TaskAccessActor = {
      id: userId,
      workspaceId,
      permissions: userPermissions,
      teamId: userTeamId,
    };

    const [allAssignees, parentRows] = await Promise.all([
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

    // taskId -> [{ id, name, avatar }]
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

    // =====================================================
    // 5. DATE FORMATTER
    // =====================================================

    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });

    // =====================================================
    // 6. FORMAT TASKS
    // =====================================================

    return taskList.map((task) => {
      const assigneesForTask = assigneeMap.get(task.id) || [];

      let dueDateFormatted: string | null = null;

      if (task.dueDate) {
        dueDateFormatted = formatter.format(new Date(task.dueDate));
      }

      const isSubtask = Boolean(task.parentTaskId);
      const pMeta = task.parentTaskId
        ? parentMetaMap.get(task.parentTaskId)
        : undefined;
      const canViewParent = Boolean(isSubtask && pMeta?.canView);
      const parentDueDate =
        canViewParent && pMeta?.dueDate
          ? formatWorkspaceDateDDMMYYYY(
              toWorkspaceDateOnly(pMeta.dueDate, timeZone),
            )
          : null;
      const isAfterParentDueDate = canViewParent
        ? isSubtaskDueDateAfterParent(
            task.dueDate,
            task.status,
            pMeta?.dueDate,
            timeZone,
          )
        : false;

      return {
        ...task,
        isSubtask,
        parentTaskId: canViewParent ? task.parentTaskId : null,
        parentTitle: isSubtask ? (pMeta?.title ?? null) : null,
        parentDueDate,
        isAfterParentDueDate,
        canViewParent,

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

        initials: assigneesForTask
          .map((a) => a.name.charAt(0).toUpperCase())
          .join(""),
      };
    });
  }

  /**
   * Move task to new due date (drag & drop)
   */
  async moveTaskDueDate(
    taskId: string,
    newDueDate: string,
    actor: TaskAccessActor,
    ipAddress?: string,
  ) {
    const { task, canManageAll, isCreator, isAssignee } = await getAccessibleTask(
      taskId,
      actor,
    );

    // Rule #2: For sub-tasks, NO separate Team Manager rule — only Admin, sub-task creator/assignee, or parent creator/assignee
    let parentRowForCheck: typeof tasks.$inferSelect | null = null;
    let canViewParentForWarning = false;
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
        parentRowForCheck = pRow;
        parentAllowed = (await isParentOwnerOrAdmin(pRow, actor)).allowed;
        canViewParentForWarning = (await canActorViewTask(pRow, actor)).canView;
      }
      if (!canManageAll && !isCreator && !isAssignee && !parentAllowed) {
        throw new AppError(
          "You don't have permission to update this sub-task's due date",
          403,
          "FORBIDDEN",
        );
      }
    }
    const timeZone = await getWorkspaceTimezone(actor.workspaceId);

    const oldDueDateIso = formatDueDateForHistory(task.dueDate, timeZone);
    const [year, month, day] = newDueDate.split("-").map(Number);
    const newDueDateIso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const dueDate = getUTCFromLocal(newDueDateIso, "00:00", timeZone);

    const formattedDate = `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${String(year).slice(2)}`;

    if (oldDueDateIso === newDueDateIso) {
      return { success: true, taskId, newDueDate: formattedDate };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ dueDate })
        .where(
          and(eq(tasks.id, taskId), eq(tasks.workspaceId, actor.workspaceId)),
        );

      // Save history entry in the exact same transaction as the due-date move
      await activityService.logActivity(
        {
          userId: actor.id,
          workspaceId: actor.workspaceId,
          action: "Update",
          actionTitle: `changed due date of "${task.title}" to ${newDueDateIso}`,
          entityType: "task",
          entityId: taskId,
          details: {
            taskTitle: task.title,
            source: "calendar",
            oldDueDate: oldDueDateIso,
            newDueDate: newDueDateIso,
            changes: [
              {
                field: "dueDate",
                label: "Due date",
                oldValue: oldDueDateIso,
                newValue: newDueDateIso,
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
          type: "task.updated",
          title: `Due date updated: ${task.title}`,
          body: oldDueDateIso
            ? `Due date changed from ${oldDueDateIso} to ${newDueDateIso}`
            : `Due date set to ${newDueDateIso}`,
          entityType: "task",
          entityId: taskId,
          linkUrl: `/dashboard/tasks?taskId=${taskId}`,
          ctaLabel: "Open Task",
        })
        .catch((err) =>
          console.error(
            "Calendar move notification failed:",
            err?.message || err,
          ),
        );
    }

    const warnings: string[] = [];
    let lateSubtaskCount = 0;
    if (task.parentTaskId) {
      if (
        canViewParentForWarning &&
        parentRowForCheck?.dueDate &&
        isSubtaskDueDateAfterParent(
          dueDate,
          task.status,
          parentRowForCheck.dueDate,
          timeZone,
        )
      ) {
        warnings.push(
          buildAfterParentDueDateWarning(parentRowForCheck.dueDate, timeZone),
        );
      }
    } else {
      lateSubtaskCount = await countOpenSubtasksAfterParentDate(
        taskId,
        dueDate,
        actor.workspaceId,
        timeZone,
      );
      if (lateSubtaskCount > 0) {
        warnings.push(buildEarlierThanSubtasksWarning(lateSubtaskCount));
      }
    }

    return {
      success: true,
      taskId,
      newDueDate: formattedDate,
      ...(lateSubtaskCount > 0 ? { lateSubtaskCount } : {}),
      ...(warnings.length > 0 ? { warning: warnings.join(" "), warnings } : {}),
    };
  }

  /**
   * Get all calendar events (tasks + leaves + attendance)
   */
  async getAllCalendarEvents(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId?: string | null,
    range?: { start?: string; end?: string },
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);

    // Authorization logic
    const canManageAll =
      userPermissions.includes("user_management") ||
      userPermissions.includes("hr_calendar");
    const canManageTeam = userPermissions.includes("team_management");
    const canSeeLeaveCards = canManageTeam && !canManageAll;

    const now = new Date();
    const hasStart = Boolean(range?.start && isValidIsoDate(range.start));
    const hasEnd = Boolean(range?.end && isValidIsoDate(range.end));

    // Calculate month boundaries using the workspace's perspective when no explicit range is passed
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    const startStr = hasStart
      ? range!.start!
      : getWorkspaceDateString(timeZone, startOfMonth);
    const endStr = hasEnd
      ? range!.end!
      : getWorkspaceDateString(timeZone, endOfMonth);

    // 1. Fetch Tasks (date-range filtered when start/end provided)
    const tasks = await this.getCalendarTasks(
      workspaceId,
      userId,
      userPermissions,
      userTeamId,
      range,
    );

    // 2. Fetch Leaves
    let leaveEvents: any[] = [];
    if (canSeeLeaveCards && userTeamId) {
      const teamMembers = await db
        .select({ userId: workspaceMembers.userId })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.teamId, userTeamId),
          ),
        );

      const teamMemberIds = teamMembers
        .map((m) => m.userId)
        .filter((id) => id !== userId);

      if (teamMemberIds.length > 0) {
        const leaveConds: any[] = [
          eq(leaves.workspaceId, workspaceId),
          eq(leaves.status, "APPROVED"),
          inArray(leaves.userId, teamMemberIds),
        ];
        if (hasStart) leaveConds.push(gte(leaves.endDate, startStr));
        if (hasEnd) leaveConds.push(lte(leaves.startDate, endStr));

        const leavesList = await db
          .select({
            id: leaves.id,
            startDate: leaves.startDate,
            endDate: leaves.endDate,
            leaveTypeName: leaveTypes.name,
            userName: users.name,
          })
          .from(leaves)
          .leftJoin(users, eq(leaves.userId, users.id))
          .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
          .where(and(...leaveConds));

        leavesList.forEach((leave) => {
          let d = new Date(leave.startDate);
          const end = new Date(leave.endDate);

          // Use workspace-aware date generation for each day in the leave span
          while (d <= end) {
            const dateStr = getWorkspaceDateString(timeZone, d);
            if ((!hasStart || dateStr >= startStr) && (!hasEnd || dateStr <= endStr)) {
              leaveEvents.push({
                id: `leave-${leave.id}-${dateStr}`,
                title: `${leave.userName} - ${leave.leaveTypeName || "Leave"}`,
                type: "leave",
                leaveType: leave.leaveTypeName,
                userName: leave.userName,
                dueDate: dateStr,
                initials:
                  leave.userName
                    ?.split(" ")
                    .map((n: string) => n[0])
                    .join("")
                    .toUpperCase() || "",
              });
            }
            d.setDate(d.getDate() + 1);
          }
        });
      }
    }

    // 3. Fetch Attendance
    const attendanceRecords = await db
      .select({ date: attendance.date, status: attendance.status })
      .from(attendance)
      .where(
        and(
          eq(attendance.workspaceId, workspaceId),
          eq(attendance.userId, userId),
          gte(attendance.date, startStr),
          lte(attendance.date, endStr),
        ),
      );

    // Consistent date mapping using the stored YYYY-MM-DD format
    const attendanceDays = attendanceRecords.map((record) => ({
      date: record.date, // Retaining 'YYYY-MM-DD' for cleaner frontend parsing
      status: record.status,
    }));

    return {
      tasks,
      leaves: leaveEvents,
      attendance: attendanceDays,
      canSeeLeaveCards,
    };
  }

  /**
   * Read-only work schedule for any active member of the workspace:
   * holidays, weekly off days, workspace timezone, and whether punch-in reminders are enabled.
   * Never exposes or mutates Admin/HR settings or other workspaces' data.
   */
  async getWorkSchedule(
    workspaceId: string,
    userId: string,
    range?: { start?: string; end?: string; year?: number },
  ) {
    // Verify caller is an ACTIVE member of this workspace
    const [activeMember] = await db
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
          eq(users.isActive, "Active"),
        ),
      )
      .limit(1);

    if (!activeMember) {
      throw new AppError(
        "Active workspace membership is required.",
        403,
        "FORBIDDEN",
      );
    }

    return getWorkspaceScheduleData(workspaceId, range);
  }

  // FIXED: Removed formatLeaveType method since we use dynamic names from DB
  // The leave type name comes directly from leaveTypes table now

  private formatAttendanceStatus(status: string): string {
    const statusMap: Record<string, string> = {
      PRESENT: "Present",
      LATE: "Late",
      ABSENT: "Absent",
      HALF_DAY: "Half Day",
      ON_LEAVE: "On Leave",
    };
    return statusMap[status] || status;
  }

  // ==================== HELPERS ====================

  private formatPriority(priority: string): string {
    return priority.charAt(0).toUpperCase() + priority.slice(1).toLowerCase();
  }

  private formatStatus(status: string): string {
    const statusMap: Record<string, string> = {
      TODO: "Todo",
      IN_PROGRESS: "In progress",
      REVIEW: "In Review", // Fixed mapping definition clarity
      DONE: "Done",
      CANCELLED: "Cancelled",
      ON_HOLD: "On Hold",
    };
    return statusMap[status] || status;
  }
}
