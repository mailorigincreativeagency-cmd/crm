import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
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
import { config } from "../src/config/index";
import {
  workspaces,
  users,
  roles,
  permissions,
  rolePermissions,
  workspaceMembers,
  emailOutbox,
  emailLogs,
  cronLocks,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { loadAppEnv, parseHtaccessSetEnv } from "../src/utils/loadEnv";
import {
  formatCronError,
  sanitizeLogText,
  writeCronLog,
} from "../src/utils/cronLogger";
import {
  EmailOutboxService,
  emailOutboxService,
} from "../src/modules/email/email-outbox.service";
import { EmailService } from "../src/modules/auth/email.service";

let server: http.Server;
let baseUrl = "";
let createdTablesByTest = false;

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  adminRole: uuidv4(),
  empRole: uuidv4(),
  adminA: uuidv4(),
  activeEmp: uuidv4(),
  inactiveEmp: uuidv4(),
  otherWsEmp: uuidv4(),
};

const tokens = {
  adminA: "",
  activeEmp: "",
  adminB: "",
};

const createdPermIds: string[] = [];
let parkedPendingRows: Array<{ id: string; nextAttemptAt: Date }> = [];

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
    module: "admin",
  });
  createdPermIds.push(id);
  return id;
}

function splitSqlStatements(rawSql: string): string[] {
  return rawSql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

before(async () => {
  // Check if tables already exist; if not, run the real 0012 migration SQL and drop in after()
  const [existingTables] = (await db.execute(
    sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('email_outbox', 'cron_locks')`,
  )) as any;
  if (!existingTables || existingTables.length < 2) {
    const upSql = fs.readFileSync(
      path.resolve(__dirname, "../drizzle/0012_email_outbox_and_cron.sql"),
      "utf8",
    );
    for (const stmt of splitSqlStatements(upSql)) {
      await db.execute(sql.raw(stmt));
    }
    createdTablesByTest = true;
  }

  // Ignore any pre-existing local pending rows so tests (and cron-runner) never claim/send them
  parkedPendingRows = await db
    .select({ id: emailOutbox.id, nextAttemptAt: emailOutbox.nextAttemptAt })
    .from(emailOutbox)
    .where(eq(emailOutbox.status, "pending"));
  if (parkedPendingRows.length > 0) {
    const parkedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db
      .update(emailOutbox)
      .set({ nextAttemptAt: parkedUntil })
      .where(
        inArray(
          emailOutbox.id,
          parkedPendingRows.map((r) => r.id),
        ),
      );
  }

  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Outbox Test WS A", timezone: "UTC" },
    { id: ids.wsB, name: "Outbox Test WS B", timezone: "UTC" },
  ]);

  const userMgmtPerm = await ensurePerm("user_management");

  await db.insert(roles).values([
    { id: ids.adminRole, name: `OutAdm-${ids.adminRole.slice(0, 6)}`, isSystem: false },
    { id: ids.empRole, name: `OutEmp-${ids.empRole.slice(0, 6)}`, isSystem: false },
  ]);

  await db.insert(rolePermissions).values([
    { roleId: ids.adminRole, permissionId: userMgmtPerm },
  ]);

  const pwdHash = await argon2.hash("TestPass123!");
  await db.insert(users).values([
    {
      id: ids.adminA,
      email: `adm-${ids.adminA.slice(0, 6)}@test.local`,
      name: "Admin A",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.activeEmp,
      email: `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      name: "Active Emp",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.inactiveEmp,
      email: `ina-${ids.inactiveEmp.slice(0, 6)}@test.local`,
      name: "Inactive Emp",
      password: pwdHash,
      emailVerified: true,
      isActive: "Deactivated",
    },
    {
      id: ids.otherWsEmp,
      email: `oth-${ids.otherWsEmp.slice(0, 6)}@test.local`,
      name: "Other WS User",
      password: pwdHash,
      emailVerified: true,
      isActive: "Active",
    },
  ]);

  await db.insert(workspaceMembers).values([
    { id: uuidv4(), userId: ids.adminA, workspaceId: ids.wsA, roleId: ids.adminRole },
    { id: uuidv4(), userId: ids.activeEmp, workspaceId: ids.wsA, roleId: ids.empRole },
    { id: uuidv4(), userId: ids.inactiveEmp, workspaceId: ids.wsA, roleId: ids.empRole },
    { id: uuidv4(), userId: ids.otherWsEmp, workspaceId: ids.wsB, roleId: ids.adminRole },
  ]);

  tokens.adminA = generateTokens({
    userId: ids.adminA,
    email: `adm-${ids.adminA.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.adminRole,
  }).accessToken;
  tokens.activeEmp = generateTokens({
    userId: ids.activeEmp,
    email: `act-${ids.activeEmp.slice(0, 6)}@test.local`,
    workspaceId: ids.wsA,
    roleId: ids.empRole,
  }).accessToken;
  tokens.adminB = generateTokens({
    userId: ids.otherWsEmp,
    email: `oth-${ids.otherWsEmp.slice(0, 6)}@test.local`,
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
  EmailOutboxService.setSenderForTesting(null);
  config.smtp.maxPerHour = 100;
  config.smtp.sendDelayMs = 0;
  await db.delete(emailOutbox).where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(emailOutbox).where(eq(emailOutbox.recipientUserId, ids.activeEmp));
  await db.delete(emailLogs).where(inArray(emailLogs.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(cronLocks).where(eq(cronLocks.jobName, "email_worker"));
});

after(async () => {
  EmailOutboxService.setSenderForTesting(null);
  await new Promise<void>((resolve) => server?.close(() => resolve()));

  await db.delete(emailOutbox).where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(emailOutbox).where(eq(emailOutbox.recipientUserId, ids.activeEmp));
  await db.delete(emailLogs).where(inArray(emailLogs.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(users).where(
    inArray(users.id, [ids.adminA, ids.activeEmp, ids.inactiveEmp, ids.otherWsEmp]),
  );
  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [ids.adminRole, ids.empRole]));
  await db.delete(roles).where(inArray(roles.id, [ids.adminRole, ids.empRole]));
  if (createdPermIds.length > 0) {
    await db.delete(permissions).where(inArray(permissions.id, createdPermIds));
  }
  await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));

  if (createdTablesByTest) {
    const downSql = fs.readFileSync(
      path.resolve(__dirname, "../drizzle/rollback_0012_email_outbox_and_cron.sql"),
      "utf8",
    );
    for (const stmt of splitSqlStatements(downSql)) {
      await db.execute(sql.raw(stmt));
    }
  }

  if (parkedPendingRows.length > 0) {
    for (const row of parkedPendingRows) {
      await db
        .update(emailOutbox)
        .set({ nextAttemptAt: row.nextAttemptAt })
        .where(eq(emailOutbox.id, row.id));
    }
    parkedPendingRows = [];
  }

  await (db as any).$client?.end?.();
});

describe("Phase 1A: Persistent Email Outbox, server Env Loader & Rotated Logs", () => {
  test("parses server .htaccess SetEnv directives and fails loudly listing missing names without values", () => {
    const parsed = parseHtaccessSetEnv(`
      # Comment line
      SetEnv DB_HOST "127.0.0.1"
      SetEnv SMTP_PASS 'super\\"quoted'
      SetEnv MAIL_MAX_PER_HOUR 50
    `);
    assert.equal(parsed.DB_HOST, "127.0.0.1");
    assert.equal(parsed.MAIL_MAX_PER_HOUR, "50");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tf-env-"));
    try {
      fs.writeFileSync(
        path.join(tmpDir, ".htaccess"),
        `SetEnv DB_HOST "localhost"\nSetEnv DB_USER "app"\nSetEnv DB_NAME "db"\n`,
      );
      const fakeEnv: NodeJS.ProcessEnv = {};
      const res = loadAppEnv({ appRoot: tmpDir, env: fakeEnv });
      assert.equal(res.ok, false);
      assert.ok(res.missing.includes("SMTP_PASS"));
      assert.ok(res.missing.includes("JWT_SECRET"));
      assert.equal(res.missing.includes("DATABASE_URL (or DB_HOST, DB_USER, DB_NAME)"), false);
      assert.ok(res.loadedSources.includes(".htaccess(SetEnv)"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("cronLogger scrubs secrets/tokens and rotates at maxBytes", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tf-log-"));
    try {
      const scrubbed = sanitizeLogText(
        "Failed for https://app.example/reset-password?token=SECRET123 pass=MYPASS Bearer abcdef.12345",
      );
      assert.ok(!scrubbed.includes("SECRET123"));
      assert.ok(!scrubbed.includes("MYPASS"));
      assert.ok(!scrubbed.includes("abcdef.12345"));

      for (let i = 0; i < 6; i += 1) {
        writeCronLog("email_worker", "ok", `line_${i}_` + "x".repeat(60), {
          logDir: tmpDir,
          maxBytes: 120,
          maxBackups: 2,
          echo: false,
        });
      }
      assert.ok(fs.existsSync(path.join(tmpDir, "cron.log")));
      assert.ok(fs.existsSync(path.join(tmpDir, "cron.log.1")));
      assert.ok(fs.existsSync(path.join(tmpDir, "cron.log.2")));
      assert.equal(fs.existsSync(path.join(tmpDir, "cron.log.3")), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("blocks inactive and out-of-workspace recipients at enqueue and pre-send", async () => {
    const sentTo: string[] = [];
    EmailOutboxService.setSenderForTesting(async (p) => {
      sentTo.push(p.to[0].email);
      return { messageId: "m-1" };
    });

    // 1. Inactive user rejected at enqueue
    const inaRes = await emailOutboxService.enqueue({
      workspaceId: ids.wsA,
      senderId: ids.adminA,
      recipientUserId: ids.inactiveEmp,
      recipientEmail: `ina-${ids.inactiveEmp.slice(0, 6)}@test.local`,
      kind: "task.assigned",
      subject: "Hello Inactive",
      htmlBody: "<p>Nope</p>",
    });
    assert.equal(inaRes.queued, false);
    assert.equal(inaRes.reason, "recipient_ineligible");

    // 2. User from another workspace rejected at enqueue
    const othRes = await emailOutboxService.enqueue({
      workspaceId: ids.wsA,
      senderId: ids.adminA,
      recipientUserId: ids.otherWsEmp,
      recipientEmail: `oth-${ids.otherWsEmp.slice(0, 6)}@test.local`,
      kind: "task.assigned",
      subject: "Hello Cross WS",
      htmlBody: "<p>Nope</p>",
    });
    assert.equal(othRes.queued, false);
    assert.equal(othRes.reason, "recipient_ineligible");

    // 3. Active user enqueued, then deactivated BEFORE cron runs -> cancelled & body cleared
    const okRes = await emailOutboxService.enqueue({
      workspaceId: ids.wsA,
      senderId: ids.adminA,
      recipientUserId: ids.activeEmp,
      recipientEmail: `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      kind: "task.assigned",
      subject: "Should Cancel Before Send",
      htmlBody: "<p>Secret Body</p>",
    });
    assert.equal(okRes.queued, true);

    await db.update(users).set({ isActive: "Deactivated" }).where(eq(users.id, ids.activeEmp));
    try {
      const workerRes = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(workerRes.cancelled, 1);
      assert.equal(workerRes.sent, 0);
      assert.equal(sentTo.length, 0);

      const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, okRes.id!));
      assert.equal(row.status, "cancelled");
      assert.equal(row.htmlBody, "");
    } finally {
      await db.update(users).set({ isActive: "Active" }).where(eq(users.id, ids.activeEmp));
    }
  });

  test("dedupe_key prevents duplicates, counts processing in hourly limit, and retries with backoff", async () => {
    const baseline = (await emailOutboxService.getHourlyUsage()).used;
    config.smtp.maxPerHour = baseline + 2;

    // Duplicate dedupe_key ignored
    const first = await emailOutboxService.enqueue({
      workspaceId: ids.wsA,
      senderId: ids.adminA,
      recipientUserId: ids.activeEmp,
      recipientEmail: `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      kind: "task.assigned",
      subject: "First",
      htmlBody: "<p>One</p>",
      dedupeKey: `dedupe-${ids.wsA}`,
    });
    const dup = await emailOutboxService.enqueue({
      workspaceId: ids.wsA,
      senderId: ids.adminA,
      recipientUserId: ids.activeEmp,
      recipientEmail: `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      kind: "task.assigned",
      subject: "Duplicate",
      htmlBody: "<p>Two</p>",
      dedupeKey: `dedupe-${ids.wsA}`,
    });
    assert.equal(first.queued, true);
    assert.equal(dup.queued, false);
    assert.equal(dup.reason, "duplicate");

    // Ensure "First" is unambiguously older than "Second Queued" (MySQL TIMESTAMP has 1s precision)
    await db
      .update(emailOutbox)
      .set({ nextAttemptAt: new Date(Date.now() - 10_000) })
      .where(eq(emailOutbox.id, first.id!));

    // Seed one currently `processing` row -> counts toward MAIL_MAX_PER_HOUR = 2 (leaving only 1 slot!)
    await db.insert(emailOutbox).values({
      id: uuidv4(),
      workspaceId: ids.wsA,
      recipientEmail: "inflight@test.local",
      kind: "email_center.single",
      subject: "In flight",
      htmlBody: "<p>Processing</p>",
      textBody: "Processing",
      status: "processing",
      lockedAt: new Date(),
      lockedBy: "other-worker",
    });

    await emailOutboxService.enqueue({
      workspaceId: ids.wsA,
      senderId: ids.adminA,
      recipientUserId: ids.activeEmp,
      recipientEmail: `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      kind: "task.assigned",
      subject: "Second Queued",
      htmlBody: "<p>Three</p>",
    });

    const usage = await emailOutboxService.getHourlyUsage();
    assert.equal(usage.used, baseline + 1, "Currently processing email MUST count toward hourly limit");
    assert.equal(usage.remaining, 1);

    const attempted: string[] = [];
    EmailOutboxService.setSenderForTesting(async (p) => {
      attempted.push(p.subject);
      if (p.subject === "First") {
        const tempErr: any = new Error("421 Try again later");
        tempErr.responseCode = 421;
        throw tempErr;
      }
      return { messageId: "ok-2" };
    });

    const res = await emailOutboxService.processPendingBatch({ skipLock: true });
    assert.equal(res.claimed, 1, "Worker must respect remaining quota of 1 when another row is processing");
    assert.equal(res.retried, 1);
    assert.deepEqual(attempted, ["First"]);

    const [retriedRow] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, first.id!));
    assert.equal(retriedRow.status, "pending");
    assert.equal(retriedRow.attempts, 1);
    assert.ok(retriedRow.nextAttemptAt.getTime() > Date.now() + 60_000, "Expected backoff delay");
  });

  test("password reset, verification & onboarding send immediately, count toward quota, and store NO tokens", async () => {
    const baseline = (await emailOutboxService.getHourlyUsage()).used;
    const sentPayloads: any[] = [];
    EmailOutboxService.setSenderForTesting(async (p) => {
      sentPayloads.push(p);
      return { messageId: "auth-msg-1" };
    });

    const mailSvc = new EmailService();
    const secretToken = "TOP_SECRET_RESET_TOKEN_XYZ_987";
    const tempPassword = "TEMP_PASSWORD_ABC_123";

    await mailSvc.sendPasswordResetEmail(
      `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      "Active Emp",
      secretToken,
      { userId: ids.activeEmp },
    );
    await mailSvc.sendOnboardingEmail(
      `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      "Active Emp",
      tempPassword,
      "WS A",
      { workspaceId: ids.wsA, senderId: ids.adminA, userId: ids.activeEmp },
    );

    assert.equal(sentPayloads.length, 2);
    assert.ok(sentPayloads[0].htmlContent.includes(secretToken));
    assert.ok(sentPayloads[1].htmlContent.includes(tempPassword));

    const rows = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.recipientUserId, ids.activeEmp));
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.equal(r.status, "sent");
      assert.equal(r.isRedacted, true);
      assert.equal(r.isEssential, true);
      assert.ok(!r.htmlBody.includes(secretToken));
      assert.ok(!r.htmlBody.includes(tempPassword));
      assert.ok(!r.textBody.includes(secretToken));
      assert.ok(!r.textBody.includes(tempPassword));
    }

    const usage = await emailOutboxService.getHourlyUsage();
    assert.equal(usage.used, baseline + 2, "Immediate sensitive emails must count toward hourly limit");
  });

  test("permanent 5xx fails immediately, admin can view/retry/cancel (user_management only), and 30-day cleanup clears bodies", async () => {
    EmailOutboxService.setSenderForTesting(async () => {
      const err: any = new Error("550 User unknown");
      err.responseCode = 550;
      throw err;
    });

    const enq = await emailOutboxService.enqueue({
      workspaceId: ids.wsA,
      senderId: ids.adminA,
      recipientUserId: ids.activeEmp,
      recipientEmail: `act-${ids.activeEmp.slice(0, 6)}@test.local`,
      kind: "task.assigned",
      subject: "Will Hard Fail",
      htmlBody: "<p>Private HTML body</p>",
    });

    const run = await emailOutboxService.processPendingBatch({ skipLock: true });
    assert.equal(run.failed, 1);
    assert.equal(run.retried, 0);

    // Employee without user_management -> 403
    const denied = await fetch(`${baseUrl}/api/admin/email-outbox?status=failed`, {
      headers: { Authorization: `Bearer ${tokens.activeEmp}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(denied.status, 403);

    // Cross-workspace admin cannot see or retry WS A's row -> 404
    const crossRetry = await fetch(`${baseUrl}/api/admin/email-outbox/${enq.id}/retry`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.adminB}`, "x-workspace-id": ids.wsB },
    });
    assert.equal(crossRetry.status, 404);

    // WS A Admin sees failed item (WITHOUT html_body / text_body!)
    const listRes = await fetch(`${baseUrl}/api/admin/email-outbox?status=failed`, {
      headers: { Authorization: `Bearer ${tokens.adminA}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.total, 1);
    assert.equal("htmlBody" in listBody.data[0], false);
    assert.equal("textBody" in listBody.data[0], false);

    // Retry resets to pending
    const retryRes = await fetch(`${baseUrl}/api/admin/email-outbox/${enq.id}/retry`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.adminA}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(retryRes.status, 200);
    const [afterRetry] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, enq.id!));
    assert.equal(afterRetry.status, "pending");
    assert.equal(afterRetry.attempts, 0);

    // Cancel clears body
    const cancelRes = await fetch(`${baseUrl}/api/admin/email-outbox/${enq.id}/cancel`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.adminA}`, "x-workspace-id": ids.wsA },
    });
    assert.equal(cancelRes.status, 200);
    const [afterCancel] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, enq.id!));
    assert.equal(afterCancel.status, "cancelled");
    assert.equal(afterCancel.htmlBody, "");

    // 30-day body cleanup clears sent rows older than 30 days only
    const oldSentId = uuidv4();
    const recentSentId = uuidv4();
    await db.insert(emailOutbox).values([
      {
        id: oldSentId,
        workspaceId: ids.wsA,
        recipientEmail: "old@test.local",
        kind: "task.assigned",
        subject: "Old Sent",
        htmlBody: "<p>Old</p>",
        textBody: "Old",
        attachmentsJson: '[{"name":"a.txt","content":"AA=="}]',
        status: "sent",
        sentAt: new Date(Date.now() - 35 * 24 * 60 * 60 * 1000),
      },
      {
        id: recentSentId,
        workspaceId: ids.wsA,
        recipientEmail: "recent@test.local",
        kind: "task.assigned",
        subject: "Recent Sent",
        htmlBody: "<p>Recent</p>",
        textBody: "Recent",
        status: "sent",
        sentAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      },
    ]);

    const cleared = await emailOutboxService.clearOldSentBodies(30);
    assert.equal(cleared, 1);

    const [oldRow] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, oldSentId));
    const [recentRow] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, recentSentId));
    assert.equal(oldRow.htmlBody, "");
    assert.equal(oldRow.attachmentsJson, null);
    assert.ok(oldRow.bodyClearedAt);
    assert.equal(recentRow.htmlBody, "<p>Recent</p>");
    assert.equal(recentRow.bodyClearedAt, null);
  });

  test("formatCronError logs DB code and message without SQL params or secrets", () => {
    const err = new Error(
      "Failed query: insert into `email_outbox` values (?, ?) params: secret@example.com,PASS=SUPER_SECRET_123",
    );
    (err as any).cause = {
      code: "ER_TRUNCATED_WRONG_VALUE",
      errno: 1292,
      sqlMessage:
        "Incorrect datetime value: '1970-01-01 00:00:00' for column 'locked_until' at row 1",
    };
    const formatted = formatCronError(err);
    assert.ok(formatted.includes("code=ER_TRUNCATED_WRONG_VALUE"));
    assert.ok(formatted.includes("errno=1292"));
    assert.ok(formatted.includes("Incorrect datetime value"));
    assert.ok(!formatted.includes("SUPER_SECRET_123"));
    assert.ok(!formatted.includes("secret@example.com"));
  });

  test("real compiled cron-runner.js runs email_worker cleanly against an empty cron_locks table", async () => {
    // Ensure cron_locks is completely empty before running the real worker
    await db.delete(cronLocks).where(eq(cronLocks.jobName, "email_worker"));

    // Verify DB mutex prevents overlapping runs
    const gotFirst = await emailOutboxService.acquireCronLock("email_worker", "holder-a");
    const gotSecond = await emailOutboxService.acquireCronLock("email_worker", "holder-b");
    assert.equal(gotFirst, true);
    assert.equal(gotSecond, false);
    await emailOutboxService.releaseCronLock("email_worker", "holder-a", "ok", { test: true });

    // Now delete the lock row completely again and invoke the real compiled CLI script
    await db.delete(cronLocks).where(eq(cronLocks.jobName, "email_worker"));

    const tmpLogDir = fs.mkdtempSync(path.join(os.tmpdir(), "tf-cron-run-"));
    try {
      const runnerPath = path.resolve(__dirname, "../dist/scripts/cron-runner.js");
      assert.ok(fs.existsSync(runnerPath), "Compiled dist/scripts/cron-runner.js must exist");

      const stdout = execFileSync(
        process.execPath,
        [runnerPath, "--job=email_worker", "--max-per-run=5"],
        {
          cwd: path.resolve(__dirname, ".."),
          env: {
            ...process.env,
            CRON_LOG_DIR: tmpLogDir,
          },
          encoding: "utf8",
          timeout: 20_000,
        },
      );

      assert.ok(stdout.includes("[email_worker] [ok]"), `Unexpected cron stdout: ${stdout}`);
      const logContent = fs.readFileSync(path.join(tmpLogDir, "cron.log"), "utf8");
      assert.ok(logContent.includes("[email_worker] [ok]"));
      assert.ok(!logContent.includes(process.env.SMTP_PASS || "___NO_PASS___"));

      const [lockRow] = await db
        .select()
        .from(cronLocks)
        .where(eq(cronLocks.jobName, "email_worker"));
      assert.ok(lockRow, "Expected cron_locks row to be inserted cleanly");
      assert.equal(lockRow.lastStatus, "ok");
    } finally {
      fs.rmSync(tmpLogDir, { recursive: true, force: true });
    }
  });
});
