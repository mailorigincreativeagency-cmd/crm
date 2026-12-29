import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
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
  emailOutbox,
  notifications,
  notificationPreferences,
  notificationUserSettings,
  cronLocks,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { notificationService } from "../src/modules/notifications/notification.service";
import { sanitizeNotificationLink } from "../src/modules/notifications/notification.catalog";
import { TaskService } from "../src/modules/tasks/task.service";
import { KanbanService } from "../src/modules/kanban/kanban.service";
import { CalendarService } from "../src/modules/calendar/calendar.service";

let server: http.Server;
let baseUrl = "";
let created0012 = false;
let created0013 = false;

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  adminRole: uuidv4(),
  mgrRole: uuidv4(),
  empRole: uuidv4(),
  creator: uuidv4(),
  assignee: uuidv4(),
  teamMgr: uuidv4(),
  inactiveAssignee: uuidv4(),
  wsBUser: uuidv4(),
};

const tokens = {
  creator: "",
  assignee: "",
  teamMgr: "",
  wsBUser: "",
};

const createdPermIds: string[] = [];

function splitSqlStatements(rawSql: string): string[] {
  return rawSql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function ensurePerm(name: string): Promise<string> {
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
    module: "tasks",
  });
  createdPermIds.push(id);
  return id;
}

function authHeaders(tok: string, ws: string) {
  return {
    Authorization: `Bearer ${tok}`,
    "x-workspace-id": ws,
    "Content-Type": "application/json",
  };
}

async function waitBrief() {
  await new Promise((r) => setTimeout(r, 120));
}

