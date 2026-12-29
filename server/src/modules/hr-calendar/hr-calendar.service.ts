// src/modules/hr-calendar/hr-calendar.service.ts
import { db } from "../../db/drizzle";
import {
  attendance,
  users,
  leaves,
  workspaceMembers,
  teams,
  leaveTypes,
} from "../../db/schema";
import { eq, and, gte, lte, count, inArray } from "drizzle-orm";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getWorkspaceDateString } from "../../utils/timezone";
import { getWorkspaceScheduleData } from "../calendar/work-schedule.helper";

export class HRCalendarService {
  /**
   * Get all HR calendar events for a workspace
   * Uses workspace timezone to determine the correct month boundaries.
   */
  async getHREvents(
    workspaceId: string,
    userId: string,
    userPermissions: string[],
    userTeamId: string | null,
    month?: number,
    year?: number,
  ) {
    // 1. Resolve workspace timezone & shared schedule source (same as User Calendar)
    const schedule = await getWorkspaceScheduleData(workspaceId);
    const timeZone = schedule.timezone;

    // 2. Determine target month/year purely in workspace timezone (no server-local shift)
    const todayIso = getWorkspaceDateString(timeZone, new Date());
    const [nowYear, nowMonth] = todayIso.split("-").map(Number);
    const targetYear =
      year && Number.isInteger(year) && year >= 1970 && year <= 2100
        ? year
        : nowYear;
    const targetMonth =
      month && Number.isInteger(month) && month >= 1 && month <= 12
        ? month
        : nowMonth;

    // 3. Build exact month boundaries using pure UTC calendar math (prevents 31st truncation in west-of-UTC zones)
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    const mm = String(targetMonth).padStart(2, "0");
    const startDateStr = `${targetYear}-${mm}-01`;
    const endDateStr = `${targetYear}-${mm}-${String(lastDay).padStart(2, "0")}`;

    const canManageAll =
      userPermissions.includes("user_management") ||
      userPermissions.includes("hr_calendar");

    // HR Calendar: Only accessible by user_management OR hr_calendar
    if (!canManageAll) {
      return {
        attendance: [],
        leaves: [],
        holidays: [],
        weeklyOffDays: [],
        timezone: timeZone,
        hasAccess: false,
      };
    }

    // 4. Fetch attendance and leave events for the requested month
    const [attendanceEvents, leaveEvents] = await Promise.all([
      this.getDailyAttendanceSummary(
        workspaceId,
        userId,
        startDateStr,
        endDateStr,
        true, // canManageAll
        [], // teamMemberIds not needed for HR
        timeZone,
      ),
      this.getLeaveEvents(
        workspaceId,
        userId,
        startDateStr,
        endDateStr,
        true,
        [],
        timeZone,
      ),
    ]);

    // 5. All workspace holidays from the EXACT SAME shared source as User Calendar
    const holidayEvents = schedule.holidays.map((row) => ({
      id: `holiday-${row.id}`,
      title: `${row.name} - Company Holiday`,
      start: row.holidayDate,
      allDay: true,
      backgroundColor: "#eab308",
      borderColor: "#eab308",
      extendedProps: {
        type: "holiday",
        category: "holiday",
        holidayName: row.name,
        holidayId: row.id,
      },
    }));

    return {
      attendance: attendanceEvents,
      leaves: leaveEvents,
      holidays: holidayEvents,
      weeklyOffDays: schedule.weeklyOffDays,
      timezone: timeZone,
      hasAccess: true,
    };
  }

