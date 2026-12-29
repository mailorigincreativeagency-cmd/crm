import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import mysql from "mysql2/promise";
import { and, eq, inArray } from "drizzle-orm";

// Must stay strictly isolated from real SMTP
process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST = "mail.invalid.test";
process.env.SMTP_PORT = "465";
process.env.SMTP_USER = "noreply@invalid.test";
process.env.SMTP_PASS = "test-only-no-real-smtp";
process.env.MAIL_FROM_EMAIL = "noreply@invalid.test";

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
  emailLogs,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { EmailOutboxService } from "../src/modules/email/email-outbox.service";
import {
  stripLoneSurrogates,
  toAsciiJsonString,
  truncateSafe,
} from "../src/utils/safeText";
import { parseCommentMentions } from "../src/modules/tasks/comment-mentions";

let server: http.Server;
let baseUrl = "";
const sentEmails: Array<{ to: string[]; subject: string; html: string; text: string }> = [];

const tag = uuidv4().slice(0, 8);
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
  mgr1: uuidv4(),
  emp1: uuidv4(), // assignee on shared task (Team 1)
  emp2: uuidv4(), // creator/participant on shared task? NO — no access to shared task (Team 2)
  empTeam1NoAccess: uuidv4(), // Team 1 member WITHOUT access to shared task
  empMuted: uuidv4(), // Team 1 assignee with task.mention muted
  empOtherTeamViewer: uuidv4(), // Team 2 assignee on shared task
  inactive: uuidv4(),
  wsBUser: uuidv4(),
  sharedTask: uuidv4(),
  secretTask: uuidv4(),
  otherWsTask: uuidv4(),
};

function authHeader(userId: string, workspaceId: string) {
  const { accessToken } = generateTokens({
    userId,
    email: `${userId}@test.local`,
    workspaceId,
    roleId: "test",
  });
  return {
    Authorization: `Bearer ${accessToken}`,
    "x-workspace-id": workspaceId,
    "Content-Type": "application/json",
  };
}