before(async () => {
  const [t0012] = (await db.execute(
    sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('email_outbox', 'cron_locks')`,
  )) as any;
  if (!t0012 || t0012.length < 2) {
    const up = fs.readFileSync(
      path.resolve(__dirname, "../drizzle/0012_email_outbox_and_cron.sql"),
      "utf8",
    );
    for (const stmt of splitSqlStatements(up)) await db.execute(sql.raw(stmt));
    created0012 = true;
  }

  const [t0013] = (await db.execute(
    sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('notifications', 'notification_preferences', 'notification_user_settings')`,
  )) as any;
  if (!t0013 || t0013.length < 3) {
    const up = fs.readFileSync(
      path.resolve(__dirname, "../drizzle/0013_notifications_and_preferences.sql"),
      "utf8",
    );
    for (const stmt of splitSqlStatements(up)) await db.execute(sql.raw(stmt));
    created0013 = true;
  }

  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Notif WS A", timezone: "UTC" },
    { id: ids.wsB, name: "Notif WS B", timezone: "UTC" },
  ]);

  await db.insert(teams).values({
    id: ids.team1,
    workspaceId: ids.wsA,
    name: "Notif Team",
  });

  const userMgmtPerm = await ensurePerm("user_management");
  const teamMgmtPerm = await ensurePerm("team_management");

  await db.insert(roles).values([
    { id: ids.adminRole, name: `NtfAdm-${ids.adminRole.slice(0, 6)}`, isSystem: false },
    { id: ids.mgrRole, name: `NtfMgr-${ids.mgrRole.slice(0, 6)}`, isSystem: false },
    { id: ids.empRole, name: `NtfEmp-${ids.empRole.slice(0, 6)}`, isSystem: false },
  ]);

  await db.insert(rolePermissions).values([
    { roleId: ids.adminRole, permissionId: userMgmtPerm },
    { roleId: ids.mgrRole, permissionId: teamMgmtPerm },
  ]);

  const pwdHash = await argon2.hash("TestPass123!");
  await db.insert(users).values([
    {
      id: ids.creator,
      email: `cre-${ids.creator.slice(0, 6)}@test.local`,
      name: "Creator",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.assignee,
      email: `asg-${ids.assignee.slice(0, 6)}@test.local`,
      name: "Assignee",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.teamMgr,
      email: `mgr-${ids.teamMgr.slice(0, 6)}@test.local`,
      name: "Team Manager",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.inactiveAssignee,
      email: `ina-${ids.inactiveAssignee.slice(0, 6)}@test.local`,
      name: "Inactive User",
      password: pwdHash,
      emailVerified: true,
      isActive: "Deactivated",
    },
    {
      id: ids.wsBUser,
      email: `wsb-${ids.wsBUser.slice(0, 6)}@test.local`,
      name: "WS B User",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
  ]);

  await db.insert(workspaceMembers).values([
    { id: uuidv4(), userId: ids.creator, workspaceId: ids.wsA, roleId: ids.adminRole, teamId: ids.team1 },
    { id: uuidv4(), userId: ids.assignee, workspaceId: ids.wsA, roleId: ids.empRole, teamId: ids.team1 },
    { id: uuidv4(), userId: ids.teamMgr, workspaceId: ids.wsA, roleId: ids.mgrRole, teamId: ids.team1 },
    { id: uuidv4(), userId: ids.inactiveAssignee, workspaceId: ids.wsA, roleId: ids.empRole, teamId: ids.team1 },
    { id: uuidv4(), userId: ids.wsBUser, workspaceId: ids.wsB, roleId: ids.adminRole },
  ]);

  tokens.creator = generateTokens({
    userId: ids.creator,
    email: `cre-${ids.creator.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.adminRole,
  }).accessToken;
  tokens.assignee = generateTokens({
    userId: ids.assignee,
    email: `asg-${ids.assignee.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.empRole,
  }).accessToken;
  tokens.teamMgr = generateTokens({
    userId: ids.teamMgr,
    email: `mgr-${ids.teamMgr.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.mgrRole,
  }).accessToken;
  tokens.wsBUser = generateTokens({
    userId: ids.wsBUser,
    email: `wsb-${ids.wsBUser.slice(0, 6)}@test.local`,
    workspaceId: ids.wsB,
    roleId: ids.adminRole,
  }).accessToken;

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
      resolve();
    });
  });
});

beforeEach(async () => {
  await db.delete(emailOutbox).where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(notifications).where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(notificationPreferences).where(inArray(notificationPreferences.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(notificationUserSettings).where(inArray(notificationUserSettings.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(tasks).where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(cronLocks).where(inArray(cronLocks.jobName, ["task_reminders", "daily_digest"]));
});

after(async () => {
  try {
    await new Promise<void>((resolve) => server?.close(() => resolve()));

    await db.delete(emailOutbox).where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notifications).where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notificationPreferences).where(inArray(notificationPreferences.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notificationUserSettings).where(inArray(notificationUserSettings.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
    const wsTasks = await db.select({ id: tasks.id }).from(tasks).where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
    if (wsTasks.length > 0) {
      await db.delete(taskComments).where(inArray(taskComments.taskId, wsTasks.map((t) => t.id)));
      await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, wsTasks.map((t) => t.id)));
    }
    await db.delete(tasks).where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(users).where(
      inArray(users.id, [ids.creator, ids.assignee, ids.teamMgr, ids.inactiveAssignee, ids.wsBUser]),
    );
    await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [ids.adminRole, ids.mgrRole, ids.empRole]));
    await db.delete(roles).where(inArray(roles.id, [ids.adminRole, ids.mgrRole, ids.empRole]));
    if (createdPermIds.length > 0) {
      await db.delete(permissions).where(inArray(permissions.id, createdPermIds));
    }
    await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));

    if (created0013) {
      const down = fs.readFileSync(
        path.resolve(__dirname, "../drizzle/rollback_0013_notifications_and_preferences.sql"),
        "utf8",
      );
      for (const stmt of splitSqlStatements(down)) await db.execute(sql.raw(stmt));
    }
    if (created0012) {
      const down = fs.readFileSync(
        path.resolve(__dirname, "../drizzle/rollback_0012_email_outbox_and_cron.sql"),
        "utf8",
      );
      for (const stmt of splitSqlStatements(down)) await db.execute(sql.raw(stmt));
    }
  } finally {
    await (db as any).$client?.end?.();
  }
});

describe("Phase 1B: Notifications, Preferences, Reminders & Daily Digest", () => {
  const taskService = new TaskService();
  const kanbanService = new KanbanService();
  const calendarService = new CalendarService();

  test("validates relative /dashboard links only (blocks open redirects & javascript:)", () => {
    assert.equal(sanitizeNotificationLink("/dashboard/tasks?taskId=123"), "/dashboard/tasks?taskId=123");
    assert.equal(sanitizeNotificationLink("https://evil.example/phish"), null);
    assert.equal(sanitizeNotificationLink("//evil.example/phish"), null);
    assert.equal(sanitizeNotificationLink("javascript:alert(1)"), null);
  });

  test("task.assigned creates ONE in-app + ONE branded email, excludes actor & team manager & inactive users", async () => {
    const { taskId } = await taskService.createTask(
      {
        title: "Launch Spec",
        description: "Write launch spec",
        priority: "High",
        status: "Todo",
        teamId: ids.team1,
        assigneeIds: [ids.assignee, ids.creator, ids.inactiveAssignee],
        dueDate: "2026-12-30",
      },
      ids.wsA,
      ids.creator,
      ["user_management", "team_management"],
    );
    await waitBrief();

    const notifRows = await db.select().from(notifications).where(eq(notifications.workspaceId, ids.wsA));
    assert.equal(notifRows.length, 1, "Only active non-actor assignee should be notified");
    assert.equal(notifRows[0].recipientId, ids.assignee);
    assert.equal(notifRows[0].type, "task.assigned");

    const outboxRows = await db.select().from(emailOutbox).where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(outboxRows.length, 1, "Must queue EXACTLY ONE email (no duplicate task assignment email)");
    assert.ok(outboxRows[0].htmlBody.includes("Origin CRM"));
    assert.ok(outboxRows[0].textBody.includes("Launch Spec"));

    // Update, Kanban move, Calendar move, Comment as Assignee -> notify Creator ONLY (NOT Assignee, NOT Team Manager!)
    await taskService.updateTask(
      taskId,
      { priority: "Urgent" },
      ids.assignee,
      [],
      ids.wsA,
      ids.team1,
    );
    await kanbanService.moveTask(taskId, "In progress", {
      id: ids.assignee,
      workspaceId: ids.wsA,
      permissions: [],
      teamId: ids.team1,
    });
    await calendarService.moveTaskDueDate(taskId, "2026-12-31", {
      id: ids.assignee,
      workspaceId: ids.wsA,
      permissions: [],
      teamId: ids.team1,
    });
    await taskService.createComment(
      taskId,
      { id: ids.assignee, workspaceId: ids.wsA, permissions: [], teamId: ids.team1 },
      "Working on this!",
    );
    await waitBrief();

    const creatorNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.recipientId, ids.creator)));
    assert.equal(creatorNotifs.length, 4);

    const mgrNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.recipientId, ids.teamMgr)));
    assert.equal(mgrNotifs.length, 0, "Team manager who is neither assignee nor creator must be excluded");

    // Verify comment notification deep link includes &tab=comments
    const commentNotif = creatorNotifs.find((n) => n.type === "task.comment");
    assert.ok(commentNotif);
    assert.equal(commentNotif.linkUrl, `/dashboard/tasks?taskId=${taskId}&tab=comments`);

    // Verify GET /api/tasks/:id deep-link endpoint (200 participant, 403 unrelated, 404 cross-ws/deleted)
    const okTaskRes = await fetch(`${baseUrl}/api/tasks/${taskId}`, {
      headers: authHeaders(tokens.assignee, ids.wsA),
    });
    assert.equal(okTaskRes.status, 200);
    const okTaskBody = await okTaskRes.json();
    assert.equal(okTaskBody.data.id, taskId);
    assert.equal(okTaskBody.data.title, "Launch Spec");

    const crossWsTaskRes = await fetch(`${baseUrl}/api/tasks/${taskId}`, {
      headers: authHeaders(tokens.wsBUser, ids.wsB),
    });
    assert.equal(crossWsTaskRes.status, 404);

    const missingTaskRes = await fetch(`${baseUrl}/api/tasks/${uuidv4()}`, {
      headers: authHeaders(tokens.creator, ids.wsA),
    });
    assert.equal(missingTaskRes.status, 404);
  });

  test("task reminders fire at 09:00 workspace time for due tomorrow, today, overdue day 1 & 3 only, no DONE, no duplicates", async () => {
    const fixedNow = new Date("2026-12-25T09:15:00.000Z"); // 09:15 UTC
    const makeTask = async (title: string, dueIso: string, status: any = "TODO") => {
      const id = uuidv4();
      await db.insert(tasks).values({
        id,
        title,
        status,
        priority: "MEDIUM",
        dueDate: new Date(`${dueIso}T00:00:00.000Z`),
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.assignee,
        createdById: ids.creator,
      });
      await db.insert(taskAssignees).values({ taskId: id, userId: ids.assignee });
      return id;
    };

    await makeTask("Tomorrow Task", "2026-12-26"); // +1 -> due_soon
    await makeTask("Today Task", "2026-12-25"); // 0 -> due_today
    await makeTask("Overdue Day 1", "2026-12-24"); // -1 -> overdue
    await makeTask("Overdue Day 2", "2026-12-23"); // -2 -> SKIP
    await makeTask("Overdue Day 3", "2026-12-22"); // -3 -> overdue
    await makeTask("Overdue Day 4", "2026-12-21"); // -4 -> SKIP
    await makeTask("Done Overdue", "2026-12-24", "DONE"); // DONE -> SKIP

    // Wrong hour (08:00 UTC) -> creates 0 reminders
    const wrongHour = await notificationService.runTaskReminders({
      now: new Date("2026-12-25T08:15:00.000Z"),
      workspaceId: ids.wsA,
      skipLock: true,
    });
    assert.equal(wrongHour.created, 0);

    // 09:15 UTC -> creates 4 reminders * 2 active participants (creator + assignee) = 8 notifications
    const firstRun = await notificationService.runTaskReminders({
      now: fixedNow,
      workspaceId: ids.wsA,
      skipLock: true,
    });
    assert.equal(firstRun.created, 8);

    // Run again at 09:30 UTC -> 0 duplicates!
    const secondRun = await notificationService.runTaskReminders({
      now: new Date("2026-12-25T09:30:00.000Z"),
      workspaceId: ids.wsA,
      skipLock: true,
    });
    assert.equal(secondRun.created, 0);
    assert.equal(secondRun.emailsQueued, 0);

    // Verify immediate email defaults: due_soon (2) + overdue day 1 (2) + overdue day 3 (2) = 6 emails (due_today is digest!)
    assert.equal(firstRun.emailsQueued, 6);
  });

  test("daily digest bundles digest-mode notifications into ONE email and prevents duplicate digests", async () => {
    const fixedNow = new Date("2026-12-25T09:10:00.000Z");

    await notificationService.dispatch({
      workspaceId: ids.wsA,
      recipientIds: [ids.assignee],
      type: "task.updated",
      title: "Update 1",
      body: "Changed priority",
      linkUrl: "/dashboard/tasks",
    });
    await notificationService.dispatch({
      workspaceId: ids.wsA,
      recipientIds: [ids.assignee],
      type: "task.comment",
      title: "Comment 1",
      body: "Looks good!",
      linkUrl: "/dashboard/tasks?taskId=legacy-task-id",
    });

    const outboxBefore = await db.select().from(emailOutbox).where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(outboxBefore.length, 0, "Digest-mode items must NOT send immediate email");

    const digest1 = await notificationService.runDailyDigest({
      now: fixedNow,
      workspaceId: ids.wsA,
      skipLock: true,
    });
    assert.equal(digest1.digestsQueued, 1);
    assert.equal(digest1.itemsBundled, 2);

    const outboxAfter = await db.select().from(emailOutbox).where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(outboxAfter.length, 1);
    assert.ok(outboxAfter[0].htmlBody.includes("Update 1"));
    assert.ok(outboxAfter[0].htmlBody.includes("Comment 1"));
    assert.ok(outboxAfter[0].htmlBody.includes("taskId=legacy-task-id&amp;tab=comments"));
    assert.ok(outboxAfter[0].textBody.includes("taskId=legacy-task-id&tab=comments"));
    assert.ok(outboxAfter[0].textBody.includes("Update 1"));

    // Second run same day -> 0 duplicate digests
    const digest2 = await notificationService.runDailyDigest({
      now: fixedNow,
      workspaceId: ids.wsA,
      skipLock: true,
    });
    assert.equal(digest2.digestsQueued, 0);
  });

  test("essential system notices cannot be disabled, bell summary supports ETag/304, mark read & 90-day cleanup work", async () => {
    // Attempt to disable locked system.essential -> 400
    const lockRes = await fetch(`${baseUrl}/api/notifications/preferences`, {
      method: "PUT",
      headers: authHeaders(tokens.assignee, ids.wsA),
      body: JSON.stringify({
        preferences: [{ type: "system.essential", inAppEnabled: false, emailMode: "off" }],
      }),
    });
    assert.equal(lockRes.status, 400);

    // Update non-essential preference + digest hour -> 200
    const prefRes = await fetch(`${baseUrl}/api/notifications/preferences`, {
      method: "PUT",
      headers: authHeaders(tokens.assignee, ids.wsA),
      body: JSON.stringify({
        digestLocalHour: 18,
        preferences: [{ type: "task.updated", inAppEnabled: true, emailMode: "off" }],
      }),
    });
    assert.equal(prefRes.status, 200);
    const prefBody = await prefRes.json();
    assert.equal(prefBody.data.digestLocalHour, 18);

    // Create notification for assignee
    await notificationService.dispatch({
      workspaceId: ids.wsA,
      recipientIds: [ids.assignee],
      type: "system.essential",
      title: "Security Alert",
      body: "Important notice",
    });

    // Summary + ETag/304
    const sum1 = await fetch(`${baseUrl}/api/notifications/summary`, {
      headers: authHeaders(tokens.assignee, ids.wsA),
    });
    assert.equal(sum1.status, 200);
    const etag = sum1.headers.get("etag");
    assert.ok(etag);
    const sum1Body = await sum1.json();
    assert.equal(sum1Body.data.unreadCount, 1);

    const sum2 = await fetch(`${baseUrl}/api/notifications/summary`, {
      headers: { ...authHeaders(tokens.assignee, ids.wsA), "If-None-Match": etag! },
    });
    assert.equal(sum2.status, 304);

    // Cross-workspace user sees 0 unread
    const otherWsSum = await fetch(`${baseUrl}/api/notifications/summary`, {
      headers: authHeaders(tokens.wsBUser, ids.wsB),
    });
    const otherWsBody = await otherWsSum.json();
    assert.equal(otherWsBody.data.unreadCount, 0);

    // Mark all read
    const readAll = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: "POST",
      headers: authHeaders(tokens.assignee, ids.wsA),
    });
    assert.equal(readAll.status, 200);

    // 90-day read cleanup deletes only old READ notifications
    const oldReadId = uuidv4();
    const oldUnreadId = uuidv4();
    await db.insert(notifications).values([
      {
        id: oldReadId,
        workspaceId: ids.wsA,
        recipientId: ids.assignee,
        type: "task.updated",
        category: "task",
        title: "Old Read",
        readAt: new Date(Date.now() - 95 * 24 * 60 * 60 * 1000),
      },
      {
        id: oldUnreadId,
        workspaceId: ids.wsA,
        recipientId: ids.assignee,
        type: "task.updated",
        category: "task",
        title: "Old Unread",
        readAt: null,
      },
    ]);

    const deleted = await notificationService.clearOldReadNotifications(90);
    assert.equal(deleted, 1);
    const remaining = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(inArray(notifications.id, [oldReadId, oldUnreadId]));
    assert.deepEqual(remaining.map((r) => r.id), [oldUnreadId]);
  });

  test("server-side tab filters, counts, mark-unread & scoped mark-all-read", async () => {
    // Isolate fresh rows for assignee
    await db.delete(notifications).where(
      and(eq(notifications.workspaceId, ids.wsA), eq(notifications.recipientId, ids.assignee)),
    );

    const mentionId = uuidv4();
    const taskId = uuidv4();
    const hrId = uuidv4();
    const annId = uuidv4();

    await db.insert(notifications).values([
      {
        id: mentionId,
        workspaceId: ids.wsA,
        recipientId: ids.assignee,
        type: "task.mention",
        category: "task",
        title: "Mentioned you",
        readAt: null,
      },
      {
        id: taskId,
        workspaceId: ids.wsA,
        recipientId: ids.assignee,
        type: "task.assigned",
        category: "task",
        title: "Assigned task",
        readAt: new Date(),
      },
      {
        id: hrId,
        workspaceId: ids.wsA,
        recipientId: ids.assignee,
        type: "leave.approved",
        category: "hr",
        title: "Leave approved",
        readAt: null,
      },
      {
        id: annId,
        workspaceId: ids.wsA,
        recipientId: ids.assignee,
        type: "company.announcement.normal",
        category: "company",
        title: "Company update",
        readAt: null,
      },
    ]);

    const getTab = async (tab: string) => {
      const res = await fetch(`${baseUrl}/api/notifications?tab=${tab}`, {
        headers: authHeaders(tokens.assignee, ids.wsA),
      });
      assert.equal(res.status, 200);
      return res.json();
    };

    const allRes = await getTab("all");
    assert.equal(allRes.total, 4);
    assert.deepEqual(allRes.counts, {
      all: 4,
      unread: 3,
      mentions: 1,
      tasks: 2,
      hr: 1,
      announcements: 1,
    });

    assert.equal((await getTab("unread")).total, 3);
    assert.equal((await getTab("mentions")).total, 1);
    assert.equal((await getTab("tasks")).total, 2);
    assert.equal((await getTab("hr")).total, 1);
    assert.equal((await getTab("announcements")).total, 1);

    // Cross-workspace user cannot mark assignee's notification unread
    const forbiddenUnread = await fetch(
      `${baseUrl}/api/notifications/${taskId}/unread`,
      { method: "PATCH", headers: authHeaders(tokens.wsBUser, ids.wsB) },
    );
    assert.equal(forbiddenUnread.status, 404);

    // Owner marks read notification back to unread
    const markUnreadRes = await fetch(
      `${baseUrl}/api/notifications/${taskId}/unread`,
      { method: "PATCH", headers: authHeaders(tokens.assignee, ids.wsA) },
    );
    assert.equal(markUnreadRes.status, 200);
    assert.equal((await getTab("unread")).total, 4);

    // Scoped mark-all-read on mentions only marks mention read (leaves other 3 unread)
    const scopedRead = await fetch(`${baseUrl}/api/notifications/read-all`, {
      method: "POST",
      headers: {
        ...authHeaders(tokens.assignee, ids.wsA),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tab: "mentions" }),
    });
    assert.equal(scopedRead.status, 200);
    const afterScoped = await getTab("unread");
    assert.equal(afterScoped.total, 3);
  });
});
