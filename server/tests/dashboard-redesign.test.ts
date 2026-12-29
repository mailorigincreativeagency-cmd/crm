import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import { eq, inArray } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import { app } from "../src/server";
import { db } from "../src/db/drizzle";
import {
  workspaces,
  users,
  roles,
  permissions,
  rolePermissions,
  workspaceMembers,
  teams,
  tasks,
  taskAssignees,
  userEvents,
  userEventInvitees,
  attendance,
  attendanceSettings,
  workspaceHolidays,
  leaveTypes,
  leaves,
  reimbursementExpenseTypes,
  reimbursements,
  notifications,
  activityLogs,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { getWorkspaceDateString } from "../src/utils/timezone";

let server: http.Server;
let baseUrl = "";

function shiftIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

const tag = uuidv4().slice(0, 8);
const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  team2: uuidv4(),
  teamB: uuidv4(),
  roleAdmin: uuidv4(),
  roleHr: uuidv4(),
  roleMgr: uuidv4(),
  roleEmp: uuidv4(),
  roleWsB: uuidv4(),
  admin: uuidv4(),
  hr: uuidv4(),
  mgr: uuidv4(),
  emp: uuidv4(),
  emp2: uuidv4(),
  wsBUser: uuidv4(),
  leaveTypeA: uuidv4(),
  leaveTypeB: uuidv4(),
  expTypeA: uuidv4(),
  expTypeB: uuidv4(),
};

const tokens = {
  admin: "",
  hr: "",
  mgr: "",
  emp: "",
  wsB: "",
};

const createdTaskIds = {
  empOverdue: uuidv4(),
  empDueToday: uuidv4(),
  empHiddenParent: uuidv4(),
  empSubtask: uuidv4(),
  empDoneToday: uuidv4(),
  team1High2Days: uuidv4(),
  team1Medium2Days: uuidv4(),
  team2Task: uuidv4(),
  wsBTask: uuidv4(),
  empDone10dAgoByHistory: uuidv4(),
  empDoneReopened2dAgo: uuidv4(),
  empDoneCreatedDirect: uuidv4(),
};

const createdEventIds = {
  empPrivateToday: uuidv4(),
  wsBEventToday: uuidv4(),
};

const createdHolidayIds = {
  wsAHoliday: uuidv4(),
  wsBHoliday: uuidv4(),
};

const createdNotifIds = {
  empAnn: uuidv4(),
  otherUserAnn: uuidv4(),
  wsBAnn: uuidv4(),
};

const createdLeaveIds = {
  pendingA: uuidv4(),
  approvedTeam1Today: uuidv4(),
  pendingB: uuidv4(),
};

const createdReimbIds = {
  pendingA: uuidv4(),
  approvedA: uuidv4(),
  pendingB: uuidv4(),
};

const createdAttIds = {
  empToday: uuidv4(),
  mgrToday: uuidv4(),
};

