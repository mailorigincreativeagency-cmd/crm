import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import { eq, inArray } from "drizzle-orm";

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
  deals,
  leads,
  permissions,
  pipelineStages,
  rolePermissions,
  roles,
  taskAssignees,
  tasks,
  users,
  workspaceMembers,
  workspaces,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";

let server: http.Server;
let baseUrl = "";

const tag = uuidv4().slice(0, 8);
const ids = {
  wsA: uuidv4(),
  wsB: uuidv4(),
  roleCrm: uuidv4(),
  adminA: uuidv4(),
  adminB: uuidv4(),
  clientUser: uuidv4(),
};
const tokens = { adminA: "", adminB: "", clientUser: "" };

async function api(
  method: string,
  route: string,
  opts?: { token?: string; workspaceId?: string; body?: unknown },
) {
  const headers: Record<string, string> = {};
  if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts?.workspaceId) headers["x-workspace-id"] = opts.workspaceId;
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

describe("Step 7B — Deals, Pipeline Board, Lead Conversion, Follow-ups & Fields", () => {
  before(async () => {
    await db.insert(workspaces).values([
      { id: ids.wsA, name: `CRM7B A ${tag}`, timezone: "Asia/Kolkata" },
      { id: ids.wsB, name: `CRM7B B ${tag}`, timezone: "UTC" },
    ]);

    const permRows = await db.select().from(permissions);
    const pMap = new Map(permRows.map((p) => [p.name, p.id]));
    const need = (name: string) => {
      const id = pMap.get(name);
      assert.ok(id, `Permission ${name} must exist in DB (run seed.sql)`);
      return id;
    };

    await db.insert(roles).values({
      id: ids.roleCrm,
      name: `CRM7B-${tag}`,
      isSystem: false,
    });
    await db.insert(rolePermissions).values(
      ["crm_leads", "crm_companies", "crm_contacts", "crm_deals"].map((p) => ({
        roleId: ids.roleCrm,
        permissionId: need(p),
      })),
    );

    await db.insert(users).values([
      {
        id: ids.adminA,
        name: "Admin 7B A",
        email: `admin7ba-${tag}@example.test`,
        password: "",
        isActive: "Active",
        userType: "INTERNAL",
        emailVerified: true,
      },
      {
        id: ids.adminB,
        name: "Admin 7B B",
        email: `admin7bb-${tag}@example.test`,
        password: "",
        isActive: "Active",
        userType: "INTERNAL",
        emailVerified: true,
      },
      {
        id: ids.clientUser,
        name: "Client 7B",
        email: `client7b-${tag}@example.test`,
        password: "",
        isActive: "Active",
        userType: "CLIENT",
        emailVerified: true,
      },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.adminA, roleId: ids.roleCrm },
      { id: uuidv4(), workspaceId: ids.wsB, userId: ids.adminB, roleId: ids.roleCrm },
      { id: uuidv4(), workspaceId: ids.wsA, userId: ids.clientUser, roleId: ids.roleCrm },
    ]);

    tokens.adminA = generateTokens({
      userId: ids.adminA,
      email: "",
      roleId: ids.roleCrm,
      workspaceId: ids.wsA,
    }).accessToken;
    tokens.adminB = generateTokens({
      userId: ids.adminB,
      email: "",
      roleId: ids.roleCrm,
      workspaceId: ids.wsB,
    }).accessToken;
    tokens.clientUser = generateTokens({
      userId: ids.clientUser,
      email: "",
      roleId: ids.roleCrm,
      workspaceId: ids.wsA,
    }).accessToken;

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
      .where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
    if (taskRows.length) {
      await db
        .delete(taskAssignees)
        .where(
          inArray(
            taskAssignees.taskId,
            taskRows.map((t) => t.id),
          ),
        );
      await db
        .delete(tasks)
        .where(inArray(tasks.workspaceId, [ids.wsA, ids.wsB]));
    }
    await db
      .delete(crmActivities)
      .where(inArray(crmActivities.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(leads)
      .where(inArray(leads.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(deals)
      .where(inArray(deals.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(pipelineStages)
      .where(inArray(pipelineStages.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(contacts)
      .where(inArray(contacts.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(companies)
      .where(inArray(companies.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(activityLogs)
      .where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(workspaceMembers)
      .where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
    await db
      .delete(users)
      .where(inArray(users.id, [ids.adminA, ids.adminB, ids.clientUser]));
    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, ids.roleCrm));
    await db.delete(roles).where(eq(roles.id, ids.roleCrm));
    await db
      .delete(workspaces)
      .where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
  });

  test("CLIENT user is denied 403 INTERNAL_ONLY on Step 7B endpoints", async () => {
    const r1 = await api("GET", "/api/crm/deals", { token: tokens.clientUser });
    assert.equal(r1.status, 403);
    assert.equal(r1.body?.code, "INTERNAL_ONLY");

    const r2 = await api("GET", "/api/crm/pipeline-stages", {
      token: tokens.clientUser,
    });
    assert.equal(r2.status, 403);
    assert.equal(r2.body?.code, "INTERNAL_ONLY");
  });

  test("stores & searches gstNumber, city, service, budget", async () => {
    const cRes = await api("POST", "/api/crm/companies", {
      token: tokens.adminA,
      body: {
        name: "Acme India Pvt Ltd",
        gstNumber: "27AAPFU0939F1ZV",
        city: "Mumbai",
      },
    });
    assert.equal(cRes.status, 201);
    assert.equal(cRes.body.data.gstNumber, "27AAPFU0939F1ZV");
    assert.equal(cRes.body.data.city, "Mumbai");

    const cSearch = await api("GET", "/api/crm/companies?search=27AAPFU0939F1ZV", {
      token: tokens.adminA,
    });
    assert.equal(cSearch.status, 200);
    assert.equal(cSearch.body.items.length, 1);

    const ctRes = await api("POST", "/api/crm/contacts", {
      token: tokens.adminA,
      body: {
        firstName: "Neha",
        city: "Pune",
        companyId: cRes.body.data.id,
      },
    });
    assert.equal(ctRes.status, 201);
    assert.equal(ctRes.body.data.city, "Pune");

    const lRes = await api("POST", "/api/crm/leads", {
      token: tokens.adminA,
      body: {
        fullName: "Karan Patel",
        phone: "+91 9876500999",
        companyName: "Patel Edu",
        city: "Ahmedabad",
        service: "Performance Marketing",
        budget: 75000,
      },
    });
    assert.equal(lRes.status, 201);
    assert.equal(lRes.body.data.city, "Ahmedabad");
    assert.equal(lRes.body.data.service, "Performance Marketing");
    assert.equal(Number(lRes.body.data.budget), 75000);

    const lSearch = await api("GET", "/api/crm/leads?search=Ahmedabad", {
      token: tokens.adminA,
    });
    assert.equal(lSearch.status, 200);
    assert.equal(lSearch.body.items.length, 1);
  });

  test("pipeline stage CRUD, reorder, and STAGE_HAS_DEALS guard", async () => {
    const s1 = await api("POST", "/api/crm/pipeline-stages", {
      token: tokens.adminA,
      body: { name: "New", color: "#3b82f6" },
    });
    const s2 = await api("POST", "/api/crm/pipeline-stages", {
      token: tokens.adminA,
      body: { name: "Won", color: "#10b981", isWon: true },
    });
    const s3 = await api("POST", "/api/crm/pipeline-stages", {
      token: tokens.adminA,
      body: { name: "Lost", color: "#ef4444", isLost: true },
    });
    assert.equal(s1.status, 201);
    assert.equal(s2.status, 201);
    assert.equal(s3.status, 201);

    const stageNew = s1.body.data.id;
    const stageWon = s2.body.data.id;
    const stageLost = s3.body.data.id;

    // Reorder
    const reorder = await api("PATCH", "/api/crm/pipeline-stages/reorder", {
      token: tokens.adminA,
      body: { stageIds: [stageLost, stageNew, stageWon] },
    });
    assert.equal(reorder.status, 200);
    assert.equal(reorder.body.data[0].id, stageLost);

    // Create deal in stageNew
    const dRes = await api("POST", "/api/crm/deals", {
      token: tokens.adminA,
      body: {
        title: "Annual SEO",
        service: "SEO",
        stageId: stageNew,
        value: 120000,
        currency: "INR",
      },
    });
    assert.equal(dRes.status, 201);
    assert.equal(dRes.body.data.status, "OPEN");
    assert.equal(dRes.body.data.currency, "INR");

    const dealId = dRes.body.data.id;

    // Deleting stage with deal is blocked
    const delBlocked = await api("DELETE", `/api/crm/pipeline-stages/${stageNew}`, {
      token: tokens.adminA,
    });
    assert.equal(delBlocked.status, 409);

    // Move deal to Won -> status becomes WON and logs STATUS_CHANGE
    const moved = await api("PATCH", `/api/crm/deals/${dealId}/move`, {
      token: tokens.adminA,
      body: { stageId: stageWon, position: 0 },
    });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.data.status, "WON");

    const acts = await api(
      "GET",
      `/api/crm/activities?entityType=DEAL&entityId=${dealId}`,
      { token: tokens.adminA },
    );
    assert.equal(acts.status, 200);
    assert.ok(acts.body.data.some((a: any) => a.type === "STATUS_CHANGE"));

    // Follow-up creates a real task + task_assignee
    const fu = await api("POST", "/api/crm/follow-ups", {
      token: tokens.adminA,
      body: {
        entityType: "DEAL",
        entityId: dealId,
        title: "Send invoice",
        priority: "HIGH",
      },
    });
    assert.equal(fu.status, 201);
    const fuList = await api(
      "GET",
      `/api/crm/follow-ups?entityType=DEAL&entityId=${dealId}`,
      { token: tokens.adminA },
    );
    assert.equal(fuList.status, 200);
    assert.equal(fuList.body.data.length, 1);
    assert.equal(fuList.body.data[0].title, "Send invoice");

    // Cross-workspace isolation
    const other = await api("GET", `/api/crm/deals/${dealId}`, {
      token: tokens.adminB,
    });
    assert.equal(other.status, 404);
  });

  test("lead conversion creates company, contact, deal and blocks repeat conversion", async () => {
    const stages = await api("GET", "/api/crm/pipeline-stages", {
      token: tokens.adminA,
    });
    const leadRes = await api("POST", "/api/crm/leads", {
      token: tokens.adminA,
      body: {
        fullName: "Meera Nair",
        companyName: "Nair Designs",
        email: `meera-${tag}@example.test`,
        phone: "+91 9876543210",
        city: "Kochi",
        service: "Branding",
        budget: 90000,
      },
    });
    assert.equal(leadRes.status, 201);
    const leadId = leadRes.body.data.id;

    const conv = await api("POST", `/api/crm/leads/${leadId}/convert`, {
      token: tokens.adminA,
      body: {
        createCompany: true,
        createContact: true,
        createDeal: true,
        stageId: stages.body.data[0].id,
      },
    });
    assert.equal(conv.status, 201);
    assert.ok(conv.body.data.companyId);
    assert.ok(conv.body.data.contactId);
    assert.ok(conv.body.data.dealId);
    assert.equal(conv.body.data.lead.status, "CONVERTED");

    const deal = await api("GET", `/api/crm/deals/${conv.body.data.dealId}`, {
      token: tokens.adminA,
    });
    assert.equal(Number(deal.body.data.value), 90000);
    assert.equal(deal.body.data.service, "Branding");

    const comp = await api("GET", `/api/crm/companies/${conv.body.data.companyId}`, {
      token: tokens.adminA,
    });
    assert.equal(comp.body.data.city, "Kochi");

    // Second conversion rejected with 409
    const conv2 = await api("POST", `/api/crm/leads/${leadId}/convert`, {
      token: tokens.adminA,
      body: { createCompany: true },
    });
    assert.equal(conv2.status, 409);
  });
});
