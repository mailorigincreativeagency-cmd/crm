// src/modules/hr-dashboard/hr-dashboard.service.ts
import { db } from "../../db/drizzle";
import {
  users,
  workspaceMembers,
  attendance,
  leaves,
  reimbursements,
  teams,
  roles,
  leaveTypes,
} from "../../db/schema";
import { eq, and, gte, lte, count, sql, inArray } from "drizzle-orm";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getWorkspaceDateString, getUTCFromLocal } from "../../utils/timezone";
import { getWorkspaceScheduleData } from "../calendar/work-schedule.helper";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toUtcMidnightMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const dt = new Date(toUtcMidnightMs(iso) + deltaDays * 86_400_000);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export class HRDashboardService {
  /**
   * Helper to get a date string (YYYY-MM-DD) for a given Date in the workspace timezone.
   */
  private toWorkspaceDateString(date: Date, timeZone: string): string {
    return getWorkspaceDateString(timeZone, date);
  }

  /**
   * Get KPI numbers for HR Dashboard (all real workspace data, zero placeholders).
   */
  async getKPIData(
    workspaceId: string,
    department?: string,
    dateFrom?: string,
    dateTo?: string,
    memberId?: string,
  ) {
    const schedule = await getWorkspaceScheduleData(workspaceId);
    const timeZone = schedule.timezone;

    const now = new Date();
    const todayStr = this.toWorkspaceDateString(now, timeZone);

    const startDateStr =
      dateFrom && ISO_DATE_RE.test(dateFrom) ? dateFrom : todayStr;
    const endDateStr = dateTo && ISO_DATE_RE.test(dateTo) ? dateTo : todayStr;

    // Previous period of the exact same length (in calendar days, workspace TZ)
    const spanDays =
      Math.max(
        0,
        Math.round(
          (toUtcMidnightMs(endDateStr) - toUtcMidnightMs(startDateStr)) /
            86_400_000,
        ),
      ) + 1;
    const prevEndStr = shiftIsoDate(startDateStr, -1);
    const prevStartStr = shiftIsoDate(prevEndStr, -(spanDays - 1));

    const deptFilter =
      department && department !== "all" ? [eq(teams.name, department)] : [];
    const memberFilter =
      memberId && memberId !== "all" ? [eq(users.id, memberId)] : [];

    // Helper: fetch distinct active user status sets for a date range
    const fetchWindowSets = async (fromStr: string, toStr: string) => {
      const [leaveRows, attRows] = await Promise.all([
        db
          .selectDistinct({ userId: leaves.userId })
          .from(leaves)
          .innerJoin(
            workspaceMembers,
            and(
              eq(leaves.userId, workspaceMembers.userId),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          )
          .innerJoin(users, eq(users.id, leaves.userId))
          .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
          .where(
            and(
              eq(leaves.workspaceId, workspaceId),
              eq(leaves.status, "APPROVED"),
              eq(users.isActive, "Active"),
              lte(leaves.startDate, toStr),
              gte(leaves.endDate, fromStr),
              ...deptFilter,
              ...memberFilter,
            ),
          ),
        db
          .selectDistinct({
            userId: attendance.userId,
            status: attendance.status,
          })
          .from(attendance)
          .innerJoin(
            workspaceMembers,
            and(
              eq(attendance.userId, workspaceMembers.userId),
              eq(workspaceMembers.workspaceId, workspaceId),
            ),
          )
          .innerJoin(users, eq(users.id, attendance.userId))
          .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
          .where(
            and(
              eq(attendance.workspaceId, workspaceId),
              eq(users.isActive, "Active"),
              gte(attendance.date, fromStr),
              lte(attendance.date, toStr),
              ...deptFilter,
              ...memberFilter,
            ),
          ),
      ]);

      const onLeaveSet = new Set<string>(leaveRows.map((l) => l.userId));
      const presentSet = new Set<string>();
      const lateSet = new Set<string>();
      const absentSet = new Set<string>();
      const halfDaySet = new Set<string>();

      for (const row of attRows) {
        if (row.status === "ON_LEAVE") onLeaveSet.add(row.userId);
        else if (row.status === "PRESENT") presentSet.add(row.userId);
        else if (row.status === "LATE") {
          presentSet.add(row.userId);
          lateSet.add(row.userId);
        } else if (row.status === "HALF_DAY") halfDaySet.add(row.userId);
        else if (row.status === "ABSENT") absentSet.add(row.userId);
      }

      // Remove users marked on leave from present/late/absent counts to avoid double counting
      for (const uid of onLeaveSet) {
        presentSet.delete(uid);
        lateSet.delete(uid);
        absentSet.delete(uid);
        halfDaySet.delete(uid);
      }

      return { onLeaveSet, presentSet, lateSet, absentSet, halfDaySet };
    };

    const startUTC = getUTCFromLocal(startDateStr, "00:00", timeZone);
    const endUTC = new Date(
      getUTCFromLocal(endDateStr, "23:59", timeZone).getTime() + 59_999,
    );
    const prevStartUTC = getUTCFromLocal(prevStartStr, "00:00", timeZone);
    const prevEndUTC = new Date(
      getUTCFromLocal(prevEndStr, "23:59", timeZone).getTime() + 59_999,
    );

    const [
      [totalEmp],
      currSets,
      prevSets,
      [newHires],
      [prevNewHires],
      [pendingLeaves],
      [pendingReimbursements],
    ] = await Promise.all([
      db
        .select({ count: count() })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.isActive, "Active"),
            ...deptFilter,
            ...memberFilter,
          ),
        ),
      fetchWindowSets(startDateStr, endDateStr),
      fetchWindowSets(prevStartStr, prevEndStr),
      db
        .select({ count: count() })
        .from(users)
        .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
        .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            gte(users.createdAt, startUTC),
            lte(users.createdAt, endUTC),
            ...deptFilter,
            ...memberFilter,
          ),
        ),
      db
        .select({ count: count() })
        .from(users)
        .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
        .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            gte(users.createdAt, prevStartUTC),
            lte(users.createdAt, prevEndUTC),
            ...deptFilter,
            ...memberFilter,
          ),
        ),
      db
        .select({ count: count() })
        .from(leaves)
        .where(
          and(
            eq(leaves.workspaceId, workspaceId),
            eq(leaves.status, "PENDING"),
          ),
        ),
      db
        .select({ count: count() })
        .from(reimbursements)
        .where(
          and(
            eq(reimbursements.workspaceId, workspaceId),
            eq(reimbursements.status, "PENDING"),
          ),
        ),
    ]);

    const totalEmployees = totalEmp?.count || 0;
    const accountedUsers = new Set<string>([
      ...currSets.presentSet,
      ...currSets.absentSet,
      ...currSets.onLeaveSet,
      ...currSets.halfDaySet,
    ]);
    const notMarkedToday = Math.max(0, totalEmployees - accountedUsers.size);

    const upcomingHolidays = schedule.holidays
      .filter((h) => h.holidayDate >= todayStr)
      .slice(0, 5);

    return {
      totalEmployees,
      activeEmployees: totalEmployees,
      onLeave: currSets.onLeaveSet.size,
      presentToday: currSets.presentSet.size,
      lateToday: currSets.lateSet.size,
      halfDayToday: currSets.halfDaySet.size,
      absentToday: currSets.absentSet.size,
      notMarkedToday,
      newHiresThisMonth: newHires?.count || 0,
      timezone: timeZone,
      weeklyOffDays: schedule.weeklyOffDays,
      upcomingHolidays,
      pendingApprovals: {
        leaves: pendingLeaves?.count || 0,
        reimbursements: pendingReimbursements?.count || 0,
      },
      previousPeriod: {
        startDate: prevStartStr,
        endDate: prevEndStr,
        present: prevSets.presentSet.size,
        late: prevSets.lateSet.size,
        absent: prevSets.absentSet.size,
        onLeave: prevSets.onLeaveSet.size,
        newHires: prevNewHires?.count || 0,
      },
    };
  }

  /**
   * Get chart data for HR Dashboard
   */
  async getChartData(
    workspaceId: string,
    department?: string,
    dateFrom?: string,
    dateTo?: string,
  ) {
    // 1. Resolve workspace timezone
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const now = new Date();
    const todayStr = this.toWorkspaceDateString(now, timeZone);

    // 2. Determine date range for attendance trend (default last 10 days)
    const startDateStr = dateFrom ?? todayStr;
    const endDateStr = dateTo ?? todayStr;

    const deptFilter =
      department && department !== "all" ? [eq(teams.name, department)] : [];

    // Fetch independent metadata & leave lists in parallel
    const [
      workspaceLeaveTypes,
      [totalMembers],
      departmentDistribution,
      todayLeavesData,
    ] = await Promise.all([
      db
        .select()
        .from(leaveTypes)
        .where(
          and(
            eq(leaveTypes.workspaceId, workspaceId),
            eq(leaveTypes.isActive, true),
          ),
        ),
      db
        .select({ count: count() })
        .from(workspaceMembers)
        .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
        .leftJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.isActive, "Active"),
            ...deptFilter,
          ),
        ),
      db
        .select({
          department: teams.name,
          count: count(),
        })
        .from(workspaceMembers)
        .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
        .leftJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.isActive, "Active"),
          ),
        )
        .groupBy(teams.name),
      db
        .select({
          leaveTypeId: leaves.leaveTypeId,
          leaveTypeName: leaveTypes.name,
          leaveTypeColor: leaveTypes.color,
          userId: leaves.userId,
        })
        .from(leaves)
        .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
        .where(
          and(
            eq(leaves.workspaceId, workspaceId),
            eq(leaves.status, "APPROVED"),
            lte(leaves.startDate, todayStr),
            gte(leaves.endDate, todayStr),
          ),
        ),
    ]);

    // Build color map and name map from workspace leave types
    const leaveTypeColorMap: Record<string, string> = {};
    const leaveTypeIdToNameMap: Record<string, string> = {};

    workspaceLeaveTypes.forEach((lt) => {
      leaveTypeColorMap[lt.name] = lt.color;
      leaveTypeIdToNameMap[lt.id] = lt.name;
      leaveTypeColorMap[lt.id] = lt.color;
    });

    const defaultColors = [
      "#3b82f6",
      "#ef4444",
      "#f59e0b",
      "#10b981",
      "#8b5cf6",
      "#ec4899",
      "#06b6d4",
      "#f97316",
    ];

    const total = totalMembers?.count || 1;

    // Attendance trend: 1 single batched query instead of 2 queries/day (62 queries -> 1!)
    // Use pure calendar-date (YYYY-MM-DD) UTC math so 23:59:59Z never rolls to tomorrow in +05:30 IST.
    const toUtcMidnightMs = (iso: string): number => {
      const [y, m, d] = iso.split("-").map(Number);
      return Date.UTC(y, m - 1, d);
    };
    const shiftIsoDate = (iso: string, deltaDays: number): string => {
      const dt = new Date(toUtcMidnightMs(iso) + deltaDays * 86_400_000);
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
    };
    const formatShortUtcDate = (iso: string): string => {
      const dt = new Date(toUtcMidnightMs(iso));
      return dt.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        timeZone: "UTC",
      });
    };

    const diffDays = Math.max(
      0,
      Math.round((toUtcMidnightMs(endDateStr) - toUtcMidnightMs(startDateStr)) / 86_400_000),
    );
    const maxDays = 30;
    const daysToShow = Math.min(maxDays, diffDays);

    const trendDays: { dateStr: string; label: string }[] = [];
    for (let i = 0; i <= daysToShow; i++) {
      const dateStr = shiftIsoDate(endDateStr, -i);
      trendDays.push({
        dateStr,
        label: formatShortUtcDate(dateStr),
      });
    }
    const trendDateStrs = Array.from(new Set(trendDays.map((d) => d.dateStr)));

    // 6-month leave trend windows: pure calendar math from todayStr (no host-TZ shift)
    const [todayYear, todayMonth] = todayStr.split("-").map(Number);
    const monthWindows: {
      monthStartStr: string;
      monthEndStr: string;
      label: string;
    }[] = [];
    for (let i = 5; i >= 0; i--) {
      const monthStart = new Date(Date.UTC(todayYear, todayMonth - 1 - i, 1));
      const monthEnd = new Date(Date.UTC(todayYear, todayMonth - i, 0));
      const fmtIso = (d: Date) =>
        `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      monthWindows.push({
        monthStartStr: fmtIso(monthStart),
        monthEndStr: fmtIso(monthEnd),
        label: monthStart.toLocaleDateString("en-GB", {
          month: "short",
          timeZone: "UTC",
        }),
      });
    }
    const earliestMonthStart = monthWindows[0].monthStartStr;
    const latestMonthEnd = monthWindows[monthWindows.length - 1].monthEndStr;

    const [attendanceRows, sixMonthLeaves] = await Promise.all([
      trendDateStrs.length > 0
        ? db
            .select({
              date: attendance.date,
              userId: attendance.userId,
              status: attendance.status,
            })
            .from(attendance)
            .leftJoin(users, eq(attendance.userId, users.id))
            .leftJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
            .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
            .where(
              and(
                eq(attendance.workspaceId, workspaceId),
                inArray(attendance.date, trendDateStrs),
                sql`${attendance.status} IN ('PRESENT', 'LATE', 'ABSENT')`,
                ...deptFilter,
              ),
            )
        : Promise.resolve([]),
      db
        .select({
          leaveTypeId: leaves.leaveTypeId,
          leaveTypeName: leaveTypes.name,
          leaveTypeColor: leaveTypes.color,
          userId: leaves.userId,
          startDate: leaves.startDate,
          endDate: leaves.endDate,
        })
        .from(leaves)
        .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
        .where(
          and(
            eq(leaves.workspaceId, workspaceId),
            eq(leaves.status, "APPROVED"),
            lte(leaves.startDate, latestMonthEnd),
            gte(leaves.endDate, earliestMonthStart),
          ),
        ),
    ]);

    const presentByDate = new Map<string, Set<string>>();
    const absentByDate = new Map<string, Set<string>>();
    for (const row of attendanceRows) {
      if (row.status === "PRESENT" || row.status === "LATE") {
        let set = presentByDate.get(row.date);
        if (!set) {
          set = new Set<string>();
          presentByDate.set(row.date, set);
        }
        set.add(row.userId);
      } else if (row.status === "ABSENT") {
        let set = absentByDate.get(row.date);
        if (!set) {
          set = new Set<string>();
          absentByDate.set(row.date, set);
        }
        set.add(row.userId);
      }
    }

    const attendanceTrend = trendDays.map(({ dateStr, label }) => {
      const presentCount = presentByDate.get(dateStr)?.size || 0;
      const absentCount = absentByDate.get(dateStr)?.size || 0;
      const percentage =
        total > 0 ? Math.round((presentCount / total) * 100) : 0;
      return {
        date: label,
        present: presentCount,
        absent: absentCount,
        total: total,
        percentage: percentage,
      };
    });

    // Group today's leaves by leave type name
    const todayLeaveTypeMap = new Map<
      string,
      { userIds: Set<string>; color: string }
    >();
    let fallbackColorIndex = 0;

    todayLeavesData.forEach((leave) => {
      const typeName =
        leave.leaveTypeName ||
        leaveTypeIdToNameMap[leave.leaveTypeId || ""] ||
        "Other";

      const color =
        leave.leaveTypeColor ||
        leaveTypeColorMap[typeName] ||
        defaultColors[fallbackColorIndex % defaultColors.length];

      if (!leave.leaveTypeColor && !leaveTypeColorMap[typeName]) {
        fallbackColorIndex++;
      }

      if (!todayLeaveTypeMap.has(typeName)) {
        todayLeaveTypeMap.set(typeName, {
          userIds: new Set(),
          color: color,
        });
      }
      todayLeaveTypeMap.get(typeName)!.userIds.add(leave.userId);
    });

    const todayLeaveTypes: { type: string; count: number; color: string }[] =
      [];
    todayLeaveTypeMap.forEach((data, typeName) => {
      todayLeaveTypes.push({
        type: typeName,
        count: data.userIds.size,
        color: data.color,
      });
    });

    const todayLeaveCount = new Set(todayLeavesData.map((l) => l.userId)).size;

    // Monthly leave trend (last 6 months, grouped in memory from 1 SQL query)
    const monthlyLeaveTrend: any[] = monthWindows.map((win) => {
      const typeUserMap = new Map<string, Set<string>>();
      for (const leave of sixMonthLeaves) {
        if (
          leave.startDate <= win.monthEndStr &&
          leave.endDate >= win.monthStartStr
        ) {
          const typeName =
            leave.leaveTypeName ||
            leaveTypeIdToNameMap[leave.leaveTypeId || ""] ||
            "Other";
          if (!typeUserMap.has(typeName)) {
            typeUserMap.set(typeName, new Set());
          }
          typeUserMap.get(typeName)!.add(leave.userId);
        }
      }

      const monthEntry: any = {
        month: win.label,
      };

      let totalForMonth = 0;
      workspaceLeaveTypes.forEach((lt) => {
        const userSet = typeUserMap.get(lt.name) || new Set();
        monthEntry[lt.name] = userSet.size;
        totalForMonth += userSet.size;
      });

      typeUserMap.forEach((userIds, typeName) => {
        if (!monthEntry.hasOwnProperty(typeName)) {
          monthEntry[typeName] = userIds.size;
          totalForMonth += userIds.size;
        }
      });

      monthEntry.total = totalForMonth;
      return monthEntry;
    });

    // Collect all leave type names for the frontend to display legend
    const allLeaveTypeNames = workspaceLeaveTypes.map((lt) => lt.name);
    monthlyLeaveTrend.forEach((month) => {
      Object.keys(month).forEach((key) => {
        if (
          key !== "month" &&
          key !== "total" &&
          !allLeaveTypeNames.includes(key)
        ) {
          allLeaveTypeNames.push(key);
          if (!leaveTypeColorMap[key]) {
            leaveTypeColorMap[key] =
              defaultColors[allLeaveTypeNames.length % defaultColors.length];
          }
        }
      });
    });

    return {
      departmentDistribution: departmentDistribution.map((d) => ({
        department: d.department || "No Team",
        count: d.count,
      })),
      attendanceTrend,
      leaveByType: todayLeaveTypes,
      monthlyLeaveTrend,
      todayLeaveCount,
      todayLeaveTypes,
      leaveTypeNames: allLeaveTypeNames,
      leaveTypeColors: leaveTypeColorMap,
    };
  }

  /**
   * Get employee lists by status (present, absent, on leave, half-day, not marked)
   */
  async getEmployeeLists(
    workspaceId: string,
    department?: string,
    memberId?: string,
    dateFrom?: string,
    dateTo?: string,
  ) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const now = new Date();
    const todayStr = this.toWorkspaceDateString(now, timeZone);

    const startDateStr = dateFrom ?? todayStr;
    const endDateStr = dateTo ?? todayStr;

    const deptFilter =
      department && department !== "all" ? [eq(teams.name, department)] : [];
    const memberFilter =
      memberId && memberId !== "all" ? [eq(users.id, memberId)] : [];

    const members = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
        department: teams.name,
        role: roles.name,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .leftJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, 'Active'),
          ...deptFilter,
          ...memberFilter,
        ),
      );

    // Fetch attendance for date range (consider only first occurrence per user)
    const attendanceData = await db
      .select({ userId: attendance.userId, status: attendance.status })
      .from(attendance)
      .where(
        and(
          eq(attendance.workspaceId, workspaceId),
          gte(attendance.date, startDateStr),
          lte(attendance.date, endDateStr),
        ),
      );

    const attendanceMap = new Map<string, string>();
    attendanceData.forEach((a) => {
      if (!attendanceMap.has(a.userId)) {
        attendanceMap.set(a.userId, a.status);
      }
    });

    // Leaves for the date range (approved)
    const leavesData = await db
      .selectDistinct({ userId: leaves.userId })
      .from(leaves)
      .where(
        and(
          eq(leaves.workspaceId, workspaceId),
          eq(leaves.status, "APPROVED"),
          lte(leaves.startDate, endDateStr),
          gte(leaves.endDate, startDateStr),
        ),
      );

    const leaveSet = new Set(leavesData.map((l) => l.userId));

    const present: any[] = [];
    const late: any[] = [];
    const absent: any[] = [];
    const onLeave: any[] = [];
    const halfDay: any[] = [];
    const notMarked: any[] = [];

    members.forEach((member) => {
      const attStatus = attendanceMap.get(member.id);
      const isOnLeave = leaveSet.has(member.id);

      let status: string;
      if (isOnLeave || attStatus === "ON_LEAVE") {
        status = "onleave";
      } else if (attStatus === "LATE") {
        status = "late";
      } else if (attStatus === "PRESENT") {
        status = "present";
      } else if (attStatus === "HALF_DAY") {
        status = "halfDay";
      } else if (attStatus === "ABSENT") {
        status = "absent";
      } else {
        status = "notMarked";
      }

      const employee = {
        id: member.id,
        name: member.name || "Unknown",
        email: member.email || "",
        department: member.department || "N/A",
        role: member.role || "N/A",
        avatar: member.avatar,
        initials:
          member.name
            ?.split(" ")
            .map((n) => n[0])
            .join("")
            .toUpperCase()
            .slice(0, 2) || "?",
        status,
      };

      if (status === "onleave") onLeave.push(employee);
      else if (status === "late") late.push(employee);
      else if (status === "halfDay") halfDay.push(employee);
      else if (status === "absent") absent.push(employee);
      else if (status === "present") present.push(employee);
      else notMarked.push(employee);
    });

    return { present, late, absent, onLeave, halfDay, notMarked };
  }
}
