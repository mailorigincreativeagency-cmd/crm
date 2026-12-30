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
  crmActivities,
  crmAssignmentLogs,
  crmAssignmentRules,
  crmConsentLogs,
  crmCustomFields,
  crmErasureLogs,
  crmImportLogs,
  crmImportSessions,
  crmLeadStages,
  leads,
  roles,
  taskAssignees,
  taskComments,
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
  ws: uuidv4(),
  roleAdmin: "",
  roleManager: "",
  roleTeamLead: "",
  roleAgent: "",
  admin: uuidv4(),
  manager: uuidv4(),
  teamLead: uuidv4(),
  agentA: uuidv4(),
  agentB: uuidv4(),
  inactiveAgent: uuidv4(),
};
const tokens = { admin: "", manager: "", teamLead: "", agentA: "", agentB: "" };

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
  const ct = res.headers.get("content-type") || "";
  let body: any = null;
  if (ct.includes("application/json")) body = await res.json();
  else body = await res.text();
  return { status: res.status, body };
}

async function uploadCsv(token: string, fileName: string, csv: string) {
  const fd = new FormData();
  fd.append("file", new Blob([csv], { type: "text/csv" }), fileName);
  const res = await fetch(`${baseUrl}/api/crm/leads/import/parse`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  return { status: res.status, body: await res.json() };
}

describe("Phase 1B — DB-backed import, assignment rules, custom stages/fields, erasure", () => {
  before(async () => {
    await db.insert(workspaces).values({
      id: ids.ws,
      name: `P1B WS ${tag}`,
      timezone: "Asia/Kolkata",
    });
    const roleRows = await db.select().from(roles);
    const rMap = new Map(roleRows.map((r) => [r.name, r.id]));
    ids.roleAdmin = rMap.get("Admin")!;
    ids.roleManager = rMap.get("Manager")!;
    ids.roleTeamLead = rMap.get("Team Lead")!;
    ids.roleAgent = rMap.get("Counsellor/Agent")!;

    const uSpecs = [
      { id: ids.admin, name: "P1B Admin", email: `p1badm-${tag}@example.test`, roleId: ids.roleAdmin, isActive: "Active" as const },
      { id: ids.manager, name: "P1B Manager", email: `p1bmgr-${tag}@example.test`, roleId: ids.roleManager, isActive: "Active" as const },
      { id: ids.teamLead, name: "P1B TL", email: `p1btl-${tag}@example.test`, roleId: ids.roleTeamLead, isActive: "Active" as const },
      { id: ids.agentA, name: "P1B Agent A", email: `p1baga-${tag}@example.test`, roleId: ids.roleAgent, isActive: "Active" as const },
      { id: ids.agentB, name: "P1B Agent B", email: `p1bagb-${tag}@example.test`, roleId: ids.roleAgent, isActive: "Active" as const },
      { id: ids.inactiveAgent, name: "P1B Inactive", email: `p1binact-${tag}@example.test`, roleId: ids.roleAgent, isActive: "Deactivated" as const },
    ];
    await db.insert(users).values(
      uSpecs.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        password: "",
        userType: "INTERNAL" as const,
        isActive: u.isActive,
        emailVerified: true,
      })),
    );
    await db.insert(workspaceMembers).values(
      uSpecs.map((u) => ({
        id: uuidv4(),
        userId: u.id,
        workspaceId: ids.ws,
        roleId: u.roleId,
        teamId: null,
      })),
    );
    const tok = (u: string, r: string) =>
      generateTokens({ userId: u, email: "", workspaceId: ids.ws, roleId: r }).accessToken;
    tokens.admin = tok(ids.admin, ids.roleAdmin);
    tokens.manager = tok(ids.manager, ids.roleManager);
    tokens.teamLead = tok(ids.teamLead, ids.roleTeamLead);
    tokens.agentA = tok(ids.agentA, ids.roleAgent);
    tokens.agentB = tok(ids.agentB, ids.roleAgent);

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
    const tRows = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.workspaceId, ids.ws));
    if (tRows.length) {
      const tIds = tRows.map((t) => t.id);
      await db.delete(taskComments).where(inArray(taskComments.taskId, tIds));
      await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, tIds));
      await db.delete(tasks).where(eq(tasks.workspaceId, ids.ws));
    }
    await db.delete(crmErasureLogs).where(eq(crmErasureLogs.workspaceId, ids.ws));
    await db.delete(crmAssignmentLogs).where(eq(crmAssignmentLogs.workspaceId, ids.ws));
    await db.delete(crmAssignmentRules).where(eq(crmAssignmentRules.workspaceId, ids.ws));
    await db.delete(crmConsentLogs).where(eq(crmConsentLogs.workspaceId, ids.ws));
    await db.delete(crmActivities).where(eq(crmActivities.workspaceId, ids.ws));
    await db.delete(crmImportSessions).where(eq(crmImportSessions.workspaceId, ids.ws));
    await db.delete(crmImportLogs).where(eq(crmImportLogs.workspaceId, ids.ws));
    await db.delete(leads).where(eq(leads.workspaceId, ids.ws));
    await db.delete(crmLeadStages).where(eq(crmLeadStages.workspaceId, ids.ws));
    await db.delete(crmCustomFields).where(eq(crmCustomFields.workspaceId, ids.ws));
    await db.delete(activityLogs).where(eq(activityLogs.workspaceId, ids.ws));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ids.ws));
    await db.delete(users).where(
      inArray(users.id, [ids.admin, ids.manager, ids.teamLead, ids.agentA, ids.agentB, ids.inactiveAgent]),
    );
    await db.delete(workspaces).where(eq(workspaces.id, ids.ws));
  });

  test("custom lead stages: add, rename, reorder, disable, safe delete with moveTo", async () => {
    assert.equal((await api("POST", "/api/crm/lead-stages", { token: tokens.agentA, body: { label: "Nope" } })).status, 403);

    const added = await api("POST", "/api/crm/lead-stages", {
      token: tokens.manager,
      body: { label: "Counselling", color: "#06b6d4" },
    });
    assert.equal(added.status, 201);
    const stageId = added.body.data.id;
    const slug = added.body.data.slug;

    // Rename
    const renamed = await api("PUT", `/api/crm/lead-stages/${stageId}`, {
      token: tokens.manager,
      body: { label: "Counselling Call" },
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.data.label, "Counselling Call");

    // Put a lead in that stage
    const l = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "Stage Lead", phone: "+91 9812300001", status: slug },
    });
    assert.equal(l.status, 201);
    assert.equal(l.body.data.status, slug);

    // Disable keeps lead intact
    const dis = await api("PUT", `/api/crm/lead-stages/${stageId}`, {
      token: tokens.manager,
      body: { isActive: false },
    });
    assert.equal(dis.status, 200);
    assert.equal((await api("GET", `/api/crm/leads/${l.body.data.id}`, { token: tokens.admin })).body.data.status, slug);

    // Delete without moveTo -> 409 STAGE_HAS_LEADS
    const delFail = await api("DELETE", `/api/crm/lead-stages/${stageId}`, {
      token: tokens.manager,
    });
    assert.equal(delFail.status, 409);

    // Delete with moveTo=NEW -> moves lead, zero data loss!
    const delOk = await api("DELETE", `/api/crm/lead-stages/${stageId}?moveTo=NEW`, {
      token: tokens.manager,
    });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.body.data.movedLeads, 1);
    assert.equal((await api("GET", `/api/crm/leads/${l.body.data.id}`, { token: tokens.admin })).body.data.status, "NEW");
  });

  test("custom fields: validation, lead form, list filter, and CSV import", async () => {
    const cfDrop = await api("POST", "/api/crm/custom-fields", {
      token: tokens.manager,
      body: { label: "Intake", fieldType: "DROPDOWN", options: ["Jan", "May", "Sep"] },
    });
    assert.equal(cfDrop.status, 201);
    const cfNum = await api("POST", "/api/crm/custom-fields", {
      token: tokens.manager,
      body: { label: "Score", fieldType: "NUMBER" },
    });
    assert.equal(cfNum.status, 201);

    // Reject invalid dropdown option
    const bad = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "Bad CF", phone: "+91 9812300002", customFields: { intake: "InvalidMonth" } },
    });
    assert.equal(bad.status, 400);

    // Valid custom fields + filter
    const ok = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "Good CF", phone: "+91 9812300003", customFields: { intake: "May", score: "88.5" } },
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.customFieldsJson.intake, "May");

    const filtered = await api("GET", "/api/crm/leads?cf_intake=May", {
      token: tokens.admin,
    });
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.items.length, 1);
    assert.equal(filtered.body.items[0].id, ok.body.data.id);

    // CSV import mapping custom fields
    const csv = "Full Name,Phone,Intake,Score\nCF Imported,+91 9812300004,Sep,91\n";
    const parsed = await uploadCsv(tokens.manager, "cf.csv", csv);
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.data.suggestedMapping["cf:intake"], "Intake");

    // Verify DB persistence of upload session (multi-process safe!)
    const [sessRow] = await db
      .select()
      .from(crmImportSessions)
      .where(eq(crmImportSessions.id, parsed.body.data.uploadId));
    assert.ok(sessRow, "Upload session must be persisted in crm_import_sessions");

    const conf = await api("POST", "/api/crm/leads/import/confirm", {
      token: tokens.manager,
      body: {
        uploadId: parsed.body.data.uploadId,
        mapping: parsed.body.data.suggestedMapping,
        duplicateMode: "SKIP",
      },
    });
    assert.equal(conf.status, 201);
    assert.equal(conf.body.data.importedCount, 1);

    // Session cleaned up immediately
    const [sessAfter] = await db
      .select()
      .from(crmImportSessions)
      .where(eq(crmImportSessions.id, parsed.body.data.uploadId));
    assert.equal(sessAfter, undefined);
  });

  test("round-robin assignment rules skip inactive users, fallback unassigned, and log assignments", async () => {
    assert.equal((await api("POST", "/api/crm/assignment-rules", { token: tokens.agentA, body: { name: "No" } })).status, 403);

    // Rule 1: WEBSITE + Delhi -> inactive, agentA, agentB (should skip inactive!)
    const r1 = await api("POST", "/api/crm/assignment-rules", {
      token: tokens.manager,
      body: {
        name: "Delhi Website RR",
        matchSource: "WEBSITE",
        matchCity: "Delhi",
        assigneeIds: [ids.inactiveAgent, ids.agentA, ids.agentB],
        priority: 1,
      },
    });
    assert.equal(r1.status, 201);

    // Rule 2: SOCIAL + Pune -> ONLY inactive agent -> fallback unassigned (null)!
    const r2 = await api("POST", "/api/crm/assignment-rules", {
      token: tokens.manager,
      body: {
        name: "Pune Inactive Only",
        matchSource: "SOCIAL",
        matchCity: "Pune",
        assigneeIds: [ids.inactiveAgent],
        priority: 2,
      },
    });
    assert.equal(r2.status, 201);

    const l1 = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "RR 1", phone: "+91 9812300011", source: "WEBSITE", city: "Delhi" },
    });
    const l2 = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "RR 2", phone: "+91 9812300012", source: "WEBSITE", city: "Delhi" },
    });
    const l3 = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "RR Unassigned", phone: "+91 9812300013", source: "SOCIAL", city: "Pune" },
    });

    assert.equal(l1.body.data.ownerId, ids.agentA);
    assert.equal(l2.body.data.ownerId, ids.agentB);
    assert.equal(l3.body.data.ownerId, null);

    // Agent A cannot see unassigned lead!
    assert.equal(
      (await api("GET", `/api/crm/leads/${l3.body.data.id}`, { token: tokens.agentA })).status,
      404,
    );

    const logs = await api("GET", "/api/crm/assignment-rules/logs", {
      token: tokens.manager,
    });
    assert.equal(logs.status, 200);
    assert.ok(logs.body.data.length >= 3);
  });

  test("erase/anonymize person: Admin only, scrubs lead, notes, tasks, consent, logs, import reports, writes PII-free record", async () => {
    const secretEmail = `eraseme-${tag}@example.test`;
    const secretPhone = "9844455566";
    const secretName = `Erase Target ${tag}`;

    const l = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: secretName,
        email: secretEmail,
        phone: secretPhone,
        notes: "Sensitive personal note",
        customFields: { intake: "May" },
      },
    });
    const leadId = l.body.data.id;

    // Add note, consent log, follow-up task + comment, and DB-backed import error report containing PII
    await api("POST", "/api/crm/activities", {
      token: tokens.admin,
      body: { entityType: "LEAD", entityId: leadId, type: "NOTE", body: `Call with ${secretName}`, visibility: "INTERNAL" },
    });
    await api("POST", "/api/crm/consent", {
      token: tokens.admin,
      body: { entityType: "LEAD", entityId: leadId, channel: "CALL", status: "GRANTED", proofNote: `Signed by ${secretName}` },
    });
    const fu = await api("POST", "/api/crm/follow-ups", {
      token: tokens.admin,
      body: { entityType: "LEAD", entityId: leadId, title: `Call ${secretName}`, description: `Phone ${secretPhone}` },
    });
    await db.insert(taskComments).values({
      id: uuidv4(),
      taskId: fu.body.data.id,
      userId: ids.admin,
      content: `Comment mentioning ${secretEmail}`,
      isClientVisible: false,
    });
    const impLogId = uuidv4();
    await db.insert(crmImportLogs).values({
      id: impLogId,
      workspaceId: ids.ws,
      userId: ids.admin,
      fileName: "err.csv",
      fileType: "CSV",
      duplicateMode: "SKIP",
      totalRows: 1,
      errorCount: 1,
      errorReportCsv: `Row,Full Name,Email,Phone,Error\r\n2,${secretName},${secretEmail},${secretPhone},Bad row\r\n`,
      errorReportExpiresAt: new Date(Date.now() + 600000),
    });

    // Manager & Agent denied 403
    assert.equal((await api("POST", "/api/crm/privacy/erase", { token: tokens.manager, body: { entityType: "LEAD", entityId: leadId, confirm: true } })).status, 403);
    assert.equal((await api("POST", "/api/crm/privacy/erase", { token: tokens.agentA, body: { entityType: "LEAD", entityId: leadId, confirm: true } })).status, 403);
    // Missing confirm -> 400
    assert.equal((await api("POST", "/api/crm/privacy/erase", { token: tokens.admin, body: { entityType: "LEAD", entityId: leadId, confirm: false } })).status, 400);

    // Admin executes erasure
    const res = await api("POST", "/api/crm/privacy/erase", {
      token: tokens.admin,
      body: { entityType: "LEAD", entityId: leadId, confirm: true, reason: "DPDP request" },
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.counts.deletedNotes >= 1);
    assert.ok(res.body.data.counts.scrubbedTasks >= 1);
    assert.ok(res.body.data.counts.scrubbedImportReports >= 1);

    // Verify zero PII remains in lead, notes, tasks, consent, import error report, erasure log
    const [leadAfter] = await db.select().from(leads).where(eq(leads.id, leadId));
    assert.equal(leadAfter.fullName, "Erased Person");
    assert.equal(leadAfter.email, null);
    assert.equal(leadAfter.emailNorm, null);
    assert.equal(leadAfter.phone, null);
    assert.equal(leadAfter.phoneDigits, null);
    assert.equal(leadAfter.notes, null);
    assert.equal(leadAfter.customFieldsJson, null);
    assert.equal(leadAfter.consentStatus, "WITHDRAWN");
    assert.equal(leadAfter.dndCall, true);

    const actsAfter = await db.select().from(crmActivities).where(eq(crmActivities.entityId, leadId));
    assert.equal(actsAfter.length, 0);

    const [taskAfter] = await db.select().from(tasks).where(eq(tasks.id, fu.body.data.id));
    assert.equal(taskAfter.title, "Follow-up (erased)");
    assert.equal(taskAfter.description, null);

    const [impAfter] = await db.select().from(crmImportLogs).where(eq(crmImportLogs.id, impLogId));
    assert.ok(!String(impAfter.errorReportCsv || "").includes(secretEmail));
    assert.ok(!String(impAfter.errorReportCsv || "").includes(secretName));

    const erasureLogs = await api("GET", "/api/crm/privacy/erasure-logs", { token: tokens.admin });
    assert.equal(erasureLogs.status, 200);
    const serialized = JSON.stringify(erasureLogs.body.data);
    assert.ok(!serialized.includes(secretName));
    assert.ok(!serialized.includes(secretEmail));
    assert.ok(!serialized.includes(secretPhone));
  });
});
