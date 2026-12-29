// src/modules/leaves/leave.service.ts
import { db } from "../../db/drizzle";
import {
  attendance,
  leaves,
  users,
  workspaceMembers,
  leaveTypes,
  teams,
  roles,
  attendanceLogs,
} from "../../db/schema";
import { eq, and, gte, lte, desc, ne, lt, gt, sql } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { ActivityService } from "../activity/activity.service";
import { notificationService } from "../notifications/notification.service";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getWorkspaceDateString } from "../../utils/timezone";
import { AppError } from "../../utils/AppError";

export interface CreateLeaveInput {
  userId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface UpdateLeaveStatusInput {
  status: string;
  approvedById: string;
}

const activityService = new ActivityService();

export class LeaveService {
  /**
   * Get all leave requests in a workspace
   */
  async getLeaves(
    workspaceId: string,
    currentUserId: string,
    filters?: {
      status?: string;
      leaveType?: string;
      department?: string;
      search?: string;
    },
  ) {

    const timeZone = await getWorkspaceTimezone(workspaceId);
    const dateFormatter = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const [currentUserMember] = await db
      .select({
        roleName: roles.name,
        teamId: workspaceMembers.teamId,
      })
      .from(workspaceMembers)
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, currentUserId),
        ),
      )
      .limit(1);

    const conditions = [eq(leaves.workspaceId, workspaceId)];

    if (currentUserMember?.roleName === "Manager" && currentUserMember.teamId) {
      conditions.push(eq(workspaceMembers.teamId, currentUserMember.teamId));
    }

    if (filters?.status && filters.status !== "All") {
      conditions.push(
        eq(
          leaves.status,
          filters.status.toUpperCase() as "PENDING" | "APPROVED" | "REJECTED",
        ),
      );
    }

    let leaveTypeFilter: string | null = null;
    if (filters?.leaveType && filters.leaveType !== "All") {
      leaveTypeFilter = filters.leaveType;
    }

    const leaveList = await db
      .select({
        id: leaves.id,
        userId: leaves.userId,
        employeeName: users.name,
        employeeEmail: users.email,
        employeeAvatar: users.avatar,
        department: sql<string>`MAX(${teams.name})`,
        leaveTypeId: leaves.leaveTypeId,
        leaveTypeName: leaveTypes.name,
        leaveTypeColor: leaveTypes.color,
        startDate: leaves.startDate,
        endDate: leaves.endDate,
        reason: leaves.reason,
        status: leaves.status,
        approvedById: leaves.approvedById,
        createdAt: leaves.createdAt,
      })
      .from(leaves)
      .innerJoin(users, eq(leaves.userId, users.id))
      .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
      .leftJoin(
        workspaceMembers,
        and(
          eq(users.id, workspaceMembers.userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(and(...conditions))
      .groupBy(leaves.id)
      .orderBy(desc(leaves.createdAt));

    let filtered = leaveList;
    if (filters?.search) {
      const search = filters.search.toLowerCase();
      filtered = leaveList.filter(
        (l) =>
          l.employeeName?.toLowerCase().includes(search) ||
          l.reason?.toLowerCase().includes(search),
      );
    }

    if (leaveTypeFilter) {
      filtered = filtered.filter((l) => l.leaveTypeName === leaveTypeFilter);
    }

    if (filters?.department && filters.department !== "All") {
      filtered = filtered.filter((l) => l.department === filters.department);
    }

    return filtered.map((l) => ({
      id: l.id,
      employee: l.employeeName || "Unknown",
      email: l.employeeEmail || "",
      avatar: l.employeeAvatar || null,
      initials: (l.employeeName || "U")
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2),
      department: l.department || "N/A",
      leaveType: l.leaveTypeName || "N/A",
      leaveTypeId: l.leaveTypeId,
      leaveTypeColor: l.leaveTypeColor || "#94a3b8",
      // startDate and endDate are already YYYY-MM-DD from DB, so keep as is
      fromDate: l.startDate || "",
      toDate: l.endDate || "",
      days:
        l.startDate && l.endDate
          ? Math.ceil(
              (new Date(l.endDate).getTime() -
                new Date(l.startDate).getTime()) /
                (1000 * 60 * 60 * 24),
            ) + 1
          : 0,
      reason: l.reason || "",
      status: l.status
        ? l.status.charAt(0).toUpperCase() + l.status.slice(1).toLowerCase()
        : "Pending",

      requestedAt: l.createdAt
        ? dateFormatter.format(new Date(l.createdAt))
        : "",
    }));
  }

  /**
   * Get leave stats for a workspace
   */
  async getLeaveStats(workspaceId: string) {
    const allLeaves = await db
      .select({ status: leaves.status })
      .from(leaves)
      .where(eq(leaves.workspaceId, workspaceId));

    return {
      total: allLeaves.length,
      pending: allLeaves.filter((l) => l.status === "PENDING").length,
      approved: allLeaves.filter((l) => l.status === "APPROVED").length,
      rejected: allLeaves.filter((l) => l.status === "REJECTED").length,
    };
  }

  private async findApprover(workspaceId: string, userId: string) {
    const [member] = await db
      .select({ teamId: workspaceMembers.teamId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (member?.teamId) {
      const [manager] = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          roleName: roles.name,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.teamId, member.teamId),
            eq(roles.name, "Manager"),
            eq(users.isActive, "Active"),
            ne(users.id, userId),
          ),
        )
        .limit(1);

      if (manager) return { ...manager, level: "Manager" };
    }

    const [hr] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        roleName: roles.name,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(roles.name, "HR"),
          eq(users.isActive, "Active"),
          ne(users.id, userId),
        ),
      )
      .limit(1);

    if (hr) return { ...hr, level: "HR" };

    const [admin] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        roleName: roles.name,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(roles.name, "Admin"),
          eq(users.isActive, "Active"),
          ne(users.id, userId),
        ),
      )
      .limit(1);

    return admin ? { ...admin, level: "Admin" } : null;
  }

  /**
   * Create a new leave request with Overlap Protection
   * (Uses workspace timezone for date comparisons)
   */
  async createLeave(
    input: CreateLeaveInput,
    workspaceId: string,
    ipAddress: string,
  ) {
    const { userId, leaveTypeId, startDate, endDate, reason } = input;

    const [targetMember] = await db
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!targetMember) {
      throw new AppError(
        "User does not belong to this workspace",
        400,
        "INVALID_USER",
      );
    }

    // startDate and endDate are strings in YYYY-MM-DD format
    const start = new Date(startDate);
    const end = new Date(endDate);

    if (start > end) {
      throw new Error("Start date cannot be after the end date.");
    }

    // Check for exact match (including rejected)
    const [exactMatch] = await db
      .select()
      .from(leaves)
      .where(
        and(
          eq(leaves.userId, userId),
          eq(leaves.workspaceId, workspaceId),
          eq(leaves.startDate, startDate),
          eq(leaves.endDate, endDate),
        ),
      )
      .limit(1);

    let currentLeaveId: string;
    let isResubmission = false;

    if (exactMatch) {
      if (exactMatch.status !== "REJECTED") {
        throw new Error(
          `A ${exactMatch.status.toLowerCase()} request already exists for these exact dates.`,
        );
      }

      currentLeaveId = exactMatch.id;
      isResubmission = true;
      await db
        .update(leaves)
        .set({
          status: "PENDING",
          reason: reason,
          leaveTypeId: leaveTypeId,
          updatedAt: new Date(),
        })
        .where(eq(leaves.id, currentLeaveId));
    } else {
      // Check for general overlaps (excluding Rejected)
      const [overlappingLeave] = await db
        .select()
        .from(leaves)
        .where(
          and(
            eq(leaves.userId, userId),
            eq(leaves.workspaceId, workspaceId),
            ne(leaves.status, "REJECTED"),
            // Overlap: leave.startDate <= endDate AND leave.endDate >= startDate
            lte(leaves.startDate, endDate),
            gte(leaves.endDate, startDate),
          ),
        )
        .limit(1);

      if (overlappingLeave) {
        throw new Error(
          `Overlap detected! You already have a ${overlappingLeave.status.toLowerCase()} request during this period.`,
        );
      }

      // Validate leave type
      const [leaveTypeExists] = await db
        .select({ id: leaveTypes.id, name: leaveTypes.name })
        .from(leaveTypes)
        .where(
          and(
            eq(leaveTypes.id, leaveTypeId),
            eq(leaveTypes.workspaceId, workspaceId),
            eq(leaveTypes.isActive, true),
          ),
        );

      if (!leaveTypeExists) throw new Error("Invalid or inactive leave type");

      currentLeaveId = uuidv4();

      await db.insert(leaves).values({
        id: currentLeaveId,
        userId,
        workspaceId,
        leaveTypeId,
        startDate,
        endDate,
        reason,
        status: "PENDING",
      });
    }

    // Log activity and notify approver
    const [employee] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const [typeData] = await db
      .select({ name: leaveTypes.name })
      .from(leaveTypes)
      .where(eq(leaveTypes.id, leaveTypeId))
      .limit(1);

    await activityService.logActivity({
      userId,
      workspaceId,
      action: isResubmission ? "Update" : "Create",
      actionTitle: `${isResubmission ? "resubmitted" : "requested"} ${typeData?.name || "leave"} for ${startDate}`,
      entityType: "leave",
      entityId: currentLeaveId,
      details: { startDate, endDate, leaveType: typeData?.name },
      ipAddress,
    });

    const approver = await this.findApprover(workspaceId, userId);

    if (approver) {
      const trimmedReason = reason?.trim();
      const dateRange =
        startDate === endDate ? startDate : `${startDate} to ${endDate}`;
      const bodyParts = [`${typeData?.name || "Leave"} (${dateRange})`];
      if (trimmedReason) {
        bodyParts.push(`Reason: ${trimmedReason}`);
      }
      const submissionKey = isResubmission
        ? `resubmit:${Date.now()}`
        : "initial";

      void notificationService
        .dispatch({
          workspaceId,
          recipientIds: [approver.id],
          actorId: userId,
          type: "leave.requested",
          priority: "high",
          title: `New leave request: ${employee?.name || "An employee"}`,
          body: bodyParts.join(" · "),
          entityType: "leave",
          entityId: currentLeaveId,
          linkUrl: `/dashboard/leave-management?leaveId=${currentLeaveId}`,
          dedupeKeyPrefix: `leave:requested:${currentLeaveId}:${submissionKey}`,
          ctaLabel: "Review Request",
        })
        .catch((e: any) => {
          console.error(
            `Leave request notification failed for ${approver.id}:`,
            e?.message || e,
          );
        });
    }

    return {
      success: true,
      message: exactMatch
        ? "Leave request resubmitted"
        : "Leave request submitted",
      leaveId: currentLeaveId,
      leaveTypeName: typeData?.name,
    };
  }

  /**
   * Delete a leave request
   */
  async deleteLeave(
    leaveId: string,
    workspaceId: string,
    callerId: string,
    callerPermissions: string[],
    ipAddress: string,
  ) {
    const [leave] = await db
      .select({
        userId: leaves.userId,
        workspaceId: leaves.workspaceId,
        startDate: leaves.startDate,
      })
      .from(leaves)
      .where(and(eq(leaves.id, leaveId), eq(leaves.workspaceId, workspaceId)))
      .limit(1);

    if (!leave) {
      throw new AppError("Leave request not found", 404, "LEAVE_NOT_FOUND");
    }

    const canManageLeaves = callerPermissions.includes("leave_management");
    if (leave.userId !== callerId && !canManageLeaves) {
      throw new AppError(
        "You don't have permission to delete this leave request",
        403,
        "FORBIDDEN",
      );
    }

    await db
      .delete(leaves)
      .where(and(eq(leaves.id, leaveId), eq(leaves.workspaceId, workspaceId)));

    await activityService.logActivity({
      userId: callerId,
      workspaceId: leave.workspaceId,
      action: "Delete",
      actionTitle: `deleted leave request for ${leave.startDate}`,
      entityType: "leave",
      entityId: leaveId,
      ipAddress,
    });

    return { success: true, message: "Leave request deleted" };
  }

  /**
   * Update leave status and sync with attendance
   * (Uses workspace timezone to compute date range correctly)
   */
  async updateLeaveStatus(
    leaveId: string,
    input: UpdateLeaveStatusInput,
    workspaceId: string,
    ipAddress: string,
  ) {
    const { status, approvedById } = input;
    const dbStatus = status.toUpperCase() as "APPROVED" | "REJECTED";

    const [leave] = await db
      .select({
        id: leaves.id,
        userId: leaves.userId,
        workspaceId: leaves.workspaceId,
        startDate: leaves.startDate,
        endDate: leaves.endDate,
        status: leaves.status,
        updatedAt: leaves.updatedAt,
        leaveTypeName: leaveTypes.name,
        employeeName: users.name,
      })
      .from(leaves)
      .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
      .leftJoin(users, eq(leaves.userId, users.id))
      .where(and(eq(leaves.id, leaveId), eq(leaves.workspaceId, workspaceId)))
      .limit(1);

    if (!leave) {
      throw new AppError("Leave request not found", 404, "LEAVE_NOT_FOUND");
    }

    await db
      .update(leaves)
      .set({ status: dbStatus, approvedById })
      .where(and(eq(leaves.id, leaveId), eq(leaves.workspaceId, workspaceId)));

    await activityService.logActivity({
      userId: approvedById,
      workspaceId: leave.workspaceId,
      action: "Status",
      actionTitle: `${dbStatus.toLowerCase()} leave for ${leave.employeeName || "Employee"} (${leave.startDate})`,
      entityType: "leave",
      entityId: leaveId,
      details: { newStatus: dbStatus },
      ipAddress,
    });

    // If approved, sync with attendance using workspace timezone
    if (dbStatus === "APPROVED") {
      // Resolve workspace timezone once
      const timeZone = await getWorkspaceTimezone(leave.workspaceId);

      // We need to iterate over each day in the leave range in workspace local time
      // but the dates are stored as YYYY-MM-DD strings (already in UTC? Actually they are stored as date strings without timezone, so they represent the local date in the user's timezone? But we store them as provided by the user, which is already workspace-local date).
      // In our schema, `date` columns are `date` type, stored as YYYY-MM-DD. They are timezone-naive.
      // For consistency, we should treat these as workspace-local dates.
      // So we can simply loop from startDate to endDate using the string values.
      // No need for timezone conversion because the DB stores the date as entered by user (which is workspace-local).
      // But we need to be careful: if user enters date in workspace-local, the DB stores it as is.
      // So we just parse the strings.
      const start = new Date(leave.startDate);
      const end = new Date(leave.endDate);

      // Loop day by day
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        // Format as YYYY-MM-DD using the same logic as the stored dates (no timezone shift)
        // Since the DB stores the date as a string, we can just use d.toISOString().split('T')[0]
        // but that would be in UTC. However, the date we are constructing from string is in local time
        // of the server's timezone, which might not match workspace timezone.
        // To avoid inconsistency, we should use getWorkspaceDateString to generate the date string
        // from the Date object in the workspace timezone.
        const dateStr = getWorkspaceDateString(timeZone, d);

        // 1. Check if an attendance record exists for this date
        const [existingAttendance] = await db
          .select()
          .from(attendance)
          .where(
            and(
              eq(attendance.userId, leave.userId),
              eq(attendance.workspaceId, leave.workspaceId),
              eq(attendance.date, dateStr),
            ),
          )
          .limit(1);

        if (existingAttendance) {
          // 2. Check for an open session (last log is "IN")
          const [lastLog] = await db
            .select()
            .from(attendanceLogs)
            .where(eq(attendanceLogs.attendanceId, existingAttendance.id))
            .orderBy(desc(attendanceLogs.timestamp), desc(attendanceLogs.id))
            .limit(1);

          if (lastLog?.type === "IN") {
            // 3. Close the session
            await db.insert(attendanceLogs).values({
              id: uuidv4(),
              attendanceId: existingAttendance.id,
              type: "OUT",
              timestamp: new Date(),
            });

            // 4. Update status to ON_LEAVE
            await db
              .update(attendance)
              .set({
                status: "ON_LEAVE",
                notes: `Approved Leave: ${leave.leaveTypeName || "Leave"} (Session closed)`,
                checkOutTime: new Date(),
              })
              .where(eq(attendance.id, existingAttendance.id));
          } else {
            // No open session, just update status
            await db
              .update(attendance)
              .set({
                status: "ON_LEAVE",
                notes: `Approved Leave: ${leave.leaveTypeName || "Leave"}`,
              })
              .where(eq(attendance.id, existingAttendance.id));
          }
        } else {
          // 5. Create a fresh ON_LEAVE record
          await db.insert(attendance).values({
            id: uuidv4(),
            userId: leave.userId,
            workspaceId: leave.workspaceId,
            date: dateStr,
            status: "ON_LEAVE",
            notes: `Approved Leave: ${leave.leaveTypeName || "Leave"}`,
          });
        }
      }
    } else if (dbStatus === "REJECTED") {
      // Delete any ON_LEAVE records for those dates
      await db
        .delete(attendance)
        .where(
          and(
            eq(attendance.userId, leave.userId),
            eq(attendance.workspaceId, leave.workspaceId),
            eq(attendance.status, "ON_LEAVE"),
            gte(attendance.date, leave.startDate),
            lte(attendance.date, leave.endDate),
          ),
        );
    }

    if (leave.status !== dbStatus) {
      const [approver] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, approvedById))
        .limit(1);

      const leaveTypeLabel = leave.leaveTypeName || "Leave";
      const dateRange =
        leave.startDate === leave.endDate
          ? leave.startDate
          : `${leave.startDate} to ${leave.endDate}`;
      const decisionKey = leave.updatedAt
        ? new Date(leave.updatedAt).getTime()
        : "decision";
      const isApproved = dbStatus === "APPROVED";

      void notificationService
        .dispatch({
          workspaceId: leave.workspaceId,
          recipientIds: [leave.userId],
          actorId: approvedById,
          type: isApproved ? "leave.approved" : "leave.rejected",
          priority: isApproved ? "normal" : "high",
          title: isApproved
            ? "Leave request approved"
            : "Leave request rejected",
          body: `${leaveTypeLabel} (${dateRange}) was ${isApproved ? "approved" : "rejected"}${approver?.name ? ` by ${approver.name}` : ""}.`,
          entityType: "leave",
          entityId: leaveId,
          linkUrl: `/dashboard/leaves?leaveId=${leaveId}`,
          dedupeKeyPrefix: `leave:${isApproved ? "approved" : "rejected"}:${leaveId}:${decisionKey}`,
          ctaLabel: "View My Leaves",
        })
        .catch((e: any) => {
          console.error(
            `Leave status notification failed for ${leave.userId}:`,
            e?.message || e,
          );
        });
    }

    return {
      success: true,
      message: `Leave ${dbStatus.toLowerCase()}`,
      status: dbStatus,
    };
  }

  /**
   * Get available leave types for workspace
   */
  async getLeaveTypes(workspaceId: string) {
    return await db
      .select()
      .from(leaveTypes)
      .where(
        and(
          eq(leaveTypes.workspaceId, workspaceId),
          eq(leaveTypes.isActive, true),
        ),
      )
      .orderBy(desc(leaveTypes.name));
  }

  /**
   * Get leave balance for a user (uses workspace timezone for current year)
   */
  async getLeaveBalance(workspaceId: string, userId: string) {
    // 1. Resolve workspace timezone to determine current year correctly
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const now = new Date();
    const currentYear = parseInt(
      getWorkspaceDateString(timeZone, now).substring(0, 4),
      10,
    );

    // 2. Define the current year boundaries in workspace-local date strings
    const yearStart = `${currentYear}-01-01`;
    const yearEnd = `${currentYear}-12-31`;

    // 3. Get all active leave types for this workspace
    const allLeaveTypes = await db
      .select()
      .from(leaveTypes)
      .where(
        and(
          eq(leaveTypes.workspaceId, workspaceId),
          eq(leaveTypes.isActive, true),
        ),
      );

    // 4. Get all approved leaves for this user in the current year
    const userLeaves = await db
      .select({
        leaveTypeId: leaves.leaveTypeId,
        startDate: leaves.startDate,
        endDate: leaves.endDate,
      })
      .from(leaves)
      .where(
        and(
          eq(leaves.userId, userId),
          eq(leaves.workspaceId, workspaceId),
          eq(leaves.status, "APPROVED"),
          // Overlap with the year range
          lte(leaves.startDate, yearEnd),
          gte(leaves.endDate, yearStart),
        ),
      );

    // 5. Calculate total days used per leave type (inclusive count)
    const usedDaysMap = new Map<string, number>();

    userLeaves.forEach((leave) => {
      const start = new Date(leave.startDate);
      const end = new Date(leave.endDate);
      const diffTime = Math.abs(end.getTime() - start.getTime());
      const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;

      const currentUsed = usedDaysMap.get(leave.leaveTypeId) || 0;
      usedDaysMap.set(leave.leaveTypeId, currentUsed + days);
    });

    // 6. Build balance report
    return allLeaveTypes.map((type) => {
      const used = usedDaysMap.get(type.id) || 0;
      const totalAllowed = type.defaultDays;
      const remaining = totalAllowed - used;

      return {
        id: type.id,
        name: type.name,
        color: type.color,
        isPaid: type.isPaid,
        totalDays: totalAllowed,
        usedDays: used,
        remainingDays: Math.max(0, remaining),
        exhausted: used >= totalAllowed,
      };
    });
  }

  /**
   * Get current user's leaves
   */
  async getMyLeaves(workspaceId: string, userId: string) {
    const userLeaves = await db
      .select({
        id: leaves.id,
        userId: leaves.userId,
        employeeName: users.name,
        employeeEmail: users.email,
        leaveTypeId: leaves.leaveTypeId,
        leaveTypeName: leaveTypes.name,
        leaveTypeColor: leaveTypes.color,
        startDate: leaves.startDate,
        endDate: leaves.endDate,
        reason: leaves.reason,
        status: leaves.status,
        approvedById: leaves.approvedById,
        createdAt: leaves.createdAt,
      })
      .from(leaves)
      .innerJoin(users, eq(leaves.userId, users.id))
      .leftJoin(leaveTypes, eq(leaves.leaveTypeId, leaveTypes.id))
      .where(
        and(eq(leaves.workspaceId, workspaceId), eq(leaves.userId, userId)),
      )
      .orderBy(desc(leaves.createdAt));

    return userLeaves.map((l) => ({
      id: l.id,
      leaveType: l.leaveTypeName || "N/A",
      leaveTypeColor: l.leaveTypeColor || "#94a3b8",
      fromDate: l.startDate || "",
      toDate: l.endDate || "",
      days:
        l.startDate && l.endDate
          ? Math.ceil(
              (new Date(l.endDate).getTime() -
                new Date(l.startDate).getTime()) /
                (1000 * 60 * 60 * 24),
            ) + 1
          : 0,
      reason: l.reason || "",
      status: l.status
        ? l.status.charAt(0).toUpperCase() + l.status.slice(1).toLowerCase()
        : "Pending",
      createdAt: l.createdAt,
    }));
  }
}
