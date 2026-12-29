import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import axios from "axios";
import { eq, and } from "drizzle-orm";

// Safety check: refuse to run unless explicitly pointed at a dedicated test database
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
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { EmailService } from "../src/modules/auth/email.service";

const PASSWORD = "TestPassword123!";
const FAKE_SMTP_PASS = "SUPER_SECRET_SMTP_TEST_PASS_DO_NOT_LOG";

let server: http.Server;
let baseUrl = "";
const originalAxiosPost = axios.post.bind(axios);

const ids = {
  // Roles
  adminRole: "",
  managerRole: "",
  employeeRole: "",
  // Workspaces
  wsA: uuidv4(),
  wsB: uuidv4(),
  // Teams
  teamA1: uuidv4(),
  teamA2: uuidv4(),
  teamB: uuidv4(),
  // Users
  adminA: uuidv4(),
  managerA1: uuidv4(),
  empA1: uuidv4(),
  empA1Mate: uuidv4(),
  empA2: uuidv4(),
  sharedUser: uuidv4(),
  adminB: uuidv4(),
  empB: uuidv4(),
  // Tasks
  taskA1ByEmp: uuidv4(),
  taskA1ByMate: uuidv4(),
  taskA1SharedAssignee: uuidv4(),
  taskA2ByEmp: uuidv4(),
  taskB: uuidv4(),
};

const tokens = {
  adminA: "",
  managerA1: "",
  empA1: "",
  empA1Mate: "",
  empA2: "",
  sharedUserInA: "",
  sharedUserInB: "",
  adminB: "",
  empB: "",
};

const emails = {
  adminA: `admin-a-${ids.wsA.slice(0, 8)}@test.local`,
  managerA1: `mgr-a1-${ids.wsA.slice(0, 8)}@test.local`,
  empA1: `emp-a1-${ids.wsA.slice(0, 8)}@test.local`,
  empA1Mate: `emp-a1m-${ids.wsA.slice(0, 8)}@test.local`,
  empA2: `emp-a2-${ids.wsA.slice(0, 8)}@test.local`,
  sharedUser: `shared-${ids.wsA.slice(0, 8)}@test.local`,
  adminB: `admin-b-${ids.wsB.slice(0, 8)}@test.local`,
  empB: `emp-b-${ids.wsB.slice(0, 8)}@test.local`,
};

