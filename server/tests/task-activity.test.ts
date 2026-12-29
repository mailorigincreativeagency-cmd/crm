import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import { and, eq, inArray } from "drizzle-orm";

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
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { TaskService } from "../src/modules/tasks/task.service";
import { KanbanService } from "../src/modules/kanban/kanban.service";
import { CalendarService } from "../src/modules/calendar/calendar.service";
import { ActivityService } from "../src/modules/activity/activity.service";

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
  auditorRole: uuidv4(), // activity_logs ONLY (no user_management)
  adminA: uuidv4(),
  manager1: uuidv4(),
  creator: uuidv4(),
  assignee: uuidv4(),
  otherEmp: uuidv4(),
  auditor: uuidv4(),
  adminB: uuidv4(),
};

const tokens = {
  adminA: "",
  manager1: "",
  creator: "",
  assignee: "",
  otherEmp: "",
  auditor: "",
  adminB: "",
};

const createdPermIds: string[] = [];
const createdTaskIds: string[] = [];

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

function makeAuthHeaders(token: string, workspaceId: string) {
  return {
    Authorization: `Bearer ${token}`,
    "x-workspace-id": workspaceId,
    "Content-Type": "application/json",
  };
}

before(async () => {
  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Task Activity WS A", timezone: "UTC" },
    { id: ids.wsB, name: "Task Activity WS B", timezone: "UTC" },
  ]);

  await db.insert(teams).values([
    { id: ids.team1, workspaceId: ids.wsA, name: "Alpha Team" },
    { id: ids.team2, workspaceId: ids.wsA, name: "Beta Team" },
  ]);

  const userMgmtPerm = await ensurePerm("user_management", "users");
  const teamMgmtPerm = await ensurePerm("team_management", "teams");
  const activityLogsPerm = await ensurePerm("activity_logs", "activity");

  await db.insert(roles).values([
    { id: ids.adminRole, name: `ActAdm-${ids.adminRole.slice(0, 6)}`, isSystem: false },
    { id: ids.managerRole, name: `ActMgr-${ids.managerRole.slice(0, 6)}`, isSystem: false },
    { id: ids.empRole, name: `ActEmp-${ids.empRole.slice(0, 6)}`, isSystem: false },
    { id: ids.auditorRole, name: `ActAud-${ids.auditorRole.slice(0, 6)}`, isSystem: false },
  ]);

  await db.insert(rolePermissions).values([
    { roleId: ids.adminRole, permissionId: userMgmtPerm },
    { roleId: ids.adminRole, permissionId: teamMgmtPerm },
    { roleId: ids.adminRole, permissionId: activityLogsPerm },
    { roleId: ids.managerRole, permissionId: teamMgmtPerm },
    { roleId: ids.auditorRole, permissionId: activityLogsPerm },
  ]);

  const pwdHash = await argon2.hash("TestPass123!");
  const userConfigs = [
    { id: ids.adminA, name: "Admin A", ws: ids.wsA, role: ids.adminRole, team: ids.team1, tok: "adminA" as const },
    { id: ids.manager1, name: "Manager One", ws: ids.wsA, role: ids.managerRole, team: ids.team1, tok: "manager1" as const },
    { id: ids.creator, name: "Creator User", ws: ids.wsA, role: ids.empRole, team: ids.team1, tok: "creator" as const },
    { id: ids.assignee, name: "Assignee User", ws: ids.wsA, role: ids.empRole, team: ids.team2, tok: "assignee" as const },
    { id: ids.otherEmp, name: "Other Employee", ws: ids.wsA, role: ids.empRole, team: ids.team1, tok: "otherEmp" as const },
    { id: ids.auditor, name: "Log Auditor", ws: ids.wsA, role: ids.auditorRole, team: ids.team2, tok: "auditor" as const },
    { id: ids.adminB, name: "Admin B", ws: ids.wsB, role: ids.adminRole, team: null, tok: "adminB" as const },
  ];

  await db.insert(users).values(
    userConfigs.map((u) => ({
      id: u.id,
      email: `${u.tok}-${u.id.slice(0, 6)}@test.local`,
      name: u.name,
      password: pwdHash,
      emailVerified: true,
      isActive: "Active" as const,
    })),
  );

  await db.insert(workspaceMembers).values(
    userConfigs.map((u) => ({
      id: uuidv4(),
      userId: u.id,
      workspaceId: u.ws,
      roleId: u.role,
      teamId: u.team,
    })),
  );

  for (const u of userConfigs) {
    tokens[u.tok] = generateTokens({
      userId: u.id,
      email: `${u.tok}-${u.id.slice(0, 6)}@test.local`,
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

  await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
  if (createdTaskIds.length > 0) {
    await db.delete(taskComments).where(inArray(taskComments.taskId, createdTaskIds));
    await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, createdTaskIds));
    await db.delete(tasks).where(inArray(tasks.id, createdTaskIds));
  }
  await db.delete(tasks).where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(users).where(
    inArray(users.id, [
      ids.adminA,
      ids.manager1,
      ids.creator,
      ids.assignee,
      ids.otherEmp,
      ids.auditor,
      ids.adminB,
    ]),
  );
  await db.delete(rolePermissions).where(
    inArray(rolePermissions.roleId, [ids.adminRole, ids.managerRole, ids.empRole, ids.auditorRole]),
  );
  await db.delete(roles).where(
    inArray(roles.id, [ids.adminRole, ids.managerRole, ids.empRole, ids.auditorRole]),
  );
  if (createdPermIds.length > 0) {
    await db.delete(permissions).where(inArray(permissions.id, createdPermIds));
  }
  await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));

  await (db as any).$client?.end?.();
});