async function api(
  method: string,
  urlPath: string,
  userId: string,
  workspaceId: string,
  body?: unknown,
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: authHeader(userId, workspaceId),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function waitFor<T>(fn: () => Promise<T | null | false>, timeoutMs = 4000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

function hasLoneSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe("Task Comments: emoji, latin1 safety, mentions & privacy", () => {
  before(async () => {
    EmailOutboxService.setSenderForTesting(async (payload) => {
      sentEmails.push({
        to: payload.to.map((r) => r.email),
        subject: payload.subject,
        html: payload.htmlContent,
        text: payload.textContent || "",
      });
      return { messageId: `mock-${uuidv4()}` };
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const pwHash = await argon2.hash("TestPass123!");
    const permNames = ["user_management", "team_management"];
    const existingPerms = await db
      .select({ id: permissions.id, name: permissions.name })
      .from(permissions)
      .where(inArray(permissions.name, permNames));
    const permMap = new Map(existingPerms.map((p) => [p.name, p.id]));
    for (const name of permNames) {
      if (!permMap.has(name)) {
        const pid = uuidv4();
        await db.insert(permissions).values({ id: pid, name, module: "system" });
        permMap.set(name, pid);
      }
    }

    await db.insert(workspaces).values([
      { id: ids.wsA, name: `CM Test A ${tag}`, timezone: "Asia/Kolkata" },
      { id: ids.wsB, name: `CM Test B ${tag}`, timezone: "UTC" },
    ]);

    await db.insert(roles).values([
      { id: ids.roleAdmin, name: `cm_admin_${tag}`, isSystem: false },
      { id: ids.roleMgr, name: `cm_mgr_${tag}`, isSystem: false },
      { id: ids.roleEmp, name: `cm_emp_${tag}`, isSystem: false },
      { id: ids.roleWsB, name: `cm_wsb_${tag}`, isSystem: false },
    ]);

    await db.insert(rolePermissions).values([
      { roleId: ids.roleAdmin, permissionId: permMap.get("user_management")! },
      { roleId: ids.roleMgr, permissionId: permMap.get("team_management")! },
      { roleId: ids.roleWsB, permissionId: permMap.get("user_management")! },
    ]);

    await db.insert(teams).values([
      { id: ids.team1, name: `Alpha ${tag}`, workspaceId: ids.wsA },
      { id: ids.team2, name: `Beta ${tag}`, workspaceId: ids.wsA },
      { id: ids.teamB, name: `OtherWs ${tag}`, workspaceId: ids.wsB },
    ]);

    await db.insert(users).values([
      { id: ids.admin, email: `admin_${tag}@test.local`, name: "Admin One", password: pwHash, isActive: "Active", emailVerified: true },
      { id: ids.mgr1, email: `mgr1_${tag}@test.local`, name: "Manager Alpha", password: pwHash, isActive: "Active", emailVerified: true },
      { id: ids.emp1, email: `emp1_${tag}@test.local`, name: "Rahul Sharma", password: pwHash, isActive: "Active", emailVerified: true },
      { id: ids.emp2, email: `emp2_${tag}@test.local`, name: "Priya Beta", password: pwHash, isActive: "Active", emailVerified: true },
      { id: ids.empTeam1NoAccess, email: `emp1na_${tag}@test.local`, name: "NoAccess Alpha", password: pwHash, isActive: "Active", emailVerified: true },
      { id: ids.empMuted, email: `empm_${tag}@test.local`, name: "Muted Member", password: pwHash, isActive: "Active", emailVerified: true },
      { id: ids.empOtherTeamViewer, email: `empov_${tag}@test.local`, name: "Beta Viewer", password: pwHash, isActive: "Active", emailVerified: true },
      { id: ids.inactive, email: `inact_${tag}@test.local`, name: "Inactive User", password: pwHash, isActive: "Deactivated", emailVerified: true },
      { id: ids.wsBUser, email: `wsb_${tag}@test.local`, name: "Outside WS", password: pwHash, isActive: "Active", emailVerified: true },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), userId: ids.admin, workspaceId: ids.wsA, roleId: ids.roleAdmin, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.mgr1, workspaceId: ids.wsA, roleId: ids.roleMgr, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.emp1, workspaceId: ids.wsA, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.emp2, workspaceId: ids.wsA, roleId: ids.roleEmp, teamId: ids.team2 },
      { id: uuidv4(), userId: ids.empTeam1NoAccess, workspaceId: ids.wsA, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.empMuted, workspaceId: ids.wsA, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.empOtherTeamViewer, workspaceId: ids.wsA, roleId: ids.roleEmp, teamId: ids.team2 },
      { id: uuidv4(), userId: ids.inactive, workspaceId: ids.wsA, roleId: ids.roleEmp, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.wsBUser, workspaceId: ids.wsB, roleId: ids.roleWsB, teamId: ids.teamB },
    ]);

    await db.insert(notificationPreferences).values({
      id: uuidv4(),
      workspaceId: ids.wsA,
      userId: ids.empMuted,
      type: "task.mention",
      inAppEnabled: false,
      emailMode: "off",
    });

    await db.insert(tasks).values([
      {
        id: ids.sharedTask,
        title: `Budget Launch ${tag}`,
        workspaceId: ids.wsA,
        teamId: ids.team1,
        assigneeId: ids.emp1,
        createdById: ids.admin,
        status: "TODO",
        priority: "HIGH",
      },
      {
        id: ids.secretTask,
        title: `Executive Confidential ${tag}`,
        workspaceId: ids.wsA,
        teamId: ids.team2,
        assigneeId: ids.admin,
        createdById: ids.admin,
        status: "IN_PROGRESS",
        priority: "URGENT",
      },
      {
        id: ids.otherWsTask,
        title: `Workspace B Secret ${tag}`,
        workspaceId: ids.wsB,
        teamId: ids.teamB,
        assigneeId: ids.wsBUser,
        createdById: ids.wsBUser,
        status: "TODO",
        priority: "LOW",
      },
    ]);

    await db.insert(taskAssignees).values([
      { id: uuidv4(), taskId: ids.sharedTask, userId: ids.emp1 },
      { id: uuidv4(), taskId: ids.sharedTask, userId: ids.empMuted },
      { id: uuidv4(), taskId: ids.sharedTask, userId: ids.empOtherTeamViewer },
    ]);
  });

  after(async () => {
    EmailOutboxService.setSenderForTesting(null);
    await db.delete(emailOutbox).where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(emailLogs).where(inArray(emailLogs.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notifications).where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notificationPreferences).where(inArray(notificationPreferences.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(taskComments).where(inArray(taskComments.taskId, [ids.sharedTask, ids.secretTask, ids.otherWsTask]));
    await db.delete(tasks).where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
    await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [ids.roleAdmin, ids.roleMgr, ids.roleEmp, ids.roleWsB]));
    await db.delete(roles).where(inArray(roles.id, [ids.roleAdmin, ids.roleMgr, ids.roleEmp, ids.roleWsB]));
    await db.delete(users).where(
      inArray(users.id, [
        ids.admin,
        ids.mgr1,
        ids.emp1,
        ids.emp2,
        ids.empTeam1NoAccess,
        ids.empMuted,
        ids.empOtherTeamViewer,
        ids.inactive,
        ids.wsBUser,
      ]),
    );
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("unit: safe text truncation, lone surrogate stripping, ASCII JSON, mention parsing", () => {
    const withLone = `hi\uD83Dthere\uDC00!`;
    assert.equal(stripLoneSurrogates(withLone), "hithere!");

    const emojiBoundary = `${"a".repeat(176)}👍${"b".repeat(20)}`;
    const truncated = truncateSafe(emojiBoundary, 180, "...");
    assert.ok(truncated.length <= 180);
    assert.equal(hasLoneSurrogate(truncated), false);

    const asciiJson = toAsciiJsonString({ comment: "Hello 👍 ₹ नमस्ते" });
    assert.equal(/^[\x00-\x7F]*$/.test(asciiJson), true);
    assert.deepEqual(JSON.parse(asciiJson), { comment: "Hello 👍 ₹ नमस्ते" });

    const parsed = parseCommentMentions(
      `@[user:${ids.emp1}] @[user:${ids.emp1.toUpperCase()}] @[team:${ids.team1}] #[task:${ids.secretTask}] mail@everyone.com @everyone`,
    );
    assert.deepEqual(parsed.userIds, [ids.emp1.toLowerCase()]);
    assert.deepEqual(parsed.teamIds, [ids.team1.toLowerCase()]);
    assert.deepEqual(parsed.taskIds, [ids.secretTask.toLowerCase()]);
    assert.equal(parsed.hasEveryone, true);
  });

  test("migration 0019 & rollback on live-matching latin1 tables with FKs", async () => {
    const conn = await mysql.createConnection({
      uri: process.env.DATABASE_URL,
      charset: "utf8mb4",
    });
    const p = `tcm_${tag}_`;
    const sql0019 = fs
      .readFileSync(path.join(__dirname, "../drizzle/0019_task_comments_utf8mb4.sql"), "utf8")
      .replace(/`task_comments`/g, `\`${p}task_comments\``);
    const sqlRollback = fs
      .readFileSync(path.join(__dirname, "../drizzle/rollback_0019_task_comments_utf8mb4.sql"), "utf8")
      .replace(/`task_comments`/g, `\`${p}task_comments\``);

    try {
      await conn.query(
        `CREATE TABLE \`${p}users\` (id varchar(36) NOT NULL PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci`,
      );
      await conn.query(
        `CREATE TABLE \`${p}tasks\` (id varchar(36) NOT NULL PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci`,
      );
      await conn.query(`
        CREATE TABLE \`${p}task_comments\` (
          id varchar(36) NOT NULL PRIMARY KEY,
          task_id varchar(36) NOT NULL,
          user_id varchar(36) NOT NULL,
          content text NOT NULL,
          CONSTRAINT \`${p}fk_task\` FOREIGN KEY (task_id) REFERENCES \`${p}tasks\` (id) ON DELETE CASCADE,
          CONSTRAINT \`${p}fk_user\` FOREIGN KEY (user_id) REFERENCES \`${p}users\` (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci
      `);
      await conn.query(
        `CREATE TABLE \`${p}activity_logs\` (
          id bigint AUTO_INCREMENT PRIMARY KEY,
          action_title varchar(500) NOT NULL,
          details longtext
        ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci`,
      );

      await conn.query(`INSERT INTO \`${p}users\` (id) VALUES ('u1')`);
      await conn.query(`INSERT INTO \`${p}tasks\` (id) VALUES ('t1')`);

      // Before 0019: 4-byte emoji MUST fail on strict latin1 table
      await conn.query("SET SESSION sql_mode = CONCAT(@@sql_mode, ',STRICT_TRANS_TABLES')");
      await assert.rejects(
        () =>
          conn.query(
            `INSERT INTO \`${p}task_comments\` (id, task_id, user_id, content) VALUES ('c0', 't1', 'u1', ?)`,
            ["Hi 👍 ₹ नमस्ते"],
          ),
      );

      // Apply exact 0019 SQL
      await conn.query(sql0019);

      // Verify ONLY content changed to utf8mb4; ID/FK columns stayed latin1
      const [cols]: any = await conn.query(
        `SELECT COLUMN_NAME, CHARACTER_SET_NAME, COLLATION_NAME
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [`${p}task_comments`],
      );
      const colMap = new Map<string, any>(cols.map((c: any) => [c.COLUMN_NAME, c]));
      assert.equal(colMap.get("id")?.COLLATION_NAME, "latin1_swedish_ci");
      assert.equal(colMap.get("task_id")?.COLLATION_NAME, "latin1_swedish_ci");
      assert.equal(colMap.get("user_id")?.COLLATION_NAME, "latin1_swedish_ci");
      assert.equal(colMap.get("content")?.COLLATION_NAME, "utf8mb4_unicode_ci");

      // Both FKs still intact
      const [fks]: any = await conn.query(
        `SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS
         WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [`${p}task_comments`],
      );
      assert.equal(fks.length, 2);

      // Full emoji + ZWJ + flag + INR + Hindi round-trips cleanly
      const rich = "Great job! 👍🎉👨‍👩‍👧‍👦🇮🇳 Budget ₹25,000 नमस्ते";
      await conn.query(
        `INSERT INTO \`${p}task_comments\` (id, task_id, user_id, content) VALUES ('c1', 't1', 'u1', ?)`,
        [rich],
      );
      const [saved]: any = await conn.query(
        `SELECT content FROM \`${p}task_comments\` WHERE id = 'c1'`,
      );
      assert.equal(saved[0].content, rich);

      // Worst-case latin1 activity_logs.details accepts ASCII-escaped JSON and decodes cleanly
      const escaped = toAsciiJsonString({ comment: rich });
      await conn.query(
        `INSERT INTO \`${p}activity_logs\` (action_title, details) VALUES (?, ?)`,
        ['commented on "Budget INR 25,000 ?"', escaped],
      );
      const [act]: any = await conn.query(`SELECT details FROM \`${p}activity_logs\` LIMIT 1`);
      assert.deepEqual(JSON.parse(act[0].details), { comment: rich });

      // Check pre-rollback lossy row detector finds the emoji/INR/Hindi row
      const [lossCheck]: any = await conn.query(
        `SELECT COUNT(*) AS will_lose_chars
         FROM \`${p}task_comments\`
         WHERE content <> (CONVERT(CONVERT(content USING latin1) USING utf8mb4) COLLATE utf8mb4_unicode_ci)`,
      );
      assert.equal(Number(lossCheck[0]?.will_lose_chars), 1);

      // Under STRICT_TRANS_TABLES, rollback refuses while emoji rows exist
      await assert.rejects(() => conn.query(sqlRollback));

      // Remove emoji row, keep an ASCII row, then rollback cleanly
      await conn.query(`DELETE FROM \`${p}task_comments\` WHERE id = 'c1'`);
      await conn.query(
        `INSERT INTO \`${p}task_comments\` (id, task_id, user_id, content) VALUES ('c2', 't1', 'u1', 'Plain ASCII comment')`,
      );
      await conn.query(sqlRollback);
      const [colsAfterRollback]: any = await conn.query(
        `SELECT COLUMN_NAME, COLLATION_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'content'`,
        [`${p}task_comments`],
      );
      assert.equal(colsAfterRollback[0]?.COLLATION_NAME, "latin1_swedish_ci");
      const [kept]: any = await conn.query(
        `SELECT content FROM \`${p}task_comments\` WHERE id = 'c2'`,
      );
      assert.equal(kept[0].content, "Plain ASCII comment");
    } finally {
      await conn.query(`DROP TABLE IF EXISTS \`${p}activity_logs\``);
      await conn.query(`DROP TABLE IF EXISTS \`${p}task_comments\``);
      await conn.query(`DROP TABLE IF EXISTS \`${p}tasks\``);
      await conn.query(`DROP TABLE IF EXISTS \`${p}users\``);
      await conn.end();
    }
  });

  test("autocomplete: @ shows all active members with hasTaskAccess flag, @everyone gated, # respects visibility", async () => {
    // Admin sees all active wsA members (no inactive, no wsB) + @everyone + both teams
    const adminAt = await api(
      "GET",
      `/api/tasks/${ids.sharedTask}/mention-suggestions?trigger=@&q=`,
      ids.admin,
      ids.wsA,
    );
    assert.equal(adminAt.status, 200);
    const adminUsers: any[] = adminAt.json.data.users;
    assert.ok(adminUsers.some((u) => u.id === ids.emp1 && u.hasTaskAccess === true));
    assert.ok(adminUsers.some((u) => u.id === ids.emp2 && u.hasTaskAccess === false));
    assert.ok(!adminUsers.some((u) => u.id === ids.inactive));
    assert.ok(!adminUsers.some((u) => u.id === ids.wsBUser));
    assert.equal(adminAt.json.data.everyone?.scope, "workspace");
    assert.equal(adminAt.json.data.teams.length, 2);

    // Team Manager sees @everyone with team scope, and only own team
    const mgrAt = await api(
      "GET",
      `/api/tasks/${ids.sharedTask}/mention-suggestions?trigger=@&q=`,
      ids.mgr1,
      ids.wsA,
    );
    assert.equal(mgrAt.status, 200);
    assert.equal(mgrAt.json.data.everyone?.scope, "team");
    assert.deepEqual(
      mgrAt.json.data.teams.map((t: any) => t.id),
      [ids.team1],
    );

    // Employee does NOT get @everyone option
    const empAt = await api(
      "GET",
      `/api/tasks/${ids.sharedTask}/mention-suggestions?trigger=@&q=`,
      ids.emp1,
      ids.wsA,
    );
    assert.equal(empAt.status, 200);
    assert.equal(empAt.json.data.everyone, null);

    // #task: Admin sees both wsA tasks (not wsB); Employee sees only sharedTask (not secretTask)
    const adminHash = await api(
      "GET",
      `/api/tasks/${ids.sharedTask}/mention-suggestions?trigger=%23&q=${tag}`,
      ids.admin,
      ids.wsA,
    );
    assert.equal(adminHash.status, 200);
    const adminTaskIds = adminHash.json.data.tasks.map((t: any) => t.id);
    assert.ok(adminTaskIds.includes(ids.sharedTask));
    assert.ok(adminTaskIds.includes(ids.secretTask));
    assert.ok(!adminTaskIds.includes(ids.otherWsTask));

    const empHash = await api(
      "GET",
      `/api/tasks/${ids.sharedTask}/mention-suggestions?trigger=%23&q=${tag}`,
      ids.emp1,
      ids.wsA,
    );
    assert.equal(empHash.status, 200);
    const empTaskIds = empHash.json.data.tasks.map((t: any) => t.id);
    assert.ok(empTaskIds.includes(ids.sharedTask));
    assert.ok(!empTaskIds.includes(ids.secretTask));
    assert.ok(!empTaskIds.includes(ids.otherWsTask));
  });

  test("comment emoji, mention dedupe, hidden #task redaction, non-viewer blocked, preferences & activity log", async () => {
    // Admin posts comment with emoji, INR, Hindi, XSS text, duplicate mentions,
    // a non-viewer (emp2), a muted assignee (empMuted), a team (@team1), @everyone, and #secretTask
    const rawContent = [
      `Hi @[user:${ids.emp1}] @[user:${ids.emp1}] @[user:${ids.emp2}] @[user:${ids.empMuted}] @[user:${ids.admin}]`,
      `@[team:${ids.team1}] @everyone please check #[task:${ids.secretTask}]`,
      `Budget ₹12,500 नमस्ते 👍🎉 <script>alert(1)</script>`,
    ].join(" ");

    const createRes = await api(
      "POST",
      `/api/tasks/${ids.sharedTask}/comments`,
      ids.admin,
      ids.wsA,
      { content: rawContent },
    );
    assert.equal(createRes.status, 201);
    const commentId = createRes.json.data.id;
    assert.equal(createRes.json.data.canUseEveryone, true);
    assert.ok(createRes.json.data.mentions.tasks[ids.secretTask.toLowerCase()]);

    // Wait for async notifications to finish
    await waitFor(async () => {
      const rows = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, ids.wsA),
            eq(notifications.entityId, ids.sharedTask),
          ),
        );
      return rows.length >= 2 ? rows : false;
    });
    // Small settle so any unintended duplicate would also have inserted
    await new Promise((r) => setTimeout(r, 250));

    const notifRows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.entityId, ids.sharedTask),
        ),
      );

    const byRecipient = new Map<string, typeof notifRows>();
    for (const r of notifRows) {
      if (!byRecipient.has(r.recipientId)) byRecipient.set(r.recipientId, []);
      byRecipient.get(r.recipientId)!.push(r);
    }

    // 1. Author (admin) never notified
    assert.equal(byRecipient.get(ids.admin)?.length ?? 0, 0);
    // 2. Non-viewers (emp2, empTeam1NoAccess) never notified & still 403 on task
    assert.equal(byRecipient.get(ids.emp2)?.length ?? 0, 0);
    assert.equal(byRecipient.get(ids.empTeam1NoAccess)?.length ?? 0, 0);
    const emp2Access = await api("GET", `/api/tasks/${ids.sharedTask}`, ids.emp2, ids.wsA);
    assert.equal(emp2Access.status, 403);
    // 3. Muted assignee (task.mention inAppEnabled: false, emailMode: off) gets 0 rows
    assert.equal(byRecipient.get(ids.empMuted)?.length ?? 0, 0);
    // 4. emp1 (assignee + @user + @team1 + @everyone) gets EXACTLY 1 task.mention notification
    const emp1Notifs = byRecipient.get(ids.emp1) || [];
    assert.equal(emp1Notifs.length, 1);
    assert.equal(emp1Notifs[0].type, "task.mention");
    assert.ok(!String(emp1Notifs[0].body).includes(ids.secretTask));
    assert.ok(!String(emp1Notifs[0].body).includes(`Executive Confidential ${tag}`));
    assert.ok(String(emp1Notifs[0].body).includes("Restricted task"));
    // 5. empOtherTeamViewer (assignee on Beta, covered by Admin's @everyone) gets EXACTLY 1 task.mention
    const empOvNotifs = byRecipient.get(ids.empOtherTeamViewer) || [];
    assert.equal(empOvNotifs.length, 1);
    assert.equal(empOvNotifs[0].type, "task.mention");

    // 6. Verify email_outbox queued immediate email for emp1 with escaped XSS and emoji intact
    const outboxRows = await db
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.workspaceId, ids.wsA),
          eq(emailOutbox.recipientUserId, ids.emp1),
          eq(emailOutbox.kind, "task.mention"),
        ),
      );
    assert.equal(outboxRows.length, 1);
    assert.ok(outboxRows[0].htmlBody.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!outboxRows[0].htmlBody.includes("<script>alert(1)</script>"));
    assert.ok(!outboxRows[0].htmlBody.includes(`Executive Confidential ${tag}`));
    assert.ok(outboxRows[0].htmlBody.includes("Restricted task"));
    assert.equal(hasLoneSurrogate(outboxRows[0].subject), false);

    // 7. Read comments as emp1: secret task title AND UUID must be redacted!
    const empComments = await api(
      "GET",
      `/api/tasks/${ids.sharedTask}/comments`,
      ids.emp1,
      ids.wsA,
    );
    assert.equal(empComments.status, 200);
    const seenByEmp = empComments.json.data.find((c: any) => c.id === commentId);
    assert.ok(seenByEmp);
    assert.ok(!seenByEmp.content.includes(ids.secretTask));
    assert.ok(seenByEmp.content.includes("#[task:restricted]"));
    assert.ok(!seenByEmp.plainContent.includes(`Executive Confidential ${tag}`));
    assert.ok(seenByEmp.plainContent.includes("Restricted task"));
    assert.equal(seenByEmp.mentions.tasks[ids.secretTask.toLowerCase()], undefined);

    // 8. Activity timeline also preserves task title in action_title & redacts secret task for emp1
    const empAct = await api(
      "GET",
      `/api/tasks/${ids.sharedTask}/activity`,
      ids.emp1,
      ids.wsA,
    );
    assert.equal(empAct.status, 200);
    const commentAct = empAct.json.data.find((a: any) => a.action === "Comment");
    assert.ok(commentAct);
    assert.ok(commentAct.actionTitle.includes(`Budget Launch ${tag}`));
    assert.ok(!String(commentAct.details.comment).includes(`Executive Confidential ${tag}`));
    assert.ok(!String(commentAct.details.commentRaw).includes(ids.secretTask));
  });

  test("employee literal @everyone does NOT broadcast & validation rejects bad input", async () => {
    const beforeCount = (
      await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, ids.wsA),
            eq(notifications.entityId, ids.sharedTask),
          ),
        )
    ).length;

    const empRes = await api(
      "POST",
      `/api/tasks/${ids.sharedTask}/comments`,
      ids.emp1,
      ids.wsA,
      { content: "Hello @everyone please check 👍" },
    );
    assert.equal(empRes.status, 201);
    assert.equal(empRes.json.data.canUseEveryone, false);

    await new Promise((r) => setTimeout(r, 350));

    const afterRows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.entityId, ids.sharedTask),
        ),
      );
    // Should only generate task.comment for participants (admin + empMuted + empOtherTeamViewer),
    // zero task.mention rows triggered by employee's literal @everyone!
    const newRows = afterRows.slice(beforeCount);
    assert.ok(newRows.every((r) => r.type !== "task.mention" || r.actorId !== ids.emp1));
    const empMentionRows = afterRows.filter(
      (r) => r.actorId === ids.emp1 && r.type === "task.mention",
    );
    assert.equal(empMentionRows.length, 0);

    // Non-participant empTeam1NoAccess must NOT be notified by emp1's @everyone
    const naByEmp1 = afterRows.filter(
      (r) => r.actorId === ids.emp1 && r.recipientId === ids.empTeam1NoAccess,
    );
    assert.equal(naByEmp1.length, 0);

    // Validation checks
    const emptyRes = await api(
      "POST",
      `/api/tasks/${ids.sharedTask}/comments`,
      ids.emp1,
      ids.wsA,
      { content: "   " },
    );
    assert.equal(emptyRes.status, 400);

    const tooLong = await api(
      "POST",
      `/api/tasks/${ids.sharedTask}/comments`,
      ids.emp1,
      ids.wsA,
      { content: "x".repeat(4001) },
    );
    assert.equal(tooLong.status, 400);

    // Cross-workspace access rejected
    const crossWs = await api(
      "POST",
      `/api/tasks/${ids.otherWsTask}/comments`,
      ids.admin,
      ids.wsA,
      { content: "sneak" },
    );
    assert.equal(crossWs.status, 404);
  });

  test("team manager @everyone notifies ONLY own team viewers", async () => {
    const mgrRes = await api(
      "POST",
      `/api/tasks/${ids.sharedTask}/comments`,
      ids.mgr1,
      ids.wsA,
      { content: "Team update @everyone 🚀" },
    );
    assert.equal(mgrRes.status, 201);
    assert.equal(mgrRes.json.data.canUseEveryone, true);

    await waitFor(async () => {
      const rows = await db
        .select()
        .from(notifications)
        .where(
          and(
            eq(notifications.workspaceId, ids.wsA),
            eq(notifications.actorId, ids.mgr1),
            eq(notifications.entityId, ids.sharedTask),
          ),
        );
      return rows.length >= 2 ? rows : false;
    });
    await new Promise((r) => setTimeout(r, 200));

    const mgrNotifs = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, ids.wsA),
          eq(notifications.actorId, ids.mgr1),
          eq(notifications.entityId, ids.sharedTask),
        ),
      );
    const byUser = new Map(mgrNotifs.map((r) => [r.recipientId, r]));
    // emp1 (Team 1 viewer) gets task.mention
    assert.equal(byUser.get(ids.emp1)?.type, "task.mention");
    // empTeam1NoAccess (Team 1 NON-viewer) gets NOTHING
    assert.equal(byUser.get(ids.empTeam1NoAccess), undefined);
    // empOtherTeamViewer (Team 2 assignee/participant) gets task.comment, NOT task.mention!
    assert.equal(byUser.get(ids.empOtherTeamViewer)?.type, "task.comment");
  });
});
