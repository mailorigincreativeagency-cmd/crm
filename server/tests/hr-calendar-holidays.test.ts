import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import { eq, inArray } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";

import { app } from "../src/server";
import { db } from "../src/db/drizzle";
import {
  workspaces,
  users,
  roles,
  permissions,
  rolePermissions,
  workspaceMembers,
  attendanceSettings,
  workspaceHolidays,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";

let server: http.Server;
let baseUrl = "";

const tag = uuidv4().slice(0, 8);
const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  roleHr: uuidv4(),
  roleEmp: uuidv4(),
  hrUser: uuidv4(),
  empUser: uuidv4(),
  wsBUser: uuidv4(),
  holDec31: uuidv4(),
  holJanNext: uuidv4(),
  holWsB: uuidv4(),
};

const tokens = { hr: "", emp: "", wsB: "" };

async function apiGet(route: string, token: string, workspaceId: string) {
  const res = await fetch(`${baseUrl}${route}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "x-workspace-id": workspaceId,
    },
  });
  return { status: res.status, body: (await res.json()) as any };
}

describe("HR Calendar & User Calendar share exact holidays and weeklyOffDays", () => {
  before(async () => {
    const pw = await argon2.hash("Password123!");

    // WS A uses west-of-UTC timezone (America/New_York) to prove 31st-of-month bug is fixed!
    await db.insert(workspaces).values([
      { id: ids.wsA, name: `HRC WS A ${tag}`, timezone: "America/New_York" },
      { id: ids.wsB, name: `HRC WS B ${tag}`, timezone: "Asia/Kolkata" },
    ]);

    const [permHrCal] = await db
      .select()
      .from(permissions)
      .where(eq(permissions.name, "hr_calendar"))
      .limit(1);
    assert.ok(permHrCal, "hr_calendar permission must exist");

    await db.insert(roles).values([
      { id: ids.roleHr, name: `HRCR-${tag}`, description: "test" },
      { id: ids.roleEmp, name: `HRCE-${tag}`, description: "test" },
    ]);
    await db.insert(rolePermissions).values([
      { roleId: ids.roleHr, permissionId: permHrCal.id },
    ]);

    await db.insert(users).values([
      { id: ids.hrUser, name: `HR ${tag}`, email: `hrc-hr-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.empUser, name: `Emp ${tag}`, email: `hrc-emp-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
      { id: ids.wsBUser, name: `WsB ${tag}`, email: `hrc-wsb-${tag}@test.local`, password: pw, isActive: "Active", emailVerified: true },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.hrUser, roleId: ids.roleHr },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.empUser, roleId: ids.roleEmp },
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.wsBUser, roleId: ids.roleHr },
    ]);

    await db.insert(attendanceSettings).values([
      { id: uuidv4(), workspaceId: ids.wsA, weeklyOffDays: "0,6" },
      { id: uuidv4(), workspaceId: ids.wsB, weeklyOffDays: "5" },
    ]);

    await db.insert(workspaceHolidays).values([
      { id: ids.holDec31, workspaceId: ids.wsA, holidayDate: "2026-12-31", name: `Year End ${tag}` },
      { id: ids.holJanNext, workspaceId: ids.wsA, holidayDate: "2027-01-26", name: `Republic Day ${tag}` },
      { id: ids.holWsB, workspaceId: ids.wsB, holidayDate: "2026-12-28", name: `WS B Only ${tag}` },
    ]);

    tokens.hr = generateTokens({ userId: ids.hrUser, email: `hrc-hr-${tag}@test.local`, workspaceId: ids.wsA, role: `HRCR-${tag}` }).accessToken;
    tokens.emp = generateTokens({ userId: ids.empUser, email: `hrc-emp-${tag}@test.local`, workspaceId: ids.wsA, role: `HRCE-${tag}` }).accessToken;
    tokens.wsB = generateTokens({ userId: ids.wsBUser, email: `hrc-wsb-${tag}@test.local`, workspaceId: ids.wsB, role: `HRCR-${tag}` }).accessToken;

    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}/api`;
  });

  after(async () => {
    try {
      await db.delete(workspaceHolidays).where(inArray(workspaceHolidays.id, [ids.holDec31, ids.holJanNext, ids.holWsB]));
      await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
      await db.delete(users).where(inArray(users.id, [ids.hrUser, ids.empUser, ids.wsBUser]));
      await db.delete(roles).where(inArray(roles.id, [ids.roleHr, ids.roleEmp]));
    } finally {
      server?.close();
    }
  });

  test("HR Calendar and User Calendar return identical holidays (incl. 31st & other months) and weeklyOffDays", async () => {
    const userSched = await apiGet("/calendar/work-schedule", tokens.hr, ids.wsA);
    const hrCal = await apiGet("/hr-calendar/events?month=12&year=2026", tokens.hr, ids.wsA);

    assert.equal(userSched.status, 200);
    assert.equal(hrCal.status, 200);

    // Same weeklyOffDays & timezone
    assert.deepEqual(hrCal.body.data.weeklyOffDays, userSched.body.data.weeklyOffDays);
    assert.deepEqual(hrCal.body.data.weeklyOffDays, [0, 6]);
    assert.equal(hrCal.body.data.timezone, "America/New_York");

    // Same holiday dates & IDs (both 2026-12-31 AND 2027-01-26!)
    const userHolidayDates = userSched.body.data.holidays.map((h: any) => h.holidayDate).sort();
    const hrHolidayDates = hrCal.body.data.holidays.map((h: any) => h.start).sort();
    assert.deepEqual(hrHolidayDates, userHolidayDates);
    assert.deepEqual(hrHolidayDates, ["2026-12-31", "2027-01-26"]);

    // Cross-workspace isolation: WS B holiday excluded from WS A
    assert.equal(
      hrCal.body.data.holidays.some((h: any) => h.id === `holiday-${ids.holWsB}`),
      false,
    );
  });

  test("Preserves existing permissions: employee gets 403 on HR calendar but 200 on user work-schedule", async () => {
    assert.equal((await apiGet("/hr-calendar/events", tokens.emp, ids.wsA)).status, 403);
    assert.equal((await apiGet("/calendar/work-schedule", tokens.emp, ids.wsA)).status, 200);

    // WS B HR sees ONLY WS B holiday and weeklyOffDays
    const wsBHr = await apiGet("/hr-calendar/events", tokens.wsB, ids.wsB);
    assert.equal(wsBHr.status, 200);
    assert.deepEqual(wsBHr.body.data.weeklyOffDays, [5]);
    assert.deepEqual(
      wsBHr.body.data.holidays.map((h: any) => h.start),
      ["2026-12-28"],
    );
  });
});
