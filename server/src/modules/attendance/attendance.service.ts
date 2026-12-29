// src/modules/attendance/attendance.service.ts
import { db } from "../../db/drizzle";
import {
  attendance,
  attendanceLogs,
  users,
  workspaceMembers,
  roles,
  teams,
  workspaces,
  leaveTypes,
  leaves,
  attendanceSettings,
} from "../../db/schema";
import {
  eq,
  and,
  desc,
  sql,
  isNotNull,
  isNull,
  or,
  lt,
  gt,
  lte,
  gte,
} from "drizzle-orm";
import { EmailService } from "../auth/email.service";
import { ActivityService } from "../activity/activity.service";
import { getWorkspaceTimezone } from "../../utils/workspace";
import {
  formatToWorkspaceTime,
  getUTCFromLocal,
  getWorkspaceDateString,
} from "../../utils/timezone";

const emailService = new EmailService();
const activityService = new ActivityService();

export class AttendanceService {
  /**
   * Helper: Determine the "Business Date"
   * Returns a Date object normalized to Midnight.
   */
  private getBusinessDate(inputDate?: Date): Date {
    const now = inputDate || new Date();
    // Create a new Date object at 00:00:00 to match MySQL Date format
    const businessDate = new Date(now);
    businessDate.setHours(0, 0, 0, 0);
    return businessDate;
  }

