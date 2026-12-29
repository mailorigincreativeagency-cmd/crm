import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import mysql from "mysql2/promise";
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
  attendanceSettings,
  workspaceHolidays,
  userEvents,
  userEventInvitees,
  notifications,
  emailOutbox,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import {
  computeEventScheduleUtc,
  userEventService,
} from "../src/modules/events/user-event.service";
import { linkifyPlainTextToHtml } from "../src/modules/email/email.html";
import { buildNotificationEmail } from "../src/modules/notifications/notification.templates";
import { AnalyticsService } from "../src/modules/analytics/analytics.service";
import { DashboardService } from "../src/modules/dashboard/dashboard.service";

const analyticsService = new AnalyticsService();
const dashboardService = new DashboardService();

let server: http.Server;
let baseUrl = "";

const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  team1: uuidv4(),
  adminRole: uuidv4(),
  managerRole: uuidv4(),
  empRole: uuidv4(),
  adminA: uuidv4(),
  managerA: uuidv4(),
  creator: uuidv4(),
  invitee: uuidv4(),
  otherEmp: uuidv4(),
  inactiveEmp: uuidv4(),
  adminB: uuidv4(),
};

const tokens = {
  adminA: "",
  managerA: "",
  creator: "",
  invitee: "",
  otherEmp: "",
  adminB: "",
};

const createdPermIds: string[] = [];

async function ensurePerm(name: string, moduleName = "events"): Promise<string> {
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

async function apiJson(
  method: string,
  route: string,
  token: string,
  workspaceId: string,
  body?: unknown,
) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "x-workspace-id": workspaceId,
      "Content-Type": "application/json",
    },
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

function getFutureIsoDate(daysAhead: number): string {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function findNextWeekdayIso(targetWeekday: number, minDaysAhead = 2): string {
  for (let i = minDaysAhead; i <= minDaysAhead + 14; i++) {
    const iso = getFutureIsoDate(i);
    const [y, m, d] = iso.split("-").map(Number);
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === targetWeekday) {
      return iso;
    }
  }
  return getFutureIsoDate(minDaysAhead);
}