describe("Per-Task Activity History", () => {
  const taskService = new TaskService();
  const kanbanService = new KanbanService();
  const calendarService = new CalendarService();

  let mainTaskId = "";

  test("records create, 7-field update diffs, no-op skip, kanban move, calendar move, and comment", async () => {
    // 1. Create task via TaskService (admin assigns team1 + creator + assignee)
    const created = await taskService.createTask(
      {
        title: "Initial Secret Plan",
        description: "Confidential v1 description",
        priority: "Medium",
        status: "Todo",
        teamId: ids.team1,
        assigneeIds: [ids.creator, ids.assignee],
        dueDate: "2026-12-20",
      },
      ids.wsA,
      ids.adminA,
      ["user_management", "team_management"],
    );
    mainTaskId = created.taskId;
    createdTaskIds.push(mainTaskId);

    // 2. Update ALL 7 fields simultaneously
    await taskService.updateTask(
      mainTaskId,
      {
        title: "Updated Secret Plan",
        description: "Confidential v2 description",
        priority: "Urgent",
        status: "In progress",
        teamId: ids.team2,
        assigneeIds: [ids.assignee],
        dueDate: "2026-12-25",
      },
      ids.adminA,
      ["user_management", "team_management"],
      ids.wsA,
      ids.team1,
    );

    // 3. No-op update produces NO extra log
    const beforeNoop = await taskService.getTaskActivity(mainTaskId, {
      id: ids.adminA,
      workspaceId: ids.wsA,
      permissions: ["user_management"],
      teamId: ids.team1,
    });
    await taskService.updateTask(
      mainTaskId,
      {
        title: "Updated Secret Plan",
        description: "Confidential v2 description",
        priority: "Urgent",
        status: "In progress",
        teamId: ids.team2,
        assigneeIds: [ids.assignee],
        dueDate: "2026-12-25",
      },
      ids.adminA,
      ["user_management", "team_management"],
      ids.wsA,
      ids.team1,
    );
    const afterNoop = await taskService.getTaskActivity(mainTaskId, {
      id: ids.adminA,
      workspaceId: ids.wsA,
      permissions: ["user_management"],
      teamId: ids.team1,
    });
    assert.equal(afterNoop.total, beforeNoop.total, "No-op update must not add a history entry");

    // 4. Kanban status move + same-column no-op
    await kanbanService.moveTask(mainTaskId, "Done", {
      id: ids.assignee,
      workspaceId: ids.wsA,
      permissions: [],
      teamId: ids.team2,
    });
    await kanbanService.moveTask(mainTaskId, "Done", {
      id: ids.assignee,
      workspaceId: ids.wsA,
      permissions: [],
      teamId: ids.team2,
    });

    // 5. Calendar due date move + same-day no-op
    await calendarService.moveTaskDueDate(mainTaskId, "2026-12-28", {
      id: ids.assignee,
      workspaceId: ids.wsA,
      permissions: [],
      teamId: ids.team2,
    });
    const beforeCalNoop = await taskService.getTaskActivity(mainTaskId, {
      id: ids.adminA,
      workspaceId: ids.wsA,
      permissions: ["user_management"],
      teamId: ids.team1,
    });
    await calendarService.moveTaskDueDate(mainTaskId, "2026-12-28", {
      id: ids.assignee,
      workspaceId: ids.wsA,
      permissions: [],
      teamId: ids.team2,
    });
    const afterCalNoop = await taskService.getTaskActivity(mainTaskId, {
      id: ids.adminA,
      workspaceId: ids.wsA,
      permissions: ["user_management"],
      teamId: ids.team1,
    });
    assert.equal(
      afterCalNoop.total,
      beforeCalNoop.total,
      "Calendar same-date move must not add a duplicate history entry",
    );

    // 6. Clearing dueDate via updateTask
    await taskService.updateTask(
      mainTaskId,
      { dueDate: "" },
      ids.adminA,
      ["user_management"],
      ids.wsA,
      ids.team1,
    );

    // 7. Comment
    const comment = await taskService.createComment(
      mainTaskId,
      {
        id: ids.assignee,
        workspaceId: ids.wsA,
        permissions: [],
        teamId: ids.team2,
      },
      "Top secret progress note",
    );

    // Verify full timeline via HTTP API
    const res = await fetch(`${baseUrl}/api/tasks/${mainTaskId}/activity`, {
      headers: makeAuthHeaders(tokens.adminA, ids.wsA),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.total, 6); // Create + 7-field Update + Kanban Status + Calendar dueDate + Clear dueDate + Comment

    // Check UTC ISO format ending with Z
    for (const item of body.data) {
      assert.match(item.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/);
    }

    const byAction = body.data;
    const commentEntry = byAction.find((e: any) => e.action === "Comment");
    assert.ok(commentEntry);
    assert.equal(commentEntry.details.comment, "Top secret progress note");
    assert.equal(commentEntry.details.commentId, comment.id);
    assert.equal(commentEntry.details.source, "comments");

    const calEntry = byAction.find((e: any) => e.details?.source === "calendar");
    assert.ok(calEntry);
    assert.equal(calEntry.details.oldDueDate, "2026-12-25");
    assert.equal(calEntry.details.newDueDate, "2026-12-28");

    const clearDueEntry = byAction.find(
      (e: any) =>
        e.details?.source === "tasks" &&
        e.details?.changes?.length === 1 &&
        e.details.changes[0].field === "dueDate",
    );
    assert.ok(clearDueEntry);
    assert.equal(clearDueEntry.details.changes[0].oldValue, "2026-12-28");
    assert.equal(clearDueEntry.details.changes[0].newValue, null);

    const kanbanEntry = byAction.find((e: any) => e.details?.source === "kanban");
    assert.ok(kanbanEntry);
    assert.equal(kanbanEntry.details.oldStatus, "In progress");
    assert.equal(kanbanEntry.details.newStatus, "Done");

    const updateEntry = byAction.find(
      (e: any) => e.details?.source === "tasks" && e.details?.changes?.length === 7,
    );
    assert.ok(updateEntry, "Expected a single update entry containing all 7 field diffs");
    const changeMap = new Map<string, any>(
      updateEntry.details.changes.map((c: any) => [c.field, c]),
    );
    assert.deepEqual(changeMap.get("title"), {
      field: "title",
      label: "Title",
      oldValue: "Initial Secret Plan",
      newValue: "Updated Secret Plan",
    });
    assert.deepEqual(changeMap.get("description"), {
      field: "description",
      label: "Description",
      oldValue: "Confidential v1 description",
      newValue: "Confidential v2 description",
    });
    assert.deepEqual(changeMap.get("status"), {
      field: "status",
      label: "Status",
      oldValue: "Todo",
      newValue: "In progress",
    });
    assert.deepEqual(changeMap.get("priority"), {
      field: "priority",
      label: "Priority",
      oldValue: "Medium",
      newValue: "Urgent",
    });
    assert.deepEqual(changeMap.get("dueDate"), {
      field: "dueDate",
      label: "Due date",
      oldValue: "2026-12-20",
      newValue: "2026-12-25",
    });
    assert.deepEqual(changeMap.get("team"), {
      field: "team",
      label: "Team",
      oldValue: "Alpha Team",
      newValue: "Beta Team",
    });
    assert.deepEqual(changeMap.get("assignees"), {
      field: "assignees",
      label: "Assignees",
      oldValue: ["Assignee User", "Creator User"],
      newValue: ["Assignee User"],
    });

    const createEntry = byAction.find((e: any) => e.action === "Create");
    assert.ok(createEntry);
    assert.equal(createEntry.details.changes.length, 7);
  });

  test("preserves legacy activity_logs rows without inventing details", async () => {
    const legacyTaskId = uuidv4();
    createdTaskIds.push(legacyTaskId);
    await db.insert(tasks).values({
      id: legacyTaskId,
      title: "Legacy Task",
      description: "Pre-upgrade task",
      priority: "LOW",
      status: "TODO",
      teamId: ids.team1,
      createdById: ids.creator,
      workspaceId: ids.wsA,
    });
    await db.insert(activityLogs).values({
      userId: ids.creator,
      workspaceId: ids.wsA,
      action: "Create",
      actionTitle: 'created task "Legacy Task"',
      entityType: "task",
      entityId: legacyTaskId,
      details: { taskTitle: "Legacy Task" }, // no changes[]
    });

    const res = await fetch(`${baseUrl}/api/tasks/${legacyTaskId}/activity`, {
      headers: makeAuthHeaders(tokens.creator, ids.wsA),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 1);
    assert.deepEqual(body.data[0].details, { taskTitle: "Legacy Task" });
    assert.equal(body.data[0].details.changes, undefined);
  });

  test("enforces per-task access control and immutability", async () => {
    const accessTaskId = (
      await taskService.createTask(
        {
          title: "Team One Restricted",
          description: "Private team1 task",
          priority: "High",
          status: "Todo",
          teamId: ids.team1,
          assigneeIds: [ids.assignee],
        },
        ids.wsA,
        ids.creator,
        [],
      )
    ).taskId;
    createdTaskIds.push(accessTaskId);

    // Note: normal creator without team_management has assignee coerced to [creator]
    // Give assignee access explicitly via taskAssignees for this test
    await db.insert(taskAssignees).values({ taskId: accessTaskId, userId: ids.assignee });

    // Allowed: Admin, Team 1 Manager, Creator, Assignee
    for (const [label, tok, ws] of [
      ["adminA", tokens.adminA, ids.wsA],
      ["manager1", tokens.manager1, ids.wsA],
      ["creator", tokens.creator, ids.wsA],
      ["assignee", tokens.assignee, ids.wsA],
    ] as const) {
      const res = await fetch(`${baseUrl}/api/tasks/${accessTaskId}/activity`, {
        headers: makeAuthHeaders(tok, ws),
      });
      assert.equal(res.status, 200, `${label} should view task activity`);
    }

    // Denied: Unrelated same-workspace employee (same team1, but no team_management!) -> 403
    const otherRes = await fetch(`${baseUrl}/api/tasks/${accessTaskId}/activity`, {
      headers: makeAuthHeaders(tokens.otherEmp, ids.wsA),
    });
    assert.equal(otherRes.status, 403);

    // Denied: Cross-workspace admin -> 404
    const crossRes = await fetch(`${baseUrl}/api/tasks/${accessTaskId}/activity`, {
      headers: makeAuthHeaders(tokens.adminB, ids.wsB),
    });
    assert.equal(crossRes.status, 404);

    // Denied: Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}/api/tasks/${accessTaskId}/activity`);
    assert.equal(unauthRes.status, 401);

    // Immutable: PUT, PATCH, DELETE do not exist -> 404
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const res = await fetch(`${baseUrl}/api/tasks/${accessTaskId}/activity`, {
        method,
        headers: makeAuthHeaders(tokens.adminA, ids.wsA),
        body: JSON.stringify({ actionTitle: "tampered" }),
      });
      assert.equal(res.status, 404, `${method} on /activity must not be supported`);
    }
  });

  test("rolls back task change atomically if activity logging fails", async () => {
    const atomicTaskId = (
      await taskService.createTask(
        {
          title: "Atomic Original",
          description: "Initial desc",
          priority: "Low",
          status: "Todo",
          teamId: ids.team1,
          assigneeIds: [ids.creator],
          dueDate: "2026-12-10",
        },
        ids.wsA,
        ids.adminA,
        ["user_management"],
      )
    ).taskId;
    createdTaskIds.push(atomicTaskId);

    const originalLog = ActivityService.prototype.logActivity;
    ActivityService.prototype.logActivity = async () => {
      throw new Error("SIMULATED_LOG_FAILURE");
    };

    try {
      // 1. updateTask rolls back
      await assert.rejects(
        () =>
          taskService.updateTask(
            atomicTaskId,
            { title: "Should Rollback", status: "Done" },
            ids.adminA,
            ["user_management"],
            ids.wsA,
            ids.team1,
          ),
        /SIMULATED_LOG_FAILURE/,
      );

      // 2. kanban.moveTask rolls back
      await assert.rejects(
        () =>
          kanbanService.moveTask(atomicTaskId, "In progress", {
            id: ids.adminA,
            workspaceId: ids.wsA,
            permissions: ["user_management"],
            teamId: ids.team1,
          }),
        /SIMULATED_LOG_FAILURE/,
      );

      // 3. calendar.moveTaskDueDate rolls back
      await assert.rejects(
        () =>
          calendarService.moveTaskDueDate(atomicTaskId, "2026-12-30", {
            id: ids.adminA,
            workspaceId: ids.wsA,
            permissions: ["user_management"],
            teamId: ids.team1,
          }),
        /SIMULATED_LOG_FAILURE/,
      );

      // 4. createComment rolls back
      await assert.rejects(
        () =>
          taskService.createComment(
            atomicTaskId,
            {
              id: ids.adminA,
              workspaceId: ids.wsA,
              permissions: ["user_management"],
              teamId: ids.team1,
            },
            "Should never persist",
          ),
        /SIMULATED_LOG_FAILURE/,
      );

      // 5. deleteTask rolls back
      await assert.rejects(
        () =>
          taskService.deleteTask(
            atomicTaskId,
            ids.adminA,
            ["user_management"],
            ids.wsA,
            ids.team1,
          ),
        /SIMULATED_LOG_FAILURE/,
      );

      // 6. createTask rolls back (leaves no orphan task row)
      const countBefore = (
        await db.select().from(tasks).where(eq(tasks.workspaceId, ids.wsA))
      ).length;
      await assert.rejects(
        () =>
          taskService.createTask(
            {
              title: "Ghost Task",
              priority: "Low",
              status: "Todo",
              teamId: ids.team1,
            },
            ids.wsA,
            ids.adminA,
            ["user_management"],
          ),
        /SIMULATED_LOG_FAILURE/,
      );
      const countAfter = (
        await db.select().from(tasks).where(eq(tasks.workspaceId, ids.wsA))
      ).length;
      assert.equal(countAfter, countBefore);
    } finally {
      ActivityService.prototype.logActivity = originalLog;
    }

    // Verify original task survived completely unchanged with 0 comments and only its Create log
    const [taskRow] = await db.select().from(tasks).where(eq(tasks.id, atomicTaskId));
    assert.ok(taskRow);
    assert.equal(taskRow.title, "Atomic Original");
    assert.equal(taskRow.status, "TODO");

    const comments = await db
      .select()
      .from(taskComments)
      .where(eq(taskComments.taskId, atomicTaskId));
    assert.equal(comments.length, 0);

    const logs = await db
      .select()
      .from(activityLogs)
      .where(and(eq(activityLogs.entityType, "task"), eq(activityLogs.entityId, atomicTaskId)));
    assert.equal(logs.length, 1);
    assert.equal(logs[0].action, "Create");
  });

  test("preserves Delete history entry after task deletion", async () => {
    const delTaskId = (
      await taskService.createTask(
        {
          title: "Disposable Task",
          description: "Will be deleted",
          priority: "High",
          status: "Todo",
          teamId: ids.team1,
          assigneeIds: [ids.creator],
          dueDate: "2026-12-22",
        },
        ids.wsA,
        ids.adminA,
        ["user_management"],
      )
    ).taskId;
    createdTaskIds.push(delTaskId);

    await taskService.deleteTask(
      delTaskId,
      ids.adminA,
      ["user_management"],
      ids.wsA,
      ids.team1,
    );

    const [taskRow] = await db.select().from(tasks).where(eq(tasks.id, delTaskId));
    assert.equal(taskRow, undefined);

    const deleteLogs = await db
      .select()
      .from(activityLogs)
      .where(and(eq(activityLogs.entityType, "task"), eq(activityLogs.entityId, delTaskId)));
    const deleteEntry = deleteLogs.find((l) => l.action === "Delete");
    assert.ok(deleteEntry);
    const details = deleteEntry.details as any;
    assert.equal(details.taskTitle, "Disposable Task");
    assert.ok(Array.isArray(details.changes));
    assert.ok(details.changes.some((c: any) => c.field === "title" && c.oldValue === "Disposable Task" && c.newValue === null));
  });

  test("Activity Logs & Live Activity do not leak inaccessible task details", async () => {
    // Create a secret task in Team 1 authored by Creator (who is in Team 1)
    // Auditor is in Team 2 and has activity_logs permission ONLY (NO user_management)
    const secretTaskId = (
      await taskService.createTask(
        {
          title: "CEO_CONFIDENTIAL_TASK",
          description: "SUPER_SECRET_DESCRIPTION_XYZ",
          priority: "Urgent",
          status: "Todo",
          teamId: ids.team1,
          assigneeIds: [ids.creator],
        },
        ids.wsA,
        ids.adminA,
        ["user_management"],
      )
    ).taskId;
    createdTaskIds.push(secretTaskId);

    await taskService.updateTask(
      secretTaskId,
      { description: "UPDATED_SECRET_DESCRIPTION_999" },
      ids.adminA,
      ["user_management"],
      ids.wsA,
      ids.team1,
    );
    await taskService.createComment(
      secretTaskId,
      {
        id: ids.creator,
        workspaceId: ids.wsA,
        permissions: [],
        teamId: ids.team1,
      },
      "SECRET_COMMENT_DO_NOT_LEAK",
    );

    // Also create a task in Team 2 owned by Creator (Team 1 member!)
    // Team 1 Manager must NOT see Team 2 task activity even though actor (Creator) is in Team 1!
    const crossTeamTaskId = (
      await taskService.createTask(
        {
          title: "TEAM_TWO_ONLY_TASK",
          description: "TEAM_TWO_SECRET",
          priority: "High",
          status: "Todo",
          teamId: ids.team2,
          assigneeIds: [ids.creator],
        },
        ids.wsA,
        ids.adminA,
        ["user_management"],
      )
    ).taskId;
    createdTaskIds.push(crossTeamTaskId);

    await taskService.createComment(
      crossTeamTaskId,
      {
        id: ids.creator,
        workspaceId: ids.wsA,
        permissions: [],
        teamId: ids.team1,
      },
      "CROSS_TEAM_COMMENT",
    );

    // Create a task assigned to otherEmp, comment as otherEmp, then unassign otherEmp
    const removedTaskId = (
      await taskService.createTask(
        {
          title: "REVOKED_EMPLOYEE_TASK",
          description: "No longer visible to otherEmp",
          priority: "Medium",
          status: "Todo",
          teamId: ids.team2,
          assigneeIds: [ids.otherEmp],
        },
        ids.wsA,
        ids.adminA,
        ["user_management"],
      )
    ).taskId;
    createdTaskIds.push(removedTaskId);
    await taskService.createComment(
      removedTaskId,
      {
        id: ids.otherEmp,
        workspaceId: ids.wsA,
        permissions: [],
        teamId: ids.team1,
      },
      "My old comment before removal",
    );
    await taskService.updateTask(
      removedTaskId,
      { assigneeIds: [ids.assignee] },
      ids.adminA,
      ["user_management"],
      ids.wsA,
      ids.team1,
    );

    // Non-task system log should still be visible to Auditor
    await new ActivityService().logActivity({
      userId: ids.adminA,
      workspaceId: ids.wsA,
      action: "Login",
      actionTitle: "logged into workspace",
      entityType: "system",
    });

    // 1. Auditor (has activity_logs, NO user_management) calling GET /api/activities
    const audRes = await fetch(`${baseUrl}/api/activities?limit=100`, {
      headers: makeAuthHeaders(tokens.auditor, ids.wsA),
    });
    assert.equal(audRes.status, 200);
    const audBody = await audRes.json();
    const audText = JSON.stringify(audBody.data);
    assert.ok(!audText.includes("CEO_CONFIDENTIAL_TASK"), "Auditor must not see secret task title");
    assert.ok(!audText.includes("SUPER_SECRET_DESCRIPTION_XYZ"), "Auditor must not see old secret description");
    assert.ok(!audText.includes("UPDATED_SECRET_DESCRIPTION_999"), "Auditor must not see new secret description");
    assert.ok(!audText.includes("SECRET_COMMENT_DO_NOT_LEAK"), "Auditor must not see secret comment");
    assert.ok(audText.includes("logged into workspace"), "Auditor should still see non-task logs");
    assert.equal(audBody.total, audBody.data.length, "Activity count must match filtered list");

    // 2. Admin (has user_management + activity_logs) sees EVERYTHING including deleted task
    const admRes = await fetch(`${baseUrl}/api/activities?limit=100`, {
      headers: makeAuthHeaders(tokens.adminA, ids.wsA),
    });
    assert.equal(admRes.status, 200);
    const admBody = await admRes.json();
    const admText = JSON.stringify(admBody.data);
    assert.ok(admText.includes("CEO_CONFIDENTIAL_TASK"));
    assert.ok(admText.includes("SUPER_SECRET_DESCRIPTION_XYZ"));
    assert.ok(admText.includes("SECRET_COMMENT_DO_NOT_LEAK"));
    assert.ok(admText.includes("Disposable Task"));

    // 3. Team 1 Manager calling GET /api/dashboard/live-activity
    const mgrLiveRes = await fetch(`${baseUrl}/api/dashboard/live-activity?limit=50`, {
      headers: makeAuthHeaders(tokens.manager1, ids.wsA),
    });
    assert.equal(mgrLiveRes.status, 200);
    const mgrLiveBody = await mgrLiveRes.json();
    const mgrLiveText = JSON.stringify(mgrLiveBody.data);
    assert.ok(!mgrLiveText.includes("TEAM_TWO_ONLY_TASK"), "Team 1 Manager must not see Team 2 task in Live Activity");
    assert.ok(!mgrLiveText.includes("TEAM_TWO_SECRET"));
    assert.ok(!mgrLiveText.includes("CROSS_TEAM_COMMENT"));
    for (const row of mgrLiveBody.data) {
      assert.equal("details" in row, false, "Live Activity must not include raw details payload");
    }
    assert.ok(mgrLiveText.includes("CEO_CONFIDENTIAL_TASK"), "Team 1 Manager should see Team 1 task activity");

    // 4. Removed normal employee calling GET /api/dashboard/live-activity
    const empLiveRes = await fetch(`${baseUrl}/api/dashboard/live-activity?limit=50`, {
      headers: makeAuthHeaders(tokens.otherEmp, ids.wsA),
    });
    assert.equal(empLiveRes.status, 200);
    const empLiveBody = await empLiveRes.json();
    const empLiveText = JSON.stringify(empLiveBody.data);
    assert.ok(!empLiveText.includes("REVOKED_EMPLOYEE_TASK"), "Unassigned employee must not see revoked task in Live Activity");
  });
});