  private async getAttendanceSettings(workspaceId: string, txClient: any = db) {
    const [settings] = await txClient
      .select({
        minimumPresentMinutes: attendanceSettings.minimumPresentMinutes,
        minimumHalfDayMinutes: attendanceSettings.minimumHalfDayMinutes,
      })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.workspaceId, workspaceId))
      .limit(1);

    // Fallback to the current behavior for the existing workspaces
    // that may not yet have an attendance_settings row.

    return {
      minimumPresentMinutes: settings?.minimumPresentMinutes ?? 480,
      minimumHalfDayMinutes: settings?.minimumHalfDayMinutes ?? 240,
    };
  }

  toDateString = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  /**
   * 2. Manual Mark (Admin/HR)
   */
  async markAttendance(
    workspaceId: string,
    userId: string,
    dateStr: string, // Expected format: YYYY-MM-DD
    status:
      | "PRESENT"
      | "LATE"
      | "ABSENT"
      | "HALF_DAY"
      | "ON_LEAVE"
      | "SYSTEM_CLOSED",
    markedById: string,
    notes?: string,
    checkInTime?: string, // Expected format: HH:mm
    checkOutTime?: string, // Expected format: HH:mm
    ipAddress?: string,
  ) {
    // 1. Fetch the workspace timezone for accurate calculation
    const timeZone = await getWorkspaceTimezone(workspaceId);

    // 2. Normalize inputs to UTC objects using the workspace clock
    const checkInDate = checkInTime
      ? getUTCFromLocal(dateStr, checkInTime, timeZone)
      : getUTCFromLocal(dateStr, "09:00", timeZone);

    const checkOutDate = checkOutTime
      ? getUTCFromLocal(dateStr, checkOutTime, timeZone)
      : getUTCFromLocal(dateStr, "18:00", timeZone);

    let totalMins = Math.floor(
      (checkOutDate.getTime() - checkInDate.getTime()) / 60000,
    );
    if (totalMins < 0) totalMins = 0;

    const isWorkingStatus =
      status !== "ABSENT" &&
      status !== "ON_LEAVE" &&
      status !== "SYSTEM_CLOSED";

    const finalCheckIn = isWorkingStatus ? checkInDate : null;
    const finalCheckOut = isWorkingStatus ? checkOutDate : null;
    const finalMinutes = isWorkingStatus ? totalMins : 0;

    // 3. Perform atomic transaction
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            eq(attendance.workspaceId, workspaceId),
            eq(attendance.date, dateStr),
          ),
        )
        .limit(1);

      const attendanceId = existing?.id || crypto.randomUUID();

      if (existing) {
        await tx
          .update(attendance)
          .set({
            status,
            notes: notes || existing.notes,
            checkInTime: finalCheckIn,
            checkOutTime: finalCheckOut,
            totalMinutes: finalMinutes,
          })
          .where(eq(attendance.id, attendanceId));
      } else {
        await tx.insert(attendance).values({
          id: attendanceId,
          userId,
          workspaceId,
          date: dateStr,
          status,
          notes,
          checkInTime: finalCheckIn,
          checkOutTime: finalCheckOut,
          totalMinutes: finalMinutes,
        });
      }

      await tx
        .delete(attendanceLogs)
        .where(eq(attendanceLogs.attendanceId, attendanceId));

      if (isWorkingStatus) {
        await tx.insert(attendanceLogs).values([
          {
            id: crypto.randomUUID(),
            attendanceId,
            type: "IN",
            timestamp: checkInDate,
          },
          {
            id: crypto.randomUUID(),
            attendanceId,
            type: "OUT",
            timestamp: checkOutDate,
          },
        ]);
      }
    });

    // 4. Log activity
    const [targetUser] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    await activityService.logActivity({
      userId: markedById,
      workspaceId,
      action: "Attendance",
      actionTitle: `updated attendance for "${targetUser?.name || "User"}" to ${status}`,
      entityType: "attendance",
      entityId: workspaceId,
      details: { targetUserId: userId, newStatus: status, date: dateStr },
      ipAddress,
    });

    return { status };
  }

  /**
   * 3. Sync Logic (The Calculator)
   */
  async syncSummary(attendanceId: string, txClient: any = db) {
    // Always query via the txClient to preserve transactional isolation
    const [record] = await txClient
      .select()
      .from(attendance)
      .where(eq(attendance.id, attendanceId))
      .limit(1);

    // CRITICAL PROTECTIVE CHECK: If an admin/system marked this as ON_LEAVE
    // or SYSTEM_CLOSED, do not let loose log tracking overwrite the administrative state.
    if (record?.status === "ON_LEAVE" || record?.status === "SYSTEM_CLOSED") {
      return { totalMinutes: record.totalMinutes || 0, status: record.status };
    }

    const logs = await txClient
      .select()
      .from(attendanceLogs)
      .where(eq(attendanceLogs.attendanceId, attendanceId))
      .orderBy(attendanceLogs.timestamp);

    let totalMinutes = 0;

    // Calculate total duration across all chronological IN/OUT pairs
    for (let i = 0; i < logs.length; i += 2) {
      const punchIn = logs[i];
      const punchOut = logs[i + 1];
      if (punchIn?.type === "IN" && punchOut?.type === "OUT") {
        totalMinutes += Math.floor(
          (punchOut.timestamp.getTime() - punchIn.timestamp.getTime()) / 60000,
        );
      }
    }

    const lastLog = logs[logs.length - 1];

    const settings = await this.getAttendanceSettings(
      record.workspaceId,
      txClient,
    );

    let status: "PRESENT" | "HALF_DAY" | "ABSENT" = "ABSENT";

    if (lastLog?.type === "IN") {
      // Employee is currently clocked in.
      // keep the existing behavior
      status = "PRESENT";
    } else {
      //Employee is clocked out.
      // Determine attendance using workspace-specific thresholds.
      if (totalMinutes >= settings.minimumPresentMinutes) {
        status = "PRESENT";
      } else if (totalMinutes >= settings.minimumHalfDayMinutes) {
        status = "HALF_DAY";
      } else {
        status = "ABSENT";
      }
    }

    const firstIn = logs[0]?.timestamp || null;
    const lastOut =
      logs.length > 1 && logs[logs.length - 1].type === "OUT"
        ? logs[logs.length - 1].timestamp
        : null;

    // Persist changes back using the transaction client
    await txClient
      .update(attendance)
      .set({
        checkInTime: firstIn,
        checkOutTime: lastOut,
        totalMinutes,
        status,
      })
      .where(eq(attendance.id, attendanceId));

    return {
      totalMinutes,
      status,
      lastType: lastLog?.type || null,
    };
  }

  /**
   * 4. Get Attendance Sheet
   */
  async getAttendanceByDate(workspaceId: string, dateStr: string) {
    // 1. Fetch workspace timezone to correctly localize DB timestamps
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const searchDate = dateStr;

    // 2. Fetch all active members of the workspace roster
    const workspaceUsers = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
        team: teams.name,
        role: roles.name,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, "Active"),
        ),
      );

    // 3. Gather all real logs captured on that target date string
    const attendanceRecords = await db
      .select()
      .from(attendance)
      .where(
        and(
          eq(attendance.workspaceId, workspaceId),
          eq(attendance.date, searchDate),
        ),
      );

    // 4. Stitch records back together with accurate formatting bounds
    return workspaceUsers.map((user) => {
      const record = attendanceRecords.find((a) => a.userId === user.id);

      return {
        ...user,
        initials: user.name
          .split(" ")
          .map((n) => n[0])
          .join("")
          .toUpperCase()
          .slice(0, 2),
        status: record?.status || "Not Marked",
        // CRITICAL FIX: Use the workspace utility to format UTC dates into workspace-relative times
        checkInTime: record?.checkInTime
          ? formatToWorkspaceTime(record.checkInTime, timeZone)
          : "-",
        checkOutTime: record?.checkOutTime
          ? formatToWorkspaceTime(record.checkOutTime, timeZone)
          : "-",
        totalMinutes: record?.totalMinutes || 0,
        attendanceId: record?.id || null,
        notes: record?.notes || null,
      };
    });
  }
  /**
   * 5. Stats & Bulk
   */
  async bulkMarkAttendance(
    workspaceId: string,
    date: string, // Expected format: YYYY-MM-DD
    status:
      | "PRESENT"
      | "LATE"
      | "ABSENT"
      | "HALF_DAY"
      | "ON_LEAVE"
      | "SYSTEM_CLOSED",
    userIds: string[],
    markedById: string,
    ipAddress?: string,
  ) {
    // 1. Safe sequential processing to protect the database connection pool from spikes
    for (const userId of userIds) {
      await this.markAttendance(
        workspaceId,
        userId,
        date,
        status,
        markedById,
        undefined, // notes
        undefined, // checkInTime (uses defaults)
        undefined, // checkOutTime (uses defaults)
        ipAddress, // Pass IP down so individual activity logs show the source location
      );
    }

    // 2. Log high-level aggregate action to the workspace audit stream
    await activityService.logActivity({
      userId: markedById,
      workspaceId,
      action: "Attendance",
      actionTitle: `bulk updated attendance for ${userIds.length} members`,
      entityType: "attendance",
      entityId: workspaceId,
      details: { userCount: userIds.length, status, date },
      ipAddress,
    });

    return { success: true, count: userIds.length };
  }

  async getAttendanceStats(workspaceId: string, date: string) {
    // 1. Fetch the localized daily attendance matrix
    const sheet = await this.getAttendanceByDate(workspaceId, date);
    const total = sheet.length;

    // 2. Initialize metrics counters
    let present = 0;
    let absent = 0;
    let halfDay = 0;
    let onLeave = 0;
    let systemClosed = 0;
    let unmarked = 0;

    // 3. Compute all categorical metrics in a single linear pass (O(n))
    for (const record of sheet) {
      switch (record.status) {
        case "PRESENT":
        case "LATE":
          present++;
          break;
        case "ABSENT":
          absent++;
          break;
        case "HALF_DAY":
          halfDay++;
          break;
        case "ON_LEAVE":
          onLeave++;
          break;
        case "SYSTEM_CLOSED":
          systemClosed++;
          break;
        default:
          // Captures "Not Marked" or any unrecognized status states
          unmarked++;
          break;
      }
    }

    // 4. Calculate presence percentage matching your business logic
    const presentPercentage =
      total > 0 ? Math.round(((present + halfDay) / total) * 100) : 0;

    return {
      total,
      present,
      absent,
      halfDay,
      onLeave,
      systemClosed,
      unmarked,
      presentPercentage,
    };
  }

  async getMonthlyStats(workspaceId: string, month: number, year: number) {
    // 1. Fetch all records for the workspace in the target timeframe
    // We use the same SQL filtering pattern as before, but broaden the return set
    const records = await db
      .select({
        status: attendance.status,
        totalMinutes: attendance.totalMinutes,
      })
      .from(attendance)
      .where(
        and(
          eq(attendance.workspaceId, workspaceId),
          sql`MONTH(${attendance.date}) = ${month}`,
          sql`YEAR(${attendance.date}) = ${year}`,
        ),
      );

    // 2. Perform a single-pass aggregation to build a comprehensive health report
    const summary = records.reduce(
      (acc, r) => {
        if (r.status === "PRESENT" || r.status === "LATE") acc.present++;
        else if (r.status === "HALF_DAY") acc.halfDay++;
        else if (r.status === "ABSENT") acc.absent++;
        else if (r.status === "ON_LEAVE") acc.onLeave++;
        else if (r.status === "SYSTEM_CLOSED") acc.systemClosed++;

        acc.totalMinutes += r.totalMinutes || 0;
        return acc;
      },
      {
        present: 0,
        absent: 0,
        halfDay: 0,
        onLeave: 0,
        systemClosed: 0,
        totalMinutes: 0,
      },
    );

    return {
      totalRecords: records.length,
      ...summary,
      // Useful for calculating average hours per working day
      averageMinutesPerRecord:
        records.length > 0
          ? Math.round(summary.totalMinutes / records.length)
          : 0,
    };
  }

  async getCalendarMonthly(
    workspaceId: string,
    userId: string,
    month: number,
    year: number,
  ): Promise<
    {
      date: string;
      status:
        | "PRESENT"
        | "LATE"
        | "ABSENT"
        | "HALF_DAY"
        | "ON_LEAVE"
        | "SYSTEM_CLOSED";
    }[]
  > {
    // 1. Query only the necessary layout fields for calendar nodes
    const records = await db
      .select({
        date: attendance.date,
        status: attendance.status,
      })
      .from(attendance)
      .where(
        and(
          eq(attendance.workspaceId, workspaceId),
          eq(attendance.userId, userId),
          sql`MONTH(${attendance.date}) = ${month}`,
          sql`YEAR(${attendance.date}) = ${year}`,
        ),
      );

    // 2. Safe type casting to explicitly enforce the strict status literals matching your DB schema
    return records as {
      date: string;
      status:
        | "PRESENT"
        | "LATE"
        | "ABSENT"
        | "HALF_DAY"
        | "ON_LEAVE"
        | "SYSTEM_CLOSED";
    }[];
  }

  async getTodayStatus(userId: string, workspaceId: string) {
    // 1. Fetch workspace timezone to correctly localize what "Today" means
    const timeZone = await getWorkspaceTimezone(workspaceId);

    const now = new Date();
    const fourteenHoursAgo = new Date(now.getTime() - 14 * 60 * 60 * 1000);

    // 2. Look for an Active Session first within a rolling 14-hour window
    // (Handles overnight/cross-midnight shifts beautifully)
    const [activeSession] = await db
      .select({
        id: attendance.id,
        totalMinutes: attendance.totalMinutes,
      })
      .from(attendance)
      .innerJoin(attendanceLogs, eq(attendance.id, attendanceLogs.attendanceId))
      .where(
        and(
          eq(attendance.userId, userId),
          eq(attendance.workspaceId, workspaceId),
          sql`${attendance.status} != 'SYSTEM_CLOSED'`,
          gt(attendanceLogs.timestamp, fourteenHoursAgo),
        ),
      )
      .orderBy(desc(attendanceLogs.timestamp))
      .limit(1);

    let recordId = activeSession?.id;
    let totalMinutes = activeSession?.totalMinutes || 0;

    // 3. Fallback: If no active session exists within the last 14h window,
    // query using the exact localized workspace calendar day string.
    if (!recordId) {
      const todayStr = getWorkspaceDateString(timeZone, now); // e.g., "2026-06-13"

      const [todayRecord] = await db
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            eq(attendance.workspaceId, workspaceId),
            eq(attendance.date, todayStr), // Uses exact timezone-aware date string
          ),
        )
        .limit(1);

      if (!todayRecord) {
        return { currentStatus: "OUT", lastPunchTime: null, totalMinutes: 0 };
      }
      recordId = todayRecord.id;
      totalMinutes = todayRecord.totalMinutes || 0;
    }

    // 4. Retrieve the absolute freshest punch event for that targeted tracking record
    const [lastLog] = await db
      .select()
      .from(attendanceLogs)
      .where(eq(attendanceLogs.attendanceId, recordId))
      .orderBy(desc(attendanceLogs.timestamp), desc(attendanceLogs.id))
      .limit(1);

    return {
      currentStatus: lastLog?.type || "OUT",
      lastPunchTime: lastLog?.timestamp || null, // Stored as a clean UTC Date object
      totalMinutes: totalMinutes,
    };
  }

  /**
   * 1. User Self-Punch (In/Out)
   */
  async punch(userId: string, workspaceId: string, ipAddress?: string) {
    // 1. Resolve workspace timezone information
    const timeZone = await getWorkspaceTimezone(workspaceId);

    const now = new Date();
    const fourteenHoursAgo = new Date(now.getTime() - 14 * 60 * 60 * 1000);

    // 2. Perform database mutations and calculations inside an isolation block
    const result = await db.transaction(async (tx) => {
      // Look for the most recent session record first
      const [lastAttendanceRecord] = await tx
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.userId, userId),
            eq(attendance.workspaceId, workspaceId),
            sql`${attendance.status} != 'SYSTEM_CLOSED'`,
          ),
        )
        .orderBy(desc(attendance.date), desc(attendance.id))
        .limit(1);

      let lastLog = null;
      if (lastAttendanceRecord) {
        [lastLog] = await tx
          .select()
          .from(attendanceLogs)
          .where(eq(attendanceLogs.attendanceId, lastAttendanceRecord.id))
          .orderBy(desc(attendanceLogs.timestamp), desc(attendanceLogs.id))
          .limit(1);
      }

      let attendanceId: string;
      let nextPunchType: "IN" | "OUT";

      // Evaluate rolling night-shift eligibility
      const isRecentIn =
        lastLog?.type === "IN" && lastLog.timestamp > fourteenHoursAgo;

      if (isRecentIn) {
        attendanceId = lastAttendanceRecord!.id;
        nextPunchType = "OUT";
      } else {
        nextPunchType = "IN";

        // Calculate current date based strictly on workspace clock bounds
        const dateStr = getWorkspaceDateString(timeZone, now);

        // Check for approved leaves active on this specific workspace calendar date
        const [approvedLeave] = await tx
          .select({
            id: leaves.id,
            leaveName: leaveTypes.name,
          })
          .from(leaves)
          .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
          .where(
            and(
              eq(leaves.userId, userId),
              eq(leaves.workspaceId, workspaceId),
              eq(leaves.status, "APPROVED"),
              lte(leaves.startDate, dateStr),
              gte(leaves.endDate, dateStr),
            ),
          )
          .limit(1);

        if (approvedLeave) {
          throw new Error(
            `ON_LEAVE_BLOCK:${approvedLeave.leaveName || "Leave"}`,
          );
        }

        // Check for an existing row matching the calculated calendar date string
        const [todayRecord] = await tx
          .select()
          .from(attendance)
          .where(
            and(
              eq(attendance.userId, userId),
              eq(attendance.workspaceId, workspaceId),
              eq(attendance.date, dateStr),
            ),
          )
          .limit(1);

        if (todayRecord) {
          const status = todayRecord.status;

          // Validation for existing manual admin allocations
          if (status === "PRESENT" || status === "HALF_DAY") {
            if (todayRecord.checkOutTime) {
              const checkoutDate = new Date(todayRecord.checkOutTime);

              // Guardrail: Intercept premature check-ins before a recorded administrative checkout mark
              if (now < checkoutDate) {
                const formattedTime = formatToWorkspaceTime(
                  checkoutDate,
                  timeZone,
                );
                throw new Error(`PUNCH_BLOCKED_${status}|${formattedTime}`);
              }
            }
          }

          if (status === "ON_LEAVE") {
            throw new Error("PUNCH_BLOCKED_ON_LEAVE");
          }
        }

        attendanceId = todayRecord?.id || crypto.randomUUID();

        if (!todayRecord) {
          await tx.insert(attendance).values({
            id: attendanceId,
            userId,
            workspaceId,
            date: dateStr,
            status: "PRESENT",
          });
        }
      }

      // Guard against identical concurrent requests or chronological race-conditions
      if (lastLog && lastLog.timestamp >= now) {
        throw new Error("PUNCH_TOO_FAST");
      }

      // Insert the raw clock action log entry
      await tx.insert(attendanceLogs).values({
        id: crypto.randomUUID(),
        attendanceId,
        type: nextPunchType,
        timestamp: now,
      });

      // Invoke sync recalculation, cleanly forwarding the exact active transaction client instance
      await this.syncSummary(attendanceId, tx);

      return { attendanceId, nextPunchType };
    });

    // 3. Document the telemetry log out-of-bounds to prevent delaying performance
    await activityService.logActivity({
      userId,
      workspaceId,
      action: "Attendance",
      actionTitle: result.nextPunchType === "IN" ? "Punched in" : "Punched out",
      entityType: "attendance",
      entityId: result.attendanceId,
      details: { type: result.nextPunchType, time: now.toISOString() },
      ipAddress,
    });

    return { lastType: result.nextPunchType, time: now.toISOString() };
  }

  /**
   * Finds records with missing punch-outs and marks them as SYSTEM_CLOSED.
   * Sends an email notification to each affected user.
   */
  async syncMissingPunchOuts(workspaceId?: string) {
    const now = new Date();

    // 1. Fetch workspace-specific context
    // Note: If workspaceId is passed, we fetch its specific zone.
    // If not, this logic expects a global default or iteration over all active workspaces.
    const timeZone = workspaceId
      ? await getWorkspaceTimezone(workspaceId)
      : "UTC"; // Default fallback

    const todayStr = getWorkspaceDateString(timeZone, now);
    const fourteenHoursAgo = new Date(now.getTime() - 14 * 60 * 60 * 1000);

    // 2. Query for abandoned sessions
    const query = db
      .select({
        id: attendance.id,
        userId: attendance.userId,
        userName: users.name,
        userEmail: users.email,
        workspaceId: attendance.workspaceId,
        workspaceName: workspaces.name,
        date: attendance.date,
      })
      .from(attendance)
      .innerJoin(users, eq(attendance.userId, users.id))
      .innerJoin(workspaces, eq(attendance.workspaceId, workspaces.id))
      .where(
        and(
          isNotNull(attendance.checkInTime),
          isNull(attendance.checkOutTime),
          workspaceId ? eq(attendance.workspaceId, workspaceId) : undefined,
          or(
            lt(attendance.date, todayStr),
            lt(attendance.checkInTime, fourteenHoursAgo),
          ),
        ),
      );

    const records = await query;
    const processedIds: string[] = [];

    for (const record of records) {
      try {
        // 3. Atomically close the session
        await db
          .update(attendance)
          .set({
            status: "SYSTEM_CLOSED",
            notes: "System: Automatically closed due to missing punch-out.",
            totalMinutes: 0,
          })
          .where(eq(attendance.id, record.id));

        // 4. Queue notification email in persistent email_outbox (non-blocking)
        void emailService
          .sendSystemClosedEmail(
            record.userEmail,
            record.userName,
            record.date, // Pass the date string directly
            record.workspaceName,
            {
              workspaceId: (record as any).workspaceId || null,
              recipientUserId: (record as any).userId || null,
            },
          )
          .catch((error) => {
            console.error(
              `Failed to queue system-closed email for ${record.userEmail}:`,
              error?.message || error,
            );
          });

        // 5. Audit Log
        await activityService.logActivity({
          userId: record.userId,
          workspaceId: record.workspaceId,
          action: "Attendance",
          actionTitle: "attendance auto-closed by system",
          entityType: "attendance",
          entityId: record.id,
          details: { reason: "missing_punch_out" },
          ipAddress: "SYSTEM_INTERNAL", // Clearly mark as system-generated
        });

        processedIds.push(record.id);
      } catch (error) {
        console.error(`Error processing record ${record.id}:`, error);
      }
    }

    return {
      success: true,
      totalProcessed: processedIds.length,
      ids: processedIds,
    };
  }
}