async function apiGet(route: string, token: string, workspaceId: string) {
  const res = await fetch(`${baseUrl}${route}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "x-workspace-id": workspaceId,
    },
  });
  return { status: res.status, body: (await res.json()) as any };
}

describe("Dashboard Redesign API: permissions, scopes, privacy & parity", () => {
  before(async () => {
    const pw = await argon2.hash("Password123!");
    const todayIst = getWorkspaceDateString("Asia/Kolkata", new Date());
    const yesterdayIst = shiftIso(todayIst, -1);
    const plus2Ist = shiftIso(todayIst, 2);
    const plus5Ist = shiftIso(todayIst, 5);
    const todayUtc = getWorkspaceDateString("UTC", new Date());

    // 1. Workspaces
    await db.insert(workspaces).values([
      { id: ids.wsA, name: `DR WS A ${tag}`, timezone: "Asia/Kolkata" },
      { id: ids.wsB, name: `DR WS B ${tag}`, timezone: "UTC" },
    ]);

    // 2. Permissions lookup
    const permRows = await db.select().from(permissions);
    const pMap = new Map(permRows.map((p) => [p.name, p.id]));
    const need = (name: string) => {
      const id = pMap.get(name);
      assert.ok(id, `Permission ${name} must exist in DB`);
      return id;
    };

    // 3. Roles
    await db.insert(roles).values([
      { id: ids.roleAdmin, name: `DRAdm-${tag}`, description: "test" },
      { id: ids.roleHr, name: `DRHr-${tag}`, description: "test" },
      { id: ids.roleMgr, name: `DRMgr-${tag}`, description: "test" },
      { id: ids.roleEmp, name: `DREmp-${tag}`, description: "test" },
      { id: ids.roleWsB, name: `DRWsB-${tag}`, description: "test" },
    ]);

    await db.insert(rolePermissions).values([
      // Admin: full set
      { roleId: ids.roleAdmin, permissionId: need("user_management") },
      { roleId: ids.roleAdmin, permissionId: need("team_management") },
      { roleId: ids.roleAdmin, permissionId: need("hr_dashboard") },
      { roleId: ids.roleAdmin, permissionId: need("leave_management") },
      { roleId: ids.roleAdmin, permissionId: need("reimbursements.approve") },
      { roleId: ids.roleAdmin, permissionId: need("reimbursements.pay") },
      { roleId: ids.roleAdmin, permissionId: need("activity_logs") },
      // HR: hr_dashboard + leave_management ONLY (no user_management, no reimbursements.approve)
      { roleId: ids.roleHr, permissionId: need("hr_dashboard") },
      { roleId: ids.roleHr, permissionId: need("leave_management") },
      // Manager: team_management ONLY
      { roleId: ids.roleMgr, permissionId: need("team_management") },
      // Employee: dashboard_access only
      { roleId: ids.roleEmp, permissionId: need("dashboard_access") },
      // WS B user: full perms in WS B only
      { roleId: ids.roleWsB, permissionId: need("user_management") },
      { roleId: ids.roleWsB, permissionId: need("hr_dashboard") },
      { roleId: ids.roleWsB, permissionId: need("leave_management") },
      { roleId: ids.roleWsB, permissionId: need("reimbursements.approve") },
    ]);

    // 4. Teams
    await db.insert(teams).values([
      { id: ids.team1, name: `Team Alpha ${tag}`, workspaceId: ids.wsA },
      { id: ids.team2, name: `Team Beta ${tag}`, workspaceId: ids.wsA },
      { id: ids.teamB, name: `Team B ${tag}`, workspaceId: ids.wsB },
    ]);

    // 5. Users
    await db.insert(users).values([
      { id: ids.admin, name: `Admin ${tag}`, email: `dr-adm-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.hr, name: `HR ${tag}`, email: `dr-hr-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.mgr, name: `Mgr ${tag}`, email: `dr-mgr-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.emp, name: `Emp ${tag}`, email: `dr-emp-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.emp2, name: `Emp2 ${tag}`, email: `dr-emp2-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.wsBUser, name: `WsB ${tag}`, email: `dr-wsb-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.admin, roleId: ids.roleAdmin, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.hr, roleId: ids.roleHr, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.mgr, roleId: ids.roleMgr, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp2, roleId: ids.roleEmp, teamId: ids.team2 },
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBUser, roleId: ids.roleWsB, teamId: ids.teamB },
    ]);

    // 6. Tasks (noon UTC on IST date avoids midnight shift issues)
    const noonUtc = (iso: string) => new Date(`${iso}T12:00:00Z`);
    await db.insert(tasks).values([
      {
        id: createdTaskIds.empOverdue,
        title: `Emp Overdue ${tag}`,
        status: "IN_PROGRESS",
        priority: "HIGH",
        dueDate: noonUtc(yesterdayIst),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.emp,
        createdById: ids.mgr,
      },
      {
        id: createdTaskIds.empDueToday,
        title: `Emp Due Today ${tag}`,
        status: "TODO",
        priority: "MEDIUM",
        dueDate: noonUtc(todayIst),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.emp,
        createdById: ids.emp,
      },
      {
        id: createdTaskIds.empHiddenParent,
        title: `SECRET PARENT ${tag}`,
        status: "IN_PROGRESS",
        priority: "LOW",
        dueDate: noonUtc(plus5Ist),
        workspaceId: ids.wsA,
        teamId: ids.team2,
        assigneeId: ids.emp2,
        createdById: ids.emp2,
      },
      {
        id: createdTaskIds.empSubtask,
        title: `Emp Subtask ${tag}`,
        status: "TODO",
        priority: "URGENT",
        dueDate: noonUtc(yesterdayIst),
        workspaceId: ids.wsA,
        teamId: ids.team2,
        assigneeId: ids.emp,
        createdById: ids.emp2,
        parentTaskId: createdTaskIds.empHiddenParent,
      },
      {
        id: createdTaskIds.empDoneToday,
        title: `Emp Done ${tag}`,
        status: "DONE",
        priority: "LOW",
        dueDate: noonUtc(todayIst),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.emp,
        createdById: ids.emp,
      },
      {
        // Marked Done 10 days ago in activity_logs, even though tasks.updatedAt is today!
        id: createdTaskIds.empDone10dAgoByHistory,
        title: `Emp Done 10d History ${tag}`,
        status: "DONE",
        priority: "MEDIUM",
        dueDate: noonUtc(todayIst),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.emp,
        createdById: ids.emp,
      },
      {
        // Done 20d ago, reopened 15d ago, Done again 2d ago -> must count on 2d ago!
        id: createdTaskIds.empDoneReopened2dAgo,
        title: `Emp Reopened Done 2d ${tag}`,
        status: "DONE",
        priority: "MEDIUM",
        dueDate: noonUtc(todayIst),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.emp,
        createdById: ids.emp,
      },
      {
        // Created directly as Done 12d ago -> uses Create activity date!
        id: createdTaskIds.empDoneCreatedDirect,
        title: `Emp Created Done 12d ${tag}`,
        status: "DONE",
        priority: "LOW",
        dueDate: noonUtc(todayIst),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.emp,
        createdById: ids.emp,
      },
      {
        id: createdTaskIds.team1High2Days,
        title: `Team1 High 2d ${tag}`,
        status: "TODO",
        priority: "HIGH",
        dueDate: noonUtc(plus2Ist),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.mgr,
        createdById: ids.mgr,
      },
      {
        id: createdTaskIds.team1Medium2Days,
        title: `Team1 Medium 2d ${tag}`,
        status: "TODO",
        priority: "MEDIUM",
        dueDate: noonUtc(plus2Ist),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.mgr,
        createdById: ids.mgr,
      },
      {
        id: createdTaskIds.team2Task,
        title: `Team2 Secret ${tag}`,
        status: "TODO",
        priority: "URGENT",
        dueDate: noonUtc(yesterdayIst),
        workspaceId: ids.wsA,
        teamId: ids.team2,
        assigneeId: ids.emp2,
        createdById: ids.emp2,
      },
      {
        id: createdTaskIds.wsBTask,
        title: `WsB Overdue ${tag}`,
        status: "TODO",
        priority: "URGENT",
        dueDate: noonUtc(shiftIso(todayUtc, -1)),
        workspaceId: ids.wsB,
        teamId: ids.teamB,
        assigneeId: ids.wsBUser,
        createdById: ids.wsBUser,
      },
    ]);

    await db.insert(taskAssignees).values([
      { id: uuidv4(), taskId: createdTaskIds.empOverdue, userId: ids.emp },
      { id: uuidv4(), taskId: createdTaskIds.empDueToday, userId: ids.emp },
      { id: uuidv4(), taskId: createdTaskIds.empSubtask, userId: ids.emp },
      { id: uuidv4(), taskId: createdTaskIds.empDoneToday, userId: ids.emp },
      { id: uuidv4(), taskId: createdTaskIds.empDone10dAgoByHistory, userId: ids.emp },
      { id: uuidv4(), taskId: createdTaskIds.empDoneReopened2dAgo, userId: ids.emp },
      { id: uuidv4(), taskId: createdTaskIds.empDoneCreatedDirect, userId: ids.emp },
      { id: uuidv4(), taskId: createdTaskIds.team1High2Days, userId: ids.mgr },
      { id: uuidv4(), taskId: createdTaskIds.team1Medium2Days, userId: ids.mgr },
      { id: uuidv4(), taskId: createdTaskIds.team2Task, userId: ids.emp2 },
      { id: uuidv4(), taskId: createdTaskIds.wsBTask, userId: ids.wsBUser },
    ]);

    // 6b. Activity history for Done transition date resolution
    const daysAgoUtc = (n: number) => new Date(`${shiftIso(todayIst, -n)}T10:00:00Z`);
    await db.insert(activityLogs).values([
      {
        userId: ids.emp,
        workspaceId: ids.wsA,
        action: "Status",
        actionTitle: `moved "Emp Done 10d History ${tag}" to Done`,
        entityType: "task",
        entityId: createdTaskIds.empDone10dAgoByHistory,
        details: {
          source: "kanban",
          oldStatus: "In progress",
          newStatus: "Done",
          changes: [{ field: "status", label: "Status", oldValue: "In progress", newValue: "Done" }],
        },
        createdAt: daysAgoUtc(10),
      },
      {
        // Sub-task summary logged on parent today must NOT override parent's 10d-ago Done date!
        userId: ids.emp,
        workspaceId: ids.wsA,
        action: "Status",
        actionTitle: `completed sub-task "Child ${tag}"`,
        entityType: "task",
        entityId: createdTaskIds.empDone10dAgoByHistory,
        details: {
          source: "subtasks",
          subtaskId: uuidv4(),
          oldStatus: "Todo",
          newStatus: "Done",
        },
        createdAt: new Date(),
      },
      {
        userId: ids.emp,
        workspaceId: ids.wsA,
        action: "Status",
        actionTitle: `moved "Emp Reopened Done 2d ${tag}" to Done`,
        entityType: "task",
        entityId: createdTaskIds.empDoneReopened2dAgo,
        details: { source: "kanban", oldStatus: "Todo", newStatus: "Done" },
        createdAt: daysAgoUtc(20),
      },
      {
        userId: ids.emp,
        workspaceId: ids.wsA,
        action: "Status",
        actionTitle: `moved "Emp Reopened Done 2d ${tag}" to In progress`,
        entityType: "task",
        entityId: createdTaskIds.empDoneReopened2dAgo,
        details: { source: "kanban", oldStatus: "Done", newStatus: "In progress" },
        createdAt: daysAgoUtc(15),
      },
      {
        userId: ids.emp,
        workspaceId: ids.wsA,
        action: "Status",
        actionTitle: `moved "Emp Reopened Done 2d ${tag}" to Done`,
        entityType: "task",
        entityId: createdTaskIds.empDoneReopened2dAgo,
        details: { source: "tasks", oldStatus: "In progress", newStatus: "Done" },
        createdAt: daysAgoUtc(2),
      },
      {
        userId: ids.emp,
        workspaceId: ids.wsA,
        action: "Create",
        actionTitle: `created task "Emp Created Done 12d ${tag}"`,
        entityType: "task",
        entityId: createdTaskIds.empDoneCreatedDirect,
        details: { source: "tasks", status: "Done" },
        createdAt: daysAgoUtc(12),
      },
    ]);

    // 7. Private events today
    await db.insert(userEvents).values([
      {
        id: createdEventIds.empPrivateToday,
        workspaceId: ids.wsA,
        createdById: ids.emp,
        title: `Emp Private Event ${tag}`,
        eventDate: todayIst,
        isAllDay: false,
        startTime: "15:00",
        endTime: "15:30",
        eventStartUtc: new Date(),
      },
      {
        id: createdEventIds.wsBEventToday,
        workspaceId: ids.wsB,
        createdById: ids.wsBUser,
        title: `WsB Event ${tag}`,
        eventDate: todayUtc,
        isAllDay: true,
        eventStartUtc: new Date(),
      },
    ]);

    // 8. Attendance today + settings + holidays
    await db.insert(attendance).values([
      {
        id: createdAttIds.empToday,
        userId: ids.emp,
        workspaceId: ids.wsA,
        date: todayIst,
        checkInTime: new Date(),
        totalMinutes: 120,
        status: "PRESENT",
      },
      {
        id: createdAttIds.mgrToday,
        userId: ids.mgr,
        workspaceId: ids.wsA,
        date: todayIst,
        checkInTime: new Date(),
        totalMinutes: 180,
        status: "PRESENT",
      },
    ]);

    await db.insert(attendanceSettings).values([
      {
        id: uuidv4(),
        workspaceId: ids.wsA,
        weeklyOffDays: "0,6",
      },
    ]);

    await db.insert(workspaceHolidays).values([
      {
        id: createdHolidayIds.wsAHoliday,
        workspaceId: ids.wsA,
        holidayDate: plus5Ist,
        name: `WS A Holiday ${tag}`,
      },
      {
        id: createdHolidayIds.wsBHoliday,
        workspaceId: ids.wsB,
        holidayDate: shiftIso(todayUtc, 3),
        name: `WS B Holiday ${tag}`,
      },
    ]);

    // 9. Leaves & Reimbursements
    await db.insert(leaveTypes).values([
      { id: ids.leaveTypeA, workspaceId: ids.wsA, name: `Casual ${tag}`, defaultDays: 10 },
      { id: ids.leaveTypeB, workspaceId: ids.wsB, name: `Sick ${tag}`, defaultDays: 5 },
    ]);

    await db.insert(leaves).values([
      {
        id: createdLeaveIds.pendingA,
        userId: ids.emp2,
        workspaceId: ids.wsA,
        leaveTypeId: ids.leaveTypeA,
        startDate: plus2Ist,
        endDate: plus2Ist,
        status: "PENDING",
      },
      {
        id: createdLeaveIds.approvedTeam1Today,
        userId: ids.hr,
        workspaceId: ids.wsA,
        leaveTypeId: ids.leaveTypeA,
        startDate: todayIst,
        endDate: todayIst,
        status: "APPROVED",
      },
      {
        id: createdLeaveIds.pendingB,
        userId: ids.wsBUser,
        workspaceId: ids.wsB,
        leaveTypeId: ids.leaveTypeB,
        startDate: todayUtc,
        endDate: todayUtc,
        status: "PENDING",
      },
    ]);

    await db.insert(reimbursementExpenseTypes).values([
      { id: ids.expTypeA, workspaceId: ids.wsA, name: `Travel ${tag}`, code: `TRV-${tag}` },
      { id: ids.expTypeB, workspaceId: ids.wsB, name: `Food ${tag}`, code: `FOD-${tag}` },
    ]);

    await db.insert(reimbursements).values([
      {
        id: createdReimbIds.pendingA,
        workspaceId: ids.wsA,
        employeeId: ids.emp,
        claimNumber: `CLM-P-${tag}`,
        expenseTypeId: ids.expTypeA,
        title: `Pending Claim ${tag}`,
        description: "Test",
        amount: "500.00",
        currency: "INR",
        expenseDate: todayIst,
        paymentMethod: "UPI",
        status: "PENDING",
      },
      {
        id: createdReimbIds.approvedA,
        workspaceId: ids.wsA,
        employeeId: ids.emp,
        claimNumber: `CLM-A-${tag}`,
        expenseTypeId: ids.expTypeA,
        title: `Approved Claim ${tag}`,
        description: "Test",
        amount: "900.00",
        currency: "INR",
        expenseDate: todayIst,
        paymentMethod: "BANK",
        status: "APPROVED",
      },
      {
        id: createdReimbIds.pendingB,
        workspaceId: ids.wsB,
        employeeId: ids.wsBUser,
        claimNumber: `CLM-B-${tag}`,
        expenseTypeId: ids.expTypeB,
        title: `WSB Claim ${tag}`,
        description: "Test",
        amount: "100.00",
        currency: "USD",
        expenseDate: todayUtc,
        paymentMethod: "UPI",
        status: "PENDING",
      },
    ]);

    // 10. Announcements notifications
    await db.insert(notifications).values([
      {
        id: createdNotifIds.empAnn,
        workspaceId: ids.wsA,
        recipientId: ids.emp,
        type: "company.announcement.important",
        category: "company",
        priority: "high",
        title: `Emp Announcement ${tag}`,
        body: "For emp",
      },
      {
        id: createdNotifIds.otherUserAnn,
        workspaceId: ids.wsA,
        recipientId: ids.emp2,
        type: "company.announcement.normal",
        category: "company",
        priority: "normal",
        title: `Other User Announcement ${tag}`,
        body: "Secret",
      },
      {
        id: createdNotifIds.wsBAnn,
        workspaceId: ids.wsB,
        recipientId: ids.wsBUser,
        type: "company.announcement.normal",
        category: "company",
        priority: "normal",
        title: `WS B Announcement ${tag}`,
        body: "Other WS",
      },
    ]);

    // Tokens
    const makeToken = (id: string, email: string, workspaceId: string, roleName: string) =>
      generateTokens({ userId: id, email, workspaceId, role: roleName }).accessToken;

    tokens.admin = makeToken(ids.admin, `dr-adm-${tag}@test.local`, ids.wsA, `DRAdm-${tag}`);
    tokens.hr = makeToken(ids.hr, `dr-hr-${tag}@test.local`, ids.wsA, `DRHr-${tag}`);
    tokens.mgr = makeToken(ids.mgr, `dr-mgr-${tag}@test.local`, ids.wsA, `DRMgr-${tag}`);
    tokens.emp = makeToken(ids.emp, `dr-emp-${tag}@test.local`, ids.wsA, `DREmp-${tag}`);
    tokens.wsB = makeToken(ids.wsBUser, `dr-wsb-${tag}@test.local`, ids.wsB, `DRWsB-${tag}`);

    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}/api`;
  });

  after(async () => {
    try {
      await db.delete(userEventInvitees).where(inArray(userEventInvitees.eventId, Object.values(createdEventIds)));
      await db.delete(userEvents).where(inArray(userEvents.id, Object.values(createdEventIds)));
      await db.delete(notifications).where(inArray(notifications.id, Object.values(createdNotifIds)));
      await db.delete(reimbursements).where(inArray(reimbursements.id, Object.values(createdReimbIds)));
      await db.delete(reimbursementExpenseTypes).where(inArray(reimbursementExpenseTypes.id, [ids.expTypeA, ids.expTypeB]));
      await db.delete(leaves).where(inArray(leaves.id, Object.values(createdLeaveIds)));
      await db.delete(leaveTypes).where(inArray(leaveTypes.id, [ids.leaveTypeA, ids.leaveTypeB]));
      await db.delete(attendance).where(inArray(attendance.id, Object.values(createdAttIds)));
      await db.delete(workspaceHolidays).where(inArray(workspaceHolidays.id, Object.values(createdHolidayIds)));
      await db.delete(activityLogs).where(inArray(activityLogs.entityId, Object.values(createdTaskIds)));
      await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, Object.values(createdTaskIds)));
      await db.delete(tasks).where(inArray(tasks.id, Object.values(createdTaskIds)));
      await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
      await db.delete(users).where(inArray(users.id, [ids.admin, ids.hr, ids.mgr, ids.emp, ids.emp2, ids.wsBUser]));
      await db.delete(roles).where(inArray(roles.id, [ids.roleAdmin, ids.roleHr, ids.roleMgr, ids.roleEmp, ids.roleWsB]));
    } finally {
      server?.close();
    }
  });

  test("My Day matches /dashboard/overdue count, enforces sub-task parent privacy & hides private events from Admin", async () => {
    const empMyDay = await apiGet("/dashboard/my-day", tokens.emp, ids.wsA);
    const empOverdue = await apiGet("/dashboard/overdue", tokens.emp, ids.wsA);
    assert.equal(empMyDay.status, 200);
    assert.equal(empOverdue.status, 200);
    assert.equal(empMyDay.body.data.counts.overdue, empOverdue.body.data.length);
    assert.equal(empMyDay.body.data.counts.overdue, 2); // empOverdue + empSubtask

    const subItem = empMyDay.body.data.overdue.find((t: any) => t.id === createdTaskIds.empSubtask);
    assert.ok(subItem, "Sub-task should be in emp My Day overdue");
    assert.equal(subItem.isSubtask, true);
    assert.equal(subItem.canViewParent, false);
    assert.equal(subItem.parentTaskId, null);
    assert.equal(subItem.parentTitle, null);

    // Emp sees their own private event today
    assert.equal(empMyDay.body.data.events.length, 1);
    assert.equal(empMyDay.body.data.events[0].id, createdEventIds.empPrivateToday);

    // Admin must NOT see emp's private event
    const adminMyDay = await apiGet("/dashboard/my-day", tokens.admin, ids.wsA);
    assert.equal(adminMyDay.status, 200);
    assert.equal(
      adminMyDay.body.data.events.some((e: any) => e.id === createdEventIds.empPrivateToday),
      false,
    );
    // Admin overdue count matches /dashboard/overdue
    const adminOverdue = await apiGet("/dashboard/overdue", tokens.admin, ids.wsA);
    assert.equal(adminMyDay.body.data.counts.overdue, adminOverdue.body.data.length);
  });

  test("Summary enforces scope permissions: workspace requires hr_dashboard ONLY, team requires team_management", async () => {
    // Employee: self works, team & workspace return 403
    // 4 DONE tasks:
    //   - empDoneToday (no history -> fallback updatedAt today)
    //   - empDoneReopened2dAgo (history: latest Done 2d ago)
    //   - empDone10dAgoByHistory (history: Done 10d ago; sub-task Done summary today IGNORED)
    //   - empDoneCreatedDirect (history: Create as Done 12d ago)
    const empSelf = await apiGet("/dashboard/summary?range=30d&scope=self", tokens.emp, ids.wsA);
    assert.equal(empSelf.status, 200);
    assert.equal(empSelf.body.data.kpis.hoursLogged, 2); // 120 mins
    assert.equal(empSelf.body.data.kpis.completedInRange, 4);
    assert.equal(empSelf.body.data.meta.completedFromHistoryCount, 3);
    assert.equal(empSelf.body.data.meta.completedFallbackCount, 1);
    assert.match(empSelf.body.data.meta.completedTrendBasis, /activity history/i);
    assert.match(empSelf.body.data.meta.completedTrendBasis, /fallback to last-updated for 1 task/i);
    assert.equal(empSelf.body.data.kpis.assignedSubtasksOpen, 1);

    // On 7d window: ONLY empDoneToday (fallback today) + empDoneReopened2dAgo (2d ago) = 2!
    // empDone10dAgoByHistory (even with updatedAt=today AND sub-task Done summary today!) and empDoneCreatedDirect (12d ago) MUST be excluded from 7d.
    const empSelf7d = await apiGet("/dashboard/summary?range=7d&scope=self", tokens.emp, ids.wsA);
    assert.equal(empSelf7d.status, 200);
    assert.equal(empSelf7d.body.data.kpis.completedInRange, 2);

    assert.equal((await apiGet("/dashboard/summary?range=7d&scope=team", tokens.emp, ids.wsA)).status, 403);
    assert.equal((await apiGet("/dashboard/summary?range=7d&scope=workspace", tokens.emp, ids.wsA)).status, 403);

    // Manager: team works, workspace returns 403
    const mgrTeam = await apiGet("/dashboard/summary?range=30d&scope=team", tokens.mgr, ids.wsA);
    assert.equal(mgrTeam.status, 200);
    assert.equal((await apiGet("/dashboard/summary?range=30d&scope=workspace", tokens.mgr, ids.wsA)).status, 403);

    // HR: workspace works (has hr_dashboard), team returns 403
    const hrWs = await apiGet("/dashboard/summary?range=90d&scope=workspace", tokens.hr, ids.wsA);
    assert.equal(hrWs.status, 200);
    assert.equal(hrWs.body.data.range, "90d");
    assert.equal((await apiGet("/dashboard/summary?range=30d&scope=team", tokens.hr, ids.wsA)).status, 403);

    // Admin: self, team, workspace all work
    assert.equal((await apiGet("/dashboard/summary?range=7d&scope=workspace", tokens.admin, ids.wsA)).status, 200);
  });

  test("Team Status & Team Workload (myTeamOnly) strictly scope to actor's team even for Admin", async () => {
    // Employee & HR lack team_management -> 403
    assert.equal((await apiGet("/dashboard/team-status", tokens.emp, ids.wsA)).status, 403);
    assert.equal((await apiGet("/dashboard/team-status", tokens.hr, ids.wsA)).status, 403);
    assert.equal((await apiGet("/dashboard/team-workload?myTeamOnly=true", tokens.emp, ids.wsA)).status, 403);

    // Manager sees ONLY team1 (no team2Task, no emp2)
    const mgrStatus = await apiGet("/dashboard/team-status", tokens.mgr, ids.wsA);
    assert.equal(mgrStatus.status, 200);
    assert.equal(mgrStatus.body.data.teamId, ids.team1);
    const riskIds = mgrStatus.body.data.tasksAtRisk.map((t: any) => t.id);
    assert.ok(riskIds.includes(createdTaskIds.empOverdue), "Overdue included");
    assert.ok(riskIds.includes(createdTaskIds.empDueToday), "Due today (≤24h) included");
    assert.ok(riskIds.includes(createdTaskIds.team1High2Days), "High priority due in 2d included");
    assert.equal(riskIds.includes(createdTaskIds.team1Medium2Days), false, "Medium priority due in 2d excluded");
    assert.equal(riskIds.includes(createdTaskIds.empDoneToday), false, "DONE task excluded");
    assert.equal(riskIds.includes(createdTaskIds.team2Task), false, "Team2 task MUST NOT leak");

    // On Leave includes hr (team1), Not Punched In includes admin (team1) NOT emp2 (team2)
    assert.ok(mgrStatus.body.data.onLeave.some((m: any) => m.id === ids.hr));
    assert.ok(mgrStatus.body.data.notPunchedIn.some((m: any) => m.id === ids.admin));
    assert.equal(mgrStatus.body.data.notPunchedIn.some((m: any) => m.id === ids.emp2), false);

    // Admin with team1 calling myTeamOnly=true sees ONLY team1!
    const admWorkload = await apiGet("/dashboard/team-workload?myTeamOnly=true", tokens.admin, ids.wsA);
    assert.equal(admWorkload.status, 200);
    assert.equal(admWorkload.body.data.length, 1);
    assert.equal(admWorkload.body.data[0].name, `Team Alpha ${tag}`);
  });

  test("Pending Approvals gates leaves and reimbursements independently", async () => {
    // Employee & Manager -> 403
    assert.equal((await apiGet("/dashboard/pending-approvals", tokens.emp, ids.wsA)).status, 403);
    assert.equal((await apiGet("/dashboard/pending-approvals", tokens.mgr, ids.wsA)).status, 403);

    // HR: sees leaves, reimbursements is null
    const hrApp = await apiGet("/dashboard/pending-approvals", tokens.hr, ids.wsA);
    assert.equal(hrApp.status, 200);
    assert.equal(hrApp.body.data.leaves.pendingCount, 1);
    assert.equal(hrApp.body.data.reimbursements, null);

    // Admin: sees both leaves and reimbursements (pending + approved-for-pay)
    const admApp = await apiGet("/dashboard/pending-approvals", tokens.admin, ids.wsA);
    assert.equal(admApp.status, 200);
    assert.equal(admApp.body.data.leaves.pendingCount, 1);
    assert.equal(admApp.body.data.reimbursements.pendingCount, 1);
    assert.equal(admApp.body.data.reimbursements.awaitingPaymentCount, 1);
    assert.equal(admApp.body.data.reimbursements.totalActionable, 2);
  });

  test("Upcoming Highlights & cross-workspace isolation", async () => {
    const empHl = await apiGet("/dashboard/upcoming-highlights", tokens.emp, ids.wsA);
    assert.equal(empHl.status, 200);
    // Sees WS A holiday only
    assert.equal(empHl.body.data.holidays.some((h: any) => h.id === createdHolidayIds.wsAHoliday), true);
    assert.equal(empHl.body.data.holidays.some((h: any) => h.id === createdHolidayIds.wsBHoliday), false);
    // Sees ONLY own announcement
    assert.equal(empHl.body.data.announcements.some((a: any) => a.id === createdNotifIds.empAnn), true);
    assert.equal(empHl.body.data.announcements.some((a: any) => a.id === createdNotifIds.otherUserAnn), false);
    assert.equal(empHl.body.data.announcements.some((a: any) => a.id === createdNotifIds.wsBAnn), false);

    // WS B cannot see WS A items
    const wsBMyDay = await apiGet("/dashboard/my-day", tokens.wsB, ids.wsB);
    assert.equal(wsBMyDay.status, 200);
    assert.equal(wsBMyDay.body.data.overdue.some((t: any) => t.id === createdTaskIds.empOverdue), false);
    assert.equal(wsBMyDay.body.data.events.some((e: any) => e.id === createdEventIds.empPrivateToday), false);
    const wsBApp = await apiGet("/dashboard/pending-approvals", tokens.wsB, ids.wsB);
    assert.equal(wsBApp.status, 200);
    assert.equal(wsBApp.body.data.leaves.pendingCount, 1);
    assert.equal(wsBApp.body.data.reimbursements.pendingCount, 1);
  });
});
