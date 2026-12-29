import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { eq, inArray } from "drizzle-orm";
import { db } from "../src/db/drizzle";
import {
  activityLogs,
  attendanceSettings,
  permissions,
  rolePermissions,
  roles,
  users,
  workspaceHolidays,
  workspaceMembers,
  workspaces,
} from "../src/db/schema";
import { app } from "../src/server";

const RUN = crypto.randomBytes(4).toString("hex");
const created = {
  workspaceIds: [] as string[],
  userIds: [] as string[],
  roleIds: [] as string[],
};

let server: any;
let baseUrl = "";

function makeToken(userId: string, email: string) {
  return jwt.sign({ userId, email }, process.env.JWT_SECRET!, {
    expiresIn: "1h",
  });
}

async function req(
  method: string,
  urlPath: string,
  token: string | null,
  workspaceId: string,
  body?: unknown,
) {
  const headers: Record<string, string> = {
    "x-workspace-id": workspaceId,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as any;
  return { status: res.status, json };
}

before(async () => {
  server = await new Promise<any>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  try {
    if (created.workspaceIds.length > 0) {
      await db
        .delete(workspaceHolidays)
        .where(inArray(workspaceHolidays.workspaceId, created.workspaceIds));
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

describe("GET /api/calendar/work-schedule permissions & isolation", () => {
  test("any active member can read only own workspace schedule; inactive & cross-workspace blocked; editing stays Admin/HR only", async () => {
    const wsA = `cws-a-${RUN}`;
    const wsB = `cws-b-${RUN}`;
    created.workspaceIds.push(wsA, wsB);

    await db.insert(workspaces).values([
      { id: wsA, name: "Cal WS A", timezone: "Asia/Kolkata" },
      { id: wsB, name: "Cal WS B", timezone: "America/New_York" },
    ]);

    const permRows = await db
      .select({ id: permissions.id, name: permissions.name })
      .from(permissions)
      .where(inArray(permissions.name, ["hr_dashboard", "attendance"]));
    const permByName = new Map(permRows.map((p) => [p.name, p.id]));

    const rAdmin = `cws-radm-${RUN}`;
    const rMgr = `cws-rmgr-${RUN}`;
    const rEmp = `cws-remp-${RUN}`;
    created.roleIds.push(rAdmin, rMgr, rEmp);

    await db.insert(roles).values([
      { id: rAdmin, name: `CwsAdm-${RUN}`, isSystem: false },
      { id: rMgr, name: `CwsMgr-${RUN}`, isSystem: false },
      { id: rEmp, name: `CwsEmp-${RUN}`, isSystem: false },
    ]);
    await db.insert(rolePermissions).values([
      { roleId: rAdmin, permissionId: permByName.get("hr_dashboard")! },
      { roleId: rAdmin, permissionId: permByName.get("attendance")! },
      { roleId: rMgr, permissionId: permByName.get("attendance")! },
    ]);

    const uEmpA = `cws-empa-${RUN}`;
    const uMgrA = `cws-mgra-${RUN}`;
    const uInactA = `cws-ina-${RUN}`;
    const uEmpB = `cws-empb-${RUN}`;
    created.userIds.push(uEmpA, uMgrA, uInactA, uEmpB);

    await db.insert(users).values([
      { id: uEmpA, email: `${uEmpA}@t.local`, name: "Emp A", password: "x", isActive: "Active" },
      { id: uMgrA, email: `${uMgrA}@t.local`, name: "Mgr A", password: "x", isActive: "Active" },
      { id: uInactA, email: `${uInactA}@t.local`, name: "Inactive A", password: "x", isActive: "Deactivated" },
      { id: uEmpB, email: `${uEmpB}@t.local`, name: "Emp B", password: "x", isActive: "Active" },
    ]);

    await db.insert(workspaceMembers).values([
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uEmpA, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uMgrA, roleId: rMgr },
      { id: crypto.randomUUID(), workspaceId: wsA, userId: uInactA, roleId: rEmp },
      { id: crypto.randomUUID(), workspaceId: wsB, userId: uEmpB, roleId: rEmp },
    ]);

    // Configure settings for WS A only (WS B intentionally has NO row yet)
    await db.insert(attendanceSettings).values({
      id: crypto.randomUUID(),
      workspaceId: wsA,
      minimumPresentMinutes: 480,
      minimumHalfDayMinutes: 240,
      missedPunchInEnabled: true,
      missedPunchInTime: "10:45",
      weeklyOffDays: "0,6",
    });

    const holA1 = `cws-ha1-${RUN}`;
    const holA2 = `cws-ha2-${RUN}`;
    const holB1 = `cws-hb1-${RUN}`;
    await db.insert(workspaceHolidays).values([
      { id: holA1, workspaceId: wsA, holidayDate: "2026-12-28", name: "Founder Day 🎉 ₹" },
      { id: holA2, workspaceId: wsA, holidayDate: "2027-01-26", name: "गणतंत्र दिवस" },
      { id: holB1, workspaceId: wsB, holidayDate: "2026-12-29", name: "WS B Only Holiday" },
    ]);

    const tEmpA = makeToken(uEmpA, `${uEmpA}@t.local`);
    const tMgrA = makeToken(uMgrA, `${uMgrA}@t.local`);
    const tInactA = makeToken(uInactA, `${uInactA}@t.local`);
    const tEmpB = makeToken(uEmpB, `${uEmpB}@t.local`);

    // 1. Unauthenticated -> 401
    assert.equal((await req("GET", "/api/calendar/work-schedule", null, wsA)).status, 401);

    // 2. Active Employee (no hr_dashboard, no attendance) -> 200 with ONLY WS A data
    const rA = await req("GET", "/api/calendar/work-schedule", tEmpA, wsA);
    assert.equal(rA.status, 200);
    assert.equal(rA.json.data.timezone, "Asia/Kolkata");
    assert.deepEqual(rA.json.data.weeklyOffDays, [0, 6]);
    assert.equal(rA.json.data.missedPunchInEnabled, true);
    assert.equal(rA.json.data.missedPunchInTime, "10:45");
    assert.deepEqual(
      rA.json.data.holidays.map((h: any) => h.id),
      [holA1, holA2],
    );
    assert.equal(rA.json.data.holidays[0].name, "Founder Day 🎉 ₹");
    assert.equal(rA.json.data.holidays[1].name, "गणतंत्र दिवस");

    // 3. Range & year filters work cleanly
    const rRange = await req(
      "GET",
      "/api/calendar/work-schedule?start=2026-12-01&end=2026-12-31",
      tEmpA,
      wsA,
    );
    assert.equal(rRange.status, 200);
    assert.deepEqual(
      rRange.json.data.holidays.map((h: any) => h.id),
      [holA1],
    );

    const rYear = await req(
      "GET",
      "/api/calendar/work-schedule?year=2027",
      tEmpA,
      wsA,
    );
    assert.equal(rYear.status, 200);
    assert.deepEqual(
      rYear.json.data.holidays.map((h: any) => h.id),
      [holA2],
    );

    // 4. Deactivated user -> 403
    assert.equal(
      (await req("GET", "/api/calendar/work-schedule", tInactA, wsA)).status,
      403,
    );

    // 5. Cross-workspace: WS B employee CANNOT access WS A (403)
    assert.equal(
      (await req("GET", "/api/calendar/work-schedule", tEmpB, wsA)).status,
      403,
    );

    // 6. WS B employee accessing WS B sees ONLY WS B holiday + read-only defaults (no row created!)
    const rB = await req("GET", "/api/calendar/work-schedule", tEmpB, wsB);
    assert.equal(rB.status, 200);
    assert.equal(rB.json.data.timezone, "America/New_York");
    assert.deepEqual(rB.json.data.weeklyOffDays, [0]);
    assert.equal(rB.json.data.missedPunchInEnabled, false);
    assert.equal(rB.json.data.missedPunchInTime, "11:30");
    assert.deepEqual(
      rB.json.data.holidays.map((h: any) => h.id),
      [holB1],
    );

    const wsBSettings = await db
      .select({ id: attendanceSettings.id })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.workspaceId, wsB));
    assert.equal(wsBSettings.length, 0, "GET must not write attendance_settings row");

    // 7. Editing remains strictly Admin/HR only (403 for Employee & Manager)
    for (const tok of [tEmpA, tMgrA]) {
      assert.equal(
        (await req("PATCH", "/api/attendance/settings/reminders", tok, wsA, { missedPunchInEnabled: false })).status,
        403,
      );
      assert.equal(
        (await req("POST", "/api/attendance/settings/holidays", tok, wsA, { holidayDate: "2027-03-01", name: "Nope" })).status,
        403,
      );
      assert.equal(
        (await req("DELETE", `/api/attendance/settings/holidays/${holA1}`, tok, wsA)).status,
        403,
      );
    }
  });
});
