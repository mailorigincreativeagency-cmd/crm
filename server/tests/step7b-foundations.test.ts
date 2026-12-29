import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import { eq, inArray, sql } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "2525";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import { app } from "../src/server";
import { db } from "../src/db/drizzle";
import {
  activityLogs,
  companies,
  contacts,
  crmActivities,
  crmConsentLogs,
  deals,
  leads,
  notifications,
  permissions,
  pipelineStages,
  rolePermissions,
  roles,
  taskAssignees,
  tasks,
  teams,
  users,
  workspaceMembers,
  workspaces,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";

let server: http.Server;
let baseUrl = "";

const tag = uuidv4().slice(0, 8);
const ids = {
  ws: uuidv4(),
  team1: uuidv4(),
  team2: uuidv4(),
  roleAdmin: uuidv4(),
  roleManager: uuidv4(),
  roleTeamLead: uuidv4(),
  roleAgent: uuidv4(),
  admin: uuidv4(),
  manager: uuidv4(),
  teamLead1: uuidv4(),
  agentA: uuidv4(),
  agentB: uuidv4(),
  agentC: uuidv4(),
};
const tokens = {
  admin: "",
  manager: "",
  teamLead1: "",
  agentA: "",
  agentB: "",
  agentC: "",
};

async function api(
  method: string,
  route: string,
  opts?: { token?: string; body?: unknown },
) {
  const headers: Record<string, string> = {};
  if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts?.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // ignore
  }
  return { status: res.status, body };
}

