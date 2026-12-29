import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import mysql from "mysql2/promise";
import { and, eq, inArray, sql } from "drizzle-orm";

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
  taskComments,
  activityLogs,
  notifications,
  notificationPreferences,
  emailOutbox,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { getWorkspaceDateString } from "../src/utils/timezone";
import { notificationService } from "../src/modules/notifications/notification.service";
import { AnalyticsService } from "../src/modules/analytics/analytics.service";
import { DashboardService } from "../src/modules/dashboard/dashboard.service";
import {
  isSubtaskDueDateAfterParent,
  toWorkspaceDateOnly,
  buildAfterParentDueDateWarning,
} from "../src/modules/tasks/task.access";

const analyticsService = new AnalyticsService();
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
  adminA: uuidv4(),
  manager1: uuidv4(), // team_management on team1, NOT creator/assignee of parent
  parentCreator: uuidv4(),
  parentAssignee: uuidv4(),
  subOnlyEmp: uuidv4(), // in team2, NO access to parent in team1
  inactiveEmp: uuidv4(),
  adminB: uuidv4(),
};

const tokens = {
  adminA: "",
  manager1: "",
  parentCreator: "",
  parentAssignee: "",
  subOnlyEmp: "",
  adminB: "",
};

const createdPermIds: string[] = [];

async function ensurePerm(name: string, moduleName = "tasks"): Promise<string> {
  const [existing] = await db
    .select({ id: permissions.id })
    .from(permissions)
    .where(eq(permissions.name, name))
    .limit(1);
  if (existing) return existing.id;
  const id = uuidv4();
  await db.insert(permissions).values({
    id,
    name,
    description: name,
    module: moduleName,
  });
  createdPermIds.push(id);
  return id;
}

function headers(token: string, workspaceId: string) {
  return {
    Authorization: `Bearer ${token}`,
    "x-workspace-id": workspaceId,
    "Content-Type": "application/json",
  };
}

async function apiJson(
  method: string,
  route: string,
  token: string,
  workspaceId: string,
  body?: unknown,
) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: headers(token, workspaceId),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // ignore
  }
  return { status: res.status, body: json };
}

before(async () => {
  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Subtask WS A", timezone: "UTC" },
    { id: ids.wsB, name: "Subtask WS B", timezone: "UTC" },
  ]);

  await db.insert(teams).values([
    { id: ids.team1, workspaceId: ids.wsA, name: "Core Team" },
    { id: ids.team2, workspaceId: ids.wsA, name: "Other Team" },
  ]);

  const userMgmtPerm = await ensurePerm("user_management", "users");
  const teamMgmtPerm = await ensurePerm("team_management", "teams");

  await db.insert(roles).values([
    { id: ids.adminRole, name: `StAdm-${ids.adminRole.slice(0, 6)}`, isSystem: false },
    { id: ids.managerRole, name: `StMgr-${ids.managerRole.slice(0, 6)}`, isSystem: false },
    { id: ids.empRole, name: `StEmp-${ids.empRole.slice(0, 6)}`, isSystem: false },
  ]);

  await db.insert(rolePermissions).values([
    { roleId: ids.adminRole, permissionId: userMgmtPerm },
    { roleId: ids.managerRole, permissionId: teamMgmtPerm },
  ]);

  const pwdHash = await argon2.hash("TestPass123!");
  const userRows = [
    { id: ids.adminA, name: "Admin A", ws: ids.wsA, role: ids.adminRole, team: ids.team1, active: "Active" as const, tok: "adminA" as const },
    { id: ids.manager1, name: "Manager T1", ws: ids.wsA, role: ids.managerRole, team: ids.team1, active: "Active" as const, tok: "manager1" as const },
    { id: ids.parentCreator, name: "Parent Creator", ws: ids.wsA, role: ids.empRole, team: ids.team1, active: "Active" as const, tok: "parentCreator" as const },
    { id: ids.parentAssignee, name: "Parent Assignee", ws: ids.wsA, role: ids.empRole, team: ids.team1, active: "Active" as const, tok: "parentAssignee" as const },
    { id: ids.subOnlyEmp, name: "Sub Only Emp", ws: ids.wsA, role: ids.empRole, team: ids.team2, active: "Active" as const, tok: "subOnlyEmp" as const },
    { id: ids.inactiveEmp, name: "Inactive Emp", ws: ids.wsA, role: ids.empRole, team: ids.team1, active: "Deactivated" as const, tok: null },
    { id: ids.adminB, name: "Admin B", ws: ids.wsB, role: ids.adminRole, team: null, active: "Active" as const, tok: "adminB" as const },
  ];

  await db.insert(users).values(
    userRows.map((u) => ({
      id: u.id,
      email: `st-${u.id.slice(0, 8)}@test.local`,
      name: u.name,
      password: pwdHash,
      emailVerified: true,
      isActive: u.active,
    })),
  );

  await db.insert(workspaceMembers).values(
    userRows.map((u) => ({
      id: uuidv4(),
      userId: u.id,
      workspaceId: u.ws,
      roleId: u.role,
      teamId: u.team,
    })),
  );

  for (const u of userRows) {
    if (!u.tok) continue;
    tokens[u.tok] = generateTokens({
      userId: u.id,
      email: `st-${u.id.slice(0, 8)}@test.local`,
      workspaceId: u.ws,
      roleId: u.role,
    }).accessToken;
  }

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));

  await db
    .delete(emailOutbox)
    .where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(notifications)
    .where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(notificationPreferences)
    .where(inArray(notificationPreferences.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(activityLogs)
    .where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));

  const wsTasks = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
  const taskIds = wsTasks.map((t) => t.id);
  if (taskIds.length > 0) {
    await db.delete(taskComments).where(inArray(taskComments.taskId, taskIds));
    await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, taskIds));
    // Delete children first to avoid self-FK ordering quirks
    await db
      .delete(tasks)
      .where(and(inArray(tasks.id, taskIds), sql`${tasks.parentTaskId} IS NOT NULL`));
    await db.delete(tasks).where(inArray(tasks.id, taskIds));
  }

  await db
    .delete(workspaceMembers)
    .where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(users)
    .where(
      inArray(users.id, [
        ids.adminA,
        ids.manager1,
        ids.parentCreator,
        ids.parentAssignee,
        ids.subOnlyEmp,
        ids.inactiveEmp,
        ids.adminB,
      ]),
    );
  await db
    .delete(rolePermissions)
    .where(inArray(rolePermissions.roleId, [ids.adminRole, ids.managerRole, ids.empRole]));
  await db
    .delete(roles)
    .where(inArray(roles.id, [ids.adminRole, ids.managerRole, ids.empRole]));
  if (createdPermIds.length > 0) {
    await db.delete(permissions).where(inArray(permissions.id, createdPermIds));
  }
  await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));

  // Close Drizzle mysql2 pool so node --test exits cleanly
  const client = (db as any).$client;
  if (client && typeof client.end === "function") {
    await client.end();
  }
});

