import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import { and, eq, inArray } from "drizzle-orm";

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
  leads,
  permissions,
  rolePermissions,
  roles,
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
  roleBasic: uuidv4(),
  roleLeadsOnly: uuidv4(),
  adminA: uuidv4(),
  empNoCrm: uuidv4(),
  leadsOnly: uuidv4(),
  clientUser: uuidv4(),
  adminB: uuidv4(),
};

const tokens = {
  adminA: "",
  empNoCrm: "",
  leadsOnly: "",
  clientUser: "",
  adminB: "",
};

const createdCompanyIds: string[] = [];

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

describe("Step 7A — CRM Leads, Companies, Contacts & Notes Timeline", () => {
  before(async () => {
    await db.insert(workspaces).values([
      { id: ids.wsA, name: `CRM WS A ${tag}`, timezone: "Asia/Kolkata" },
      { id: ids.wsB, name: `CRM WS B ${tag}`, timezone: "UTC" },
    ]);

    const permRows = await db.select().from(permissions);
    const pMap = new Map(permRows.map((p) => [p.name, p.id]));
    const need = (name: string) => {
      const id = pMap.get(name);
      assert.ok(id, `Permission ${name} must exist in DB (run seed.sql)`);
      return id;
    };

    await db.insert(roles).values([
      { id: ids.roleCrm, name: `CRMAdm-${tag}`, isSystem: false },
      { id: ids.roleBasic, name: `CRMBasic-${tag}`, isSystem: false },
      { id: ids.roleLeadsOnly, name: `CRMLeads-${tag}`, isSystem: false },
    ]);

    await db.insert(rolePermissions).values([
      { roleId: ids.roleCrm, permissionId: need("crm_leads") },
      { roleId: ids.roleCrm, permissionId: need("crm_companies") },
      { roleId: ids.roleCrm, permissionId: need("crm_contacts") },
      { roleId: ids.roleBasic, permissionId: need("dashboard_access") },
      { roleId: ids.roleLeadsOnly, permissionId: need("crm_leads") },
    ]);

    await db.insert(users).values([
      { id: ids.adminA, email: `crm-adm-a-${tag}@test.local`, name: "CRM Admin A", password: "", userType: "INTERNAL", isActive: "Active", emailVerified: true },
      { id: ids.empNoCrm, email: `crm-emp-${tag}@test.local`, name: "CRM Basic Emp", password: "", userType: "INTERNAL", isActive: "Active", emailVerified: true },
      { id: ids.leadsOnly, email: `crm-lo-${tag}@test.local`, name: "CRM Leads Only", password: "", userType: "INTERNAL", isActive: "Active", emailVerified: true },
      { id: ids.clientUser, email: `crm-client-${tag}@test.local`, name: "Client Portal User", password: "", userType: "CLIENT", isActive: "Active", emailVerified: true },
      { id: ids.adminB, email: `crm-adm-b-${tag}@test.local`, name: "CRM Admin B", password: "", userType: "INTERNAL", isActive: "Active", emailVerified: true },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), userId: ids.adminA, workspaceId: ids.wsA, roleId: ids.roleCrm },
      { id: uuidv4(), userId: ids.empNoCrm, workspaceId: ids.wsA, roleId: ids.roleBasic },
      { id: uuidv4(), userId: ids.leadsOnly, workspaceId: ids.wsA, roleId: ids.roleLeadsOnly },
      { id: uuidv4(), userId: ids.clientUser, workspaceId: ids.wsA, roleId: ids.roleCrm },
      { id: uuidv4(), userId: ids.adminB, workspaceId: ids.wsB, roleId: ids.roleCrm },
    ]);

    const tok = (id: string, ws: string, roleId: string) =>
      generateTokens({ userId: id, email: "", workspaceId: ws, roleId }).accessToken;

    tokens.adminA = tok(ids.adminA, ids.wsA, ids.roleCrm);
    tokens.empNoCrm = tok(ids.empNoCrm, ids.wsA, ids.roleBasic);
    tokens.leadsOnly = tok(ids.leadsOnly, ids.wsA, ids.roleLeadsOnly);
    tokens.clientUser = tok(ids.clientUser, ids.wsA, ids.roleCrm);
    tokens.adminB = tok(ids.adminB, ids.wsB, ids.roleCrm);

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await db.update(users).set({ companyId: null }).where(eq(users.id, ids.clientUser));
    await db.delete(activityLogs).where(inArray(activityLogs.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(crmActivities).where(inArray(crmActivities.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(leads).where(inArray(leads.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(contacts).where(inArray(contacts.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(companies).where(inArray(companies.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, [ids.wsA, ids.wsB]));
    await db.delete(users).where(inArray(users.id, [ids.adminA, ids.empNoCrm, ids.leadsOnly, ids.clientUser, ids.adminB]));
    await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, [ids.roleCrm, ids.roleBasic, ids.roleLeadsOnly]));
    await db.delete(roles).where(inArray(roles.id, [ids.roleCrm, ids.roleBasic, ids.roleLeadsOnly]));
    await db.delete(workspaces).where(inArray(workspaces.id, [ids.wsA, ids.wsB]));
  });

  test("enforces auth, requireInternalUser (CLIENT blocked), and per-module CRM permissions", async () => {
    assert.equal((await api("GET", "/api/crm/leads")).status, 401);
    assert.equal((await api("GET", "/api/crm/companies")).status, 401);
    assert.equal((await api("GET", "/api/crm/contacts")).status, 401);

    // CLIENT user denied everywhere even if granted CRM role permissions
    for (const p of [
      "/api/crm/leads",
      "/api/crm/companies",
      "/api/crm/contacts",
      "/api/crm/owners",
      "/api/crm/activities?entityType=LEAD&entityId=x",
    ]) {
      const r = await api("GET", p, { token: tokens.clientUser, workspaceId: ids.wsA });
      assert.equal(r.status, 403, `CLIENT must be blocked from ${p}`);
      assert.equal(r.body.code, "INTERNAL_ONLY");
    }

    // Internal user without CRM permissions denied
    assert.equal((await api("GET", "/api/crm/leads", { token: tokens.empNoCrm, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/crm/companies", { token: tokens.empNoCrm, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/crm/contacts", { token: tokens.empNoCrm, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/crm/owners", { token: tokens.empNoCrm, workspaceId: ids.wsA })).status, 403);

    // Leads-only user can access leads, NOT companies/contacts
    assert.equal((await api("GET", "/api/crm/leads", { token: tokens.leadsOnly, workspaceId: ids.wsA })).status, 200);
    assert.equal((await api("GET", "/api/crm/companies", { token: tokens.leadsOnly, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/crm/contacts", { token: tokens.leadsOnly, workspaceId: ids.wsA })).status, 403);
    assert.equal((await api("GET", "/api/crm/activities?entityType=COMPANY&entityId=x", { token: tokens.leadsOnly, workspaceId: ids.wsA })).status, 403);
  });

  test("leads CRUD, search, filters, cross-workspace isolation & notes timeline", async () => {
    const createRes = await api("POST", "/api/crm/leads", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: {
        fullName: `Rohan Lead ${tag}`,
        companyName: "Origin Prospect Co",
        email: `rohan-${tag}@example.com`,
        phone: "+91 9876500001",
        source: "REFERRAL",
        status: "QUALIFIED",
        notes: "Interested in brand retainer",
      },
    });
    assert.equal(createRes.status, 201);
    const leadId = createRes.body.data.id;

    // Cross-workspace owner rejected
    const badOwner = await api("POST", "/api/crm/leads", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { fullName: "Bad Owner", ownerId: ids.adminB },
    });
    assert.equal(badOwner.status, 400);

    // Search & filter
    const listHit = await api("GET", `/api/crm/leads?search=${encodeURIComponent(tag)}&status=QUALIFIED&source=REFERRAL`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(listHit.status, 200);
    assert.equal(listHit.body.total, 1);
    assert.equal(listHit.body.items[0].id, leadId);

    const listMiss = await api("GET", `/api/crm/leads?search=${encodeURIComponent(tag)}&status=NEW`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(listMiss.body.total, 0);

    // Cross-workspace read/update/delete blocked
    assert.equal((await api("GET", `/api/crm/leads/${leadId}`, { token: tokens.adminB, workspaceId: ids.wsB })).status, 404);
    assert.equal((await api("PUT", `/api/crm/leads/${leadId}`, { token: tokens.adminB, workspaceId: ids.wsB, body: { fullName: "Hijack" } })).status, 404);
    assert.equal((await api("DELETE", `/api/crm/leads/${leadId}`, { token: tokens.adminB, workspaceId: ids.wsB })).status, 404);

    // Update lead
    const updRes = await api("PUT", `/api/crm/leads/${leadId}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { status: "CONTACTED" },
    });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.body.data.status, "CONTACTED");

    // Notes timeline CRUD (default INTERNAL visibility)
    const noteRes = await api("POST", "/api/crm/activities", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: {
        entityType: "LEAD",
        entityId: leadId,
        type: "CALL",
        subject: "Intro call",
        body: "Asked for proposal next Tuesday.",
      },
    });
    assert.equal(noteRes.status, 201);
    assert.equal(noteRes.body.data.visibility, "INTERNAL");
    const noteId = noteRes.body.data.id;

    // Cross-workspace cannot read/edit/delete note
    assert.equal((await api("GET", `/api/crm/activities?entityType=LEAD&entityId=${leadId}`, { token: tokens.adminB, workspaceId: ids.wsB })).status, 404);
    assert.equal((await api("DELETE", `/api/crm/activities/${noteId}`, { token: tokens.adminB, workspaceId: ids.wsB })).status, 404);

    const updNote = await api("PUT", `/api/crm/activities/${noteId}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { body: "Updated call notes." },
    });
    assert.equal(updNote.status, 200);
    assert.equal(updNote.body.data.body, "Updated call notes.");

    const delNote = await api("DELETE", `/api/crm/activities/${noteId}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(delNote.status, 200);

    // Delete lead
    assert.equal((await api("DELETE", `/api/crm/leads/${leadId}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 200);

    // Activity logs recorded
    const logs = await db
      .select()
      .from(activityLogs)
      .where(and(eq(activityLogs.workspaceId, ids.wsA), eq(activityLogs.entityId, leadId)));
    assert.ok(logs.length >= 3, "Expected create/update/delete activity logs for lead");
  });

  test("companies & contacts CRUD, validation, cross-WS isolation, and block delete when client users exist", async () => {
    // Reject invalid website URL
    const badUrl = await api("POST", "/api/crm/companies", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: { name: "Bad Url Co", website: "javascript:alert(1)" },
    });
    assert.equal(badUrl.status, 400);

    // Create company
    const compRes = await api("POST", "/api/crm/companies", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: {
        name: `Northstar ${tag}`,
        industry: "Design",
        website: "https://northstar.example.com",
        email: "team@northstar.example.com",
        status: "ACTIVE",
      },
    });
    assert.equal(compRes.status, 201);
    const companyId = compRes.body.data.id;
    createdCompanyIds.push(companyId);

    // Create contact linked to company
    const contactRes = await api("POST", "/api/crm/contacts", {
      token: tokens.adminA,
      workspaceId: ids.wsA,
      body: {
        companyId,
        firstName: "Priya",
        lastName: `Sharma-${tag}`,
        email: `priya-${tag}@northstar.example.com`,
        jobTitle: "Marketing Head",
        isPrimary: true,
        isClientVisible: true,
      },
    });
    assert.equal(contactRes.status, 201);
    const contactId = contactRes.body.data.id;

    // Cross-workspace cannot attach contact to WS A company
    const crossLink = await api("POST", "/api/crm/contacts", {
      token: tokens.adminB,
      workspaceId: ids.wsB,
      body: { companyId, firstName: "Sneaky" },
    });
    assert.equal(crossLink.status, 404);

    // Company detail shows linked contact
    const compDetail = await api("GET", `/api/crm/companies/${companyId}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(compDetail.status, 200);
    assert.equal(compDetail.body.data.contactCount, 1);
    assert.equal(compDetail.body.data.contacts[0].id, contactId);

    // Contact search & filter by company
    const cList = await api("GET", `/api/crm/contacts?companyId=${companyId}&search=${encodeURIComponent(tag)}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(cList.body.total, 1);

    // Link a CLIENT user to this company -> DELETE MUST BE BLOCKED (409)
    await db.update(users).set({ companyId }).where(eq(users.id, ids.clientUser));
    const blockedDel = await api("DELETE", `/api/crm/companies/${companyId}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(blockedDel.status, 409);
    assert.equal(blockedDel.body.error?.code || blockedDel.body.code, "COMPANY_HAS_CLIENT_USERS");

    // Detach client user -> DELETE succeeds, linked contact survives with companyId = null
    await db.update(users).set({ companyId: null }).where(eq(users.id, ids.clientUser));
    const okDel = await api("DELETE", `/api/crm/companies/${companyId}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(okDel.status, 200);

    const contactAfter = await api("GET", `/api/crm/contacts/${contactId}`, {
      token: tokens.adminA,
      workspaceId: ids.wsA,
    });
    assert.equal(contactAfter.status, 200);
    assert.equal(contactAfter.body.data.companyId, null);

    // Delete contact
    assert.equal((await api("DELETE", `/api/crm/contacts/${contactId}`, { token: tokens.adminA, workspaceId: ids.wsA })).status, 200);
  });
});