describe("Step 7B Foundations — Verticals, OWN/TEAM/ALL Scope, Normalization, Consent/DND", () => {
  before(async () => {
    await db.insert(workspaces).values({
      id: ids.ws,
      name: `Foundations WS ${tag}`,
      timezone: "Asia/Kolkata",
    });
    await db.insert(teams).values([
      { id: ids.team1, name: `Team 1 ${tag}`, workspaceId: ids.ws },
      { id: ids.team2, name: `Team 2 ${tag}`, workspaceId: ids.ws },
    ]);

    const permRows = await db.select().from(permissions);
    const pMap = new Map(permRows.map((p) => [p.name, p.id]));
    const need = (name: string) => {
      const id = pMap.get(name);
      assert.ok(id, `Permission ${name} must exist in DB (run seed.sql)`);
      return id;
    };

    // Role name "Admin" isn't reusable due to unique constraint; create custom role names for non-admin
    // and attach seeded Admin role for the admin user!
    const [seededAdminRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, "Admin"))
      .limit(1);
    assert.ok(seededAdminRole, "Seeded Admin role must exist");
    ids.roleAdmin = seededAdminRole.id;

    await db.insert(roles).values([
      { id: ids.roleManager, name: `Mgr-${tag}`, isSystem: false },
      { id: ids.roleTeamLead, name: `TL-${tag}`, isSystem: false },
      { id: ids.roleAgent, name: `Agent-${tag}`, isSystem: false },
    ]);

    const baseCrm = ["crm_leads", "crm_companies", "crm_contacts", "crm_deals", "my_tasks", "dashboard_access"];
    await db.insert(rolePermissions).values([
      ...[...baseCrm, "crm_scope_all", "team_management"].map((p) => ({
        roleId: ids.roleManager,
        permissionId: need(p),
      })),
      ...[...baseCrm, "crm_scope_team", "team_management"].map((p) => ({
        roleId: ids.roleTeamLead,
        permissionId: need(p),
      })),
      ...baseCrm.map((p) => ({
        roleId: ids.roleAgent,
        permissionId: need(p),
      })),
    ]);

    const userSpecs = [
      { id: ids.admin, name: "Admin F", email: `admf-${tag}@example.test` },
      { id: ids.manager, name: "Manager F", email: `mgrf-${tag}@example.test` },
      { id: ids.teamLead1, name: "TL1 F", email: `tl1f-${tag}@example.test` },
      { id: ids.agentA, name: "Agent A", email: `aga-${tag}@example.test` },
      { id: ids.agentB, name: "Agent B", email: `agb-${tag}@example.test` },
      { id: ids.agentC, name: "Agent C", email: `agc-${tag}@example.test` },
    ];
    await db.insert(users).values(
      userSpecs.map((u) => ({
        ...u,
        password: "",
        userType: "INTERNAL" as const,
        isActive: "Active" as const,
        emailVerified: true,
      })),
    );

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), userId: ids.admin, workspaceId: ids.ws, roleId: ids.roleAdmin, teamId: null },
      { id: uuidv4(), userId: ids.manager, workspaceId: ids.ws, roleId: ids.roleManager, teamId: null },
      { id: uuidv4(), userId: ids.teamLead1, workspaceId: ids.ws, roleId: ids.roleTeamLead, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.agentA, workspaceId: ids.ws, roleId: ids.roleAgent, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.agentB, workspaceId: ids.ws, roleId: ids.roleAgent, teamId: ids.team1 },
      { id: uuidv4(), userId: ids.agentC, workspaceId: ids.ws, roleId: ids.roleAgent, teamId: ids.team2 },
    ]);

    const tok = (userId: string, roleId: string) =>
      generateTokens({ userId, email: "", workspaceId: ids.ws, roleId }).accessToken;
    tokens.admin = tok(ids.admin, ids.roleAdmin);
    tokens.manager = tok(ids.manager, ids.roleManager);
    tokens.teamLead1 = tok(ids.teamLead1, ids.roleTeamLead);
    tokens.agentA = tok(ids.agentA, ids.roleAgent);
    tokens.agentB = tok(ids.agentB, ids.roleAgent);
    tokens.agentC = tok(ids.agentC, ids.roleAgent);

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise<void>((r) => server.close(() => r()));
    const taskRows = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.workspaceId, ids.ws));
    if (taskRows.length) {
      await db
        .delete(taskAssignees)
        .where(inArray(taskAssignees.taskId, taskRows.map((t) => t.id)));
      await db.delete(tasks).where(eq(tasks.workspaceId, ids.ws));
    }
    await db.delete(notifications).where(eq(notifications.workspaceId, ids.ws));
    await db.delete(crmConsentLogs).where(eq(crmConsentLogs.workspaceId, ids.ws));
    await db.delete(crmActivities).where(eq(crmActivities.workspaceId, ids.ws));
    await db.delete(leads).where(eq(leads.workspaceId, ids.ws));
    await db.delete(deals).where(eq(deals.workspaceId, ids.ws));
    await db.delete(pipelineStages).where(eq(pipelineStages.workspaceId, ids.ws));
    await db.delete(contacts).where(eq(contacts.workspaceId, ids.ws));
    await db.delete(companies).where(eq(companies.workspaceId, ids.ws));
    await db.delete(activityLogs).where(eq(activityLogs.workspaceId, ids.ws));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ids.ws));
    await db.delete(teams).where(eq(teams.workspaceId, ids.ws));
    await db.delete(users).where(
      inArray(users.id, [ids.admin, ids.manager, ids.teamLead1, ids.agentA, ids.agentB, ids.agentC]),
    );
    await db.delete(rolePermissions).where(
      inArray(rolePermissions.roleId, [ids.roleManager, ids.roleTeamLead, ids.roleAgent]),
    );
    await db.delete(roles).where(
      inArray(roles.id, [ids.roleManager, ids.roleTeamLead, ids.roleAgent]),
    );
    await db.delete(workspaces).where(eq(workspaces.id, ids.ws));
  });

  test("no duplicate owner column exists on CRM tables (only owner_id)", async () => {
    const [rows]: any = await db.execute(sql`
      SELECT TABLE_NAME, COLUMN_NAME
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('leads','companies','contacts','deals')
        AND COLUMN_NAME LIKE '%owner%'
    `);
    const list = Array.isArray(rows) ? rows : [];
    const byTable = new Map<string, string[]>();
    for (const r of list) {
      const t = r.TABLE_NAME;
      if (!byTable.has(t)) byTable.set(t, []);
      byTable.get(t)!.push(r.COLUMN_NAME);
    }
    for (const tbl of ["leads", "companies", "contacts", "deals"]) {
      assert.deepEqual(byTable.get(tbl), ["owner_id"], `${tbl} must only have owner_id`);
    }
  });

  test("vertical setup: Admin can switch EDUCATION/SALES/BPO; non-Admin gets 403", async () => {
    const nonAdmin = await api("PUT", "/api/crm/setup", {
      token: tokens.manager,
      body: { verticalType: "EDUCATION" },
    });
    assert.equal(nonAdmin.status, 403);

    const edu = await api("PUT", "/api/crm/setup", {
      token: tokens.admin,
      body: { verticalType: "EDUCATION", applyDefaultStages: true },
    });
    assert.equal(edu.status, 200);
    assert.equal(edu.body.data.verticalType, "EDUCATION");
    assert.equal(edu.body.data.terminology.leads, "Students");
    assert.ok(edu.body.data.services.includes("MBA"));

    const stages = await api("GET", "/api/crm/pipeline-stages", {
      token: tokens.admin,
    });
    assert.ok(stages.body.data.some((s: any) => s.name === "Enrolled"));
  });

  test("OWN / TEAM / ALL visibility strictly enforced on server", async () => {
    // Agent A creates lead A (Team 1)
    const lA = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: {
        fullName: "Student Alpha",
        email: "ALPHA@Example.COM",
        phone: "+91 98765-43210",
        service: "MBA",
      },
    });
    assert.equal(lA.status, 201);
    assert.equal(lA.body.data.emailNorm, "alpha@example.com");
    assert.equal(lA.body.data.phoneDigits, "919876543210");
    const leadAId = lA.body.data.id;

    // Agent B creates lead B (Team 1) + note + follow-up task
    const lB = await api("POST", "/api/crm/leads", {
      token: tokens.agentB,
      body: {
        fullName: "Student Bravo Secret",
        email: "bravo@example.test",
        phone: "+91 99999-00001",
      },
    });
    assert.equal(lB.status, 201);
    const leadBId = lB.body.data.id;

    await api("POST", "/api/crm/activities", {
      token: tokens.agentB,
      body: {
        entityType: "LEAD",
        entityId: leadBId,
        type: "NOTE",
        body: "Private Bravo note",
        visibility: "INTERNAL",
      },
    });

    const fuB = await api("POST", "/api/crm/follow-ups", {
      token: tokens.agentB,
      body: {
        entityType: "LEAD",
        entityId: leadBId,
        title: "Bravo private callback",
      },
    });
    assert.equal(fuB.status, 201);
    const taskBId = fuB.body.data.id;

    // Agent C creates lead C (Team 2)
    const lC = await api("POST", "/api/crm/leads", {
      token: tokens.agentC,
      body: {
        fullName: "Student Charlie Team2",
        phone: "+91 88888-22222",
      },
    });
    assert.equal(lC.status, 201);
    const leadCId = lC.body.data.id;

    // ---- AGENT A (OWN) ----
    // Cannot open Agent B's lead by ID
    assert.equal((await api("GET", `/api/crm/leads/${leadBId}`, { token: tokens.agentA })).status, 404);
    // Cannot edit, delete, or convert Agent B's lead
    assert.equal((await api("PUT", `/api/crm/leads/${leadBId}`, { token: tokens.agentA, body: { fullName: "Hacked" } })).status, 404);
    assert.equal((await api("DELETE", `/api/crm/leads/${leadBId}`, { token: tokens.agentA })).status, 404);
    assert.equal((await api("POST", `/api/crm/leads/${leadBId}/convert`, { token: tokens.agentA, body: {} })).status, 404);
    // Cannot view/add notes, follow-ups, or consent on Agent B's lead
    assert.equal((await api("GET", `/api/crm/activities?entityType=LEAD&entityId=${leadBId}`, { token: tokens.agentA })).status, 404);
    assert.equal((await api("GET", `/api/crm/follow-ups?entityType=LEAD&entityId=${leadBId}`, { token: tokens.agentA })).status, 404);
    assert.equal((await api("GET", `/api/crm/consent?entityType=LEAD&entityId=${leadBId}`, { token: tokens.agentA })).status, 404);
    // Cannot open Agent B's linked task by ID
    const taskCheck = await api("GET", `/api/tasks/${taskBId}`, { token: tokens.agentA });
    assert.ok(taskCheck.status === 403 || taskCheck.status === 404);
    // Cannot discover Agent B's lead via search
    const searchBravo = await api("GET", "/api/crm/leads?search=Bravo", { token: tokens.agentA });
    assert.equal(searchBravo.body.items.length, 0);
    // CAN search own lead by plain phone digits
    const searchDigits = await api("GET", "/api/crm/leads?search=9876543210", { token: tokens.agentA });
    assert.equal(searchDigits.body.items.length, 1);
    assert.equal(searchDigits.body.items[0].id, leadAId);
    // Cannot assign record to Agent B
    const assignOut = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: { fullName: "Should fail", ownerId: ids.agentB },
    });
    assert.equal(assignOut.status, 403);

    // ---- TEAM LEAD 1 (TEAM) ----
    const tlList = await api("GET", "/api/crm/leads", { token: tokens.teamLead1 });
    const tlIds = tlList.body.items.map((x: any) => x.id);
    assert.ok(tlIds.includes(leadAId), "Team Lead must see Team 1 Agent A");
    assert.ok(tlIds.includes(leadBId), "Team Lead must see Team 1 Agent B");
    assert.ok(!tlIds.includes(leadCId), "Team Lead must NOT see Team 2 Agent C");
    assert.equal((await api("GET", `/api/crm/leads/${leadCId}`, { token: tokens.teamLead1 })).status, 404);

    // ---- MANAGER & ADMIN (ALL) ----
    const mgrList = await api("GET", "/api/crm/leads", { token: tokens.manager });
    assert.equal(mgrList.body.items.length, 3);
    const admList = await api("GET", "/api/crm/leads", { token: tokens.admin });
    assert.equal(admList.body.items.length, 3);

    // Manager (crm_scope_all, NO user_management) sees ALL tasks & workspace dashboard summary,
    // but cannot delete another user's task
    const mgrTaskB = await api("GET", `/api/tasks/${taskBId}`, { token: tokens.manager });
    assert.equal(mgrTaskB.status, 200);
    const mgrDelTaskB = await api("DELETE", `/api/tasks/${taskBId}`, { token: tokens.manager });
    assert.equal(mgrDelTaskB.status, 403);
    const mgrDash = await api("GET", "/api/dashboard/summary?range=30d&scope=workspace", {
      token: tokens.manager,
    });
    assert.equal(mgrDash.status, 200);

    // Agent A cannot see Agent B's CRM lead in dashboard live activity feed
    const agentALive = await api("GET", "/api/dashboard/live-activity", { token: tokens.agentA });
    if (agentALive.status === 200 && Array.isArray(agentALive.body?.data)) {
      assert.ok(
        !agentALive.body.data.some((row: any) =>
          String(row.actionTitle || "").includes("Bravo Secret"),
        ),
        "Agent A live activity must never expose Agent B lead",
      );
    }

    // Team Lead 1 cannot see Team 2 Agent C's CRM lead in dashboard live activity feed
    const tlLive = await api("GET", "/api/dashboard/live-activity", { token: tokens.teamLead1 });
    if (tlLive.status === 200 && Array.isArray(tlLive.body?.data)) {
      assert.ok(
        !tlLive.body.data.some((row: any) =>
          String(row.actionTitle || "").includes("Charlie Team2"),
        ),
        "Team Lead 1 live activity must never expose Team 2 lead",
      );
    }
  });

  test("seeded roles: Counsellor/Agent is OWN-only, Employee has no CRM access, notifications are recipient-scoped", async () => {
    const [agentRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, "Counsellor/Agent"))
      .limit(1);
    assert.ok(agentRole, "Seeded Counsellor/Agent role must exist");
    const agentPerms = await db
      .select({ name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, agentRole.id));
    const aNames = new Set(agentPerms.map((p) => p.name));
    assert.ok(aNames.has("crm_leads") && aNames.has("crm_deals"));
    assert.ok(!aNames.has("crm_scope_all") && !aNames.has("crm_scope_team"));

    const [empRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, "Employee"))
      .limit(1);
    assert.ok(empRole, "Seeded Employee role must exist");
    const empPerms = await db
      .select({ name: permissions.name })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, empRole.id));
    const eNames = empPerms.map((p) => p.name);
    assert.ok(
      !eNames.some((n) => n.startsWith("crm_")),
      "Ordinary Employee must have zero CRM permissions",
    );

    // Notification isolation: Agent A cannot see or mark-read Agent B's notification
    const notifId = uuidv4();
    await db.insert(notifications).values({
      id: notifId,
      workspaceId: ids.ws,
      recipientId: ids.agentB,
      type: "task.assigned",
      category: "task",
      priority: "normal",
      isEssential: false,
      title: "Private follow-up for Bravo",
    });

    const aInbox = await api("GET", "/api/notifications", { token: tokens.agentA });
    assert.equal(aInbox.status, 200);
    assert.ok(!aInbox.body.data.some((n: any) => n.id === notifId));

    const aMark = await api("PATCH", `/api/notifications/${notifId}/read`, {
      token: tokens.agentA,
    });
    assert.equal(aMark.status, 404);
  });

  test("consent & DND logs update lead state atomically", async () => {
    const l = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: { fullName: "Consent Test Student", phone: "9811122233" },
    });
    assert.equal(l.status, 201);
    const leadId = l.body.data.id;

    const granted = await api("POST", "/api/crm/consent", {
      token: tokens.agentA,
      body: {
        entityType: "LEAD",
        entityId: leadId,
        channel: "CALL",
        status: "GRANTED",
        purpose: "Counselling",
        source: "web_form",
      },
    });
    assert.equal(granted.status, 201);
    assert.equal(granted.body.data.entity.consentStatus, "GRANTED");
    assert.equal(granted.body.data.entity.dndCall, false);

    const optOut = await api("POST", "/api/crm/consent", {
      token: tokens.agentA,
      body: {
        entityType: "LEAD",
        entityId: leadId,
        channel: "WHATSAPP",
        status: "WITHDRAWN",
        proofNote: "Asked not to message on WhatsApp",
      },
    });
    assert.equal(optOut.status, 201);
    assert.equal(optOut.body.data.entity.dndWhatsapp, true);
    assert.equal(optOut.body.data.logs.length, 2);
  });
});
