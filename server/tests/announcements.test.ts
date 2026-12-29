import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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
  activityLogs,
  emailOutbox,
  notifications,
  notificationPreferences,
  notificationUserSettings,
  cronLocks,
  announcements,
  announcementTargets,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { announcementService } from "../src/modules/announcements/announcement.service";
import { notificationService } from "../src/modules/notifications/notification.service";
import { buildDailyDigestEmail } from "../src/modules/notifications/notification.templates";

let server: http.Server;
let baseUrl = "";
let created0014 = false;

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  teamEng: uuidv4(),
  teamSales: uuidv4(),
  teamWsB: uuidv4(),
  hrRole: uuidv4(),
  empRole: uuidv4(),
  hrUser: uuidv4(),
  empEng1: uuidv4(),
  empEng2: uuidv4(),
  empSales: uuidv4(),
  inactiveUser: uuidv4(),
  wsBAdmin: uuidv4(),
};

const tokens = {
  hrUser: "",
  empEng1: "",
  empSales: "",
  wsBAdmin: "",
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

function authHeaders(token: string, workspaceId: string) {
  return {
    Authorization: `Bearer ${token}`,
    "x-workspace-id": workspaceId,
    "Content-Type": "application/json",
  };
}

async function ensurePerm(name: string, moduleName: string): Promise<string> {
  const [existing] = await db
    .select({ id: permissions.id })
    .from(permissions)
    .where(eq(permissions.name, name))
    .limit(1);
  if (existing) return existing.id;
  const id = uuidv4();
  await db.insert(permissions).values({ id, name, description: name, module: moduleName });
  createdPermIds.push(id);
  return id;
}

before(async () => {
  const [t0014] = (await db.execute(
    sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('announcements', 'announcement_targets')`,
  )) as any;
  if (!t0014 || t0014.length < 2) {
    let up = fs.readFileSync(
      path.resolve(__dirname, "../drizzle/0014_announcements.sql"),
      "utf8",
    );
    // Live MariaDB has latin1_swedish_ci users.id / workspaces.id (tested unmodified in the
    // dedicated Migration 0014 test below). Adapt FK column collation in memory ONLY when
    // running against a local dev DB whose existing workspaces.id is utf8mb4_unicode_ci.
    const [[wsCol]] = (await db.execute(
      sql`SELECT COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workspaces' AND COLUMN_NAME = 'id'`,
    )) as any;
    if (wsCol?.COLLATION_NAME && wsCol.COLLATION_NAME !== "latin1_swedish_ci") {
      up = up.replace(/CHARACTER SET latin1 COLLATE latin1_swedish_ci/g, `CHARACTER SET utf8mb4 COLLATE ${wsCol.COLLATION_NAME}`);
    }
    for (const stmt of splitSqlStatements(up)) await db.execute(sql.raw(stmt));
    created0014 = true;
  }

  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Announce WS A", timezone: "UTC" },
    { id: ids.wsB, name: "Announce WS B", timezone: "UTC" },
  ]);

  await db.insert(teams).values([
    { id: ids.teamEng, workspaceId: ids.wsA, name: "Engineering" },
    { id: ids.teamSales, workspaceId: ids.wsA, name: "Sales" },
    { id: ids.teamWsB, workspaceId: ids.wsB, name: "Other WS Team" },
  ]);

  const hrPerm = await ensurePerm("hr_dashboard", "hr");
  await db.insert(roles).values([
    { id: ids.hrRole, name: `AnnHR-${ids.hrRole.slice(0, 6)}`, isSystem: false },
    { id: ids.empRole, name: `AnnEmp-${ids.empRole.slice(0, 6)}`, isSystem: false },
  ]);
  await db.insert(rolePermissions).values([{ roleId: ids.hrRole, permissionId: hrPerm }]);

  const pwHash = await argon2.hash("TestPass123!");
  const tag = uuidv4().slice(0, 6);
  await db.insert(users).values([
    { id: ids.hrUser, name: "HR Lead", email: `ann-hr-${tag}@example.test`, password: pwHash, emailVerified: true, isActive: "Active" },
    { id: ids.empEng1, name: "Eng One", email: `ann-e1-${tag}@example.test`, password: pwHash, emailVerified: true, isActive: "Active" },
    { id: ids.empEng2, name: "Eng Two", email: `ann-e2-${tag}@example.test`, password: pwHash, emailVerified: true, isActive: "Active" },
    { id: ids.empSales, name: "Sales One", email: `ann-s1-${tag}@example.test`, password: pwHash, emailVerified: true, isActive: "Active" },
    { id: ids.inactiveUser, name: "Inactive User", email: `ann-in-${tag}@example.test`, password: pwHash, emailVerified: true, isActive: "Deactivated" },
    { id: ids.wsBAdmin, name: "WS B Admin", email: `ann-b-${tag}@example.test`, password: pwHash, emailVerified: true, isActive: "Active" },
  ]);

  await db.insert(workspaceMembers).values([
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.hrUser, roleId: ids.hrRole, teamId: ids.teamEng },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.empEng1, roleId: ids.empRole, teamId: ids.teamEng },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.empEng2, roleId: ids.empRole, teamId: ids.teamEng },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.empSales, roleId: ids.empRole, teamId: ids.teamSales },
    { id: uuidv4(), workspaceId: ids.wsA, userId: ids.inactiveUser, roleId: ids.empRole, teamId: ids.teamEng },
    { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBAdmin, roleId: ids.hrRole, teamId: ids.teamWsB },
  ]);

  tokens.hrUser = generateTokens({ userId: ids.hrUser, email: `ann-hr-${tag}@example.test`, workspaceId: ids.wsA, roleId: ids.hrRole }).accessToken;
  tokens.empEng1 = generateTokens({ userId: ids.empEng1, email: `ann-e1-${tag}@example.test`, workspaceId: ids.wsA, roleId: ids.empRole }).accessToken;
  tokens.empSales = generateTokens({ userId: ids.empSales, email: `ann-s1-${tag}@example.test`, workspaceId: ids.wsA, roleId: ids.empRole }).accessToken;
  tokens.wsBAdmin = generateTokens({ userId: ids.wsBAdmin, email: `ann-b-${tag}@example.test`, workspaceId: ids.wsB, roleId: ids.hrRole }).accessToken;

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
  await db.delete(announcements).where(inArray(announcements.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(cronLocks).where(inArray(cronLocks.jobName, ["announcements_worker", "daily_digest"]));
});