async function api(
  method: string,
  path: string,
  opts: { token?: string; workspaceId?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (opts.token) {
    headers["Authorization"] = `Bearer ${opts.token}`;
  }
  if (opts.workspaceId !== undefined) {
    headers["x-workspace-id"] = opts.workspaceId;
  }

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
  // Prevent any outbound SMTP calls during tests
  EmailService.setTransporterForTesting({
    sendMail: async () => ({ messageId: "test-mocked" }),
    close: () => {},
  } as any);

  // Ensure base roles & permissions exist in test DB
  const permNames = [
    "dashboard_access",
    "my_tasks",
    "kanban_board",
    "calendar",
    "team_management",
    "user_management",
    "workspaces",
    "analytics",
    "activity_logs",
  ];
  const permMap = new Map<string, string>();
  const existingPerms = await db.select().from(permissions);
  for (const p of existingPerms) permMap.set(p.name, p.id);
  for (const name of permNames) {
    if (!permMap.has(name)) {
      const id = uuidv4();
      await db.insert(permissions).values({ id, name, description: name, module: "test" });
      permMap.set(name, id);
    }
  }

  async function ensureRole(name: string, perms: string[]) {
    const [existing] = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
    if (existing) return existing.id;
    const id = uuidv4();
    await db.insert(roles).values({ id, name, description: name, isSystem: true });
    for (const pName of perms) {
      await db.insert(rolePermissions).values({ roleId: id, permissionId: permMap.get(pName)! });
    }
    return id;
  }

  ids.adminRole = await ensureRole("Admin", permNames);
  ids.managerRole = await ensureRole("Manager", [
    "dashboard_access",
    "my_tasks",
    "kanban_board",
    "calendar",
    "team_management",
  ]);
  ids.employeeRole = await ensureRole("Employee", [
    "dashboard_access",
    "my_tasks",
    "kanban_board",
    "calendar",
  ]);

  const hashedPassword = await argon2.hash(PASSWORD, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  // Workspaces (Company A and Company B)
  await db.insert(workspaces).values([
    { id: ids.wsA, name: `Company A ${ids.wsA.slice(0, 6)}`, timezone: "UTC" },
    { id: ids.wsB, name: `Company B ${ids.wsB.slice(0, 6)}`, timezone: "UTC" },
  ]);
  await db.insert(attendanceSettings).values([
    { id: uuidv4(), workspaceId: ids.wsA, minimumPresentMinutes: 480, minimumHalfDayMinutes: 240 },
    { id: uuidv4(), workspaceId: ids.wsB, minimumPresentMinutes: 480, minimumHalfDayMinutes: 240 },
  ]);

  // Teams
  await db.insert(teams).values([
    { id: ids.teamA1, name: "Team A1", workspaceId: ids.wsA, color: "#111111" },
    { id: ids.teamA2, name: "Team A2", workspaceId: ids.wsA, color: "#222222" },
    { id: ids.teamB, name: "Team B", workspaceId: ids.wsB, color: "#333333" },
  ]);

  // Users
  await db.insert(users).values([
    { id: ids.adminA, email: emails.adminA, name: "Admin A", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.managerA1, email: emails.managerA1, name: "Manager A1", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.empA1, email: emails.empA1, name: "Emp A1", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.empA1Mate, email: emails.empA1Mate, name: "Emp A1 Mate", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.empA2, email: emails.empA2, name: "Emp A2", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.sharedUser, email: emails.sharedUser, name: "Shared User", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.adminB, email: emails.adminB, name: "Admin B", password: hashedPassword, emailVerified: true, isActive: "Active" },
    { id: ids.empB, email: emails.empB, name: "Emp B", password: hashedPassword, emailVerified: true, isActive: "Active" },
  ]);

  // Memberships
  await db.insert(workspaceMembers).values([
    { id: uuidv4(), userId: ids.adminA, workspaceId: ids.wsA, roleId: ids.adminRole, teamId: null },
    { id: uuidv4(), userId: ids.managerA1, workspaceId: ids.wsA, roleId: ids.managerRole, teamId: ids.teamA1 },
    { id: uuidv4(), userId: ids.empA1, workspaceId: ids.wsA, roleId: ids.employeeRole, teamId: ids.teamA1 },
    { id: uuidv4(), userId: ids.empA1Mate, workspaceId: ids.wsA, roleId: ids.employeeRole, teamId: ids.teamA1 },
    { id: uuidv4(), userId: ids.empA2, workspaceId: ids.wsA, roleId: ids.employeeRole, teamId: ids.teamA2 },
    { id: uuidv4(), userId: ids.sharedUser, workspaceId: ids.wsA, roleId: ids.employeeRole, teamId: ids.teamA1 },
    { id: uuidv4(), userId: ids.sharedUser, workspaceId: ids.wsB, roleId: ids.employeeRole, teamId: ids.teamB },
    { id: uuidv4(), userId: ids.adminB, workspaceId: ids.wsB, roleId: ids.adminRole, teamId: null },
    { id: uuidv4(), userId: ids.empB, workspaceId: ids.wsB, roleId: ids.employeeRole, teamId: ids.teamB },
  ]);

  // Tasks
  await db.insert(tasks).values([
    {
      id: ids.taskA1ByEmp,
      title: "A1 Task by EmpA1",
      workspaceId: ids.wsA,
      teamId: ids.teamA1,
      assigneeId: ids.empA1,
      createdById: ids.empA1,
      status: "TODO",
      priority: "MEDIUM",
    },
    {
      id: ids.taskA1ByMate,
      title: "A1 Task by Mate",
      workspaceId: ids.wsA,
      teamId: ids.teamA1,
      assigneeId: ids.empA1Mate,
      createdById: ids.empA1Mate,
      status: "TODO",
      priority: "MEDIUM",
    },
    {
      id: ids.taskA1SharedAssignee,
      title: "A1 Shared Assignee Task",
      workspaceId: ids.wsA,
      teamId: ids.teamA1,
      assigneeId: ids.empA1,
      createdById: ids.adminA,
      status: "TODO",
      priority: "HIGH",
    },
    {
      id: ids.taskA2ByEmp,
      title: "A2 Task by EmpA2",
      workspaceId: ids.wsA,
      teamId: ids.teamA2,
      assigneeId: ids.empA2,
      createdById: ids.empA2,
      status: "TODO",
      priority: "MEDIUM",
    },
    {
      id: ids.taskB,
      title: "Company B Secret Task",
      workspaceId: ids.wsB,
      teamId: ids.teamB,
      assigneeId: ids.empB,
      createdById: ids.adminB,
      status: "TODO",
      priority: "URGENT",
    },
  ]);

  await db.insert(taskAssignees).values([
    { id: uuidv4(), taskId: ids.taskA1ByEmp, userId: ids.empA1 },
    { id: uuidv4(), taskId: ids.taskA1ByMate, userId: ids.empA1Mate },
    { id: uuidv4(), taskId: ids.taskA1SharedAssignee, userId: ids.empA1 },
    { id: uuidv4(), taskId: ids.taskA1SharedAssignee, userId: ids.empA1Mate },
    { id: uuidv4(), taskId: ids.taskA2ByEmp, userId: ids.empA2 },
    { id: uuidv4(), taskId: ids.taskB, userId: ids.empB },
  ]);

  // Mint tokens
  tokens.adminA = generateTokens({ userId: ids.adminA, email: emails.adminA, workspaceId: ids.wsA, roleId: ids.adminRole }).accessToken;
  tokens.managerA1 = generateTokens({ userId: ids.managerA1, email: emails.managerA1, workspaceId: ids.wsA, roleId: ids.managerRole }).accessToken;
  tokens.empA1 = generateTokens({ userId: ids.empA1, email: emails.empA1, workspaceId: ids.wsA, roleId: ids.employeeRole }).accessToken;
  tokens.empA1Mate = generateTokens({ userId: ids.empA1Mate, email: emails.empA1Mate, workspaceId: ids.wsA, roleId: ids.employeeRole }).accessToken;
  tokens.empA2 = generateTokens({ userId: ids.empA2, email: emails.empA2, workspaceId: ids.wsA, roleId: ids.employeeRole }).accessToken;
  tokens.sharedUserInA = generateTokens({ userId: ids.sharedUser, email: emails.sharedUser, workspaceId: ids.wsA, roleId: ids.employeeRole }).accessToken;
  tokens.sharedUserInB = generateTokens({ userId: ids.sharedUser, email: emails.sharedUser, workspaceId: ids.wsB, roleId: ids.employeeRole }).accessToken;
  tokens.adminB = generateTokens({ userId: ids.adminB, email: emails.adminB, workspaceId: ids.wsB, roleId: ids.adminRole }).accessToken;
  tokens.empB = generateTokens({ userId: ids.empB, email: emails.empB, workspaceId: ids.wsB, roleId: ids.employeeRole }).accessToken;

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
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("1. authenticate middleware & x-workspace-id", () => {
  test("blocks Company A employee from spoofing Company B x-workspace-id", async () => {
    for (const path of ["/api/tasks", "/api/analytics/kpi", "/api/activities", "/api/users/workspace-members"]) {
      const res = await api("GET", path, { token: tokens.empA1, workspaceId: ids.wsB });
      assert.equal(res.status, 403, `Expected 403 for ${path}`);
    }
    const postRes = await api("POST", "/api/tasks", {
      token: tokens.empA1,
      workspaceId: ids.wsB,
      body: { title: "Injected", priority: "LOW", status: "TODO" },
    });
    assert.equal(postRes.status, 403);
  });

  test("blocks Company A admin from spoofing Company B x-workspace-id", async () => {
    const res = await api("GET", "/api/tasks", { token: tokens.adminA, workspaceId: ids.wsB });
    assert.equal(res.status, 403);
  });

  test("blocks unknown/random x-workspace-id", async () => {
    const res = await api("GET", "/api/tasks", { token: tokens.empA1, workspaceId: uuidv4() });
    assert.equal(res.status, 403);
  });

  test("allows multi-company user to access both workspaces they belong to and /auth/me reflects active workspace", async () => {
    const resA = await api("GET", "/api/auth/me", { token: tokens.sharedUserInA, workspaceId: ids.wsA });
    assert.equal(resA.status, 200);
    assert.equal(resA.body.data.workspaceId, ids.wsA);

    const resB = await api("GET", "/api/auth/me", { token: tokens.sharedUserInA, workspaceId: ids.wsB });
    assert.equal(resB.status, 200);
    assert.equal(resB.body.data.workspaceId, ids.wsB);
  });

  test("login, list workspaces, and create workspace still work", async () => {
    const loginRes = await api("POST", "/api/auth/login", {
      body: { email: emails.adminA, password: PASSWORD },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.data.accessToken);

    const listRes = await api("GET", "/api/workspaces", { token: loginRes.body.data.accessToken });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.data.some((w: any) => w.id === ids.wsA));

    const newWsName = `New WS ${uuidv4().slice(0, 8)}`;
    const createRes = await api("POST", "/api/workspaces", {
      token: loginRes.body.data.accessToken,
      body: { name: newWsName, description: "Created in test" },
    });
    assert.equal(createRes.status, 201);
    const createdWsId = createRes.body.data.id;

    // Newly created workspace is immediately usable via x-workspace-id
    const meRes = await api("GET", "/api/auth/me", {
      token: loginRes.body.data.accessToken,
      workspaceId: createdWsId,
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.workspaceId, createdWsId);
  });
});

describe("2. PUT /api/users/:id and PUT /api/users/:id/password", () => {
  test("employee can update own safe profile fields (name, phone)", async () => {
    const res = await api("PUT", `/api/users/${ids.empA1}`, {
      token: tokens.empA1,
      workspaceId: ids.wsA,
      body: { phone: "+91 9876543210", name: "Emp A1 Updated" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.phone, "+91 9876543210");
    assert.equal(res.body.data.name, "Emp A1 Updated");
  });

  test("employee cannot escalate role, change status/team/email/employmentType, or set password via PUT /users/:id", async () => {
    for (const payload of [
      { roleId: ids.adminRole },
      { isActive: "Deactivated" },
      { team: "Team A2" },
      { email: "hijack@test.local" },
      { employmentType: "Contract" },
    ]) {
      const res = await api("PUT", `/api/users/${ids.empA1}`, {
        token: tokens.empA1,
        workspaceId: ids.wsA,
        body: payload,
      });
      assert.equal(res.status, 403, `Expected 403 for payload ${JSON.stringify(payload)}`);
    }

    const pwRes = await api("PUT", `/api/users/${ids.empA1}`, {
      token: tokens.empA1,
      workspaceId: ids.wsA,
      body: { password: "NewPassword1!" },
    });
    assert.equal(pwRes.status, 400);

    const [member] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, ids.empA1), eq(workspaceMembers.workspaceId, ids.wsA)));
    assert.equal(member.roleId, ids.employeeRole);
  });

  test("employee cannot edit another user or change another user's password", async () => {
    const editOther = await api("PUT", `/api/users/${ids.empA2}`, {
      token: tokens.empA1,
      workspaceId: ids.wsA,
      body: { phone: "1111111111" },
    });
    assert.equal(editOther.status, 403);

    const pwOther = await api("PUT", `/api/users/${ids.empA2}/password`, {
      token: tokens.empA1,
      workspaceId: ids.wsA,
      body: { currentPassword: PASSWORD, newPassword: "HackedPassword1!" },
    });
    assert.equal(pwOther.status, 403);
  });

  test("user password change requires correct current password and works when valid", async () => {
    const badRes = await api("PUT", `/api/users/${ids.empA2}/password`, {
      token: tokens.empA2,
      workspaceId: ids.wsA,
      body: { currentPassword: "WrongPassword!", newPassword: "BrandNewPassword1!" },
    });
    assert.equal(badRes.status, 400);

    const okRes = await api("PUT", `/api/users/${ids.empA2}/password`, {
      token: tokens.empA2,
      workspaceId: ids.wsA,
      body: { currentPassword: PASSWORD, newPassword: "BrandNewPassword1!" },
    });
    assert.equal(okRes.status, 200);

    const loginNew = await api("POST", "/api/auth/login", {
      body: { email: emails.empA2, password: "BrandNewPassword1!" },
    });
    assert.equal(loginNew.status, 200);
  });

  test("admin cannot update user who is not in their workspace and never creates membership", async () => {
    const res = await api("PUT", `/api/users/${ids.empB}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { name: "Poached", roleId: ids.employeeRole },
    });
    assert.equal(res.status, 404);

    const [membership] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, ids.empB), eq(workspaceMembers.workspaceId, ids.wsA)));
    assert.equal(membership, undefined);
  });

  test("admin cannot change another user's password (single- or multi-company)", async () => {
    const single = await api("PUT", `/api/users/${ids.empA1}/password`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { currentPassword: PASSWORD, newPassword: "AdminSetPassword1!" },
    });
    assert.equal(single.status, 403);

    const multi = await api("PUT", `/api/users/${ids.sharedUser}/password`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { currentPassword: PASSWORD, newPassword: "AdminSetPassword1!" },
    });
    assert.equal(multi.status, 403);
  });

  test("admin cannot change email or global status of a user who belongs to another company, but can update role/team with unchanged email/status", async () => {
    const emailChange = await api("PUT", `/api/users/${ids.sharedUser}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { email: "new-shared@test.local", roleId: ids.employeeRole },
    });
    assert.equal(emailChange.status, 403);

    const statusChange = await api("PUT", `/api/users/${ids.sharedUser}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { isActive: "Deactivated", roleId: ids.employeeRole },
    });
    assert.equal(statusChange.status, 403);

    const [uAfterBlocked] = await db.select().from(users).where(eq(users.id, ids.sharedUser));
    assert.equal(uAfterBlocked.email, emails.sharedUser);
    assert.equal(uAfterBlocked.isActive, "Active");

    // Matches frontend UserManagement.tsx payload: sends unchanged email & isActive alongside role/team change
    const allowedRoleTeam = await api("PUT", `/api/users/${ids.sharedUser}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: {
        name: "Shared User",
        email: emails.sharedUser,
        isActive: "Active",
        roleId: ids.managerRole,
        team: "Team A2",
      },
    });
    assert.equal(allowedRoleTeam.status, 200);
    assert.equal(allowedRoleTeam.body.data.roleId, ids.managerRole);
    assert.equal(allowedRoleTeam.body.data.teamId, ids.teamA2);

    // Company B membership must remain untouched
    const [bMember] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, ids.sharedUser), eq(workspaceMembers.workspaceId, ids.wsB)));
    assert.equal(bMember.roleId, ids.employeeRole);
    assert.equal(bMember.teamId, ids.teamB);
  });

  test("admin can still update email/status/team of a single-company user in their workspace, and rejects foreign team", async () => {
    const badTeam = await api("PUT", `/api/users/${ids.empA1}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { team: "Team B" },
    });
    assert.equal(badTeam.status, 400);

    const newEmail = `emp-a1-updated-${ids.wsA.slice(0, 6)}@test.local`;
    const okUpdate = await api("PUT", `/api/users/${ids.empA1}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { email: newEmail, roleId: ids.employeeRole, team: "Team A1", isActive: "Active" },
    });
    assert.equal(okUpdate.status, 200);
    assert.equal(okUpdate.body.data.email, newEmail);
  });
});

