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
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { getWorkspaceDateString, getUTCFromLocal } from "../src/utils/timezone";

let server: http.Server;
let baseUrl = "";

function shiftIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

const tag = uuidv4().slice(0, 8);
const TZ = "Asia/Kolkata";
const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  team2: uuidv4(),
  teamB: uuidv4(),
  roleAdmin: uuidv4(),
  roleMgr: uuidv4(),
  roleEmp: uuidv4(),
  roleWsB: uuidv4(),
  admin: uuidv4(),
  mgr: uuidv4(),
  emp: uuidv4(),
  emp2: uuidv4(),
  inactive: uuidv4(),
  wsBUser: uuidv4(),
};

const tokens = {
  admin: "",
  mgr: "",
  emp: "",
  wsB: "",
};

const specialIds = {
  hiddenParent: uuidv4(),
  orphanSubtask: uuidv4(),
  visibleParent: uuidv4(),
  visibleChildMatch: uuidv4(),
  todayTask: uuidv4(),
  nextMonthTask: uuidv4(),
  noDueTask: uuidv4(),
  wsBTask: uuidv4(),
  team2Task: uuidv4(),
};

const allTaskIds: string[] = [];

async function apiGet(path: string, token: string, workspaceId: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "x-workspace-id": workspaceId,
    },
  });
  const body: any = await res.json();
  return { status: res.status, body };
}