before(async () => {
  await db.insert(workspaces).values([
    { id: ids.wsA, name: "Events WS A", timezone: "Asia/Kolkata" },
    { id: ids.wsB, name: "Events WS B", timezone: "UTC" },
  ]);

  await db.insert(teams).values([
    { id: ids.team1, workspaceId: ids.wsA, name: "Events Team" },
  ]);

  // Configure Sunday (0) as weekly off + one holiday
  await db.insert(attendanceSettings).values({
    id: uuidv4(),
    workspaceId: ids.wsA,
    weeklyOffDays: "0",
    missedPunchInEnabled: false,
    missedPunchInTime: "11:30",
  });

  await db.insert(workspaceHolidays).values({
    id: uuidv4(),
    workspaceId: ids.wsA,
    holidayDate: findNextWeekdayIso(2, 3), // Tuesday
    name: "Founders Day",
  });

  const userMgmtPerm = await ensurePerm("user_management", "users");
  const teamMgmtPerm = await ensurePerm("team_management", "teams");

  await db.insert(roles).values([
    { id: ids.adminRole, name: `EvAdm-${ids.adminRole.slice(0, 6)}`, isSystem: false },
    { id: ids.managerRole, name: `EvMgr-${ids.managerRole.slice(0, 6)}`, isSystem: false },
    { id: ids.empRole, name: `EvEmp-${ids.empRole.slice(0, 6)}`, isSystem: false },
  ]);

  await db.insert(rolePermissions).values([
    { roleId: ids.adminRole, permissionId: userMgmtPerm },
    { roleId: ids.managerRole, permissionId: teamMgmtPerm },
  ]);

  const pwdHash = await argon2.hash("TestPass123!");
  const userRows = [
    { id: ids.adminA, name: "Admin A", ws: ids.wsA, role: ids.adminRole, active: "Active" as const, tok: "adminA" as const },
    { id: ids.managerA, name: "Manager A", ws: ids.wsA, role: ids.managerRole, active: "Active" as const, tok: "managerA" as const },
    { id: ids.creator, name: "Event Creator", ws: ids.wsA, role: ids.empRole, active: "Active" as const, tok: "creator" as const },
    { id: ids.invitee, name: "Event Invitee", ws: ids.wsA, role: ids.empRole, active: "Active" as const, tok: "invitee" as const },
    { id: ids.otherEmp, name: "Other Emp", ws: ids.wsA, role: ids.empRole, active: "Active" as const, tok: "otherEmp" as const },
    { id: ids.inactiveEmp, name: "Inactive Emp", ws: ids.wsA, role: ids.empRole, active: "Deactivated" as const, tok: null },
    { id: ids.adminB, name: "Admin B", ws: ids.wsB, role: ids.adminRole, active: "Active" as const, tok: "adminB" as const },
  ];

  await db.insert(users).values(
    userRows.map((u) => ({
      id: u.id,
      email: `ev-${u.id.slice(0, 8)}@test.local`,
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
      teamId: u.ws === ids.wsA ? ids.team1 : null,
    })),
  );

  for (const u of userRows) {
    if (!u.tok) continue;
    tokens[u.tok] = generateTokens({
      userId: u.id,
      email: `ev-${u.id.slice(0, 8)}@test.local`,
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

  await db.delete(emailOutbox).where(inArray(emailOutbox.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(notifications).where(inArray(notifications.workspaceId, [ids.wsA, ids.wsB]));
  const wsEvs = await db
    .select({ id: userEvents.id })
    .from(userEvents)
    .where(inArray(userEvents.workspaceId, [ids.wsA, ids.wsB]));
  if (wsEvs.length > 0) {
    await db
      .delete(userEventInvitees)
      .where(inArray(userEventInvitees.eventId, wsEvs.map((e) => e.id)));
    await db.delete(userEvents).where(inArray(userEvents.workspaceId, [ids.wsA, ids.wsB]));
  }
  await db.delete(workspaceHolidays).where(inArray(workspaceHolidays.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(attendanceSettings).where(inArray(attendanceSettings.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
  await db.delete(teams).where(inArray(teams.workspaceId, [ids.wsA, ids.wsB]));
  await db
    .delete(users)
    .where(
      inArray(users.id, [
        ids.adminA,
        ids.managerA,
        ids.creator,
        ids.invitee,
        ids.otherEmp,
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

  const client = (db as any).$client;
  if (client && typeof client.end === "function") {
    await client.end();
  }
});

describe("Migration 0017 & Rollback on latin1_swedish_ci parent tables", () => {
  test("0017 matches latin1 FKs, stores emoji/₹/Hindi in utf8mb4, cascades delete, and rolls back cleanly", async () => {
    const conn = await mysql.createConnection(process.env.DATABASE_URL!);
    const sfx = uuidv4().replace(/-/g, "").slice(0, 8);
    const wsTbl = `tmp_ue_ws_${sfx}`;
    const uTbl = `tmp_ue_u_${sfx}`;
    const evTbl = `tmp_ue_ev_${sfx}`;
    const invTbl = `tmp_ue_inv_${sfx}`;

    const upRaw = fs.readFileSync(
      path.join(__dirname, "../drizzle/0017_user_events.sql"),
      "utf8",
    );
    const downRaw = fs.readFileSync(
      path.join(__dirname, "../drizzle/rollback_0017_user_events.sql"),
      "utf8",
    );

    const adapt = (raw: string) =>
      raw
        .split(/\r?\n/)
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n")
        .replace(/`user_events`/g, `\`${evTbl}\``)
        .replace(/`user_event_invitees`/g, `\`${invTbl}\``)
        .replace(/`workspaces`/g, `\`${wsTbl}\``)
        .replace(/`users`/g, `\`${uTbl}\``)
        .replace(/`fk_ue_workspace`/g, `\`fk_${sfx}_ws\``)
        .replace(/`fk_ue_creator`/g, `\`fk_${sfx}_cr\``)
        .replace(/`fk_uei_event`/g, `\`fk_${sfx}_ev\``)
        .replace(/`fk_uei_user`/g, `\`fk_${sfx}_u\``)
        .replace(/`ue_ws_date_idx`/g, `\`idx_${sfx}_wd\``)
        .replace(/`ue_ws_creator_idx`/g, `\`idx_${sfx}_wc\``)
        .replace(/`ue_reminder_due_idx`/g, `\`idx_${sfx}_rd\``)
        .replace(/`uei_event_user_unique`/g, `\`uq_${sfx}_eu\``)
        .replace(/`uei_user_idx`/g, `\`idx_${sfx}_ui\``);

    try {
      await conn.query(`
        CREATE TABLE \`${wsTbl}\` (
          \`id\` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci;
      `);
      await conn.query(`
        CREATE TABLE \`${uTbl}\` (
          \`id\` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci;
      `);

      for (const stmt of adapt(upRaw).split(";").map((s) => s.trim()).filter(Boolean)) {
        await conn.query(stmt);
      }

      // Check collations on FK columns vs text columns
      const [cols]: any = await conn.query(
        `SELECT COLUMN_NAME, COLLATION_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME IN ('workspace_id', 'created_by_id', 'title', 'description')`,
        [evTbl],
      );
      const colMap = new Map<string, string>(cols.map((c: any) => [c.COLUMN_NAME, c.COLLATION_NAME]));
      assert.equal(colMap.get("workspace_id"), "latin1_swedish_ci");
      assert.equal(colMap.get("created_by_id"), "latin1_swedish_ci");
      assert.equal(colMap.get("title"), "utf8mb4_unicode_ci");
      assert.equal(colMap.get("description"), "utf8mb4_unicode_ci");

      // Insert emoji + ₹ + Hindi safely
      const evId = uuidv4();
      await conn.query(`INSERT INTO \`${wsTbl}\` (id) VALUES ('ws1')`);
      await conn.query(`INSERT INTO \`${uTbl}\` (id) VALUES ('u1'), ('u2')`);
      await conn.query(
        `INSERT INTO \`${evTbl}\` (id, workspace_id, created_by_id, title, description, event_date, is_all_day)
         VALUES (?, 'ws1', 'u1', ?, ?, '2026-12-30', 1)`,
        [evId, "मीटिंग 🎉 ₹500", "Charcha चर्चा 🚀"],
      );
      await conn.query(
        `INSERT INTO \`${invTbl}\` (id, event_id, user_id) VALUES (?, ?, 'u2')`,
        [uuidv4(), evId],
      );

      const [saved]: any = await conn.query(`SELECT title, description FROM \`${evTbl}\` WHERE id = ?`, [evId]);
      assert.equal(saved[0].title, "मीटिंग 🎉 ₹500");
      assert.equal(saved[0].description, "Charcha चर्चा 🚀");

      // Cascade delete check
      await conn.query(`DELETE FROM \`${evTbl}\` WHERE id = ?`, [evId]);
      const [rem]: any = await conn.query(`SELECT id FROM \`${invTbl}\` WHERE event_id = ?`, [evId]);
      assert.equal(rem.length, 0);

      // Rollback cleanly
      for (const stmt of adapt(downRaw).split(";").map((s) => s.trim()).filter(Boolean)) {
        await conn.query(stmt);
      }
      const [left]: any = await conn.query(
        `SELECT TABLE_NAME FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?, ?)`,
        [evTbl, invTbl],
      );
      assert.equal(left.length, 0);
    } finally {
      await conn.query(`DROP TABLE IF EXISTS \`${invTbl}\``);
      await conn.query(`DROP TABLE IF EXISTS \`${evTbl}\``);
      await conn.query(`DROP TABLE IF EXISTS \`${uTbl}\``);
      await conn.query(`DROP TABLE IF EXISTS \`${wsTbl}\``);
      await conn.end();
    }
  });
});

describe("User Events: privacy, past guard, holiday warnings, notifications, reminders & timezones", () => {
  test("All-day & timed schedule UTC computation in Asia/Kolkata (UTC+05:30)", () => {
    const allDay = computeEventScheduleUtc({
      eventDate: "2026-12-30",
      isAllDay: true,
      startTime: null,
      reminderMinutes: 30,
      timeZone: "Asia/Kolkata",
    });
    // 09:00 IST on 2026-12-30 == 03:30 UTC
    assert.equal(allDay.reminderAtUtc?.toISOString(), "2026-12-30T03:30:00.000Z");
    assert.equal(allDay.eventStartUtc.toISOString(), "2026-12-30T18:29:00.000Z");

    const timed = computeEventScheduleUtc({
      eventDate: "2026-12-30",
      isAllDay: false,
      startTime: "10:00",
      reminderMinutes: 30,
      timeZone: "Asia/Kolkata",
    });
    // 10:00 IST == 04:30 UTC; minus 30 min == 04:00 UTC
    assert.equal(timed.eventStartUtc.toISOString(), "2026-12-30T04:30:00.000Z");
    assert.equal(timed.reminderAtUtc?.toISOString(), "2026-12-30T04:00:00.000Z");
  });

  test("Strict privacy (including Admin), past-date rejection, holiday/week-off warning, and notification rules", async () => {
    const holidayDate = findNextWeekdayIso(2, 3); // Founders Day (Tuesday)
    const sundayDate = findNextWeekdayIso(0, 2); // Weekly off (Sunday)
    const pastDate = "2020-01-01";

    // Past date rejected
    const pastRes = await apiJson("POST", "/api/events", tokens.creator, ids.wsA, {
      title: "Old meeting",
      eventDate: pastDate,
      isAllDay: true,
    });
    assert.equal(pastRes.status, 400);
    assert.equal(pastRes.body.error.code, "EVENT_IN_PAST");

    // Inactive invitee rejected
    const inactiveRes = await apiJson("POST", "/api/events", tokens.creator, ids.wsA, {
      title: "Bad invite",
      eventDate: sundayDate,
      isAllDay: false,
      startTime: "10:00",
      endTime: "11:00",
      inviteeIds: [ids.inactiveEmp],
    });
    assert.equal(inactiveRes.status, 400);

    // Holiday event succeeds WITH non-blocking warning
    const createRes = await apiJson("POST", "/api/events", tokens.creator, ids.wsA, {
      title: "Quarterly Sync 🎉",
      description: "Discuss budget ₹10L",
      eventDate: holidayDate,
      isAllDay: false,
      startTime: "11:00",
      endTime: "12:00",
      reminderMinutes: 30,
      inviteeIds: [ids.invitee],
    });
    assert.equal(createRes.status, 201);
    assert.match(createRes.body.warning, /Founders Day/);
    const evId = createRes.body.data.id;

    // Wait briefly for async notification dispatch
    await new Promise((r) => setTimeout(r, 250));

    // Check event.invited -> bell + immediate email for invitee, link /dashboard/calendar?eventId=
    const invNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.entityId, evId)));
    assert.equal(invNotifs.length, 1);
    assert.equal(invNotifs[0].type, "event.invited");
    assert.equal(invNotifs[0].category, "direct");
    assert.equal(invNotifs[0].recipientId, ids.invitee);
    assert.equal(invNotifs[0].linkUrl, `/dashboard/calendar?eventId=${evId}`);

    const outboxAfterInvite = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(outboxAfterInvite.length, 1, "Invite should queue 1 immediate email");

    // PRIVACY: Admin CANNOT list or view or edit or delete!
    const adminList = await apiJson("GET", "/api/events", tokens.adminA, ids.wsA);
    assert.equal(adminList.body.data.length, 0);
    assert.equal((await apiJson("GET", `/api/events/${evId}`, tokens.adminA, ids.wsA)).status, 403);
    assert.equal((await apiJson("PUT", `/api/events/${evId}`, tokens.adminA, ids.wsA, { title: "Hijack" })).status, 403);
    assert.equal((await apiJson("PATCH", `/api/events/${evId}/move`, tokens.adminA, ids.wsA, { eventDate: sundayDate })).status, 403);
    assert.equal((await apiJson("DELETE", `/api/events/${evId}`, tokens.adminA, ids.wsA)).status, 403);

    // PRIVACY: Team Manager & unrelated Employee get 403; cross-WS Admin gets 404
    assert.equal((await apiJson("GET", `/api/events/${evId}`, tokens.managerA, ids.wsA)).status, 403);
    assert.equal((await apiJson("GET", `/api/events/${evId}`, tokens.otherEmp, ids.wsA)).status, 403);
    assert.equal((await apiJson("GET", `/api/events/${evId}`, tokens.adminB, ids.wsB)).status, 404);

    // INVITEE can view, CANNOT edit/move/delete
    assert.equal((await apiJson("GET", `/api/events/${evId}`, tokens.invitee, ids.wsA)).status, 200);
    const invList = await apiJson("GET", "/api/events", tokens.invitee, ids.wsA);
    assert.equal(invList.body.data.length, 1);
    assert.equal((await apiJson("PUT", `/api/events/${evId}`, tokens.invitee, ids.wsA, { title: "Edit" })).status, 403);
    assert.equal((await apiJson("PATCH", `/api/events/${evId}/move`, tokens.invitee, ids.wsA, { eventDate: sundayDate })).status, 403);
    assert.equal((await apiJson("DELETE", `/api/events/${evId}`, tokens.invitee, ids.wsA)).status, 403);

    // TITLE/DESCRIPTION ONLY edit -> BELL ONLY (NO new email!)
    const titleEdit = await apiJson("PUT", `/api/events/${evId}`, tokens.creator, ids.wsA, {
      title: "Quarterly Sync Updated",
      description: "New agenda notes",
    });
    assert.equal(titleEdit.status, 200);
    await new Promise((r) => setTimeout(r, 250));
    const outboxAfterTitle = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(outboxAfterTitle.length, 1, "Title/description-only edit must NOT send email");
    const notifsAfterTitle = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.entityId, evId), eq(notifications.type, "event.updated")));
    assert.equal(notifsAfterTitle.length, 1, "Title/description edit must send bell notification");

    // MOVE INTO PAST rejected
    const movePast = await apiJson("PATCH", `/api/events/${evId}/move`, tokens.creator, ids.wsA, {
      eventDate: pastDate,
    });
    assert.equal(movePast.status, 400);
    assert.equal(movePast.body.error.code, "EVENT_IN_PAST");

    // DATE/TIME CHANGE (move to Sunday weekly off) -> non-blocking warning + IMMEDIATE EMAIL + BELL
    const moveSunday = await apiJson("PATCH", `/api/events/${evId}/move`, tokens.creator, ids.wsA, {
      eventDate: sundayDate,
    });
    assert.equal(moveSunday.status, 200);
    assert.match(moveSunday.body.warning, /weekly off day/);
    await new Promise((r) => setTimeout(r, 250));
    const outboxAfterMove = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(outboxAfterMove.length, 2, "Date/time change must queue immediate email");

    // ISOLATION: Analytics & Dashboard Overview count 0 tasks!
    const kpi = await analyticsService.getKPIData(ids.wsA, "2020-01-01", "2030-12-31");
    assert.equal(kpi.totalTasks, 0);
    const overview = await dashboardService.getOverviewStats(ids.wsA, ids.adminA, ["user_management"], ids.team1);
    assert.equal(overview.totalTasks, 0);

    // DELETE -> sends event.cancelled immediate email + bell to invitee
    const delRes = await apiJson("DELETE", `/api/events/${evId}`, tokens.creator, ids.wsA);
    assert.equal(delRes.status, 200);
    await new Promise((r) => setTimeout(r, 250));
    const cancelNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.entityId, evId), eq(notifications.type, "event.cancelled")));
    assert.equal(cancelNotifs.length, 1);
    const outboxAfterCancel = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, ids.wsA));
    assert.equal(outboxAfterCancel.length, 3, "Cancel must queue immediate email");
  });

  test("Event reminders: late-passed reminder fires once before start, no duplicates, no stale post-start sends", async () => {
    // Event starting in 10 minutes with a 30-min reminder (reminder_at_utc is 20 min in past, event_start_utc is 10 min in future)
    const now = new Date("2026-12-30T10:00:00.000Z"); // 15:30 IST
    const startSoon = new Date(now.getTime() + 10 * 60 * 1000);
    const remPassed = new Date(now.getTime() - 20 * 60 * 1000);

    const lateRemEvId = uuidv4();
    const alreadyStartedEvId = uuidv4();

    await db.insert(userEvents).values([
      {
        id: lateRemEvId,
        workspaceId: ids.wsA,
        createdById: ids.creator,
        title: "Starts Soon Meeting",
        eventDate: "2026-12-30",
        isAllDay: false,
        startTime: "15:40",
        endTime: "16:40",
        reminderMinutes: 30,
        eventStartUtc: startSoon,
        reminderAtUtc: remPassed,
        reminderSentAt: null,
      },
      {
        id: alreadyStartedEvId,
        workspaceId: ids.wsA,
        createdById: ids.creator,
        title: "Already Started Meeting",
        eventDate: "2026-12-30",
        isAllDay: false,
        startTime: "15:00",
        endTime: "16:00",
        reminderMinutes: 30,
        eventStartUtc: new Date(now.getTime() - 30 * 60 * 1000),
        reminderAtUtc: new Date(now.getTime() - 60 * 60 * 1000),
        reminderSentAt: null,
      },
    ]);
    await db.insert(userEventInvitees).values({
      id: uuidv4(),
      eventId: lateRemEvId,
      userId: ids.invitee,
    });

    // First cron run: fires reminder ONLY for lateRemEvId (creator + invitee = 2 notifications)
    const run1 = await userEventService.runEventReminders({
      workspaceId: ids.wsA,
      now,
      skipLock: true,
    });
    assert.equal(run1.sent, 1, "Only the unstarted event should fire");
    assert.equal(run1.inAppCreated, 2, "Both creator and invitee get reminder");
    assert.equal(run1.emailsQueued, 2, "Both creator and invitee get immediate reminder email");

    // Second cron run: ZERO duplicates
    const run2 = await userEventService.runEventReminders({
      workspaceId: ids.wsA,
      now,
      skipLock: true,
    });
    assert.equal(run2.sent, 0);
    assert.equal(run2.inAppCreated, 0);
    assert.equal(run2.emailsQueued, 0);

    // Already-started event must have zero reminder notifications
    const staleNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.workspaceId, ids.wsA), eq(notifications.entityId, alreadyStartedEvId)));
    assert.equal(staleNotifs.length, 0);
  });

  test("5. Event description links are safe & clickable in email HTML and non-event emails stay unchanged", async () => {
    const sample = [
      "Join http://example.com/a?x=1&y=2 and (https://meet.example.com/room_(1)).",
      "Docs: www.example.org/guide, not www.",
      "Raw HTML: <script>alert(1)</script> <img src=x onerror=alert(1)>",
      "Blocked: javascript:alert(1) javascript://https://evil.test data:text/html,<script> vbscript:msg(1) ftp://files.example.com file:///etc/passwd mailto:a@b.com",
      "Boundaries: foo@www.blocked.com mywww.blocked.com",
    ].join("\n");

    const html = linkifyPlainTextToHtml(sample);
    // Allowed schemes become safe anchors with target="_blank" rel="noopener noreferrer" and wrapping
    assert.ok(
      html.includes(
        '<a href="http://example.com/a?x=1&amp;y=2" target="_blank" rel="noopener noreferrer" style="color:#4f46e5;text-decoration:underline;word-break:break-word;overflow-wrap:anywhere;">http://example.com/a?x=1&amp;y=2</a>',
      ),
    );
    assert.ok(
      html.includes(
        '(<a href="https://meet.example.com/room_(1)" target="_blank" rel="noopener noreferrer"',
      ) && html.includes(">https://meet.example.com/room_(1)</a>)."),
    );
    assert.ok(
      html.includes(
        '<a href="https://www.example.org/guide" target="_blank" rel="noopener noreferrer"',
      ) && html.includes(">www.example.org/guide</a>,"),
    );
    // Line breaks kept as <br />
    assert.equal((html.match(/<br \/>/g) || []).length, 4);
    // Raw HTML escaped, never executed
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!html.includes("<img "));
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
    // Disallowed schemes and bad boundaries must NEVER produce anchors
    for (const blocked of [
      'href="javascript:',
      'href="data:',
      'href="vbscript:',
      'href="ftp:',
      'href="file:',
      'href="mailto:',
    ]) {
      assert.ok(!html.includes(blocked), `Must not contain ${blocked}`);
    }
    assert.ok(!html.includes("evil.test\""));
    assert.ok(!html.includes("https://www.blocked.com"));
    assert.ok(!html.includes(">www.blocked.com</a>"));

    // buildNotificationEmail default (linkifyBody omitted) leaves URLs as plain escaped text
    const defaultEmail = buildNotificationEmail({
      workspaceName: "Alpha",
      recipientName: "User",
      title: "Regular Alert",
      body: "Visit https://example.com\nNext line",
      linkUrl: "/dashboard/notifications",
    });
    assert.ok(!defaultEmail.htmlBody.includes('href="https://example.com'));
    assert.ok(defaultEmail.htmlBody.includes("Visit https://example.com<br />Next line"));

    // buildNotificationEmail with linkifyBody: true makes URLs clickable in HTML while keeping textBody plain
    const eventEmail = buildNotificationEmail({
      workspaceName: "Alpha",
      recipientName: "User",
      title: "Event Invite",
      body: "Visit https://example.com\nwww.example.org",
      linkUrl: "/dashboard/calendar?eventId=abc",
      linkifyBody: true,
    });
    assert.ok(
      eventEmail.htmlBody.includes(
        '<a href="https://example.com/" target="_blank" rel="noopener noreferrer"',
      ),
    );
    assert.ok(
      eventEmail.htmlBody.includes(
        '<a href="https://www.example.org/" target="_blank" rel="noopener noreferrer"',
      ),
    );
    assert.ok(eventEmail.htmlBody.includes("<br />"));
    assert.ok(!eventEmail.textBody.includes("<a "));

    // End-to-end A: long URL crossing char 180 stays intact & clickable in email_outbox
    const longPadding = "A".repeat(170);
    const longUrl =
      "https://meet.example.com/very-long-meeting-room/1234567890/abcdefghijklmnopqrstuvwxyz";
    const createRes = await apiJson("POST", "/api/events", tokens.creator, ids.wsA, {
      title: "Linkified Long URL Event",
      description: `${longPadding} ${longUrl}\nExtra trailing note`,
      eventDate: "2026-12-30",
      isAllDay: false,
      startTime: "16:00",
      endTime: "17:00",
      reminderMinutes: 30,
      inviteeIds: [ids.invitee],
    });
    assert.equal(createRes.status, 201);
    const evId = createRes.body.data.id as string;

    // End-to-end B: www., line breaks, XSS & javascript: scheme in invite email
    const createResB = await apiJson("POST", "/api/events", tokens.creator, ids.wsA, {
      title: "Linkified Safety Event",
      description: "Backup: www.example.net\n<script>xss()</script> javascript:alert(1)",
      eventDate: "2026-12-30",
      isAllDay: false,
      startTime: "18:00",
      endTime: "19:00",
      reminderMinutes: 30,
      inviteeIds: [ids.invitee],
    });
    assert.equal(createResB.status, 201);
    const evIdB = createResB.body.data.id as string;

    // Wait briefly for fire-and-forget notification dispatch
    let inviteMail: any = null;
    let inviteMailB: any = null;
    for (let i = 0; i < 20; i++) {
      if (!inviteMail) {
        const rows = await db
          .select()
          .from(emailOutbox)
          .where(
            and(
              eq(emailOutbox.workspaceId, ids.wsA),
              eq(emailOutbox.dedupeKey, `notif:event_invited:${evId}:${ids.invitee}`),
            ),
          );
        if (rows.length > 0) inviteMail = rows[0];
      }
      if (!inviteMailB) {
        const rows = await db
          .select()
          .from(emailOutbox)
          .where(
            and(
              eq(emailOutbox.workspaceId, ids.wsA),
              eq(emailOutbox.dedupeKey, `notif:event_invited:${evIdB}:${ids.invitee}`),
            ),
          );
        if (rows.length > 0) inviteMailB = rows[0];
      }
      if (inviteMail && inviteMailB) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(inviteMail, "Expected long-URL invite email in email_outbox");
    assert.ok(
      inviteMail.htmlBody.includes(
        `<a href="${longUrl}" target="_blank" rel="noopener noreferrer"`,
      ),
      "Long URL crossing char 180 must remain intact and clickable in invite email",
    );

    assert.ok(inviteMailB, "Expected safety invite email in email_outbox");
    assert.ok(
      inviteMailB.htmlBody.includes(
        '<a href="https://www.example.net/" target="_blank" rel="noopener noreferrer"',
      ),
      "www. link must be clickable in invite email",
    );
    assert.ok(inviteMailB.htmlBody.includes("<br />"), "Line breaks must stay as <br />");
    assert.ok(!inviteMailB.htmlBody.includes("<script>"), "Raw script tag must be escaped");
    assert.ok(
      inviteMailB.htmlBody.includes("&lt;script&gt;xss()&lt;/script&gt;"),
      "Escaped script text must remain visible as plain text",
    );
    assert.ok(
      !inviteMailB.htmlBody.includes('href="javascript:'),
      "javascript: scheme must never become a link",
    );
  });
});