describe("3. Task access by ID (cross-company, cross-team, teammate, delete rules)", () => {
  test("blocks Company A admin and employee from accessing Company B task by ID (404)", async () => {
    for (const token of [tokens.adminA, tokens.empA1]) {
      assert.equal((await api("PUT", `/api/tasks/${ids.taskB}`, { token, workspaceId: ids.wsA, body: { title: "Pwned" } })).status, 404);
      assert.equal((await api("DELETE", `/api/tasks/${ids.taskB}`, { token, workspaceId: ids.wsA })).status, 404);
      assert.equal((await api("GET", `/api/tasks/${ids.taskB}/comments`, { token, workspaceId: ids.wsA })).status, 404);
      assert.equal((await api("POST", `/api/tasks/${ids.taskB}/comments`, { token, workspaceId: ids.wsA, body: { content: "hi" } })).status, 404);
      assert.equal((await api("PATCH", "/api/kanban/move", { token, workspaceId: ids.wsA, body: { taskId: ids.taskB, newStatus: "Done" } })).status, 404);
      assert.equal((await api("PATCH", "/api/calendar/tasks/move", { token, workspaceId: ids.wsA, body: { taskId: ids.taskB, newDueDate: "2027-01-10" } })).status, 404);
    }

    const [taskBAfter] = await db.select().from(tasks).where(eq(tasks.id, ids.taskB));
    assert.equal(taskBAfter.title, "Company B Secret Task");
    assert.equal(taskBAfter.status, "TODO");
  });

  test("blocks manager of Team A1 and employee of Team A1 from accessing Team A2 task (403)", async () => {
    for (const token of [tokens.managerA1, tokens.empA1]) {
      assert.equal((await api("PUT", `/api/tasks/${ids.taskA2ByEmp}`, { token, workspaceId: ids.wsA, body: { title: "X" } })).status, 403);
      assert.equal((await api("DELETE", `/api/tasks/${ids.taskA2ByEmp}`, { token, workspaceId: ids.wsA })).status, 403);
      assert.equal((await api("GET", `/api/tasks/${ids.taskA2ByEmp}/comments`, { token, workspaceId: ids.wsA })).status, 403);
      assert.equal((await api("POST", `/api/tasks/${ids.taskA2ByEmp}/comments`, { token, workspaceId: ids.wsA, body: { content: "X" } })).status, 403);
      assert.equal((await api("PATCH", "/api/kanban/move", { token, workspaceId: ids.wsA, body: { taskId: ids.taskA2ByEmp, newStatus: "Done" } })).status, 403);
      assert.equal((await api("PATCH", "/api/calendar/tasks/move", { token, workspaceId: ids.wsA, body: { taskId: ids.taskA2ByEmp, newDueDate: "2027-01-10" } })).status, 403);
    }
  });

  test("blocks employee from accessing teammate's task on same team (403)", async () => {
    const token = tokens.empA1;
    assert.equal((await api("PUT", `/api/tasks/${ids.taskA1ByMate}`, { token, workspaceId: ids.wsA, body: { title: "X" } })).status, 403);
    assert.equal((await api("DELETE", `/api/tasks/${ids.taskA1ByMate}`, { token, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", `/api/tasks/${ids.taskA1ByMate}/comments`, { token, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("POST", `/api/tasks/${ids.taskA1ByMate}/comments`, { token, workspaceId: ids.wsA, body: { content: "X" } })).status, 403);
    assert.equal((await api("PATCH", "/api/kanban/move", { token, workspaceId: ids.wsA, body: { taskId: ids.taskA1ByMate, newStatus: "Done" } })).status, 403);
    assert.equal((await api("PATCH", "/api/calendar/tasks/move", { token, workspaceId: ids.wsA, body: { taskId: ids.taskA1ByMate, newDueDate: "2027-01-10" } })).status, 403);
  });

  test("preserves allowed access and stricter delete rule for assignees & team managers", async () => {
    // Additional assignee (empA1Mate) can comment, read comments, update, move on kanban & calendar, but cannot delete
    assert.equal((await api("POST", `/api/tasks/${ids.taskA1SharedAssignee}/comments`, { token: tokens.empA1Mate, workspaceId: ids.wsA, body: { content: "Working on it" } })).status, 201);
    assert.equal((await api("GET", `/api/tasks/${ids.taskA1SharedAssignee}/comments`, { token: tokens.empA1Mate, workspaceId: ids.wsA })).status, 200);
    assert.equal((await api("PUT", `/api/tasks/${ids.taskA1SharedAssignee}`, { token: tokens.empA1Mate, workspaceId: ids.wsA, body: { description: "Updated" } })).status, 200);
    assert.equal((await api("PATCH", "/api/kanban/move", { token: tokens.empA1Mate, workspaceId: ids.wsA, body: { taskId: ids.taskA1SharedAssignee, newStatus: "In progress" } })).status, 200);
    assert.equal((await api("PATCH", "/api/calendar/tasks/move", { token: tokens.empA1Mate, workspaceId: ids.wsA, body: { taskId: ids.taskA1SharedAssignee, newDueDate: "2027-02-01" } })).status, 200);
    assert.equal((await api("DELETE", `/api/tasks/${ids.taskA1SharedAssignee}`, { token: tokens.empA1Mate, workspaceId: ids.wsA })).status, 403);

    // Team manager of Team A1 can view/update/move taskA1ByEmp, cannot delete it
    assert.equal((await api("PUT", `/api/tasks/${ids.taskA1ByEmp}`, { token: tokens.managerA1, workspaceId: ids.wsA, body: { priority: "HIGH" } })).status, 200);
    assert.equal((await api("DELETE", `/api/tasks/${ids.taskA1ByEmp}`, { token: tokens.managerA1, workspaceId: ids.wsA })).status, 403);

    // Admin A can delete a task inside Company A
    assert.equal((await api("DELETE", `/api/tasks/${ids.taskA2ByEmp}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 200);
  });
});

describe("4. Task create & update reject foreign teamId and assigneeIds", () => {
  test("createTask rejects foreign teamId and foreign assigneeIds", async () => {
    const foreignTeam = await api("POST", "/api/tasks", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { title: "Bad team", priority: "LOW", status: "TODO", teamId: ids.teamB },
    });
    assert.equal(foreignTeam.status, 400);

    const foreignAssignee = await api("POST", "/api/tasks", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { title: "Bad assignee", priority: "LOW", status: "TODO", teamId: ids.teamA1, assigneeIds: [ids.empB] },
    });
    assert.equal(foreignAssignee.status, 400);

    const mixedAssignees = await api("POST", "/api/tasks", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { title: "Mixed assignees", priority: "LOW", status: "TODO", teamId: ids.teamA1, assigneeIds: [ids.empA1, ids.empB] },
    });
    assert.equal(mixedAssignees.status, 400);

    const validTask = await api("POST", "/api/tasks", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { title: "Valid task", priority: "LOW", status: "TODO", teamId: ids.teamA1, assigneeIds: [ids.empA1] },
    });
    assert.equal(validTask.status, 201);
  });

  test("updateTask rejects foreign teamId and foreign assigneeIds", async () => {
    const foreignTeam = await api("PUT", `/api/tasks/${ids.taskA1ByEmp}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { teamId: ids.teamB },
    });
    assert.equal(foreignTeam.status, 400);

    const foreignAssignee = await api("PUT", `/api/tasks/${ids.taskA1ByEmp}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { assigneeIds: [ids.empB] },
    });
    assert.equal(foreignAssignee.status, 400);
  });
});

describe("5. Sensitive logging removed", () => {
  test("register endpoint does not log plaintext password or registration input", async () => {
    const logs: string[] = [];
    const origLog = console.log;
    console.log = (...args: any[]) => logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    try {
      const secretPw = "SuperSensitiveRegisterPw99!";
      const regRes = await api("POST", "/api/auth/register", {
        body: {
          workspaceName: `LogTest WS ${uuidv4().slice(0, 8)}`,
          name: "Log Test User",
          email: `logtest-${uuidv4().slice(0, 8)}@test.local`,
          phone: "9876543210",
          password: secretPw,
          confirmPassword: secretPw,
        },
      });
      assert.ok(regRes.status === 201 || regRes.status === 400, `Unexpected status ${regRes.status}`);
      assert.equal(
        logs.some((line) => line.includes(secretPw) || line.includes("Registration Input")),
        false,
        "Registration password/body must not be logged",
      );
    } finally {
      console.log = origLog;
    }
  });

  test("EmailService constructor does not log SMTP password", () => {
    const logs: string[] = [];
    const origLog = console.log;
    console.log = (...args: any[]) => logs.push(args.map(String).join(" "));
    try {
      const activePass = process.env.SMTP_PASS || FAKE_SMTP_PASS;
      const svc = new EmailService();
      assert.ok(svc);
      const joined = logs.join("\n");
      assert.equal(joined.includes(activePass.slice(0, 15)), false, "SMTP password prefix must not be logged");
      assert.equal(joined.includes("SMTP_PASS"), false, "SMTP password label must not be logged");
    } finally {
      console.log = origLog;
    }
  });
});
