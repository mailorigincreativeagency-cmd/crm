import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { db } from "../src/db/drizzle";
import {
  activityLogs,
  attendance,
  attendanceLogs,
  attendanceSettings,
  emailOutbox,
  leaveTypes,
  leaves,
  notificationPreferences,
  notifications,
  permissions,
  rolePermissions,
  roles,
  users,
  workspaceHolidays,
  workspaceMembers,
  workspaces,
} from "../src/db/schema";
import {
  isValidIsoDate,
  isValidTimeHHmm,
  parseWeeklyOffDays,
  serializeWeeklyOffDays,
} from "../src/modules/attendance/attendance-settings.service";
import {
  isWithinReminderWindow,
  missedPunchInService,
} from "../src/modules/attendance/missed-punch-in.service";
import { app } from "../src/server";

const RUN = crypto.randomBytes(4).toString("hex");
const created = {
  workspaceIds: [] as string[],
  userIds: [] as string[],
  roleIds: [] as string[],
  holidayIds: [] as string[],
};

function makeToken(userId: string, email: string) {
  return jwt.sign({ userId, email }, process.env.JWT_SECRET!, {
    expiresIn: "1h",
  });
}

let server: any;
let baseUrl = "";
let has0015Tables = false;

async function req(
  method: string,
  urlPath: string,
  token: string,
  workspaceId: string,
  body?: unknown,
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "x-workspace-id": workspaceId,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, json };
}

