import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import axios from "axios";
import { eq, and } from "drizzle-orm";

const dbUrl = process.env.DATABASE_URL || "";
if (!dbUrl || !/test/i.test(dbUrl)) {
  throw new Error(
    "Refusing to run tests: DATABASE_URL must point to a dedicated test database (name containing 'test').",
  );
}

// Ensure required SMTP env vars exist for config validation during tests
process.env.SMTP_HOST ||= "smtp.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_SECURE ||= "true";
process.env.SMTP_USER ||= "test@example.test";
process.env.SMTP_PASS ||= "SUPER_SECRET_SMTP_TEST_PASS_DO_NOT_LOG";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";
process.env.MAIL_FROM_NAME ||= "Origin CRM Test";
process.env.MAIL_SEND_DELAY_MS ||= "0";
process.env.MAIL_MAX_PER_HOUR ||= "100";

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
  attendanceSettings,
  leaveTypes,
  leaves,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";

const PASSWORD = "TestPassword123!";
let server: http.Server;
let baseUrl = "";
const originalAxiosPost = axios.post.bind(axios);

const ids = {
  adminRole: "",
  managerRole: "",
  employeeRole: "",
  analyticsOnlyRole: uuidv4(),
  wsA: uuidv4(),
  wsB: uuidv4(),
  teamA1: uuidv4(),
  teamA2: uuidv4(),
  teamB: uuidv4(),
  adminA: uuidv4(),
  empA1: uuidv4(),
  empA2: uuidv4(),
  analystA: uuidv4(),
  sharedUser: uuidv4(),
  adminB: uuidv4(),
  empB: uuidv4(),
  taskA1: uuidv4(),
  taskA2: uuidv4(),
  leaveTypeA: uuidv4(),
  leaveTypeB: uuidv4(),
  leaveA1: uuidv4(),
  leaveB: uuidv4(),
};

const tokens = {
  adminA: "",
  empA1: "",
  analystA: "",
  adminB: "",
  empB: "",
};

async function api(
  method: string,
  path: string,
  opts: { token?: string; workspaceId?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.token) headers["Authorization"] = `Bearer ${opts.token}`;
  if (opts.workspaceId !== undefined) headers["x-workspace-id"] = opts.workspaceId;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, body: json };
}