describe("Migration 0016 & Rollback on latin1_swedish_ci tables", () => {
  test("0016 applies cleanly, enforces latin1 collation & cascade delete, and rolls back cleanly", async () => {
    const conn = await mysql.createConnection(process.env.DATABASE_URL!);
    const suffix = uuidv4().replace(/-/g, "").slice(0, 8);
    const tbl = `tmp_st_tasks_${suffix}`;
    const upSqlRaw = fs.readFileSync(
      path.join(__dirname, "../drizzle/0016_task_subtasks.sql"),
      "utf8",
    );
    const downSqlRaw = fs.readFileSync(
      path.join(__dirname, "../drizzle/rollback_0016_task_subtasks.sql"),
      "utf8",
    );

    const adaptSql = (raw: string) =>
      raw
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .replace(/`tasks`/g, `\`${tbl}\``)
        .replace(/`tasks_parent_idx`/g, `\`${tbl}_parent_idx\``)
        .replace(/`tasks_ws_parent_idx`/g, `\`${tbl}_ws_parent_idx\``)
        .replace(/`fk_tasks_parent`/g, `\`fk_${tbl}_parent\``)
        .trim();

    try {
      await conn.query(`
        CREATE TABLE \`${tbl}\` (
          \`id\` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          \`workspace_id\` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          \`title\` varchar(255) NOT NULL,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);

      // Apply exact 0016 migration DDL (table/constraint names scoped to temp table)
      await conn.query(adaptSql(upSqlRaw));

      // Verify parent_task_id collation is latin1_swedish_ci
      const [colRows]: any = await conn.query(
        `SELECT CHARACTER_SET_NAME, COLLATION_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'parent_task_id'`,
        [tbl],
      );
      assert.equal(colRows.length, 1);
      assert.equal(colRows[0].CHARACTER_SET_NAME, "latin1");
      assert.equal(colRows[0].COLLATION_NAME, "latin1_swedish_ci");

      // Verify ON DELETE CASCADE removes child when parent is deleted
      const pId = uuidv4();
      const cId = uuidv4();
      await conn.query(
        `INSERT INTO \`${tbl}\` (id, workspace_id, title, parent_task_id) VALUES (?, 'ws1', 'Parent', NULL), (?, 'ws1', 'Child', ?)`,
        [pId, cId, pId],
      );
      await conn.query(`DELETE FROM \`${tbl}\` WHERE id = ?`, [pId]);
      const [rem]: any = await conn.query(`SELECT id FROM \`${tbl}\` WHERE id = ?`, [cId]);
      assert.equal(rem.length, 0, "Child row should cascade delete with parent");

      // Apply exact rollback SQL
      await conn.query(adaptSql(downSqlRaw));

      const [afterRollback]: any = await conn.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'parent_task_id'`,
        [tbl],
      );
      assert.equal(afterRollback.length, 0, "parent_task_id should be dropped on rollback");
    } finally {
      await conn.query(`DROP TABLE IF EXISTS \`${tbl}\``);
      await conn.end();
    }
  });
});