before(async () => {
  const [cols] = (await db.execute(sql`
    SELECT COUNT(*) AS cnt
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'attendance_settings'
      AND COLUMN_NAME IN ('missed_punch_in_enabled', 'missed_punch_in_time', 'weekly_off_days')
  `)) as any;
  const [tbls] = (await db.execute(sql`
    SELECT COUNT(*) AS cnt
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'workspace_holidays'
  `)) as any;
  has0015Tables = Number(cols?.[0]?.cnt) === 3 && Number(tbls?.[0]?.cnt) === 1;

  if (!has0015Tables) {
    throw new Error(
      "Local database is missing Migration 0015 columns/table. Apply 0015 (adapted to local collation) before running runtime tests.",
    );
  }

  server = await new Promise<any>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  try {
    if (created.workspaceIds.length > 0) {
      await db
        .delete(emailOutbox)
        .where(inArray(emailOutbox.workspaceId, created.workspaceIds));
      await db
        .delete(notifications)
        .where(inArray(notifications.workspaceId, created.workspaceIds));
      await db
        .delete(notificationPreferences)
        .where(inArray(notificationPreferences.workspaceId, created.workspaceIds));
      await db
        .delete(workspaceHolidays)
        .where(inArray(workspaceHolidays.workspaceId, created.workspaceIds));
      await db
        .delete(leaves)
        .where(inArray(leaves.workspaceId, created.workspaceIds));
      await db
        .delete(leaveTypes)
        .where(inArray(leaveTypes.workspaceId, created.workspaceIds));
      await db
        .delete(attendance)
        .where(inArray(attendance.workspaceId, created.workspaceIds));
      await db
        .delete(attendanceSettings)
        .where(inArray(attendanceSettings.workspaceId, created.workspaceIds));
      await db
        .delete(workspaceMembers)
        .where(inArray(workspaceMembers.workspaceId, created.workspaceIds));
      await db
        .delete(activityLogs)
        .where(inArray(activityLogs.workspaceId, created.workspaceIds));
      await db
        .delete(workspaces)
        .where(inArray(workspaces.id, created.workspaceIds));
    }
    if (created.userIds.length > 0) {
      await db.delete(users).where(inArray(users.id, created.userIds));
    }
    if (created.roleIds.length > 0) {
      await db
        .delete(rolePermissions)
        .where(inArray(rolePermissions.roleId, created.roleIds));
      await db.delete(roles).where(inArray(roles.id, created.roleIds));
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await (db as any).$client?.end?.();
  }
});

describe("Migration 0015 & Missed Punch-In Reminders", () => {
  test("pure validators and 3-hour window boundaries", () => {
    assert.equal(isValidTimeHHmm("11:30"), true);
    assert.equal(isValidTimeHHmm("00:00"), true);
    assert.equal(isValidTimeHHmm("23:59"), true);
    assert.equal(isValidTimeHHmm("24:00"), false);
    assert.equal(isValidTimeHHmm("9:30"), false);

    assert.equal(isValidIsoDate("2026-12-28"), true);
    assert.equal(isValidIsoDate("2027-02-28"), true);
    assert.equal(isValidIsoDate("2027-02-30"), false);
    assert.equal(isValidIsoDate("2027-13-01"), false);

    assert.deepEqual(parseWeeklyOffDays("0"), [0]);
    assert.deepEqual(parseWeeklyOffDays("6,0,6"), [0, 6]);
    assert.deepEqual(parseWeeklyOffDays(""), []);
    assert.equal(serializeWeeklyOffDays([6, 0, 6]), "0,6");
    assert.equal(serializeWeeklyOffDays([]), "");
    assert.throws(() => serializeWeeklyOffDays([7]));

    // 11:30..14:30 exact boundaries
    assert.equal(isWithinReminderWindow(11 * 60 + 29, "11:30", 3), false);
    assert.equal(isWithinReminderWindow(11 * 60 + 30, "11:30", 3), true);
    assert.equal(isWithinReminderWindow(14 * 60 + 29, "11:30", 3), true);
    assert.equal(isWithinReminderWindow(14 * 60 + 30, "11:30", 3), false);

    // Cross-midnight wrap: 22:00..01:00
    assert.equal(isWithinReminderWindow(21 * 60 + 59, "22:00", 3), false);
    assert.equal(isWithinReminderWindow(22 * 60, "22:00", 3), true);
    assert.equal(isWithinReminderWindow(0 * 60 + 59, "22:00", 3), true);
    assert.equal(isWithinReminderWindow(1 * 60, "22:00", 3), false);
  });

  test("exact 0015 SQL applies cleanly against latin1_swedish_ci tables, accepts utf8mb4 Hindi/emoji, and rolls back", async () => {
    const pfx = `t0015_${RUN}`;
    const wsTbl = `${pfx}_workspaces`;
    const usrTbl = `${pfx}_users`;
    const asTbl = `${pfx}_attendance_settings`;
    const whTbl = `${pfx}_workspace_holidays`;

    const rawUp = fs.readFileSync(
      path.join(__dirname, "../drizzle/0015_missed_punch_in_and_holidays.sql"),
      "utf8",
    );
    const rawDown = fs.readFileSync(
      path.join(
        __dirname,
        "../drizzle/rollback_0015_missed_punch_in_and_holidays.sql",
      ),
      "utf8",
    );

    const adaptSql = (s: string) =>
      s
        .split("`attendance_settings`").join(`\`${asTbl}\``)
        .split("`workspace_holidays`").join(`\`${whTbl}\``)
        .split("`workspaces`").join(`\`${wsTbl}\``)
        .split("`users`").join(`\`${usrTbl}\``)
        .split("`fk_ws_holidays_workspace`").join(`\`fk_${pfx}_wh_ws\``)
        .split("`fk_ws_holidays_creator`").join(`\`fk_${pfx}_wh_usr\``);

    const execStatements = async (sqlText: string) => {
      const statements = sqlText
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .split(";")
        .map((st) => st.trim())
        .filter(Boolean);
      for (const st of statements) {
        await db.execute(sql.raw(st));
      }
    };

    try {
      // Simulate live latin1_swedish_ci parent tables
      await db.execute(
        sql.raw(`
          CREATE TABLE \`${wsTbl}\` (
            \`id\` varchar(36) NOT NULL PRIMARY KEY
          ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci
        `),
      );
      await db.execute(
        sql.raw(`
          CREATE TABLE \`${usrTbl}\` (
            \`id\` varchar(36) NOT NULL PRIMARY KEY
          ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci
        `),
      );
      await db.execute(
        sql.raw(`
          CREATE TABLE \`${asTbl}\` (
            \`id\` varchar(36) NOT NULL PRIMARY KEY,
            \`workspace_id\` varchar(36) NOT NULL,
            \`minimum_present_minutes\` int NOT NULL DEFAULT 480,
            \`minimum_half_day_minutes\` int NOT NULL DEFAULT 240,
            CONSTRAINT \`fk_${pfx}_as_ws\` FOREIGN KEY (\`workspace_id\`) REFERENCES \`${wsTbl}\` (\`id\`) ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci
        `),
      );

      // Run exact 0015 UP SQL
      await execStatements(adaptSql(rawUp));

      // Verify defaults on an existing workspace row
      await db.execute(sql.raw(`INSERT INTO \`${wsTbl}\` (id) VALUES ('ws-1')`));
      await db.execute(sql.raw(`INSERT INTO \`${usrTbl}\` (id) VALUES ('u-1')`));
      await db.execute(
        sql.raw(
          `INSERT INTO \`${asTbl}\` (id, workspace_id) VALUES ('as-1', 'ws-1')`,
        ),
      );
      const [asRows] = (await db.execute(
        sql.raw(`SELECT missed_punch_in_enabled, missed_punch_in_time, weekly_off_days FROM \`${asTbl}\` WHERE id = 'as-1'`),
      )) as any;
      assert.equal(Number(asRows[0].missed_punch_in_enabled), 0);
      assert.equal(asRows[0].missed_punch_in_time, "11:30");
      assert.equal(asRows[0].weekly_off_days, "0");

      // Verify utf8mb4 Hindi + emoji + rupee stored cleanly on holiday name
      const testName = "दीपावली 🎉 ₹500 Bonus";
      await db.execute(
        sql`INSERT INTO ${sql.raw(`\`${whTbl}\``)} (id, workspace_id, holiday_date, name, created_by_id) VALUES ('h-1', 'ws-1', '2026-11-08', ${testName}, 'u-1')`,
      );
      const [hRows] = (await db.execute(
        sql.raw(`SELECT name FROM \`${whTbl}\` WHERE id = 'h-1'`),
      )) as any;
      assert.equal(hRows[0].name, testName);

      // Verify FK collations match live latin1_swedish_ci
      const [colMeta] = (await db.execute(sql`
        SELECT COLUMN_NAME, COLLATION_NAME
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${whTbl}
          AND COLUMN_NAME IN ('workspace_id', 'created_by_id', 'name')
      `)) as any;
      const byCol = new Map(
        colMeta.map((r: any) => [r.COLUMN_NAME, r.COLLATION_NAME]),
      );
      assert.equal(byCol.get("workspace_id"), "latin1_swedish_ci");
      assert.equal(byCol.get("created_by_id"), "latin1_swedish_ci");
      assert.equal(byCol.get("name"), "utf8mb4_unicode_ci");

      // Run exact 0015 ROLLBACK SQL
      await execStatements(adaptSql(rawDown));

      const [dropped] = (await db.execute(sql`
        SELECT TABLE_NAME FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${whTbl}
      `)) as any;
      assert.equal(dropped.length, 0);
    } finally {
      await db.execute(sql.raw(`DROP TABLE IF EXISTS \`${whTbl}\``));
      await db.execute(sql.raw(`DROP TABLE IF EXISTS \`${asTbl}\``));
      await db.execute(sql.raw(`DROP TABLE IF EXISTS \`${usrTbl}\``));
      await db.execute(sql.raw(`DROP TABLE IF EXISTS \`${wsTbl}\``));
    }
  });

  test("settings API enforces Admin/HR (hr_dashboard) only, cross-workspace isolation, and worker skips/dedupe/preferences/timezones", async () => {
    const wsA = `mpi-ws-a-${RUN}`;
    const wsB = `mpi-ws-b-${RUN}`;
    created.workspaceIds.push(wsA, wsB);

    await db.insert(workspaces).values([
      { id: wsA, name: "Reminder WS A", timezone: "Asia/Kolkata" },
      { id: wsB, name: "Reminder WS B", timezone: "America/New_York" },
    ]);

    // Fetch existing permission rows (hr_dashboard & attendance)
    const permRows = await db
      .select({ id: permissions.id, name: permissions.name })
      .from(permissions)
      .where(inArray(permissions.name, ["hr_dashboard", "attendance"]));
    const permByName = new Map(permRows.map((p) => [p.name, p.id]));
    assert.ok(permByName.get("hr_dashboard"), "hr_dashboard permission must exist");
    assert.ok(permByName.get("attendance"), "attendance permission must exist");

    const rAdmin = `mpi-r-adm-${RUN}`;
    const rMgr = `mpi-r-mgr-${RUN}`;
    const rEmp = `mpi-r-emp-${RUN}`;
    created.roleIds.push(rAdmin, rMgr, rEmp);

    await db.insert(roles).values([
      { id: rAdmin, name: `MpiAdm-${RUN}`, isSystem: false },
      { id: rMgr, name: `MpiMgr-${RUN}`, isSystem: false },
      { id: rEmp, name: `MpiEmp-${RUN}`, isSystem: false },
    ]);
    await db.insert(rolePermissions).values([
      { roleId: rAdmin, permissionId: permByName.get("hr_dashboard")! },
      { roleId: rAdmin, permissionId: permByName.get("attendance")! },
      { roleId: rMgr, permissionId: permByName.get("attendance")! },
    ]);

    const uAdminA = `mpi-adm-a-${RUN}`;
    const uAdminB = `mpi-adm-b-${RUN}`;
    const uMgrA = `mpi-mgr-a-${RUN}`;
    const uEmpA = `mpi-emp-a-${RUN}`; // normal eligible user
    const uInactive = `mpi-inact-${RUN}`;
    const uLeave = `mpi-leave-${RUN}`;
    const uPunched = `mpi-punch-${RUN}`;
    const uNight = `mpi-night-${RUN}`;
    const uPrefOff = `mpi-prefoff-${RUN}`;
    const uPrefDigest = `mpi-prefdig-${RUN}`;
    const uEmpB = `mpi-emp-b-${RUN}`;

    created.userIds.push(
      uAdminA,
      uAdminB,
      uMgrA,
      uEmpA,
      uInactive,
      uLeave,
      uPunched,
      uNight,
      uPrefOff,
      uPrefDigest,
      uEmpB,
    );

    await db.insert(users).values([
      { id: uAdminA, email: `${uAdminA}@t.local`, name: "Admin A", password: "x", isActive: "Active" },
      { id: uAdminB, email: `${uAdminB}@t.local`, name: "Admin B", password: "x", isActive: "Active" },
      { id: uMgrA, email: `${uMgrA}@t.local`, name: "Mgr A", password: "x", isActive: "Active" },
      { id: uEmpA, email: `${uEmpA}@t.local`, name: "Emp A", password: "x", isActive: "Active" },
      { id: uInactive, email: `${uInactive}@t.local`, name: "Inactive", password: "x", isActive: "Deactivated" },
      { id: uLeave, email: `${uLeave}@t.local`, name: "On Leave", password: "x", isActive: "Active" },
      { id: uPunched, email: `${uPunched}@t.local`, name: "Punched", password: "x", isActive: "Active" },
      { id: uNight, email: `${uNight}@t.local`, name: "Night Shift", password: "x", isActive: "Active" },
      { id: uPrefOff, email: `${uPrefOff}@t.local`, name: "Pref Off", password: "x", isActive: "Active" },
      { id: uPrefDigest, email: `${uPrefDigest}@t.local`, name: "Pref Digest", password: "x", isActive: "Active" },
      { id: uEmpB, email: `${uEmpB}@t.local`, name: "Emp B", password: "x", isActive: "Active" },
    ]);

    await db.insert(workspaceMembers).values([
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uAdminA, roleId: rAdmin },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uMgrA, roleId: rMgr },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uEmpA, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uInactive, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uLeave, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uPunched, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uNight, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uPrefOff, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uPrefDigest, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsB, userId: uAdminB, roleId: rAdmin },
      { id: crypto.randomUUID(), workspaceId: wsB, userId: uEmpB, roleId: rEmp },
    ]);

    const tAdminA = makeToken(uAdminA, `${uAdminA}@t.local`);
    const tAdminB = makeToken(uAdminB, `${uAdminB}@t.local`);
    const tMgrA = makeToken(uMgrA, `${uMgrA}@t.local`);
    const tEmpA = makeToken(uEmpA, `${uEmpA}@t.local`);

    // 1. Default settings check (disabled, 11:30, Sunday off [0], workspace timezone)
    const getA = await req("GET", "/api/attendance/settings/reminders", tAdminA, wsA);
    assert.equal(getA.status, 200);
    assert.equal(getA.json.data.missedPunchInEnabled, false);
    assert.equal(getA.json.data.missedPunchInTime, "11:30");
    assert.deepEqual(getA.json.data.weeklyOffDays, [0]);
    assert.equal(getA.json.data.timezone, "Asia/Kolkata");
    assert.equal(getA.json.data.windowHours, 3);

    // 2. Manager (has attendance, NO hr_dashboard) and Employee both get 403
    for (const tok of [tMgrA, tEmpA]) {
      assert.equal((await req("GET", "/api/attendance/settings/reminders", tok, wsA)).status, 403);
      assert.equal((await req("PATCH", "/api/attendance/settings/reminders", tok, wsA, { missedPunchInEnabled: true })).status, 403);
      assert.equal((await req("GET", "/api/attendance/settings/holidays", tok, wsA)).status, 403);
      assert.equal((await req("POST", "/api/attendance/settings/holidays", tok, wsA, { holidayDate: "2026-12-30", name: "Test" })).status, 403);
    }

    // 3. Holiday CRUD + Hindi/emoji + duplicate 409 + cross-workspace 404
    const badDate = await req("POST", "/api/attendance/settings/holidays", tAdminA, wsA, {
      holidayDate: "2027-02-30",
      name: "Bad",
    });
    assert.equal(badDate.status, 400);

    const hCreate = await req("POST", "/api/attendance/settings/holidays", tAdminA, wsA, {
      holidayDate: "2026-12-29", // Tuesday
      name: "स्थापना दिवस 🎉 ₹",
    });
    assert.equal(hCreate.status, 201);
    const holidayId = hCreate.json.data.id;
    created.holidayIds.push(holidayId);
    assert.equal(hCreate.json.data.name, "स्थापना दिवस 🎉 ₹");

    const hDup = await req("POST", "/api/attendance/settings/holidays", tAdminA, wsA, {
      holidayDate: "2026-12-29",
      name: "Dup",
    });
    assert.equal(hDup.status, 409);

    const crossDel = await req("DELETE", `/api/attendance/settings/holidays/${holidayId}`, tAdminB, wsB);
    assert.equal(crossDel.status, 404);

    // 4. Disabled by default -> worker skips WS A
    // 2026-12-28 is a Monday. 11:30 IST = 06:00 UTC.
    const mon1130Ist = new Date("2026-12-28T06:00:00Z");
    const rDisabled = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsA,
      now: mon1130Ist,
      skipLock: true,
    });
    assert.equal(rDisabled.skippedDisabled, 1);
    assert.equal(rDisabled.inAppCreated, 0);

    // 5. Enable WS A: 11:30 IST, Sunday off (0)
    const patchA = await req("PATCH", "/api/attendance/settings/reminders", tAdminA, wsA, {
      missedPunchInEnabled: true,
      missedPunchInTime: "11:30",
      weeklyOffDays: [0],
    });
    assert.equal(patchA.status, 200);

    // Also enable WS B (America/New_York — at 06:00 UTC it is 01:00 EST, outside window!)
    await req("PATCH", "/api/attendance/settings/reminders", tAdminB, wsB, {
      missedPunchInEnabled: true,
      missedPunchInTime: "11:30",
      weeklyOffDays: [0],
    });

    // Seed leave, attendance, night shift, preferences
    const ltId = `mpi-lt-${RUN}`;
    await db.insert(leaveTypes).values({
      id: ltId,
      workspaceId: wsA,
      name: "Casual",
    });
    await db.insert(leaves).values({
      id: `mpi-lv-${RUN}`,
      userId: uLeave,
      workspaceId: wsA,
      leaveTypeId: ltId,
      startDate: "2026-12-28",
      endDate: "2026-12-28",
      status: "APPROVED",
    });
    await db.insert(attendance).values({
      id: `mpi-att-p-${RUN}`,
      userId: uPunched,
      workspaceId: wsA,
      date: "2026-12-28",
      status: "PRESENT",
      checkInTime: new Date("2026-12-28T03:30:00Z"),
    });
    // Night-shift worker punched IN on 2026-12-27 at 22:00 UTC (8h before 06:00 UTC) and hasn't punched OUT
    const nightAttId = `mpi-att-n-${RUN}`;
    await db.insert(attendance).values({
      id: nightAttId,
      userId: uNight,
      workspaceId: wsA,
      date: "2026-12-27",
      status: "PRESENT",
      checkInTime: new Date("2026-12-27T22:00:00Z"),
    });
    await db.insert(attendanceLogs).values({
      id: `mpi-log-n-${RUN}`,
      attendanceId: nightAttId,
      type: "IN",
      timestamp: new Date("2026-12-27T22:00:00Z"),
    });

    // Preferences
    await db.insert(notificationPreferences).values([
      {
        id: crypto.randomUUID(),
        workspaceId: wsA,
        userId: uPrefOff,
        type: "attendance.missed_punch_in",
        inAppEnabled: false,
        emailMode: "off",
      },
      {
        id: crypto.randomUUID(),
        workspaceId: wsA,
        userId: uPrefDigest,
        type: "attendance.missed_punch_in",
        inAppEnabled: true,
        emailMode: "digest",
      },
    ]);

    // 6. Outside window: 11:29 IST (05:59 UTC) and 14:30 IST (09:00 UTC)
    const rBefore = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsA,
      now: new Date("2026-12-28T05:59:00Z"),
      skipLock: true,
    });
    assert.equal(rBefore.skippedWindow, 1);
    const rAfter = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsA,
      now: new Date("2026-12-28T09:00:00Z"),
      skipLock: true,
    });
    assert.equal(rAfter.skippedWindow, 1);

    // 7. Sunday weekly off: 2026-12-27 11:30 IST (06:00 UTC)
    const rSun = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsA,
      now: new Date("2026-12-27T06:00:00Z"),
      skipLock: true,
    });
    assert.equal(rSun.skippedWeeklyOff, 1);

    // 8. Holiday: 2026-12-29 (Tue) 11:30 IST (06:00 UTC)
    const rHol = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsA,
      now: new Date("2026-12-29T06:00:00Z"),
      skipLock: true,
    });
    assert.equal(rHol.skippedHoliday, 1);

    // 9. Multi-timezone check at 06:00 UTC Monday: WS B (NY = 01:00 EST) must be skipped!
    const rWsB = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsB,
      now: mon1130Ist,
      skipLock: true,
    });
    assert.equal(rWsB.skippedWindow, 1);

    // 10. Inside window: Monday 2026-12-28 11:30 IST (06:00 UTC)
    // Eligible: uAdminA, uMgrA, uEmpA, uPrefOff, uPrefDigest (5 users)
    // Skipped: uInactive (inactive), uLeave (approved leave), uPunched (attendance row), uNight (active IN <14h)
    const rRun1 = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsA,
      now: mon1130Ist,
      skipLock: true,
    });
    assert.equal(rRun1.eligible, 5);
    assert.equal(rRun1.inAppCreated, 4); // uPrefOff has inAppEnabled: false
    assert.equal(rRun1.emailsQueued, 3); // uPrefOff (off) and uPrefDigest (digest) excluded from immediate email

    // Confirm plain ASCII subject (latin1-safe)
    const outboxRows = await db
      .select({
        recipientUserId: emailOutbox.recipientUserId,
        subject: emailOutbox.subject,
      })
      .from(emailOutbox)
      .where(eq(emailOutbox.workspaceId, wsA));
    assert.equal(outboxRows.length, 3);
    for (const row of outboxRows) {
      assert.ok(/^[\x20-\x7E]+$/.test(row.subject), `Expected ASCII subject, got: ${row.subject}`);
    }

    // Confirm uPrefDigest notification is queued for daily digest (digestSentAt IS NULL)
    const [digNotif] = await db
      .select({ digestSentAt: notifications.digestSentAt })
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, wsA),
          eq(notifications.recipientId, uPrefDigest),
          like(notifications.dedupeKey, "missed_punch_in:%"),
        ),
      );
    assert.equal(digNotif.digestSentAt, null);

    // 11. Running again later in the same 3-hour window (13:00 IST) sends ZERO duplicates!
    const rRun2 = await missedPunchInService.runMissedPunchInReminders({
      workspaceId: wsA,
      now: new Date("2026-12-28T07:30:00Z"),
      skipLock: true,
    });
    assert.equal(rRun2.inAppCreated, 0);
    assert.equal(rRun2.emailsQueued, 0);

    // Delete holiday via authorized Admin A succeeds
    const hDel = await req("DELETE", `/api/attendance/settings/holidays/${holidayId}`, tAdminA, wsA);
    assert.equal(hDel.status, 200);
  });
});