describe("Phase 1 Task Pagination, Sub-task Grouping, Kanban Load More, Calendar Range & Dashboard Overdue Cap", () => {
  let todayIso = "";

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    todayIso = getWorkspaceDateString(TZ, new Date());
    const passHash = await argon2.hash("TestPass123!");

    await db.insert(workspaces).values([
      { id: ids.wsA, name: `PagWS-A-${tag}`, timezone: TZ },
      { id: ids.wsB, name: `PagWS-B-${tag}`, timezone: "UTC" },
    ]);

    await db.insert(teams).values([
      { id: ids.team1, workspaceId: ids.wsA, name: `Alpha-${tag}` },
      { id: ids.team2, workspaceId: ids.wsA, name: `Beta-${tag}` },
      { id: ids.teamB, workspaceId: ids.wsB, name: `OtherWS-${tag}` },
    ]);

    await db.insert(roles).values([
      { id: ids.roleAdmin, name: `PagAdm-${tag}`, description: "test" },
      { id: ids.roleMgr, name: `PagMgr-${tag}`, description: "test" },
      { id: ids.roleEmp, name: `PagEmp-${tag}`, description: "test" },
      { id: ids.roleWsB, name: `PagWsB-${tag}`, description: "test" },
    ]);

    const existingPerms = await db.select().from(permissions);
    const permIdByKey = new Map(existingPerms.map((p) => [p.name, p.id]));
    const need = (name: string) => {
      const id = permIdByKey.get(name);
      assert.ok(id, `Permission ${name} must exist in DB`);
      return id;
    };

    await db.insert(rolePermissions).values([
      { roleId: ids.roleAdmin, permissionId: need("user_management") },
      { roleId: ids.roleAdmin, permissionId: need("hr_dashboard") },
      { roleId: ids.roleAdmin, permissionId: need("my_tasks") },
      { roleId: ids.roleMgr, permissionId: need("team_management") },
      { roleId: ids.roleMgr, permissionId: need("my_tasks") },
      { roleId: ids.roleEmp, permissionId: need("my_tasks") },
      { roleId: ids.roleWsB, permissionId: need("user_management") },
    ]);

    await db.insert(users).values([
      { id: ids.admin, name: `Admin ${tag}`, email: `adm-${tag}@test.local`, password: passHash, isActive: "Active", emailVerified: true },
      { id: ids.mgr, name: `Mgr ${tag}`, email: `mgr-${tag}@test.local`, password: passHash, isActive: "Active", emailVerified: true },
      { id: ids.emp, name: `Emp ${tag}`, email: `emp-${tag}@test.local`, password: passHash, isActive: "Active", emailVerified: true },
      { id: ids.emp2, name: `Emp2 ${tag}`, email: `emp2-${tag}@test.local`, password: passHash, isActive: "Active", emailVerified: true },
      { id: ids.inactive, name: `Inactive ${tag}`, email: `inact-${tag}@test.local`, password: passHash, isActive: "Deactivated", emailVerified: true },
      { id: ids.wsBUser, name: `Other ${tag}`, email: `wsb-${tag}@test.local`, password: passHash, isActive: "Active", emailVerified: true },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.admin, roleId: ids.roleAdmin, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.mgr, roleId: ids.roleMgr, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.emp2, roleId: ids.roleEmp, teamId: ids.team2 },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.inactive, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBUser, roleId: ids.roleWsB, teamId: ids.teamB },
    ]);

    tokens.admin = generateTokens({ userId: ids.admin, email: `adm-${tag}@test.local`, workspaceId: ids.wsA, roleId: ids.roleAdmin }).accessToken;
    tokens.mgr = generateTokens({ userId: ids.mgr, email: `mgr-${tag}@test.local`, workspaceId: ids.wsA, roleId: ids.roleMgr }).accessToken;
    tokens.emp = generateTokens({ userId: ids.emp, email: `emp-${tag}@test.local`, workspaceId: ids.wsA, roleId: ids.roleEmp }).accessToken;
    tokens.wsB = generateTokens({ userId: ids.wsBUser, email: `wsb-${tag}@test.local`, workspaceId: ids.wsB, roleId: ids.roleWsB }).accessToken;

    const baseCreated = Date.now() - 100 * 60_000;
    const taskRows: any[] = [];
    const assigneeRows: any[] = [];

    // 32 overdue TODO tasks in Team 1 assigned to emp (tests page size 25, Kanban Load more & My Day cap=20)
    for (let i = 1; i <= 32; i++) {
      const id = uuidv4();
      allTaskIds.push(id);
      const dueIso = shiftIso(todayIso, -(i % 10) - 1);
      taskRows.push({
        id,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp,
        title: `Overdue Task ${String(i).padStart(2, "0")}`,
        description: `Bulk overdue description ${i}`,
        priority: i % 4 === 0 ? "URGENT" : i % 3 === 0 ? "HIGH" : "MEDIUM",
        status: "TODO",
        dueDate: getUTCFromLocal(dueIso, "00:00", TZ),
        createdAt: new Date(baseCreated + i * 1000),
      });
      assigneeRows.push({ id: uuidv4(), taskId: id, userId: ids.emp });
    }

    // Hidden parent (owned by emp2 in Team 2) + orphan sub-task assigned ONLY to emp
    taskRows.push({
      id: specialIds.hiddenParent,
      workspaceId: ids.wsA,
      teamId: ids.team2,
      createdById: ids.emp2,
      assigneeId: ids.emp2,
      title: `Secret Parent ${tag}`,
      priority: "HIGH",
      status: "IN_PROGRESS",
      dueDate: getUTCFromLocal(shiftIso(todayIso, 2), "00:00", TZ),
      createdAt: new Date(baseCreated + 40_000),
    });
    assigneeRows.push({ id: uuidv4(), taskId: specialIds.hiddenParent, userId: ids.emp2 });
    allTaskIds.push(specialIds.hiddenParent);

    taskRows.push({
      id: specialIds.orphanSubtask,
      workspaceId: ids.wsA,
      teamId: ids.team2,
      createdById: ids.emp2,
      assigneeId: ids.emp,
      parentTaskId: specialIds.hiddenParent,
      title: `Orphan Subtask ${tag}`,
      priority: "LOW",
      status: "TODO",
      dueDate: getUTCFromLocal(shiftIso(todayIso, -2), "00:00", TZ),
      createdAt: new Date(baseCreated + 41_000),
    });
    assigneeRows.push({ id: uuidv4(), taskId: specialIds.orphanSubtask, userId: ids.emp });
    allTaskIds.push(specialIds.orphanSubtask);

    // Visible parent assigned to emp + child sub-task with UNIQUE search keyword
    taskRows.push({
      id: specialIds.visibleParent,
      workspaceId: ids.wsA,
      teamId: ids.team1,
      createdById: ids.admin,
      assigneeId: ids.emp,
      title: `Visible Parent ${tag}`,
      priority: "MEDIUM",
      status: "IN_PROGRESS",
      dueDate: getUTCFromLocal(shiftIso(todayIso, 5), "00:00", TZ),
      createdAt: new Date(baseCreated + 42_000),
    });
    assigneeRows.push({ id: uuidv4(), taskId: specialIds.visibleParent, userId: ids.emp });
    allTaskIds.push(specialIds.visibleParent);

    taskRows.push({
      id: specialIds.visibleChildMatch,
      workspaceId: ids.wsA,
      teamId: ids.team1,
      createdById: ids.admin,
      assigneeId: ids.emp,
      parentTaskId: specialIds.visibleParent,
      title: `NeedleChild-${tag}`,
      priority: "HIGH",
      status: "TODO",
      dueDate: getUTCFromLocal(todayIso, "00:00", TZ),
      createdAt: new Date(baseCreated + 43_000),
    });
    assigneeRows.push({ id: uuidv4(), taskId: specialIds.visibleChildMatch, userId: ids.emp });
    allTaskIds.push(specialIds.visibleChildMatch);

    // Today task, next-month task, no-due-date task, team2 task, and wsB task
    taskRows.push(
      {
        id: specialIds.todayTask,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp,
        title: `Due Today ${tag}`,
        priority: "HIGH",
        status: "TODO",
        dueDate: getUTCFromLocal(todayIso, "00:00", TZ),
        createdAt: new Date(baseCreated + 44_000),
      },
      {
        id: specialIds.nextMonthTask,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp,
        title: `Far Future ${tag}`,
        priority: "LOW",
        status: "TODO",
        dueDate: getUTCFromLocal(shiftIso(todayIso, 45), "00:00", TZ),
        createdAt: new Date(baseCreated + 45_000),
      },
      {
        id: specialIds.noDueTask,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        createdById: ids.admin,
        assigneeId: ids.emp,
        title: `No Due Date ${tag}`,
        priority: "LOW",
        status: "TODO",
        dueDate: null,
        createdAt: new Date(baseCreated + 46_000),
      },
      {
        id: specialIds.team2Task,
        workspaceId: ids.wsA,
        teamId: ids.team2,
        createdById: ids.emp2,
        assigneeId: ids.emp2,
        title: `Team2 Only ${tag}`,
        priority: "URGENT",
        status: "TODO",
        dueDate: getUTCFromLocal(shiftIso(todayIso, -1), "00:00", TZ),
        createdAt: new Date(baseCreated + 47_000),
      },
      {
        id: specialIds.wsBTask,
        workspaceId: ids.wsB,
        teamId: ids.teamB,
        createdById: ids.wsBUser,
        assigneeId: ids.wsBUser,
        title: `OtherWS Task ${tag}`,
        priority: "HIGH",
        status: "TODO",
        dueDate: getUTCFromLocal(todayIso, "00:00", TZ),
        createdAt: new Date(baseCreated + 48_000),
      },
    );
    assigneeRows.push(
      { id: uuidv4(), taskId: specialIds.todayTask, userId: ids.emp },
      { id: uuidv4(), taskId: specialIds.nextMonthTask, userId: ids.emp },
      { id: uuidv4(), taskId: specialIds.noDueTask, userId: ids.emp },
      { id: uuidv4(), taskId: specialIds.team2Task, userId: ids.emp2 },
      { id: uuidv4(), taskId: specialIds.wsBTask, userId: ids.wsBUser },
    );
    allTaskIds.push(
      specialIds.todayTask,
      specialIds.nextMonthTask,
      specialIds.noDueTask,
      specialIds.team2Task,
      specialIds.wsBTask,
    );

    await db.insert(tasks).values(taskRows);
    await db.insert(taskAssignees).values(assigneeRows);
  });

  after(async () => {
    try {
      if (allTaskIds.length > 0) {
        await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, allTaskIds));
        await db.delete(tasks).where(inArray(tasks.id, allTaskIds));
      }
      await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [ids.roleAdmin, ids.roleMgr, ids.roleEmp, ids.roleWsB]));
      await db.delete(roles).where(inArray(roles.id, [ids.roleAdmin, ids.roleMgr, ids.roleEmp, ids.roleWsB]));
      await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
      await db.delete(users).where(inArray(users.id, [ids.admin, ids.mgr, ids.emp, ids.emp2, ids.inactive, ids.wsBUser]));
      await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("My Tasks pagination returns pageSize=25, exact totals, no duplicates, and sorts server-side", async () => {
    // Admin sees 32 bulk + hiddenParent + visibleParent + today + nextMonth + noDue + team2 = 38 root rows
    // (orphanSubtask & visibleChildMatch are grouped under their visible parents -> NO duplicate rows!)
    const p1 = await apiGet("/api/tasks?paginated=1&page=1&pageSize=25", tokens.admin, ids.wsA);
    assert.equal(p1.status, 200);
    assert.equal(p1.body.data.length, 25);
    assert.equal(p1.body.pagination.total, 38);
    assert.equal(p1.body.pagination.totalPages, 2);
    assert.equal(p1.body.pagination.hasNextPage, true);
    assert.equal(p1.body.pagination.hasPrevPage, false);
    assert.equal(p1.body.pagination.topLevelTotal, 38);
    assert.equal(p1.body.pagination.orphanSubtaskTotal, 0);

    const p2 = await apiGet("/api/tasks?paginated=1&page=2&pageSize=25", tokens.admin, ids.wsA);
    assert.equal(p2.status, 200);
    assert.equal(p2.body.data.length, 13);
    assert.equal(p2.body.pagination.hasNextPage, false);
    assert.equal(p2.body.pagination.hasPrevPage, true);

    const idsP1 = new Set<string>(p1.body.data.map((t: any) => t.id));
    for (const row of p2.body.data) {
      assert.equal(idsP1.has(row.id), false, "No duplicates across pages");
      assert.equal(row.isSubtask, false, "Grouped sub-tasks must never appear as root rows for Admin");
    }

    // Server-side title sort asc
    const sorted = await apiGet(
      `/api/tasks?paginated=1&page=1&pageSize=5&sortBy=title&sortDir=asc`,
      tokens.admin,
      ids.wsA,
    );
    assert.equal(sorted.status, 200);
    const titles = sorted.body.data.map((t: any) => t.title);
    const copy = [...titles].sort((a, b) => a.localeCompare(b));
    assert.deepEqual(titles, copy);
  });

  test("Child-only search match promotes visible parent; hidden parent stays private as orphan row", async () => {
    // Admin searches for child-only needle -> parent promoted, child NOT duplicated
    const needleRes = await apiGet(
      `/api/tasks?paginated=1&search=NeedleChild-${tag}`,
      tokens.admin,
      ids.wsA,
    );
    assert.equal(needleRes.status, 200);
    assert.equal(needleRes.body.pagination.total, 1);
    assert.equal(needleRes.body.data[0].id, specialIds.visibleParent);
    assert.equal(needleRes.body.data[0].matchedByChildOnly, true);
    assert.equal(needleRes.body.data[0].matchedSubtaskCount, 1);
    assert.equal(needleRes.body.pagination.matchedSubtaskTotal, 1);

    // Employee sees 32 bulk + visibleParent + today + nextMonth + noDue + orphanSubtask = 37 root rows
    const empRes = await apiGet("/api/tasks?paginated=1&page=1&pageSize=50", tokens.emp, ids.wsA);
    assert.equal(empRes.status, 200);
    assert.equal(empRes.body.pagination.total, 37);
    assert.equal(empRes.body.pagination.orphanSubtaskTotal, 1);
    assert.equal(empRes.body.data.some((t: any) => t.id === specialIds.team2Task), false);
    assert.equal(empRes.body.data.some((t: any) => t.id === specialIds.hiddenParent), false);

    const orphan = empRes.body.data.find((t: any) => t.id === specialIds.orphanSubtask);
    assert.ok(orphan, "Orphan sub-task must surface as its own row for emp");
    assert.equal(orphan.isSubtask, true);
    assert.equal(orphan.canViewParent, false);
    assert.equal(orphan.parentTaskId, null);
    assert.equal(orphan.parentDueDate, null);
    assert.equal(orphan.isAfterParentDueDate, false);
    assert.equal(orphan.parentTitle, `Secret Parent ${tag}`);
  });

  test("Due filters (overdue, today, none) match exact workspace timezone rules", async () => {
    const overdueAdmin = await apiGet("/api/tasks?paginated=1&due=overdue&pageSize=50", tokens.admin, ids.wsA);
    assert.equal(overdueAdmin.status, 200);
    // 32 bulk + team2Task + orphanSubtask (parent hiddenParent is IN_PROGRESS due +2d, so promoted! total = 34)
    assert.equal(overdueAdmin.body.data.some((t: any) => t.id === specialIds.nextMonthTask), false);
    assert.equal(overdueAdmin.body.data.some((t: any) => t.id === specialIds.todayTask), false);

    const todayEmp = await apiGet("/api/tasks?paginated=1&due=today&pageSize=50", tokens.emp, ids.wsA);
    assert.equal(todayEmp.status, 200);
    assert.ok(todayEmp.body.data.some((t: any) => t.id === specialIds.todayTask));
    assert.ok(todayEmp.body.data.some((t: any) => t.id === specialIds.visibleParent), "Parent promoted because child due today");

    const noneEmp = await apiGet("/api/tasks?paginated=1&due=none&pageSize=50", tokens.emp, ids.wsA);
    assert.equal(noneEmp.status, 200);
    assert.equal(noneEmp.body.pagination.total, 1);
    assert.equal(noneEmp.body.data[0].id, specialIds.noDueTask);
  });

  test("Kanban per-column pagination (25), Load more without duplicates, and server-side filters", async () => {
    const boardRes = await apiGet(
      `/api/kanban/board?paginated=1&perColumn=25&teamId=${ids.team1}`,
      tokens.admin,
      ids.wsA,
    );
    assert.equal(boardRes.status, 200);
    const teamName = `Alpha-${tag}`;
    const todoCol = boardRes.body.data[teamName]?.Todo || [];
    // Team 1 has 32 overdue TODO + todayTask + nextMonthTask + noDueTask = 35 TODO top-level tasks
    assert.equal(todoCol.length, 25);
    assert.equal(boardRes.body.meta.columnTotals[teamName].Todo, 35);
    assert.equal(boardRes.body.meta.hasMore[teamName].Todo, true);
    assert.equal(boardRes.body.meta.teamTotals[teamName], 36); // +1 IN_PROGRESS visibleParent

    // Load more slice
    const moreRes = await apiGet(
      `/api/kanban/board?team=${encodeURIComponent(teamName)}&teamId=${ids.team1}&status=Todo&offset=25&limit=25`,
      tokens.admin,
      ids.wsA,
    );
    assert.equal(moreRes.status, 200);
    assert.equal(moreRes.body.data.tasks.length, 10);
    assert.equal(moreRes.body.data.total, 35);
    assert.equal(moreRes.body.data.hasMore, false);

    const firstIds = new Set(todoCol.map((t: any) => t.id));
    for (const t of moreRes.body.data.tasks) {
      assert.equal(firstIds.has(t.id), false, "No duplicate Kanban cards across Load more");
    }

    // Server-side priority + search filter
    const filtered = await apiGet(
      `/api/kanban/board?paginated=1&perColumn=25&search=${encodeURIComponent(`Due Today ${tag}`)}&priority=High`,
      tokens.admin,
      ids.wsA,
    );
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.meta.totalTasks, 1);
    assert.equal(filtered.body.data[teamName].Todo[0].id, specialIds.todayTask);

    // Lazy team loading: loads ONLY first team's visible columns while keeping ALL teamTotals exact
    const visibleStatuses = encodeURIComponent("Todo,In progress,On Hold,Done,Cancelled");
    const lazyRes = await apiGet(
      `/api/kanban/board?paginated=1&perColumn=25&lazyTeams=1&statuses=${visibleStatuses}`,
      tokens.admin,
      ids.wsA,
    );
    assert.equal(lazyRes.status, 200);
    const betaName = `Beta-${tag}`;
    assert.deepEqual(lazyRes.body.meta.loadedTeams, [teamName]);
    assert.equal(lazyRes.body.meta.teamTotals[teamName], 36);
    assert.equal(lazyRes.body.meta.teamTotals[betaName], 2); // hiddenParent + team2Task
    assert.equal(lazyRes.body.meta.teamIds[betaName], ids.team2);
    assert.ok(lazyRes.body.data[teamName], "First team cards must be loaded");
    assert.equal(lazyRes.body.data[betaName], undefined, "Collapsed team cards must NOT load initially");
    assert.equal(lazyRes.body.data[teamName].Todo.length, 25);

    // Expanding collapsed team loads ONLY that team's cards
    const expandRes = await apiGet(
      `/api/kanban/board?paginated=1&perColumn=25&teamId=${lazyRes.body.meta.teamIds[betaName]}&statuses=${visibleStatuses}`,
      tokens.admin,
      ids.wsA,
    );
    assert.equal(expandRes.status, 200);
    assert.deepEqual(expandRes.body.meta.loadedTeams, [betaName]);
    assert.ok(expandRes.body.data[betaName]);
    assert.equal(expandRes.body.data[teamName], undefined);
    assert.equal(expandRes.body.meta.teamTotals[betaName], 2);
  });

  test("Calendar date-range loading filters tasks strictly in workspace timezone", async () => {
    const start = shiftIso(todayIso, -1);
    const end = shiftIso(todayIso, 1);
    const res = await apiGet(
      `/api/calendar/tasks?start=${start}&end=${end}`,
      tokens.emp,
      ids.wsA,
    );
    assert.equal(res.status, 200);
    const returnedIds = new Set<string>(res.body.data.map((t: any) => t.id));
    assert.ok(returnedIds.has(specialIds.todayTask));
    assert.ok(returnedIds.has(specialIds.visibleChildMatch));
    assert.equal(returnedIds.has(specialIds.nextMonthTask), false, "Out-of-range future task excluded");
    assert.equal(returnedIds.has(specialIds.wsBTask), false, "Other workspace excluded");
  });

  test("Dashboard my-day caps overdue list at 20 with exact total matching /dashboard/overdue and summary SQL parity", async () => {
    const [myDayRes, overdueRes, summarySelfRes, summaryWsRes] = await Promise.all([
      apiGet("/api/dashboard/my-day", tokens.emp, ids.wsA),
      apiGet("/api/dashboard/overdue", tokens.emp, ids.wsA),
      apiGet("/api/dashboard/summary?range=30d&scope=self", tokens.emp, ids.wsA),
      apiGet("/api/dashboard/summary?range=30d&scope=workspace", tokens.admin, ids.wsA),
    ]);

    assert.equal(myDayRes.status, 200);
    assert.equal(overdueRes.status, 200);
    assert.equal(summarySelfRes.status, 200);
    assert.equal(summaryWsRes.status, 200);

    // Emp has 32 bulk overdue + 1 orphan subtask = 33 overdue
    assert.equal(overdueRes.body.data.length, 33);
    assert.equal(myDayRes.body.data.counts.overdue, 33, "counts.overdue must stay exact");
    assert.equal(myDayRes.body.data.overdue.length, 20, "my-day overdue list capped at 20 by default");
    assert.equal(myDayRes.body.data.hasMoreOverdue, true);
    assert.equal(summarySelfRes.body.data.kpis.overdue, 33, "summary SQL aggregate must match /dashboard/overdue");
    assert.equal(summarySelfRes.body.data.kpis.visibleOverdueTotal, 33);

    // Admin has 33 + team2Task = 34 overdue
    assert.equal(summaryWsRes.body.data.kpis.overdue, 34);
    assert.equal(summaryWsRes.body.data.kpis.visibleOverdueTotal, 34);
  });

  test("Assignable members endpoint returns teamId and excludes inactive and other-workspace users", async () => {
    const res = await apiGet("/api/tasks/assignable-members", tokens.admin, ids.wsA);
    assert.equal(res.status, 200);
    const list = res.body.data as any[];
    const empRow = list.find((m) => m.id === ids.emp);
    assert.ok(empRow, "Active member must be returned");
    assert.equal(empRow.teamId, ids.team1);
    assert.equal(list.some((m) => m.id === ids.inactive), false, "Inactive excluded");
    assert.equal(list.some((m) => m.id === ids.wsBUser), false, "Other workspace excluded");
  });

  test("Cross-workspace isolation: wsB cannot read wsA tasks", async () => {
    const res = await apiGet("/api/tasks?paginated=1&page=1&pageSize=25", tokens.wsB, ids.wsB);
    assert.equal(res.status, 200);
    assert.equal(res.body.pagination.total, 1);
    assert.equal(res.body.data[0].id, specialIds.wsBTask);
  });
});