  /**
   * Get daily attendance summary for each day of the month (filtered by permissions)
   * Now uses date strings (YYYY-MM-DD) for range filtering.
   */
  private async getDailyAttendanceSummary(
    workspaceId: string,
    userId: string,
    startDateStr: string, // YYYY-MM-DD
    endDateStr: string, // YYYY-MM-DD
    canManageAll: boolean,
    teamMemberIds: string[],
    timeZone: string, // not directly used but kept for consistency
  ) {
    // Build conditions with permission filtering
    const memberConditions: any[] = [
      eq(workspaceMembers.workspaceId, workspaceId),
    ];

    if (!canManageAll) {
      if (teamMemberIds.length > 0) {
        memberConditions.push(inArray(workspaceMembers.userId, teamMemberIds));
      } else {
        memberConditions.push(eq(workspaceMembers.userId, userId));
      }
    }

    // Get total members (filtered by permissions)
    const [totalMembers] = await db
      .select({ count: count() })
      .from(workspaceMembers)
      .where(and(...memberConditions));

    const total = totalMembers?.count || 0;

    // Build attendance conditions with date string range
    const attendanceConditions: any[] = [
      eq(attendance.workspaceId, workspaceId),
      gte(attendance.date, startDateStr),
      lte(attendance.date, endDateStr),
    ];

    if (!canManageAll) {
      if (teamMemberIds.length > 0) {
        attendanceConditions.push(inArray(attendance.userId, teamMemberIds));
      } else {
        attendanceConditions.push(eq(attendance.userId, userId));
      }
    }

    // Get all attendance records for the month
    const records = await db
      .select({
        date: attendance.date,
        status: attendance.status,
      })
      .from(attendance)
      .where(and(...attendanceConditions));

    // Group by date (date is already a string)
    const dateMap = new Map<
      string,
      {
        present: number;
        absent: number;
        onLeave: number;
        halfDay: number;
      }
    >();

    records.forEach((record) => {
      const dateKey = record.date; // already YYYY-MM-DD

      if (!dateMap.has(dateKey)) {
        dateMap.set(dateKey, { present: 0, absent: 0, onLeave: 0, halfDay: 0 });
      }

      const stats = dateMap.get(dateKey)!;

      switch (record.status) {
        case "PRESENT":
        case "LATE":
          stats.present++;
          break;
        case "ABSENT":
          stats.absent++;
          break;
        case "ON_LEAVE":
          stats.onLeave++;
          break;
        case "HALF_DAY":
          stats.halfDay++;
          break;
      }
    });

    // Convert to events
    const events: any[] = [];

    dateMap.forEach((stats, dateKey) => {
      const attendancePercentage =
        total > 0
          ? Math.round(((stats.present + stats.halfDay) / total) * 100)
          : 0;

      let backgroundColor = "#10b981"; // Green for good attendance
      if (attendancePercentage < 60) {
        backgroundColor = "#ef4444"; // Red for low attendance
      } else if (attendancePercentage < 80) {
        backgroundColor = "#f59e0b"; // Amber for moderate attendance
      }

      events.push({
        id: `att-${dateKey}`,
        title:
          attendancePercentage < 80
            ? "Low Attendance Alert"
            : "Daily Attendance",
        start: dateKey,
        allDay: true,
        backgroundColor,
        borderColor: backgroundColor,
        extendedProps: {
          type: "attendance",
          present: stats.present,
          absent: stats.absent,
          onLeave: stats.onLeave,
          halfDay: stats.halfDay,
          total,
          attendancePercentage,
          category: "attendance",
        },
      });
    });

    return events;
  }

  /**
   * Get approved leave events (filtered by permissions)
   * Uses date strings for range filtering.
   */
  private async getLeaveEvents(
    workspaceId: string,
    userId: string,
    startDateStr: string,
    endDateStr: string,
    canManageAll: boolean,
    teamMemberIds: string[],
    timeZone: string,
  ) {
    const leaveConditions: any[] = [
      eq(leaves.workspaceId, workspaceId),
      eq(leaves.status, "APPROVED"),
      // Overlap condition: leave endDate >= startDateStr AND leave startDate <= endDateStr
      gte(leaves.endDate, startDateStr),
      lte(leaves.startDate, endDateStr),
    ];

    // Filter leaves by user visibility
    if (!canManageAll) {
      if (teamMemberIds.length > 0) {
        const visibleUserIds = [...teamMemberIds, userId];
        leaveConditions.push(inArray(leaves.userId, visibleUserIds));
      } else {
        leaveConditions.push(eq(leaves.userId, userId));
      }
    }

    // Join with leaveTypes to get dynamic leave type name and color
    const approvedLeaves = await db
      .select({
        id: leaves.id,
        userId: leaves.userId,
        startDate: leaves.startDate,
        endDate: leaves.endDate,
        leaveTypeId: leaves.leaveTypeId,
        leaveTypeName: leaveTypes.name,
        leaveTypeColor: leaveTypes.color,
        reason: leaves.reason,
        userName: users.name,
        teamName: teams.name,
      })
      .from(leaves)
      .leftJoin(users, eq(leaves.userId, users.id))
      .leftJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
      .where(and(...leaveConditions));

    return approvedLeaves.map((leave) => {
      const leaveTypeName = leave.leaveTypeName || "Leave";
      const leaveColor = leave.leaveTypeColor || "#3b82f6";

      return {
        id: `leave-${leave.id}`,
        title: `${leave.userName} - ${leaveTypeName}`,
        start: leave.startDate, // already YYYY-MM-DD
        end: leave.endDate, // we can use endDate directly, but for full-day events in FullCalendar, we may need the next day.
        // For FullCalendar, if allDay: true, the end date is exclusive. We'll keep as is.
        backgroundColor: leaveColor,
        borderColor: leaveColor,
        extendedProps: {
          type: "leave",
          employee: leave.userName,
          department: leave.teamName || "N/A",
          leaveType: leaveTypeName,
          leaveTypeId: leave.leaveTypeId,
          reason: leave.reason,
          category: "leave",
        },
      };
    });
  }

}