describe("Sub-tasks end-to-end rules, permissions, analytics, calendar & notifications", () => {
  let parentId = "";
  let sub1Id = "";
  let sub2Id = "";
  let sub3CancelledId = "";
  const dueSoonIso = new Date(Date.now() + 1 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  test("Create parent task and verify permissions for adding sub-tasks", async () => {
    // Create parent task as parentCreator, then Admin assigns parentAssignee so both creator & assignee rules are tested
    const createParent = await apiJson("POST", "/api/tasks", tokens.parentCreator, ids.wsA, {
      title: "Launch Q1 Campaign",
      description: "Top-level campaign task",
      priority: "HIGH",
      status: "In progress",
      teamId: ids.team1,
      dueDate: dueSoonIso,
    });
    assert.equal(createParent.status, 201);
    parentId = createParent.body.taskId;
    assert.ok(parentId);
    const assignParent = await apiJson("PUT", `/api/tasks/${parentId}`, tokens.adminA, ids.wsA, {
      assigneeIds: [ids.parentAssignee],
    });
    assert.equal(assignParent.status, 200);

    // Unrelated Team Manager on team1 CANNOT add sub-task (no Team Manager rule!)
    const mgrAdd = await apiJson(
      "POST",
      `/api/tasks/${parentId}/subtasks`,
      tokens.manager1,
      ids.wsA,
      { title: "Manager illegal subtask", assigneeIds: [ids.subOnlyEmp] },
    );
    assert.equal(mgrAdd.status, 403);

    // Sub-task-only employee CANNOT add sub-task
    const empAdd = await apiJson(
      "POST",
      `/api/tasks/${parentId}/subtasks`,
      tokens.subOnlyEmp,
      ids.wsA,
      { title: "Emp illegal subtask" },
    );
    assert.equal(empAdd.status, 403);

    // Cross-workspace Admin CANNOT add sub-task
    const crossWsAdd = await apiJson(
      "POST",
      `/api/tasks/${parentId}/subtasks`,
      tokens.adminB,
      ids.wsB,
      { title: "Cross-WS subtask" },
    );
    assert.equal(crossWsAdd.status, 404);

    // Inactive member CANNOT be assigned a sub-task
    const inactiveAdd = await apiJson(
      "POST",
      `/api/tasks/${parentId}/subtasks`,
      tokens.parentCreator,
      ids.wsA,
      { title: "Inactive assignee subtask", assigneeIds: [ids.inactiveEmp] },
    );
    assert.equal(inactiveAdd.status, 400);

    // Parent creator CAN add sub-task assigned to any active workspace member (team2!)
    const add1 = await apiJson(
      "POST",
      `/api/tasks/${parentId}/subtasks`,
      tokens.parentCreator,
      ids.wsA,
      {
        title: "Design banner assets",
        priority: "MEDIUM",
        dueDate: dueSoonIso,
        assigneeIds: [ids.subOnlyEmp],
      },
    );
    assert.equal(add1.status, 201);
    sub1Id = add1.body.data.id;

    // Parent assignee CAN add sub-task
    const add2 = await apiJson(
      "POST",
      `/api/tasks/${parentId}/subtasks`,
      tokens.parentAssignee,
      ids.wsA,
      {
        title: "Write launch email copy",
        priority: "HIGH",
        dueDate: dueSoonIso,
        assigneeIds: [ids.parentAssignee],
      },
    );
    assert.equal(add2.status, 201);
    sub2Id = add2.body.data.id;

    // Admin CAN add cancelled sub-task
    const add3 = await apiJson(
      "POST",
      `/api/tasks/${parentId}/subtasks`,
      tokens.adminA,
      ids.wsA,
      {
        title: "Optional print flyer",
        status: "Cancelled",
        priority: "LOW",
        assigneeIds: [ids.parentCreator],
      },
    );
    assert.equal(add3.status, 201);
    sub3CancelledId = add3.body.data.id;
  });

  test("One-level-only enforcement (cannot nest or reparent)", async () => {
    const nested = await apiJson(
      "POST",
      `/api/tasks/${sub1Id}/subtasks`,
      tokens.adminA,
      ids.wsA,
      { title: "Grandchild forbidden" },
    );
    assert.equal(nested.status, 400);
    assert.equal(nested.body.error.code, "ONE_LEVEL_ONLY");

    const reparent = await apiJson(
      "PUT",
      `/api/tasks/${sub2Id}`,
      tokens.adminA,
      ids.wsA,
      { parentTaskId: sub1Id },
    );
    assert.equal(reparent.status, 400);
    assert.equal(reparent.body.error.code, "INVALID_REPARENT");
  });

  test("Rule #1: Sub-task-only assignee sees ONLY their sub-task with plain-text parentTitle", async () => {
    // Cannot fetch parent directly
    const parentFetch = await apiJson(
      "GET",
      `/api/tasks/${parentId}`,
      tokens.subOnlyEmp,
      ids.wsA,
    );
    assert.equal(parentFetch.status, 403);

    // List contains ONLY sub1 (never parent or sibling sub2/sub3)
    const listRes = await apiJson("GET", "/api/tasks", tokens.subOnlyEmp, ids.wsA);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);
    const row = listRes.body.data[0];
    assert.equal(row.id, sub1Id);
    assert.equal(row.isSubtask, true);
    assert.equal(row.parentTitle, "Launch Q1 Campaign");
    assert.equal(row.parentTaskId, null);
    assert.equal(row.canViewParent, false);
    assert.equal(row.subtaskProgress, null);

    // Detail view leaks NO parent link, progress, or siblings
    const detailRes = await apiJson(
      "GET",
      `/api/tasks/${sub1Id}`,
      tokens.subOnlyEmp,
      ids.wsA,
    );
    assert.equal(detailRes.status, 200);
    const d = detailRes.body.data;
    assert.equal(d.isSubtask, true);
    assert.equal(d.parentTitle, "Launch Q1 Campaign");
    assert.equal(d.parentTaskId, null);
    assert.equal(d.canViewParent, false);
    assert.equal(d.subtaskProgress, null);
    assert.deepEqual(d.subtasks, []);
    assert.equal(d.canAddSubtask, false);
  });

  test("Rule #2: Team Manager CANNOT edit, move on Kanban, or reschedule sub-task", async () => {
    const putMgr = await apiJson(
      "PUT",
      `/api/tasks/${sub1Id}`,
      tokens.manager1,
      ids.wsA,
      { title: "Manager hijack" },
    );
    assert.equal(putMgr.status, 403);

    const kanbanMgr = await apiJson(
      "PATCH",
      "/api/kanban/move",
      tokens.manager1,
      ids.wsA,
      { taskId: sub1Id, newStatus: "Done" },
    );
    assert.equal(kanbanMgr.status, 403);

    const calMgr = await apiJson(
      "PATCH",
      "/api/calendar/tasks/move",
      tokens.manager1,
      ids.wsA,
      { taskId: sub1Id, newDueDate: dueSoonIso },
    );
    assert.equal(calMgr.status, 403);
  });

  test("Rule #4: Kanban top-level only with progress; Calendar includes visible sub-tasks", async () => {
    const boardRes = await apiJson("GET", "/api/kanban/board", tokens.adminA, ids.wsA);
    assert.equal(boardRes.status, 200);
    const allKanbanTasks = Object.values(boardRes.body.data as Record<string, Record<string, any[]>>)
      .flatMap((cols) => Object.values(cols).flat());
    assert.equal(allKanbanTasks.length, 1);
    assert.equal(allKanbanTasks[0].id, parentId);
    assert.deepEqual(allKanbanTasks[0].subtaskProgress, {
      total: 3,
      done: 0,
      cancelled: 1,
      activeTotal: 2,
      open: 2,
    });

    // Calendar for Admin shows parent + 2 sub-tasks with due dates (sub3 has no due date)
    const calAdmin = await apiJson("GET", "/api/calendar/events", tokens.adminA, ids.wsA);
    assert.equal(calAdmin.status, 200);
    const adminCalIds = calAdmin.body.data.tasks.map((t: any) => t.id).sort();
    assert.deepEqual(adminCalIds, [parentId, sub1Id, sub2Id].sort());

    // Calendar for subOnlyEmp shows ONLY sub1 with parentTitle & parentTaskId=null
    const calSub = await apiJson("GET", "/api/calendar/events", tokens.subOnlyEmp, ids.wsA);
    assert.equal(calSub.status, 200);
    assert.equal(calSub.body.data.tasks.length, 1);
    assert.equal(calSub.body.data.tasks[0].id, sub1Id);
    assert.equal(calSub.body.data.tasks[0].isSubtask, true);
    assert.equal(calSub.body.data.tasks[0].parentTaskId, null);
    assert.equal(calSub.body.data.tasks[0].parentTitle, "Launch Q1 Campaign");
    assert.equal(calSub.body.data.tasks[0].canViewParent, false);
  });

  test("Rule #5: Progress excludes CANCELLED; warn-on-complete never blocks & ignores CANCELLED", async () => {
    // Move parent to Done via PUT while sub1 & sub2 are open -> succeeds with warning
    const warnPut = await apiJson("PUT", `/api/tasks/${parentId}`, tokens.parentCreator, ids.wsA, {
      status: "Done",
    });
    assert.equal(warnPut.status, 200);
    assert.equal(warnPut.body.openSubtasks, 2);
    assert.match(warnPut.body.warning, /2 open sub-tasks/);

    // Move back to In progress, then Done via Kanban -> warns with openSubtasks=2
    await apiJson("PUT", `/api/tasks/${parentId}`, tokens.parentCreator, ids.wsA, {
      status: "In progress",
    });
    const warnKanban = await apiJson("PATCH", "/api/kanban/move", tokens.adminA, ids.wsA, {
      taskId: parentId,
      newStatus: "Done",
    });
    assert.equal(warnKanban.status, 200);
    assert.equal(warnKanban.body.data.openSubtasks, 2);
    assert.match(warnKanban.body.data.warning, /2 open sub-tasks/);

    // Complete sub1 & sub2 (sub3 remains CANCELLED) -> parent should now be 2/2 done, 0 open
    await apiJson("PUT", `/api/tasks/${sub1Id}`, tokens.subOnlyEmp, ids.wsA, { status: "Done" });
    await apiJson("PUT", `/api/tasks/${sub2Id}`, tokens.parentAssignee, ids.wsA, { status: "Done" });

    const parentDetail = await apiJson("GET", `/api/tasks/${parentId}`, tokens.parentCreator, ids.wsA);
    assert.deepEqual(parentDetail.body.data.subtaskProgress, {
      total: 3,
      done: 2,
      cancelled: 1,
      activeTotal: 2,
      open: 0,
    });

    // Completing parent now MUST NOT warn (CANCELLED doesn't trigger warning!)
    await apiJson("PUT", `/api/tasks/${parentId}`, tokens.parentCreator, ids.wsA, {
      status: "In progress",
    });
    const cleanDone = await apiJson("PUT", `/api/tasks/${parentId}`, tokens.parentCreator, ids.wsA, {
      status: "Done",
    });
    assert.equal(cleanDone.status, 200);
    assert.equal(cleanDone.body.warning, undefined);
    assert.equal(cleanDone.body.openSubtasks, undefined);

    // Reopen sub1 so task reminders test picks it up as due soon
    await apiJson("PUT", `/api/tasks/${sub1Id}`, tokens.parentCreator, ids.wsA, {
      status: "In progress",
    });
  });

  test("Rule #3: Headline analytics/dashboard top-level only; per-member workload includes sub-tasks", async () => {
    const today = getWorkspaceDateString("UTC", new Date());
    const actor = {
      id: ids.adminA,
      workspaceId: ids.wsA,
      permissions: ["user_management"],
      teamId: ids.team1,
    };

    const kpi = await analyticsService.getKPIData(ids.wsA, today, today, undefined, undefined, undefined, undefined, actor);
    assert.equal(kpi.totalTasks, 1, "KPI headline must count top-level tasks only");

    const teamChart = await analyticsService.getTeamWorkload(ids.wsA, today, today, actor);
    const coreTeamChart = teamChart.find((t) => t.name === "Core Team");
    assert.equal(coreTeamChart?.totalTasks, 1, "Team distribution chart must count top-level tasks only");

    const overviewStats = await dashboardService.getOverviewStats(ids.wsA, ids.adminA, ["user_management"], ids.team1);
    assert.equal(overviewStats.totalTasks, 1, "Dashboard overview count must be top-level only");

    const memberPerf = await analyticsService.getTeamPerformance(ids.wsA, today, today, undefined, undefined, actor);
    const subMember = memberPerf.find((m) => m.id === ids.subOnlyEmp);
    assert.equal(subMember?.tasksAssigned, 1);
    assert.equal(subMember?.subtasksAssigned, 1);
    assert.equal(subMember?.includesSubtasks, true);

    const dashWorkload = await dashboardService.getTeamWorkload(ids.wsA, ids.adminA, ["user_management"], ids.team1);
    const coreMembers = dashWorkload.find((t) => t.name === "Core Team")?.members || [];
    const subWl = coreMembers.find((m) => m.name === "Sub Only Emp");
    assert.equal(subWl?.total, 1);
    assert.equal(subWl?.subtasks, 1);
    assert.equal(subWl?.includesSubtasks, true);
  });

  test("Rule #6: Activity history, task reminders, and daily digest include sub-tasks", async () => {
    // Wait briefly for fire-and-forget notification dispatches
    await new Promise((r) => setTimeout(r, 250));

    // Parent activity history should include sub-task creation/status summary
    const parentHist = await db
      .select()
      .from(activityLogs)
      .where(and(eq(activityLogs.workspaceId, ids.wsA), eq(activityLogs.entityId, parentId)));
    assert.ok(
      parentHist.some((h) => (h.actionTitle || "").includes("Design banner assets")),
      "Parent history should record sub-task creation",
    );

    // task.assigned notification created for sub1 assignee
    const assignNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.recipientId, ids.subOnlyEmp),
          eq(notifications.entityId, sub1Id),
        ),
      );
    assert.ok(assignNotifs.some((n) => n.type === "task.assigned"));

    // Configure subOnlyEmp to receive due_soon via daily digest
    await db
      .insert(notificationPreferences)
      .values({
        id: uuidv4(),
        workspaceId: ids.wsA,
        userId: ids.subOnlyEmp,
        type: "task.due_soon",
        inAppEnabled: true,
        emailMode: "digest",
      })
      .onDuplicateKeyUpdate({ set: { inAppEnabled: true, emailMode: "digest" } });

    // Run task reminders for wsA
    const remRes = await notificationService.runTaskReminders({
      workspaceId: ids.wsA,
      ignoreHour: true,
      skipLock: true,
    });
    assert.ok(remRes.created >= 1, "Reminder worker should create due_soon notification for open sub-task");

    // Verify reminder notification for sub1 exists
    const remNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.recipientId, ids.subOnlyEmp),
          eq(notifications.entityId, sub1Id),
          eq(notifications.type, "task.due_soon"),
        ),
      );
    assert.equal(remNotifs.length, 1);
    assert.equal(remNotifs[0].linkUrl, `/dashboard/tasks?taskId=${sub1Id}`);

    // Run daily digest and confirm sub-task notification is bundled in outbox email
    const digestRes = await notificationService.runDailyDigest({
      workspaceId: ids.wsA,
      ignoreHour: true,
      skipLock: true,
    });
    assert.ok(digestRes.digestsQueued >= 1);
    const outboxRows = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    const subDigest = outboxRows.find((r) => (r.htmlBody || "").includes(sub1Id));
    assert.ok(subDigest, "Daily digest email must include sub-task deep link");
  });

  test("Delete preview returns exact counts and cascade delete cleans up children & comments", async () => {
    // Add 1 comment on parent and 2 comments on sub1
    await apiJson("POST", `/api/tasks/${parentId}/comments`, tokens.parentCreator, ids.wsA, {
      content: "Parent comment 1",
    });
    await apiJson("POST", `/api/tasks/${sub1Id}/comments`, tokens.subOnlyEmp, ids.wsA, {
      content: "Sub1 comment 1",
    });
    await apiJson("POST", `/api/tasks/${sub1Id}/comments`, tokens.parentCreator, ids.wsA, {
      content: "Sub1 comment 2",
    });

    const previewRes = await apiJson(
      "GET",
      `/api/tasks/${parentId}/delete-preview`,
      tokens.parentCreator,
      ids.wsA,
    );
    assert.equal(previewRes.status, 200);
    assert.deepEqual(previewRes.body.data, {
      isSubtask: false,
      subtaskCount: 3,
      parentCommentCount: 1,
      subtaskCommentCount: 2,
      totalCommentsLost: 3,
      attachmentCount: 0,
      attachmentBytes: 0,
    });

    // Delete parent task -> cascades children & comments
    const delRes = await apiJson("DELETE", `/api/tasks/${parentId}`, tokens.parentCreator, ids.wsA);
    assert.equal(delRes.status, 200);

    const remaining = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(inArray(tasks.id, [parentId, sub1Id, sub2Id, sub3CancelledId]));
    assert.equal(remaining.length, 0);
  });
});