after(async () => {
  try {
    await new Promise<void>((resolve) =>
      server ? server.close(() => resolve()) : resolve(),
    );

    const [t0014] = (await db.execute(
      sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'announcements'`,
    )) as any;
    const hasAnnouncementsTable = Array.isArray(t0014) && t0014.length > 0;

    await db.delete(emailOutbox).where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notifications).where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notificationPreferences).where(inArray(notificationPreferences.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(notificationUserSettings).where(inArray(notificationUserSettings.workspaceId, [ids.wsA, ids.wsB]));
    if (hasAnnouncementsTable) {
      await db.delete(announcements).where(inArray(announcements.workspaceId, [ids.wsA, ids.wsB]));
    }
    await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(users).where(inArray(users.id, [ids.hrUser, ids.empEng1, ids.empEng2, ids.empSales, ids.inactiveUser, ids.wsBAdmin]));
    await db.delete(roles).where(inArray(roles.id, [ids.hrRole, ids.empRole]));
    if (createdPermIds.length > 0) {
      await db.delete(permissions).where(inArray(permissions.id, createdPermIds));
    }
    await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));

    if (created0014) {
      const down = fs.readFileSync(
        path.resolve(__dirname, "../drizzle/rollback_0014_announcements.sql"),
        "utf8",
      );
      for (const stmt of splitSqlStatements(down)) await db.execute(sql.raw(stmt));
    }
  } finally {
    await (db as any).$client?.end?.();
  }
});

describe("Phase 3: Announcements permissions, targeting & UTF-8 round-trip", () => {
  test("enforces hr_dashboard for management and isolates cross-workspace targets", async () => {
    // Employee without hr_dashboard denied
    const empList = await fetch(`${baseUrl}/api/announcements`, {
      headers: authHeaders(tokens.empEng1, ids.wsA),
    });
    assert.equal(empList.status, 403);

    const empCreate = await fetch(`${baseUrl}/api/announcements`, {
      method: "POST",
      headers: authHeaders(tokens.empEng1, ids.wsA),
      body: JSON.stringify({
        type: "company.announcement.normal",
        audienceType: "all",
        title: "Unauthorized",
        body: "Nope",
      }),
    });
    assert.equal(empCreate.status, 403);

    // Cross-workspace team rejected
    const badTeam = await fetch(`${baseUrl}/api/announcements/preview-recipients`, {
      method: "POST",
      headers: authHeaders(tokens.hrUser, ids.wsA),
      body: JSON.stringify({ audienceType: "team", targetIds: [ids.teamWsB] }),
    });
    assert.equal(badTeam.status, 400);

    // All active members preview excludes inactive + other workspace (hrUser, empEng1, empEng2, empSales = 4)
    const allPrev = await fetch(`${baseUrl}/api/announcements/preview-recipients`, {
      method: "POST",
      headers: authHeaders(tokens.hrUser, ids.wsA),
      body: JSON.stringify({ audienceType: "all", targetIds: [] }),
    });
    assert.equal(allPrev.status, 200);
    const allPrevBody = await allPrev.json();
    assert.equal(allPrevBody.data.count, 4);

    // Team preview (hrUser, empEng1, empEng2 = 3 active; inactive excluded)
    const teamPrev = await fetch(`${baseUrl}/api/announcements/preview-recipients`, {
      method: "POST",
      headers: authHeaders(tokens.hrUser, ids.wsA),
      body: JSON.stringify({ audienceType: "team", targetIds: [ids.teamEng] }),
    });
    assert.equal(teamPrev.status, 200);
    assert.equal((await teamPrev.json()).data.count, 3);

    // Role preview (empEng1, empEng2, empSales = 3 active; inactive excluded)
    const rolePrev = await fetch(`${baseUrl}/api/announcements/preview-recipients`, {
      method: "POST",
      headers: authHeaders(tokens.hrUser, ids.wsA),
      body: JSON.stringify({ audienceType: "role", targetIds: [ids.empRole] }),
    });
    assert.equal(rolePrev.status, 200);
    assert.equal((await rolePrev.json()).data.count, 3);

    // Specific users preview rejects inactive user
    const badUsers = await fetch(`${baseUrl}/api/announcements/preview-recipients`, {
      method: "POST",
      headers: authHeaders(tokens.hrUser, ids.wsA),
      body: JSON.stringify({ audienceType: "users", targetIds: [ids.empEng1, ids.inactiveUser] }),
    });
    assert.equal(badUsers.status, 400);
  });

  test("preserves ₹, emoji, Hindi and plain-text line breaks through the real app DB connection and restricts recipient view", async () => {
    const title = "दीवाली बोनस ₹5,000 🎉";
    const body = "नमस्ते टीम!\nआपका बोनस ₹5,000 approved ✅\nLine 3 <script>alert(1)</script>";

    const createRes = await fetch(`${baseUrl}/api/announcements`, {
      method: "POST",
      headers: authHeaders(tokens.hrUser, ids.wsA),
      body: JSON.stringify({
        type: "company.announcement.important",
        priority: "high",
        sendEmail: true,
        audienceType: "users",
        targetIds: [ids.empEng1],
        title,
        body,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).data;
    assert.equal(created.status, "sent");
    assert.equal(created.title, title);
    assert.equal(created.body, body);
    assert.equal(created.recipientCount, 1);

    // Targeted recipient can view `/api/announcements/:id`
    const viewOk = await fetch(`${baseUrl}/api/announcements/${created.id}`, {
      headers: authHeaders(tokens.empEng1, ids.wsA),
    });
    assert.equal(viewOk.status, 200);
    const viewBody = (await viewOk.json()).data;
    assert.equal(viewBody.title, title);
    assert.equal(viewBody.body, body);

    // Non-targeted employee in same workspace gets 403
    const viewDenied = await fetch(`${baseUrl}/api/announcements/${created.id}`, {
      headers: authHeaders(tokens.empSales, ids.wsA),
    });
    assert.equal(viewDenied.status, 403);

    // Cross-workspace admin gets 404
    const viewCross = await fetch(`${baseUrl}/api/announcements/${created.id}`, {
      headers: authHeaders(tokens.wsBAdmin, ids.wsB),
    });
    assert.equal(viewCross.status, 404);

    // Bell notification links to /dashboard/announcements/:id with exact UTF-8 text
    const [notif] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.entityId, created.id)));
    assert.ok(notif);
    assert.equal(notif.linkUrl, `/dashboard/announcements/${created.id}`);
    assert.equal(notif.title, title);
    assert.equal(notif.body, body);

    // Immediate email preserves ₹, emoji, Hindi, line breaks (<br />), escapes HTML, and links to detail page
    const [mail] = await db
      .select()
      .from(emailOutbox)
      .where(and(eq(emailOutbox.workspaceId, ids.wsA), eq(emailOutbox.recipientUserId, ids.empEng1)));
    assert.ok(mail);
    assert.equal(mail.subject, title);
    assert.ok(mail.htmlBody.includes("<br />"));
    assert.ok(mail.htmlBody.includes("₹5,000"));
    assert.ok(!mail.htmlBody.includes("<script>alert(1)</script>"));
    assert.ok(mail.htmlBody.includes(`/dashboard/announcements/${created.id}`));
  });
});

describe("Phase 3: Email rules, preferences & daily digest integration", () => {
  test("Important respects sendEmail toggle and user off preference (no force-send)", async () => {
    await notificationService.updatePreferences(ids.wsA, ids.empEng2, {
      preferences: [
        { type: "company.announcement.important", inAppEnabled: true, emailMode: "off" },
      ],
    });

    // Important with sendEmail=true -> empEng1 gets email, empEng2 opted out so NO email
    const a1 = await announcementService.create(ids.wsA, ids.hrUser, {
      type: "company.announcement.important",
      sendEmail: true,
      audienceType: "users",
      targetIds: [ids.empEng1, ids.empEng2],
      title: "Important with email",
      body: "Body 1",
    });
    assert.equal(a1.inAppCreated, 2);
    assert.equal(a1.emailsQueued, 1);

    // Important with sendEmail=false -> NO email for anyone
    const a2 = await announcementService.create(ids.wsA, ids.hrUser, {
      type: "company.announcement.important",
      sendEmail: false,
      audienceType: "users",
      targetIds: [ids.empEng1],
      title: "Important bell only",
      body: "Body 2",
    });
    assert.equal(a2.inAppCreated, 1);
    assert.equal(a2.emailsQueued, 0);
  });

  test("Normal and Info announcements appear in the daily digest, while Achievement is bell-only", async () => {
    // Set empEng1 digest hour to 09:00 UTC and run digest at 09:00 UTC
    await db.insert(notificationUserSettings).values({
      workspaceId: ids.wsA,
      userId: ids.empEng1,
      digestLocalHour: 9,
    });
    await notificationService.updatePreferences(ids.wsA, ids.empEng2, {
      preferences: [
        { type: "company.announcement.normal", inAppEnabled: true, emailMode: "off" },
        { type: "company.info_rollout", inAppEnabled: true, emailMode: "off" },
      ],
    });

    const normal = await announcementService.create(ids.wsA, ids.hrUser, {
      type: "company.announcement.normal",
      audienceType: "users",
      targetIds: [ids.empEng1, ids.empEng2],
      title: "Normal update ₹500",
      body: "Quarterly update",
    });
    const info = await announcementService.create(ids.wsA, ids.hrUser, {
      type: "company.info_rollout",
      audienceType: "users",
      targetIds: [ids.empEng1, ids.empEng2],
      title: "New policy guide 📄",
      body: "Please read the new guide.",
    });
    const achievement = await announcementService.create(ids.wsA, ids.hrUser, {
      type: "company.achievement",
      audienceType: "users",
      targetIds: [ids.empEng1],
      title: "100% Uptime Trophy 🏆",
      body: "Great job team!",
    });

    assert.equal(normal.emailsQueued, 0);
    assert.equal(info.emailsQueued, 0);
    assert.equal(achievement.emailsQueued, 0);

    const immediateEmails = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(immediateEmails.length, 0, "None should send immediate email");

    // Run daily digest at the next 09:05 UTC within the 24h window (tests hour matching too)
    const digestNow = new Date();
    digestNow.setUTCHours(9, 5, 0, 0);
    if (digestNow.getTime() < Date.now()) {
      digestNow.setUTCDate(digestNow.getUTCDate() + 1);
    }
    const digestRes = await notificationService.runDailyDigest({
      now: digestNow,
      workspaceId: ids.wsA,
      skipLock: true,
    });
    assert.equal(digestRes.digestsQueued, 1, "Only empEng1 (not opted-out empEng2) gets digest");
    assert.equal(digestRes.itemsBundled, 2, "Normal + Info bundled (Achievement excluded)");

    const digests = await db
      .select()
      .from(emailOutbox)
      .where(and(eq(emailOutbox.workspaceId, ids.wsA), eq(emailOutbox.kind, "notification.digest")));
    assert.equal(digests.length, 1);
    assert.equal(digests[0].recipientUserId, ids.empEng1);
    assert.ok(digests[0].htmlBody.includes("Normal update ₹500"));
    assert.ok(digests[0].htmlBody.includes("New policy guide 📄"));
    assert.ok(!digests[0].htmlBody.includes("100% Uptime Trophy"), "Achievement must NOT appear in digest");
  });
});

describe("Phase 3: Scheduling, edit, cancel & stuck processing recovery", () => {
  test("scheduled announcement can be edited and cancelled; past schedule rejected", async () => {
    const pastRes = await fetch(`${baseUrl}/api/announcements`, {
      method: "POST",
      headers: authHeaders(tokens.hrUser, ids.wsA),
      body: JSON.stringify({
        type: "company.announcement.normal",
        audienceType: "all",
        title: "Past",
        body: "Too late",
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    });
    assert.equal(pastRes.status, 400);

    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const created = await announcementService.create(ids.wsA, ids.hrUser, {
      type: "company.announcement.normal",
      audienceType: "team",
      targetIds: [ids.teamEng],
      title: "Draft scheduled",
      body: "Original body",
      scheduledAt: futureIso,
    });
    assert.equal(created.status, "scheduled");

    // Edit scheduled
    const edited = await announcementService.updateScheduled(
      created.id,
      ids.wsA,
      ids.hrUser,
      {
        type: "company.announcement.important",
        sendEmail: true,
        audienceType: "users",
        targetIds: [ids.empEng1],
        title: "Updated ₹999 🎉",
        body: "Updated body",
        scheduledAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      },
    );
    assert.equal(edited.title, "Updated ₹999 🎉");
    assert.equal(edited.recipientCount, 1);

    // Cancel scheduled
    const cancelled = await announcementService.cancelScheduled(created.id, ids.wsA, ids.hrUser);
    assert.equal(cancelled.status, "cancelled");

    // Cannot edit after cancel
    await assert.rejects(
      () =>
        announcementService.updateScheduled(created.id, ids.wsA, ids.hrUser, {
          type: "company.announcement.normal",
          audienceType: "all",
          title: "Nope",
          body: "Nope",
          scheduledAt: futureIso,
        }),
      (err: any) => err?.statusCode === 409,
    );
  });

  test("cron worker retries announcements stuck in processing > 10 minutes without duplicate notifications or emails", async () => {
    const stuckId = uuidv4();
    const recentId = uuidv4();

    // 1. Stuck row (>10 min old) where empEng1 ALREADY received bell row right before crash
    //    (email was NOT yet queued for empEng1, and empEng2 got nothing)
    await db.insert(announcements).values({
      id: stuckId,
      workspaceId: ids.wsA,
      createdById: ids.hrUser,
      updatedById: ids.hrUser,
      type: "company.announcement.important",
      priority: "high",
      sendEmail: true,
      audienceType: "users",
      title: "Recovered Announcement ₹1,000 🎉",
      body: "Crash recovery test",
      status: "processing",
      lockedAt: sql`TIMESTAMPADD(MINUTE, -12, UTC_TIMESTAMP())`,
      recipientCount: 2,
    });
    await db.insert(announcementTargets).values([
      { id: uuidv4(), announcementId: stuckId, targetKind: "user", targetId: ids.empEng1 },
      { id: uuidv4(), announcementId: stuckId, targetKind: "user", targetId: ids.empEng2 },
    ]);
    await db.insert(notifications).values({
      id: uuidv4(),
      workspaceId: ids.wsA,
      recipientId: ids.empEng1,
      actorId: ids.hrUser,
      type: "company.announcement.important",
      category: "company",
      priority: "high",
      title: "Recovered Announcement ₹1,000 🎉",
      body: "Crash recovery test",
      entityType: "announcement",
      entityId: stuckId,
      linkUrl: `/dashboard/announcements/${stuckId}`,
      dedupeKey: `announcement:${stuckId}:${ids.empEng1}`,
      digestSentAt: sql`UTC_TIMESTAMP()`,
    });

    // 2. Recently claimed row (only 2 min old) MUST NOT be reclaimed
    await db.insert(announcements).values({
      id: recentId,
      workspaceId: ids.wsA,
      createdById: ids.hrUser,
      updatedById: ids.hrUser,
      type: "company.announcement.important",
      priority: "high",
      sendEmail: true,
      audienceType: "users",
      title: "In Flight Recent",
      body: "Should not be reclaimed",
      status: "processing",
      lockedAt: sql`TIMESTAMPADD(MINUTE, -2, UTC_TIMESTAMP())`,
      recipientCount: 1,
    });

    const firstCron = await announcementService.processDueAnnouncements({ skipLock: true });
    assert.equal(firstCron.claimed, 1, "Only the >10m stuck announcement should be reclaimed");
    assert.equal(firstCron.retriedStuck, 1);
    assert.equal(firstCron.sent, 1);

    const [stuckAfter] = await db.select().from(announcements).where(eq(announcements.id, stuckId));
    assert.equal(stuckAfter.status, "sent");

    const [recentAfter] = await db.select().from(announcements).where(eq(announcements.id, recentId));
    assert.equal(recentAfter.status, "processing", "2-min processing row must stay untouched");

    // Exactly 1 bell notification per recipient (no duplicate for empEng1!)
    const allNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.entityId, stuckId)));
    assert.equal(allNotifs.length, 2);

    // Exactly 1 immediate email per recipient (empEng1's missing email WAS filled in!)
    const allEmails = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(allEmails.length, 2);
    assert.deepEqual(
      allEmails.map((m) => m.recipientUserId).sort(),
      [ids.empEng1, ids.empEng2].sort(),
    );

    // Running cron again sends nothing more
    const secondCron = await announcementService.processDueAnnouncements({ skipLock: true });
    assert.equal(secondCron.claimed, 0);
  });

  test("announcement immediate and daily digest emails safely linkify http/https/www only", async () => {
    const annId = uuidv4();
    await db.insert(announcements).values({
      id: annId,
      workspaceId: ids.wsA,
      createdById: ids.hrUser,
      updatedById: ids.hrUser,
      type: "company.announcement.important",
      priority: "high",
      sendEmail: true,
      audienceType: "users",
      title: "Policy Update with Links",
      body: "Read https://policy.example.com/v2\nAlso www.example.org\n<script>alert(1)</script> javascript:alert(1)",
      status: "processing",
      lockedAt: sql`TIMESTAMPADD(MINUTE, -12, UTC_TIMESTAMP())`,
      recipientCount: 1,
    });
    await db.insert(announcementTargets).values({
      id: uuidv4(),
      announcementId: annId,
      targetKind: "user",
      targetId: ids.empEng1,
    });

    await announcementService.processDueAnnouncements({ skipLock: true });
    const [mail] = await db
      .select()
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.workspaceId, ids.wsA),
          eq(emailOutbox.dedupeKey, `notif:announcement:${annId}:${ids.empEng1}`),
        ),
      );
    assert.ok(mail, "Expected immediate announcement email");
    assert.ok(
      mail.htmlBody.includes(
        '<a href="https://policy.example.com/v2" target="_blank" rel="noopener noreferrer"',
      ),
    );
    assert.ok(
      mail.htmlBody.includes(
        '<a href="https://www.example.org/" target="_blank" rel="noopener noreferrer"',
      ),
    );
    assert.ok(mail.htmlBody.includes("<br />"));
    assert.ok(!mail.htmlBody.includes("<script>"));
    assert.ok(!mail.htmlBody.includes('href="javascript:'));

    // Daily digest for company announcements preserves URL crossing char 137 & blocks XSS/javascript:
    const longUrl =
      "https://intranet.example.com/handbook/2026-annual-benefits-and-policies-overview";
    const digest = buildDailyDigestEmail({
      workspaceName: "Alpha",
      recipientName: "Emp",
      localDate: "2026-12-26",
      items: [
        {
          category: "company",
          title: "Company Handbook",
          body: `${"B".repeat(125)} ${longUrl}\n<script>x()</script> javascript:alert(1)`,
          linkUrl: `/dashboard/announcements/${annId}`,
          createdAt: new Date(),
        },
        {
          category: "task",
          title: "Regular Task",
          body: "Check https://example.com",
          linkUrl: "/dashboard/tasks",
          createdAt: new Date(),
        },
      ],
    });
    assert.ok(
      digest.htmlBody.includes(
        `<a href="${longUrl}" target="_blank" rel="noopener noreferrer"`,
      ),
      "Company digest snippet must preserve & linkify URL crossing char 137",
    );
    assert.ok(!digest.htmlBody.includes("<script>"));
    assert.ok(!digest.htmlBody.includes('href="javascript:'));
    // Non-company task digest snippet stays plain text
    assert.ok(!digest.htmlBody.includes('href="https://example.com'));
  });
});

describe("Migration 0014 against latin1_swedish_ci users.id / workspaces.id", () => {
  test("creates FKs cleanly, keeps text utf8mb4, round-trips ₹+Hindi+emoji, and rolls back cleanly", async () => {
    const dbUrl = new URL(process.env.DATABASE_URL!);
    const currentDb = dbUrl.pathname.slice(1);
    const pfx = `p3m_${crypto.randomBytes(4).toString("hex")}_`;
    const tWs = `${pfx}workspaces`;
    const tUsers = `${pfx}users`;
    const tAnn = `${pfx}announcements`;
    const tTgt = `${pfx}announcement_targets`;

    const rewrite = (raw: string) =>
      raw
        .replace(/`workspaces`/g, `\`${tWs}\``)
        .replace(/`users`/g, `\`${tUsers}\``)
        .replace(/`announcements`/g, `\`${tAnn}\``)
        .replace(/`announcement_targets`/g, `\`${tTgt}\``)
        .replace(/`fk_announcements_/g, `\`fk_${pfx}ann_`)
        .replace(/`fk_announcement_targets_/g, `\`fk_${pfx}tgt_`);

    const conn = await mysql.createConnection({
      host: dbUrl.hostname,
      port: dbUrl.port ? Number(dbUrl.port) : 3306,
      user: decodeURIComponent(dbUrl.username),
      password: decodeURIComponent(dbUrl.password),
      database: currentDb,
    });

    try {
      await conn.query(`CREATE TABLE \`${tWs}\` (id varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci`);
      await conn.query(`CREATE TABLE \`${tUsers}\` (id varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci`);

      const up = rewrite(fs.readFileSync(path.resolve(__dirname, "../drizzle/0014_announcements.sql"), "utf8"));
      for (const stmt of splitSqlStatements(up)) await conn.query(stmt);

      const [cols] = (await conn.query(
        `SELECT TABLE_NAME, COLUMN_NAME, CHARACTER_SET_NAME, COLLATION_NAME
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (?, ?) AND CHARACTER_SET_NAME IS NOT NULL`,
        [currentDb, tAnn, tTgt],
      )) as any;

      const map = new Map<string, string>();
      for (const r of cols) {
        map.set(`${String(r.TABLE_NAME).slice(pfx.length)}.${r.COLUMN_NAME}`, r.COLLATION_NAME);
      }

      for (const fkCol of [
        "announcements.workspace_id",
        "announcements.created_by_id",
        "announcements.updated_by_id",
        "announcement_targets.target_id",
      ]) {
        assert.equal(map.get(fkCol), "latin1_swedish_ci", `${fkCol} must be latin1_swedish_ci`);
      }
      for (const textCol of [
        "announcements.id",
        "announcements.title",
        "announcements.body",
        "announcements.last_error",
        "announcement_targets.id",
      ]) {
        assert.equal(map.get(textCol), "utf8mb4_unicode_ci", `${textCol} must be utf8mb4_unicode_ci`);
      }

      const wsId = uuidv4();
      const userId = uuidv4();
      const annId = uuidv4();
      await conn.query("SET NAMES utf8mb4");
      await conn.execute(`INSERT INTO \`${tWs}\` (id) VALUES (?)`, [wsId]);
      await conn.execute(`INSERT INTO \`${tUsers}\` (id) VALUES (?)`, [userId]);
      await conn.execute(
        `INSERT INTO \`${tAnn}\` (id, workspace_id, created_by_id, updated_by_id, type, audience_type, title, body, status)
         VALUES (?, ?, ?, ?, 'company.announcement.important', 'all', ?, ?, 'sent')`,
        [annId, wsId, userId, userId, "बोनस ₹5,000 🎉", "लाइन 1\nलाइन 2 ✅"],
      );
      const [[row]] = (await conn.execute(
        `SELECT a.title, a.body FROM \`${tAnn}\` a INNER JOIN \`${tWs}\` w ON a.workspace_id = w.id WHERE a.id = ?`,
        [annId],
      )) as any;
      assert.equal(row.title, "बोनस ₹5,000 🎉");
      assert.equal(row.body, "लाइन 1\nलाइन 2 ✅");

      const down = rewrite(fs.readFileSync(path.resolve(__dirname, "../drizzle/rollback_0014_announcements.sql"), "utf8"));
      for (const stmt of splitSqlStatements(down)) await conn.query(stmt);
    } finally {
      try {
        for (const t of [tTgt, tAnn, tUsers, tWs]) {
          await conn.query(`DROP TABLE IF EXISTS \`${t}\``);
        }
      } finally {
        await conn.end();
      }
    }
  });
});