before(async () => {
  axios.post = (async () => ({ data: { messageId: "test-mocked" } })) as any;

  const allPermNames = [
    "dashboard_access",
    "my_tasks",
    "kanban_board",
    "calendar",
    "hr_dashboard",
    "attendance",
    "leave_management",
    "leave_type_management",
    "hr_calendar",
    "email_center",
    "team_management",
    "analytics",
    "user_management",
    "workspaces",
    "role_management",
    "activity_logs",
  ];
  const permMap = new Map<string, string>();
  const existingPerms = await db.select().from(permissions);
  for (const p of existingPerms) permMap.set(p.name, p.id);
  for (const name of allPermNames) {
    if (!permMap.has(name)) {
      const id = uuidv4();
      await db.insert(permissions).values({ id, name, description: name, module: "test" });
      permMap.set(name, id);
    }
  }

  async function ensureRole(name: string, perms: string[]) {
    const [existing] = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
    if (existing) {
      for (const pName of perms) {
        const pid = permMap.get(pName)!;
        const [rp] = await db
          .select()
          .from(rolePermissions)
          .where(and(eq(rolePermissions.roleId, existing.id), eq(rolePermissions.permissionId, pid)))
          .limit(1);
        if (!rp) await db.insert(rolePermissions).values({ roleId: existing.id, permissionId: pid });
      }
      return existing.id;
    }
    const id = uuidv4();
    await db.insert(roles).values({ id, name, description: name, isSystem: true });
    for (const pName of perms) {
      await db.insert(rolePermissions).values({ roleId: id, permissionId: permMap.get(pName)! });
    }
    return id;
  }

  ids.adminRole = await ensureRole("Admin", allPermNames);
  ids.managerRole = await ensureRole("Manager", [
    "dashboard_access",
    "my_tasks",
    "kanban_board",
    "calendar",
    "team_management",
    "leave_management",
    "attendance",
  ]);
  ids.employeeRole = await ensureRole("Employee", [
    "dashboard_access",
    "my_tasks",
    "kanban_board",
    "calendar",
  ]);

  // Custom role with ONLY analytics (no user_management, no team_management)
  await db.insert(roles).values({
    id: ids.analyticsOnlyRole,
    name: `Analyst-${ids.wsA.slice(0, 6)}`,
    description: "Analytics only custom role",
    isSystem: false,
  });
  await db.insert(rolePermissions).values({
    roleId: ids.analyticsOnlyRole,
    permissionId: permMap.get("analytics")!,
  });

  const hashedPassword = await argon2.hash(PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  await db.insert(workspaces).values([
    { id: ids.wsA, name: `S2 Company A ${ids.wsA.slice(0, 6)}`, timezone: "UTC" },
    { id: ids.wsB, name: `S2 Company B ${ids.wsB.slice(0, 6)}`, timezone: "UTC" },
  ]);
  await db.insert(attendanceSettings).values([
    { id: uuidv4(), workspaceId: ids.wsA, minimumPresentMinutes: 480, minimumHalfDayMinutes: 240 },
    { id: uuidv4(), workspaceId: ids.wsB, minimumPresentMinutes: 480, minimumHalfDayMinutes: 240 },
  ]);

  await db.insert(teams).values([
    { id: ids.teamA1, name: "S2 Team A1", workspaceId: ids.wsA, color: "#111111" },
    { id: ids.teamA2, name: "S2 Team A2", workspaceId: ids.wsA, color: "#222222" },
    { id: ids.teamB, name: "S2 Team B", workspaceId: ids.wsB, color: "#333333" },
  ]);

  await db.insert(users).values([
    { id: ids.adminA, email: `s2-admin-a-${ids.wsA.slice(0, 6)}@test.local`, name: "S2 Admin A", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.empA1, email: `s2-emp-a1-${ids.wsA.slice(0, 6)}@test.local`, name: "S2 Emp A1", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.empA2, email: `s2-emp-a2-${ids.wsA.slice(0, 6)}@test.local`, name: "S2 Emp A2", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.analystA, email: `s2-analyst-a-${ids.wsA.slice(0, 6)}@test.local`, name: "S2 Analyst A", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.sharedUser, email: `s2-shared-${ids.wsA.slice(0, 6)}@test.local`, name: "S2 Shared", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.adminB, email: `s2-admin-b-${ids.wsB.slice(0, 6)}@test.local`, name: "S2 Admin B", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.empB, email: `s2-emp-b-${ids.wsB.slice(0, 6)}@test.local`, name: "S2 Emp B", password: hashedPassword, emailVerified: true, isActive: "Active" },
  ]);

  await db.insert(workspaceMembers).values([
    { id: uuidv4(), userId: ids.adminA, workspaceId: ids.wsA, roleId: ids.adminRole, teamId: null },
    { id: uuidv4(), userId: ids.empA1, workspaceId: ids.wsA, roleId: ids.employeeRole, teamId: ids.teamA1 },
    { id: uuidv4(), userId: ids.empA2, workspaceId: ids.wsA, roleId: ids.employeeRole, teamId: ids.teamA2 },
    { id: uuidv4(), userId: ids.analystA, workspaceId: ids.wsA, roleId: ids.analyticsOnlyRole, teamId: ids.teamA1 },
    { id: uuidv4(), userId: ids.sharedUser, workspaceId: ids.wsA, roleId: ids.employeeRole, teamId: ids.teamA1 },
    { id: uuidv4(), userId: ids.sharedUser, workspaceId: ids.wsB, roleId: ids.employeeRole, teamId: ids.teamB },
    { id: uuidv4(), userId: ids.adminB, workspaceId: ids.wsB, roleId: ids.adminRole, teamId: null },
    { id: uuidv4(), userId: ids.empB, workspaceId: ids.wsB, roleId: ids.employeeRole, teamId: ids.teamB },
  ]);

  await db.insert(tasks).values([
    { id: ids.taskA1, title: "S2 Analyst Own Task", workspaceId: ids.wsA, teamId: ids.teamA1, assigneeId: ids.analystA, createdById: ids.analystA, status: "TODO", priority: "MEDIUM" },
    { id: ids.taskA2, title: "S2 Secret Teammate Task", workspaceId: ids.wsA, teamId: ids.teamA1, assigneeId: ids.empA1, createdById: ids.empA1, status: "TODO", priority: "HIGH" },
  ]);
  await db.insert(taskAssignees).values([
    { id: uuidv4(), taskId: ids.taskA1, userId: ids.analystA },
    { id: uuidv4(), taskId: ids.taskA2, userId: ids.empA1 },
  ]);

  await db.insert(leaveTypes).values([
    { id: ids.leaveTypeA, workspaceId: ids.wsA, name: "Annual A", color: "#3b82f6", defaultDays: 10, isPaid: true, requiresApproval: true, isActive: true },
    { id: ids.leaveTypeB, workspaceId: ids.wsB, name: "Annual B", color: "#ef4444", defaultDays: 10, isPaid: true, requiresApproval: true, isActive: true },
  ]);
  await db.insert(leaves).values([
    { id: ids.leaveA1, userId: ids.empA1, workspaceId: ids.wsA, leaveTypeId: ids.leaveTypeA, startDate: "2027-03-01", endDate: "2027-03-02", status: "PENDING", reason: "Trip" },
    { id: ids.leaveB, userId: ids.empB, workspaceId: ids.wsB, leaveTypeId: ids.leaveTypeB, startDate: "2027-03-01", endDate: "2027-03-02", status: "PENDING", reason: "Private" },
  ]);

  tokens.adminA = generateTokens({ userId: ids.adminA, email: "", workspaceId: ids.wsA, roleId: ids.adminRole }).accessToken;
  tokens.empA1 = generateTokens({ userId: ids.empA1, email: "", workspaceId: ids.wsA, roleId: ids.employeeRole }).accessToken;
  tokens.analystA = generateTokens({ userId: ids.analystA, email: "", workspaceId: ids.wsA, roleId: ids.analyticsOnlyRole }).accessToken;
  tokens.adminB = generateTokens({ userId: ids.adminB, email: "", workspaceId: ids.wsB, roleId: ids.adminRole }).accessToken;
  tokens.empB = generateTokens({ userId: ids.empB, email: "", workspaceId: ids.wsB, roleId: ids.employeeRole }).accessToken;

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  axios.post = originalAxiosPost;
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("Step 2: Analytics & Activity permissions and task scoping", () => {
  test("employee without analytics/activity_logs permission is blocked (403)", async () => {
    assert.equal((await api("GET", "/api/analytics/kpi", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/analytics/tasks", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/analytics/team", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/activities", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
  });

  test("custom analytics-only role cannot see teammates' tasks in /analytics/tasks or /analytics/kpi", async () => {
    const tasksRes = await api("GET", "/api/analytics/tasks?dateFrom=2020-01-01&dateTo=2030-12-31", {
      token: tokens.analystA,
      workspaceId: ids.wsA,
    });
    assert.equal(tasksRes.status, 200);
    const returnedIds = (tasksRes.body.data || []).map((t: any) => t.id);
    assert.ok(returnedIds.includes(ids.taskA1));
    assert.equal(returnedIds.includes(ids.taskA2), false, "Analyst must not see teammate's task");

    const kpiRes = await api("GET", "/api/analytics/kpi?dateFrom=2020-01-01&dateTo=2030-12-31", {
      token: tokens.analystA,
      workspaceId: ids.wsA,
    });
    assert.equal(kpiRes.status, 200);
    assert.equal(kpiRes.body.data.totalTasks, 1);
  });

  test("dashboard/overdue route works for authenticated employee", async () => {
    const res = await api("GET", "/api/dashboard/overdue", { token: tokens.empA1, workspaceId: ids.wsA });
    assert.equal(res.status, 200);
  });
});

describe("Step 2: Remaining route permissions & cross-tenant IDORs", () => {
  test("teams: employee cannot mutate teams or view other teams; admin A cannot touch Company B team", async () => {
    assert.equal((await api("POST", "/api/teams", { token: tokens.empA1, workspaceId: ids.wsA, body: { name: "Rogue" } })).status, 403);
    assert.equal((await api("PUT", `/api/teams/${ids.teamA1}`, { token: tokens.empA1, workspaceId: ids.wsA, body: { name: "Rogue" } })).status, 403);
    assert.equal((await api("DELETE", `/api/teams/${ids.teamA1}`, { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", `/api/teams/${ids.teamA2}`, { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", `/api/teams/${ids.teamA1}`, { token: tokens.empA1, workspaceId: ids.wsA })).status, 200);

    assert.equal((await api("GET", `/api/teams/${ids.teamB}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 404);
    assert.equal((await api("PUT", `/api/teams/${ids.teamB}`, { token: tokens.adminA, workspaceId: ids.wsA, body: { name: "Hacked" } })).status, 404);
    assert.equal((await api("DELETE", `/api/teams/${ids.teamB}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 404);
    assert.equal((await api("POST", `/api/teams/${ids.teamA1}/members`, { token: tokens.adminA, workspaceId: ids.wsA, body: { userId: ids.empB } })).status, 404);
  });

  test("workspaces & users: cross-company read/delete/permissions blocked; deleting shared user preserves Company B", async () => {
    assert.equal((await api("GET", `/api/workspaces/${ids.wsB}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", `/api/users/${ids.empB}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 404);
    assert.equal((await api("DELETE", `/api/users/${ids.empB}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 404);
    assert.equal((await api("PUT", `/api/users/${ids.empB}/permissions`, { token: tokens.adminA, workspaceId: ids.wsA, body: { permissions: [] } })).status, 404);

    // Deleting sharedUser from Company A keeps their Company B membership alive
    const delRes = await api("DELETE", `/api/users/${ids.sharedUser}`, { token: tokens.adminA, workspaceId: ids.wsA });
    assert.equal(delRes.status, 200);
    const [aRow] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, ids.sharedUser), eq(workspaceMembers.workspaceId, ids.wsA)));
    const [bRow] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, ids.sharedUser), eq(workspaceMembers.workspaceId, ids.wsB)));
    assert.equal(aRow, undefined);
    assert.ok(bRow, "Company B membership must survive Company A removal");
  });

  test("roles: admin cannot modify system roles", async () => {
    const res = await api("PUT", `/api/roles/${ids.adminRole}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { name: "HijackedAdmin", permissions: [] },
    });
    assert.equal(res.status, 403);
  });

  test("leaves & HR/email/attendance routes enforce permissions while self-service stays open", async () => {
    // Employee blocked from management endpoints
    assert.equal((await api("GET", "/api/leaves", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/leaves/stats", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("PUT", `/api/leaves/${ids.leaveA1}`, { token: tokens.empA1, workspaceId: ids.wsA, body: { status: "APPROVED" } })).status, 403);
    assert.equal((await api("POST", "/api/leaves", { token: tokens.empA1, workspaceId: ids.wsA, body: { userId: ids.empA2, leaveTypeId: ids.leaveTypeA, startDate: "2027-04-01", endDate: "2027-04-02", reason: "fake" } })).status, 403);
    assert.equal((await api("POST", "/api/leave-types", { token: tokens.empA1, workspaceId: ids.wsA, body: { name: "Rogue" } })).status, 403);
    assert.equal((await api("GET", "/api/hr-dashboard/kpi", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/hr-calendar/events", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/attendance", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/email/templates", { token: tokens.empA1, workspaceId: ids.wsA })).status, 403);

    // Admin A blocked from Company B leaves
    assert.equal((await api("PUT", `/api/leaves/${ids.leaveB}`, { token: tokens.adminA, workspaceId: ids.wsA, body: { status: "APPROVED" } })).status, 404);
    assert.equal((await api("DELETE", `/api/leaves/${ids.leaveB}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 404);

    // Self-service still works for employees
    assert.equal((await api("GET", "/api/leaves/my", { token: tokens.empA1, workspaceId: ids.wsA })).status, 200);
    assert.equal((await api("GET", "/api/leaves/balance", { token: tokens.empA1, workspaceId: ids.wsA })).status, 200);
    assert.equal((await api("GET", "/api/attendance/today-status/", { token: tokens.empA1, workspaceId: ids.wsA })).status, 200);
  });
});