describe("Sub-task due-date warnings, timezone boundaries & parent privacy", () => {
  test("Pure timezone boundary helper (Asia/Kolkata UTC+05:30 & America/New_York UTC-05:00)", () => {
    // 2026-12-26T18:30:00Z is 2026-12-27 00:00 IST
    const istMidnightNext = new Date("2026-12-26T18:30:00.000Z");
    const istEndOfSameDay = new Date("2026-12-27T18:29:59.000Z");
    const istNextDay = new Date("2026-12-27T18:30:00.000Z");

    assert.equal(toWorkspaceDateOnly(istMidnightNext, "Asia/Kolkata"), "2026-12-27");
    assert.equal(toWorkspaceDateOnly(istEndOfSameDay, "Asia/Kolkata"), "2026-12-27");
    assert.equal(toWorkspaceDateOnly(istNextDay, "Asia/Kolkata"), "2026-12-28");

    // Same local calendar date in IST -> NOT after parent
    assert.equal(
      isSubtaskDueDateAfterParent(istEndOfSameDay, "TODO", istMidnightNext, "Asia/Kolkata"),
      false,
    );
    // One second past IST midnight -> strictly AFTER parent
    assert.equal(
      isSubtaskDueDateAfterParent(istNextDay, "TODO", istMidnightNext, "Asia/Kolkata"),
      true,
    );
    // Same UTC timestamps in UTC: 18:30Z on Dec 26 vs 18:29Z on Dec 27 IS after parent
    assert.equal(
      isSubtaskDueDateAfterParent(istEndOfSameDay, "TODO", istMidnightNext, "UTC"),
      true,
    );
    // Ignored when Done, Cancelled, or missing date
    assert.equal(
      isSubtaskDueDateAfterParent(istNextDay, "DONE", istMidnightNext, "Asia/Kolkata"),
      false,
    );
    assert.equal(
      isSubtaskDueDateAfterParent(istNextDay, "CANCELLED", istMidnightNext, "Asia/Kolkata"),
      false,
    );
    assert.equal(
      isSubtaskDueDateAfterParent(null, "TODO", istMidnightNext, "Asia/Kolkata"),
      false,
    );
    assert.equal(
      isSubtaskDueDateAfterParent(istNextDay, "TODO", null, "Asia/Kolkata"),
      false,
    );

    // Negative offset: 2026-12-27T04:59:00Z is still 2026-12-26 23:59 EST
    const nyLate = new Date("2026-12-27T04:59:00.000Z");
    const nyEarly = new Date("2026-12-26T05:00:00.000Z");
    assert.equal(toWorkspaceDateOnly(nyLate, "America/New_York"), "2026-12-26");
    assert.equal(toWorkspaceDateOnly(nyEarly, "America/New_York"), "2026-12-26");
    assert.equal(
      isSubtaskDueDateAfterParent(nyLate, "TODO", nyEarly, "America/New_York"),
      false,
    );

    // Exact wording check
    assert.equal(
      buildAfterParentDueDateWarning(istMidnightNext, "Asia/Kolkata"),
      "This is after the parent task's due date (27/12/2026).",
    );
  });

  test("API warnings on add, edit, calendar drag, moving parent earlier & strict parent privacy", async () => {
    const createParent = await apiJson("POST", "/api/tasks", tokens.adminA, ids.wsA, {
      title: "Deadline Parent",
      priority: "HIGH",
      status: "Todo",
      teamId: ids.team1,
      assigneeIds: [ids.parentAssignee],
      dueDate: "2026-12-25",
    });
    assert.equal(createParent.status, 201);
    const pId = createParent.body.taskId;

    // 1. Add sub-task strictly AFTER parent due date -> saves (201) WITH exact warning
    const lateAdd = await apiJson(
      "POST",
      `/api/tasks/${pId}/subtasks`,
      tokens.adminA,
      ids.wsA,
      {
        title: "Late Subtask",
        priority: "MEDIUM",
        dueDate: "2026-12-28",
        assigneeIds: [ids.subOnlyEmp], // cannot view parent!
      },
    );
    assert.equal(lateAdd.status, 201);
    assert.equal(
      lateAdd.body.warning,
      "This is after the parent task's due date (25/12/2026).",
    );
    const lateSubId = lateAdd.body.data.id;

    // 2. Add CANCELLED sub-task after parent due date -> NO warning
    const cancelledLateAdd = await apiJson(
      "POST",
      `/api/tasks/${pId}/subtasks`,
      tokens.adminA,
      ids.wsA,
      {
        title: "Cancelled Late Subtask",
        status: "Cancelled",
        dueDate: "2026-12-30",
      },
    );
    assert.equal(cancelledLateAdd.status, 201);
    assert.equal(cancelledLateAdd.body.warning, undefined);

    // 3. Add DONE sub-task after parent due date -> NO warning
    const doneLateAdd = await apiJson(
      "POST",
      `/api/tasks/${pId}/subtasks`,
      tokens.adminA,
      ids.wsA,
      {
        title: "Done Late Subtask",
        status: "Done",
        dueDate: "2026-12-30",
      },
    );
    assert.equal(doneLateAdd.status, 201);
    assert.equal(doneLateAdd.body.warning, undefined);

    // 4. Add sub-task ON same day as parent -> NO warning
    const sameDayAdd = await apiJson(
      "POST",
      `/api/tasks/${pId}/subtasks`,
      tokens.adminA,
      ids.wsA,
      {
        title: "Same Day Subtask",
        dueDate: "2026-12-25",
      },
    );
    assert.equal(sameDayAdd.status, 201);
    assert.equal(sameDayAdd.body.warning, undefined);
    const sameDaySubId = sameDayAdd.body.data.id;

    // 5. Admin (CAN view parent) sees parentDueDate & isAfterParentDueDate=true on lateSub
    const adminList = await apiJson("GET", "/api/tasks", tokens.adminA, ids.wsA);
    const adminLate = adminList.body.data.find((t: any) => t.id === lateSubId);
    assert.equal(adminLate.parentDueDate, "25/12/2026");
    assert.equal(adminLate.isAfterParentDueDate, true);

    const adminParentDetail = await apiJson("GET", `/api/tasks/${pId}`, tokens.adminA, ids.wsA);
    const subInParent = adminParentDetail.body.data.subtasks.find((s: any) => s.id === lateSubId);
    assert.equal(subInParent.isAfterParentDueDate, true);
    const cancelledInParent = adminParentDetail.body.data.subtasks.find(
      (s: any) => s.title === "Cancelled Late Subtask",
    );
    assert.equal(cancelledInParent.isAfterParentDueDate, false);

    // 6. STRICT PRIVACY: subOnlyEmp (CANNOT view parent) NEVER sees parentDueDate, flag, or date in warning!
    const empList = await apiJson("GET", "/api/tasks", tokens.subOnlyEmp, ids.wsA);
    const empRow = empList.body.data.find((t: any) => t.id === lateSubId);
    assert.equal(empRow.canViewParent, false);
    assert.equal(empRow.parentTaskId, null);
    assert.equal(empRow.parentDueDate, null);
    assert.equal(empRow.isAfterParentDueDate, false);

    const empDetail = await apiJson("GET", `/api/tasks/${lateSubId}`, tokens.subOnlyEmp, ids.wsA);
    assert.equal(empDetail.body.data.parentDueDate, null);
    assert.equal(empDetail.body.data.isAfterParentDueDate, false);

    const empCal = await apiJson("GET", "/api/calendar/events", tokens.subOnlyEmp, ids.wsA);
    const empCalRow = empCal.body.data.tasks.find((t: any) => t.id === lateSubId);
    assert.equal(empCalRow.parentDueDate, null);
    assert.equal(empCalRow.isAfterParentDueDate, false);

    // subOnlyEmp moving their sub-task later via PUT or Calendar drag gets NO parent date leak
    const empPut = await apiJson("PUT", `/api/tasks/${lateSubId}`, tokens.subOnlyEmp, ids.wsA, {
      dueDate: "2026-12-29",
    });
    assert.equal(empPut.status, 200);
    assert.equal(empPut.body.warning, undefined);

    const empDrag = await apiJson(
      "PATCH",
      "/api/calendar/tasks/move",
      tokens.subOnlyEmp,
      ids.wsA,
      { taskId: lateSubId, newDueDate: "2026-12-30" },
    );
    assert.equal(empDrag.status, 200);
    assert.equal(empDrag.body.data.warning, undefined);

    // 7. Admin dragging sub-task past parent on Calendar -> warns with exact parent date
    const adminDragSub = await apiJson(
      "PATCH",
      "/api/calendar/tasks/move",
      tokens.adminA,
      ids.wsA,
      { taskId: sameDaySubId, newDueDate: "2026-12-27" },
    );
    assert.equal(adminDragSub.status, 200);
    assert.equal(
      adminDragSub.body.data.warning,
      "This is after the parent task's due date (25/12/2026).",
    );

    // 8. Admin moving parent earlier than open sub-tasks (PUT & Calendar drag) -> warns with count = 2 (ignores Done & Cancelled!)
    const adminMoveParentPut = await apiJson(
      "PUT",
      `/api/tasks/${pId}`,
      tokens.adminA,
      ids.wsA,
      { dueDate: "2026-12-24" },
    );
    assert.equal(adminMoveParentPut.status, 200);
    assert.equal(adminMoveParentPut.body.lateSubtaskCount, 2);
    assert.equal(
      adminMoveParentPut.body.warning,
      "This is earlier than 2 open sub-tasks' due dates.",
    );

    const adminDragParent = await apiJson(
      "PATCH",
      "/api/calendar/tasks/move",
      tokens.adminA,
      ids.wsA,
      { taskId: pId, newDueDate: "2026-12-23" },
    );
    assert.equal(adminDragParent.status, 200);
    assert.equal(adminDragParent.body.data.lateSubtaskCount, 2);
    assert.equal(
      adminDragParent.body.data.warning,
      "This is earlier than 2 open sub-tasks' due dates.",
    );

    // Clean up parent (cascades children)
    await apiJson("DELETE", `/api/tasks/${pId}`, tokens.adminA, ids.wsA);
  });
});
