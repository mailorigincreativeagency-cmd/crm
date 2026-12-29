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
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { DashboardService } from "../src/modules/dashboard/dashboard.service";

const dashboardService = new DashboardService();

let server: http.Server;
let baseUrl = "";

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  team2: uuidv4(),
  adminRole: uuidv4(),
  managerRole: uuidv4(),
  empRole: uuidv4(),
  admin: uuidv4(),
  manager1: uuidv4(),
  emp1: uuidv4(),
  emp2: uuidv4(),
  wsBOwner: uuidv4(),
};

const tokens = {
  admin: "",
  manager1: "",
  emp1: "",
  emp2: "",
};

const taskIds = {
  t1OldUrgent: uuidv4(),
  t1OldLow: uuidv4(),
  t1Done: uuidv4(),
  t1Cancelled: uuidv4(),
  t1DueTodayIst: uuidv4(),
  t1DueYesterdayIst: uuidv4(),
  t1Emp2Only: uuidv4(),
  t1HiddenParent: uuidv4(),
  t1SubtaskForEmp1: uuidv4(),
  t2ManagerOtherTeam: uuidv4(),
  t2SubtaskOtherTeam: uuidv4(),
  tWsBOverdue: uuidv4(),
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

describe("Dashboard Overdue Tasks: roles, sub-task privacy, timezone, ordering & events", () => {
  before(async () => {
    const pw = await argon2.hash("Password123!");
    const tag = ids.wsA.slice(0, 8);

    await db.insert(workspaces).values([
      { id: ids.wsA, name: `OD WS A ${tag}`, timezone: "Asia/Kolkata" },
      { id: ids.wsB, name: `OD WS B ${tag}`, timezone: "UTC" },
    ]);

    const [permUM] = await db
      .select()
      .from(permissions)
      .where(eq(permissions.name, "user_management"))
      .limit(1);
    const [permTM] = await db
      .select()
      .from(permissions)
      .where(eq(permissions.name, "team_management"))
      .limit(1);
    assert.ok(permUM && permTM, "Required permissions must exist");

    await db.insert(roles).values([
      { id: ids.adminRole, name: `ODAdm-${tag}`, description: "test" },
      { id: ids.managerRole, name: `ODMgr-${tag}`, description: "test" },
      { id: ids.empRole, name: `ODEmp-${tag}`, description: "test" },
    ]);
    await db.insert(rolePermissions).values([
      { roleId: ids.adminRole, permissionId: permUM.id },
      { roleId: ids.managerRole, permissionId: permTM.id },
    ]);

    await db.insert(teams).values([
      { id: ids.team1, name: `Team One ${tag}`, workspaceId: ids.wsA },
      { id: ids.team2, name: `Team Two ${tag}`, workspaceId: ids.wsA },
    ]);

    await db.insert(users).values([
      { id: ids.admin, name: "OD Admin", email: `od_adm_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.manager1, name: "OD Manager", email: `od_mgr_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.emp1, name: "OD Emp One", email: `od_emp1_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.emp2, name: "OD Emp Two", email: `od_emp2_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
      { id: ids.wsBOwner, name: "OD WS B", email: `od_wsb_${tag}@test.local`, password: pw, emailVerified: true, isActive: "Active" },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.admin, roleId: ids.adminRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.manager1, roleId: ids.managerRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp1, roleId: ids.empRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp2, roleId: ids.empRole, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBOwner, roleId: ids.adminRole },
    ]);

    tokens.admin = generateTokens({ userId: ids.admin, email: `od_adm_${tag}@test.local`, roleId: ids.adminRole, workspaceId: ids.wsA }).accessToken;
    tokens.manager1 = generateTokens({ userId: ids.manager1, email: `od_mgr_${tag}@test.local`, roleId: ids.managerRole, workspaceId: ids.wsA }).accessToken;
    tokens.emp1 = generateTokens({ userId: ids.emp1, email: `od_emp1_${tag}@test.local`, roleId: ids.empRole, workspaceId: ids.wsA }).accessToken;
    tokens.emp2 = generateTokens({ userId: ids.emp2, email: `od_emp2_${tag}@test.local`, roleId: ids.empRole, workspaceId: ids.wsA }).accessToken;

    // Seed tasks anchored to relative dates (so HTTP API tests always match real "today")
    // plus fixed IST boundary tasks tested with simulated `now = 2026-12-26T20:00:00Z` (= 2026-12-27 01:30 IST).
    const daysAgoUtc = (n: number) => {
      const d = new Date(Date.now() - n * 86_400_000);
      d.setUTCHours(12, 0, 0, 0);
      return d;
    };

    await db.insert(tasks).values([
      // Oldest (10 days ago) — URGENT, multi-assignee emp1 + emp2
      {
        id: taskIds.t1OldUrgent,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp1,
        title: "Oldest Urgent Task",
        priority: "URGENT",
        status: "TODO",
        dueDate: daysAgoUtc(10),
      },
      // Same oldest day (10 days ago) — LOW, must sort AFTER urgent
      {
        id: taskIds.t1OldLow,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp1,
        title: "Oldest Low Task",
        priority: "LOW",
        status: "IN_PROGRESS",
        dueDate: daysAgoUtc(10),
      },
      // DONE past due — MUST be excluded
      {
        id: taskIds.t1Done,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.emp1,
        assigneeId: ids.emp1,
        title: "Done Past Task",
        priority: "HIGH",
        status: "DONE",
        dueDate: daysAgoUtc(8),
      },
      // CANCELLED past due — MUST be excluded
      {
        id: taskIds.t1Cancelled,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.emp1,
        assigneeId: ids.emp1,
        title: "Cancelled Past Task",
        priority: "HIGH",
        status: "CANCELLED",
        dueDate: daysAgoUtc(8),
      },
      // Emp2-only overdue task in same Team 1 — Emp1 MUST NOT see it!
      {
        id: taskIds.t1Emp2Only,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.emp2,
        assigneeId: ids.emp2,
        title: "Emp2 Private Task",
        priority: "MEDIUM",
        status: "ON_HOLD",
        dueDate: daysAgoUtc(5),
      },
      // Parent owned by admin/emp2 (hidden from emp1) — NOT overdue (future)
      {
        id: taskIds.t1HiddenParent,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp2,
        title: "SECRET PARENT TITLE",
        priority: "MEDIUM",
        status: "TODO",
        dueDate: new Date(Date.now() + 5 * 86_400_000),
      },
      // Overdue sub-task assigned to emp1 via task_assignees ONLY (hidden parent!)
      {
        id: taskIds.t1SubtaskForEmp1,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: null,
        parentTaskId: taskIds.t1HiddenParent,
        title: "Emp1 Overdue Sub-task",
        priority: "HIGH",
        status: "TODO",
        dueDate: daysAgoUtc(3),
      },
      // Team 2 overdue task + sub-task — Manager 1 (Team 1) & Emp1 MUST NOT see these!
      {
        id: taskIds.t2ManagerOtherTeam,
        workspaceId: ids.wsA,
        teamId: ids.team2,
        createdById: ids.admin,
        assigneeId: ids.admin,
        title: "Other Team Overdue Task",
        priority: "HIGH",
        status: "TODO",
        dueDate: daysAgoUtc(6),
      },
      {
        id: taskIds.t2SubtaskOtherTeam,
        workspaceId: ids.wsA,
        teamId: ids.team2,
        createdById: ids.admin,
        assigneeId: ids.admin,
        parentTaskId: taskIds.t2ManagerOtherTeam,
        title: "Other Team Overdue Sub-task",
        priority: "MEDIUM",
        status: "IN_PROGRESS",
        dueDate: daysAgoUtc(4),
      },
      // Cross-workspace overdue task in WS B — nobody in WS A may see it
      {
        id: taskIds.tWsBOverdue,
        workspaceId: ids.wsB,
        createdById: ids.wsBOwner,
        assigneeId: ids.wsBOwner,
        title: "WS B Overdue Task",
        priority: "URGENT",
        status: "TODO",
        dueDate: daysAgoUtc(15),
      },
      // IST timezone boundary tasks (tested via dashboardService.getOverdueTasks with fixed now)
      // 2026-12-26T18:30:00Z = 2026-12-27 00:00 IST (NOT overdue at 2026-12-27 01:30 IST)
      {
        id: taskIds.t1DueTodayIst,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp1,
        title: "Due Today IST Boundary",
        priority: "MEDIUM",
        status: "TODO",
        dueDate: new Date("2026-12-26T18:30:00Z"),
      },
      // 2026-12-26T18:00:00Z = 2026-12-26 23:30 IST (1 day overdue at 2026-12-27 01:30 IST)
      {
        id: taskIds.t1DueYesterdayIst,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp1,
        title: "Due Yesterday IST Boundary",
        priority: "MEDIUM",
        status: "TODO",
        dueDate: new Date("2026-12-26T18:00:00Z"),
      },
    ]);

    await db.insert(taskAssignees).values([
      { taskId: taskIds.t1OldUrgent, userId: ids.emp1 },
      { taskId: taskIds.t1OldUrgent, userId: ids.emp2 },
      { taskId: taskIds.t1SubtaskForEmp1, userId: ids.emp1 },
    ]);

    // Insert a past-dated user_event — MUST NEVER appear in overdue tasks
    const evId = uuidv4();
    await db.insert(userEvents).values({
      id: evId,
      workspaceId: ids.wsA,
      createdById: ids.admin,
      title: "Past Private Event",
      eventDate: "2020-01-01",
      isAllDay: true,
    });
    await db.insert(userEventInvitees).values({
      id: uuidv4(),
      eventId: evId,
      userId: ids.emp1,
    });

    server = app.listen(0);
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    server?.close();
    await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
    await db.delete(roles).where(inArray(roles.id, [ids.adminRole, ids.managerRole, ids.empRole]));
    await db
      .delete(users)
      .where(inArray(users.id, [ids.admin, ids.manager1, ids.emp1, ids.emp2, ids.wsBOwner]));
    await (db as any).$client?.end?.();
  });

  test("Admin sees all WS A overdue tasks & sub-tasks oldest-first with multi-assignees, no events, no WS B", async () => {
    const res = await apiGet("/api/dashboard/overdue", tokens.admin, ids.wsA);
    assert.equal(res.status, 200);
    const list = res.body.data as any[];
    const idsSeen = list.map((t) => t.id);

    assert.ok(idsSeen.includes(taskIds.t1OldUrgent));
    assert.ok(idsSeen.includes(taskIds.t1OldLow));
    assert.ok(idsSeen.includes(taskIds.t1Emp2Only));
    assert.ok(idsSeen.includes(taskIds.t1SubtaskForEmp1));
    assert.ok(idsSeen.includes(taskIds.t2ManagerOtherTeam));
    assert.ok(idsSeen.includes(taskIds.t2SubtaskOtherTeam));

    // Excluded: Done, Cancelled, WS B, Events
    assert.ok(!idsSeen.includes(taskIds.t1Done));
    assert.ok(!idsSeen.includes(taskIds.t1Cancelled));
    assert.ok(!idsSeen.includes(taskIds.tWsBOverdue));
    assert.ok(!list.some((t) => t.title === "Past Private Event"));

    // Ordering: oldest first, tie-break by priority desc (URGENT before LOW)
    assert.equal(list[0].id, taskIds.t1OldUrgent);
    assert.equal(list[1].id, taskIds.t1OldLow);
    assert.ok(list[0].daysOverdue >= 9);
    // Multi-assignees returned from task_assignees
    assert.deepEqual(
      [...list[0].assignees].sort(),
      ["OD Emp One", "OD Emp Two"],
    );
    assert.equal(list[0].assigneeDetails.length, 2);

    // Admin CAN view parent details of overdue sub-task
    const sub = list.find((t) => t.id === taskIds.t1SubtaskForEmp1);
    assert.equal(sub.isSubtask, true);
    assert.equal(sub.canViewParent, true);
    assert.equal(sub.parentTaskId, taskIds.t1HiddenParent);
    assert.equal(sub.parentTitle, "SECRET PARENT TITLE");
  });

  test("Team Manager sees only their team's overdue tasks and sub-tasks", async () => {
    const res = await apiGet("/api/dashboard/overdue", tokens.manager1, ids.wsA);
    assert.equal(res.status, 200);
    const idsSeen = (res.body.data as any[]).map((t) => t.id);

    assert.ok(idsSeen.includes(taskIds.t1OldUrgent));
    assert.ok(idsSeen.includes(taskIds.t1OldLow));
    assert.ok(idsSeen.includes(taskIds.t1Emp2Only));
    assert.ok(idsSeen.includes(taskIds.t1SubtaskForEmp1));

    // Must NOT see Team 2 or WS B
    assert.ok(!idsSeen.includes(taskIds.t2ManagerOtherTeam));
    assert.ok(!idsSeen.includes(taskIds.t2SubtaskOtherTeam));
    assert.ok(!idsSeen.includes(taskIds.tWsBOverdue));
  });

  test("Employee sees only own overdue tasks & sub-task, with hidden parent details stripped", async () => {
    const res = await apiGet("/api/dashboard/overdue", tokens.emp1, ids.wsA);
    assert.equal(res.status, 200);
    const list = res.body.data as any[];
    const idsSeen = list.map((t) => t.id);

    assert.ok(idsSeen.includes(taskIds.t1OldUrgent));
    assert.ok(idsSeen.includes(taskIds.t1OldLow));
    assert.ok(idsSeen.includes(taskIds.t1SubtaskForEmp1));

    // Must NOT see Emp2's task in same team, Team 2, Done/Cancelled, or WS B
    assert.ok(!idsSeen.includes(taskIds.t1Emp2Only));
    assert.ok(!idsSeen.includes(taskIds.t2ManagerOtherTeam));
    assert.ok(!idsSeen.includes(taskIds.t2SubtaskOtherTeam));
    assert.ok(!idsSeen.includes(taskIds.t1Done));
    assert.ok(!idsSeen.includes(taskIds.t1Cancelled));
    assert.ok(!idsSeen.includes(taskIds.tWsBOverdue));

    // Sub-task MUST be labelled as sub-task with hidden parent strictly stripped
    const sub = list.find((t) => t.id === taskIds.t1SubtaskForEmp1);
    assert.equal(sub.isSubtask, true);
    assert.equal(sub.canViewParent, false);
    assert.equal(sub.parentTaskId, null);
    assert.equal(sub.parentTitle, null);
    assert.ok(!JSON.stringify(list).includes("SECRET PARENT TITLE"));

    // Emp2 sees Emp2-only + multi-assigned urgent task, NOT Emp1's low task or sub-task
    const res2 = await apiGet("/api/dashboard/overdue", tokens.emp2, ids.wsA);
    assert.equal(res2.status, 200);
    const ids2 = (res2.body.data as any[]).map((t) => t.id);
    assert.ok(ids2.includes(taskIds.t1Emp2Only));
    assert.ok(ids2.includes(taskIds.t1OldUrgent));
    assert.ok(!ids2.includes(taskIds.t1OldLow));
    assert.ok(!ids2.includes(taskIds.t1SubtaskForEmp1));
  });

  test("Workspace timezone boundary (Asia/Kolkata): 2026-12-27 00:00 IST is NOT overdue at 01:30 IST; 2026-12-26 23:30 IST is 1 day overdue", async () => {
    // 2026-12-26T20:00:00Z == 2026-12-27 01:30 IST
    const simNow = new Date("2026-12-26T20:00:00Z");
    const list = await dashboardService.getOverdueTasks(
      ids.wsA,
      ids.emp1,
      [],
      ids.team1,
      simNow,
    );

    const yesterday = list.find((t) => t.id === taskIds.t1DueYesterdayIst);
    const today = list.find((t) => t.id === taskIds.t1DueTodayIst);

    assert.ok(yesterday, "2026-12-26 23:30 IST must be overdue on 2026-12-27 IST");
    assert.equal(yesterday.dueDateIso, "2026-12-26");
    assert.equal(yesterday.dueDate, "26/12/2026");
    assert.equal(yesterday.daysOverdue, 1);
    assert.equal(today, undefined, "2026-12-27 00:00 IST is due TODAY in IST, not overdue");
  });
});
