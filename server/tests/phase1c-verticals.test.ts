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
  crmAssignmentLogs,
  crmAssignmentRules,
  crmConsentLogs,
  crmCustomFields,
  crmErasureLogs,
  crmImportLogs,
  crmImportSessions,
  crmLeadStages,
  deals,
  leads,
  pipelineStages,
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
  ws: uuidv4(),
  roleAdmin: "",
  roleAgent: "",
  admin: uuidv4(),
  agentA: uuidv4(),
  agentB: uuidv4(),
};
const tokens = { admin: "", agentA: "", agentB: "" };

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
  return { status: res.status, body, headers: res.headers };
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

describe("Phase 1C — vertical CRM forms, stage protection, full erasure", () => {
  before(async () => {
    await db.insert(workspaces).values({
      id: ids.ws,
      name: `P1C WS ${tag}`,
      timezone: "Asia/Kolkata",
      verticalType: "EDUCATION",
    });

    const roleRows = await db.select().from(roles);
    const rMap = new Map(roleRows.map((r) => [r.name, r.id]));
    ids.roleAdmin = rMap.get("Admin")!;
    ids.roleAgent = rMap.get("Counsellor/Agent")!;

    await db.insert(users).values([
      {
        id: ids.admin,
        name: "P1C Admin",
        email: `p1cadm-${tag}@example.test`,
        password: "",
        userType: "INTERNAL",
        isActive: "Active",
        emailVerified: true,
      },
      {
        id: ids.agentA,
        name: "P1C Agent A",
        email: `p1caga-${tag}@example.test`,
        password: "",
        userType: "INTERNAL",
        isActive: "Active",
        emailVerified: true,
      },
      {
        id: ids.agentB,
        name: "P1C Agent B",
        email: `p1cagb-${tag}@example.test`,
        password: "",
        userType: "INTERNAL",
        isActive: "Active",
        emailVerified: true,
      },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.ws, userId: ids.admin, roleId: ids.roleAdmin },
      { id: uuidv4(), workspaceId: ids.ws, userId: ids.agentA, roleId: ids.roleAgent },
      { id: uuidv4(), workspaceId: ids.ws, userId: ids.agentB, roleId: ids.roleAgent },
    ]);

    tokens.admin = generateTokens({ userId: ids.admin, email: `p1cadm-${tag}@example.test`, workspaceId: ids.ws, roleId: ids.roleAdmin }).accessToken;
    tokens.agentA = generateTokens({ userId: ids.agentA, email: `p1caga-${tag}@example.test`, workspaceId: ids.ws, roleId: ids.roleAgent }).accessToken;
    tokens.agentB = generateTokens({ userId: ids.agentB, email: `p1cagb-${tag}@example.test`, workspaceId: ids.ws, roleId: ids.roleAgent }).accessToken;

    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.delete(crmErasureLogs).where(eq(crmErasureLogs.workspaceId, ids.ws));
    await db.delete(crmAssignmentLogs).where(eq(crmAssignmentLogs.workspaceId, ids.ws));
    await db.delete(crmAssignmentRules).where(eq(crmAssignmentRules.workspaceId, ids.ws));
    await db.delete(crmImportSessions).where(eq(crmImportSessions.workspaceId, ids.ws));
    await db.delete(crmImportLogs).where(eq(crmImportLogs.workspaceId, ids.ws));
    await db.delete(crmConsentLogs).where(eq(crmConsentLogs.workspaceId, ids.ws));
    await db.delete(crmActivities).where(eq(crmActivities.workspaceId, ids.ws));
    await db.delete(crmCustomFields).where(eq(crmCustomFields.workspaceId, ids.ws));
    await db.delete(crmLeadStages).where(eq(crmLeadStages.workspaceId, ids.ws));
    await db.delete(deals).where(eq(deals.workspaceId, ids.ws));
    await db.delete(pipelineStages).where(eq(pipelineStages.workspaceId, ids.ws));
    await db.delete(leads).where(eq(leads.workspaceId, ids.ws));
    await db.delete(contacts).where(eq(contacts.workspaceId, ids.ws));
    await db.delete(companies).where(eq(companies.workspaceId, ids.ws));
    await db.delete(activityLogs).where(eq(activityLogs.workspaceId, ids.ws));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ids.ws));
    await db.delete(users).where(inArray(users.id, [ids.admin, ids.agentA, ids.agentB]));
    await db.delete(workspaces).where(eq(workspaces.id, ids.ws));
  });

  test("EDUCATION: phone required, future DOB rejected, companyName cleared, fields persisted & filtered", async () => {
    // Missing phone must fail in EDUCATION mode
    const noPhone = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: { fullName: "No Phone Student" },
    });
    assert.equal(noPhone.status, 400);

    // Future DOB must fail
    const futureDob = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: {
        fullName: "Future DOB Student",
        phone: "+91 9811100001",
        dob: "2099-01-01",
      },
    });
    assert.equal(futureDob.status, 400);

    // Valid student enquiry — companyName must be cleared in EDUCATION mode
    const created = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: {
        fullName: "Aarav Sample",
        companyName: "Should Be Cleared",
        phone: "+91 9811100011",
        altPhone: "+91 9811100022",
        email: `aarav-${tag}@example.test`,
        city: "Pune",
        state: "Maharashtra",
        dob: "2004-05-12",
        guardianName: "Rajesh Sample",
        guardianRelation: "Father",
        guardianPhone: "+91 9822200033",
        guardianEmail: `rajesh-${tag}@example.test`,
        guardianConsentStatus: "GRANTED",
        lastQualification: "12th Science",
        boardUniversity: "CBSE",
        passingYear: 2023,
        marksPercent: "88%",
        service: "B.Tech",
        courseLevel: "UG",
        intakeYear: 2026,
        preferredCollege: "Sample Engg College",
        preferredCity: "Bengaluru",
        budget: 450000,
        source: "WEBSITE",
        nextFollowUpAt: "2026-12-31T10:30:00.000Z",
      },
    });
    assert.equal(created.status, 201);
    const l = created.body.data;
    assert.equal(l.companyName, null);
    assert.equal(l.altPhoneDigits, "919811100022");
    assert.equal(l.state, "Maharashtra");
    assert.equal(l.dob, "2004-05-12");
    assert.equal(l.guardianName, "Rajesh Sample");
    assert.equal(l.guardianConsentStatus, "GRANTED");
    assert.equal(l.passingYear, 2023);
    assert.equal(l.courseLevel, "UG");
    assert.equal(l.intakeYear, 2026);

    // Filter by state + courseLevel + intakeYear
    const filtered = await api(
      "GET",
      "/api/crm/leads?state=Maharashtra&courseLevel=UG&intakeYear=2026",
      { token: tokens.agentA },
    );
    assert.equal(filtered.status, 200);
    assert.ok(filtered.body.items.some((x: any) => x.id === l.id));

    // Search by guardian name
    const byGuardian = await api("GET", "/api/crm/leads?search=Rajesh%20Sample", {
      token: tokens.agentA,
    });
    assert.equal(byGuardian.status, 200);
    assert.ok(byGuardian.body.items.some((x: any) => x.id === l.id));

    // Duplicate check matches alt_phone_digits AND hides owner's details from agentB!
    const dupAgentB = await api("POST", "/api/crm/leads", {
      token: tokens.agentB,
      body: { fullName: "Dup Attempt", phone: "+91 98111-00022" },
    });
    assert.equal(dupAgentB.status, 409);
    assert.equal(dupAgentB.body.error?.code || dupAgentB.body.code, "DUPLICATE_LEAD");
    assert.equal(dupAgentB.body.error?.details?.match ?? null, null);
  });

  test("EDUCATION: convert lead does NOT require company and creates STUDENT contact", async () => {
    const leadRes = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Meera Convert",
        phone: "+91 9833300011",
        city: "Jaipur",
        state: "Rajasthan",
        service: "MBA",
        budget: 300000,
      },
    });
    assert.equal(leadRes.status, 201);
    const leadId = leadRes.body.data.id;

    // Even if client mistakenly passes createCompany: true, EDUCATION mode skips company creation
    const conv = await api("POST", `/api/crm/leads/${leadId}/convert`, {
      token: tokens.admin,
      body: { createCompany: true, createContact: true, createDeal: false },
    });
    assert.equal(conv.status, 201);
    assert.equal(conv.body.data.companyId, null);
    assert.ok(conv.body.data.contactId);

    const ct = await api("GET", `/api/crm/contacts/${conv.body.data.contactId}`, {
      token: tokens.admin,
    });
    assert.equal(ct.status, 200);
    assert.equal(ct.body.data.contactType, "STUDENT");
    assert.equal(ct.body.data.state, "Rajasthan");
  });

  test("EDUCATION: institutions & student/guardian contacts persist and filter", async () => {
    const inst = await api("POST", "/api/crm/companies", {
      token: tokens.admin,
      body: {
        name: "Sample Tech University",
        institutionType: "University",
        city: "Pune",
        state: "Maharashtra",
        coursesOffered: "B.Tech, MBA",
        contactPerson: "Dr. Rao Sample",
      },
    });
    assert.equal(inst.status, 201);
    assert.equal(inst.body.data.institutionType, "University");
    assert.equal(inst.body.data.coursesOffered, "B.Tech, MBA");
    assert.equal(inst.body.data.contactPerson, "Dr. Rao Sample");

    const guardian = await api("POST", "/api/crm/contacts", {
      token: tokens.admin,
      body: {
        firstName: "Sunita",
        lastName: "Sample",
        companyId: inst.body.data.id,
        contactType: "GUARDIAN",
        relation: "Mother",
        city: "Pune",
        state: "Maharashtra",
      },
    });
    assert.equal(guardian.status, 201);
    assert.equal(guardian.body.data.contactType, "GUARDIAN");
    assert.equal(guardian.body.data.relation, "Mother");

    const listG = await api("GET", "/api/crm/contacts?contactType=GUARDIAN", {
      token: tokens.admin,
    });
    assert.equal(listG.status, 200);
    assert.ok(listG.body.items.every((c: any) => c.contactType === "GUARDIAN"));
  });

  test("EDUCATION: import template has vertical headers, enforces phone required, never auto-sets consent", async () => {
    const tpl = await api("GET", "/api/crm/leads/import/template?format=csv", {
      token: tokens.admin,
    });
    assert.equal(tpl.status, 200);
    assert.ok(String(tpl.body).includes("Student Name"));
    assert.ok(String(tpl.body).includes("Guardian Name"));
    assert.ok(String(tpl.body).includes("Course Level"));
    assert.ok(!String(tpl.body).includes("Company Name"));

    const csv = [
      "Student Name,Phone,Guardian Name,Guardian Phone,Course,Intake Year",
      "Valid Import Student,+91 9844400011,Parent One,+91 9844400099,MBA,2026",
      "Missing Phone Student,,Parent Two,,BBA,2026",
    ].join("\n");

    const parsed = await uploadCsv(tokens.admin, "edu.csv", csv);
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.data.verticalType, "EDUCATION");

    const confirmed = await api("POST", "/api/crm/leads/import/confirm", {
      token: tokens.admin,
      body: {
        uploadId: parsed.body.data.uploadId,
        mapping: parsed.body.data.suggestedMapping,
        duplicateMode: "SKIP",
      },
    });
    assert.equal(confirmed.status, 201);
    assert.equal(confirmed.body.data.importedCount, 1);
    assert.equal(confirmed.body.data.errorCount, 1);

    const [imported] = await db
      .select()
      .from(leads)
      .where(eq(leads.phoneDigits, "919844400011"))
      .limit(1);
    assert.ok(imported);
    assert.equal(imported.consentStatus, "UNKNOWN");
    assert.equal(imported.guardianConsentStatus, "UNKNOWN");
    assert.equal(imported.guardianName, "Parent One");
  });

  test("SALES & BPO: vertical fields persist and filter cleanly", async () => {
    await api("PUT", "/api/crm/setup", {
      token: tokens.admin,
      body: { verticalType: "SALES" },
    });
    const salesTpl = await api("GET", "/api/crm/leads/import/template?format=csv", {
      token: tokens.admin,
    });
    assert.ok(String(salesTpl.body).includes("Designation"));
    assert.ok(String(salesTpl.body).includes("Expected Value"));

    const sLead = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Vikram Sales",
        email: `vikram-sales-${tag}@example.test`,
        companyName: "Demo Retail Pvt Ltd",
        designation: "VP Marketing",
        industry: "Retail",
        companySize: "51-200",
        requirement: "Website + SEO retainer",
        expectedValue: 250000,
        expectedCloseDate: "2027-02-15",
      },
    });
    assert.equal(sLead.status, 201);
    assert.equal(sLead.body.data.designation, "VP Marketing");
    assert.equal(sLead.body.data.industry, "Retail");
    assert.equal(String(sLead.body.data.expectedValue), "250000.00");

    await api("PUT", "/api/crm/setup", {
      token: tokens.admin,
      body: { verticalType: "BPO" },
    });
    const bpoTpl = await api("GET", "/api/crm/leads/import/template?format=csv", {
      token: tokens.admin,
    });
    assert.ok(String(bpoTpl.body).includes("Client Account"));
    assert.ok(String(bpoTpl.body).includes("Call Outcome"));

    const bLead = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Kiran BPO",
        phone: "+91 9855500011",
        clientAccount: "Demo FinTech",
        service: "Renewal Calls",
        preferredLanguage: "Hindi",
        callOutcome: "CALLBACK",
        callbackAt: "2026-12-30T15:00:00.000Z",
        callAttempts: 2,
      },
    });
    assert.equal(bLead.status, 201);
    assert.equal(bLead.body.data.clientAccount, "Demo FinTech");
    assert.equal(bLead.body.data.callAttempts, 2);

    const bpoFiltered = await api(
      "GET",
      "/api/crm/leads?callOutcome=CALLBACK&preferredLanguage=Hindi",
      { token: tokens.admin },
    );
    assert.equal(bpoFiltered.status, 200);
    assert.ok(bpoFiltered.body.items.some((x: any) => x.id === bLead.body.data.id));

    // Switch back to EDUCATION for remaining tests
    await api("PUT", "/api/crm/setup", {
      token: tokens.admin,
      body: { verticalType: "EDUCATION" },
    });
  });

  test("NEW and CONVERTED stages cannot be disabled or deleted even if flags altered", async () => {
    const stagesRes = await api("GET", "/api/crm/lead-stages", { token: tokens.admin });
    assert.equal(stagesRes.status, 200);
    const newStage = stagesRes.body.data.find((s: any) => s.slug === "NEW");
    const convStage = stagesRes.body.data.find((s: any) => s.slug === "CONVERTED");
    assert.ok(newStage && convStage);

    // Tamper flags in DB directly to verify slug-based guard
    await db
      .update(crmLeadStages)
      .set({ isDefault: false, isConverted: false })
      .where(inArray(crmLeadStages.id, [newStage.id, convStage.id]));

    for (const st of [newStage, convStage]) {
      const dis = await api("PUT", `/api/crm/lead-stages/${st.id}`, {
        token: tokens.admin,
        body: { isActive: false },
      });
      assert.equal(dis.status, 400);
      assert.equal(dis.body.error?.code || dis.body.code, "STAGE_PROTECTED");

      const del = await api("DELETE", `/api/crm/lead-stages/${st.id}`, {
        token: tokens.admin,
      });
      assert.equal(del.status, 400);
      assert.equal(del.body.error?.code || del.body.code, "STAGE_PROTECTED");
    }

    // Restore flags cleanly
    await db.update(crmLeadStages).set({ isDefault: true }).where(eq(crmLeadStages.id, newStage.id));
    await db.update(crmLeadStages).set({ isConverted: true }).where(eq(crmLeadStages.id, convStage.id));
  });

  test("Erase/anonymize scrubs ALL new fields (guardian, DOB, academics, alt phone, Sales/BPO) and logs PII-free", async () => {
    const createRes = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Erase Target Student",
        phone: "+91 9866600011",
        altPhone: "+91 9866600022",
        email: `erase-${tag}@example.test`,
        city: "Indore",
        state: "MP",
        dob: "2003-08-20",
        guardianName: "Secret Guardian Name",
        guardianRelation: "Father",
        guardianPhone: "+91 9866600099",
        guardianEmail: `secret-guardian-${tag}@example.test`,
        guardianConsentStatus: "GRANTED",
        lastQualification: "12th Commerce",
        boardUniversity: "MP Board",
        passingYear: 2021,
        marksPercent: "91%",
        service: "B.Com",
        courseLevel: "UG",
        intakeYear: 2026,
        preferredCollege: "Secret College",
        preferredCity: "Mumbai",
        designation: "Temp",
        industry: "Temp Ind",
        companySize: "10",
        requirement: "Private requirement",
        expectedValue: 50000,
        expectedCloseDate: "2027-01-01",
        clientAccount: "Private Account",
        preferredLanguage: "English",
        callOutcome: "CONNECTED",
        callbackAt: "2026-12-30T12:00:00.000Z",
        callAttempts: 3,
        nextFollowUpAt: "2026-12-31T12:00:00.000Z",
        notes: "Parent Secret Guardian Name called from +91 9866600099",
      },
    });
    assert.equal(createRes.status, 201);
    const leadId = createRes.body.data.id;

    // Add a note containing guardian PII and an import error report containing guardian phone
    await api("POST", "/api/crm/activities", {
      token: tokens.admin,
      body: {
        entityType: "LEAD",
        entityId: leadId,
        type: "NOTE",
        body: "Spoke to Secret Guardian Name on +91 9866600099",
      },
    });
    await db.insert(crmImportLogs).values({
      id: uuidv4(),
      workspaceId: ids.ws,
      userId: ids.admin,
      fileName: "err.csv",
      fileType: "CSV",
      duplicateMode: "SKIP",
      totalRows: 1,
      importedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      errorCount: 1,
      status: "COMPLETED",
      errorReportCsv: "Row,Full Name,Email,Phone,Error\r\n2,Erase Target Student,erase@x,+91 9866600099,bad row\r\n",
      errorReportExpiresAt: new Date(Date.now() + 600_000),
    });

    const erased = await api("POST", "/api/crm/privacy/erase", {
      token: tokens.admin,
      body: {
        entityType: "LEAD",
        entityId: leadId,
        confirm: true,
        reason: "Phase 1C full erasure test",
      },
    });
    assert.equal(erased.status, 200);

    const [afterRow] = await db
      .select()
      .from(leads)
      .where(eq(leads.id, leadId))
      .limit(1);
    assert.equal(afterRow.fullName, "Erased Person");
    assert.equal(afterRow.phone, null);
    assert.equal(afterRow.altPhone, null);
    assert.equal(afterRow.altPhoneDigits, null);
    assert.equal(afterRow.state, null);
    assert.equal(afterRow.dob, null);
    assert.equal(afterRow.guardianName, null);
    assert.equal(afterRow.guardianRelation, null);
    assert.equal(afterRow.guardianPhone, null);
    assert.equal(afterRow.guardianPhoneDigits, null);
    assert.equal(afterRow.guardianEmail, null);
    assert.equal(afterRow.guardianEmailNorm, null);
    assert.equal(afterRow.guardianConsentStatus, "WITHDRAWN");
    assert.equal(afterRow.lastQualification, null);
    assert.equal(afterRow.boardUniversity, null);
    assert.equal(afterRow.passingYear, null);
    assert.equal(afterRow.marksPercent, null);
    assert.equal(afterRow.courseLevel, null);
    assert.equal(afterRow.intakeYear, null);
    assert.equal(afterRow.preferredCollege, null);
    assert.equal(afterRow.preferredCity, null);
    assert.equal(afterRow.designation, null);
    assert.equal(afterRow.industry, null);
    assert.equal(afterRow.companySize, null);
    assert.equal(afterRow.requirement, null);
    assert.equal(afterRow.expectedValue, null);
    assert.equal(afterRow.expectedCloseDate, null);
    assert.equal(afterRow.clientAccount, null);
    assert.equal(afterRow.preferredLanguage, null);
    assert.equal(afterRow.callOutcome, null);
    assert.equal(afterRow.callbackAt, null);
    assert.equal(afterRow.callAttempts, 0);
    assert.equal(afterRow.nextFollowUpAt, null);
    assert.equal(afterRow.notes, null);

    // Check guardian PII scrubbed from activities and import error report
    const acts = await db
      .select()
      .from(crmActivities)
      .where(eq(crmActivities.entityId, leadId));
    assert.ok(acts.every((a) => !(a.body || "").includes("Secret Guardian Name")));
    assert.ok(acts.every((a) => !(a.body || "").includes("9866600099")));

    const impLogs = await db
      .select()
      .from(crmImportLogs)
      .where(eq(crmImportLogs.workspaceId, ids.ws));
    assert.ok(impLogs.every((l) => !(l.errorReportCsv || "").includes("9866600099")));

    // Check PII-free erasure log
    const [eLog] = await db
      .select()
      .from(crmErasureLogs)
      .where(eq(crmErasureLogs.id, erased.body.data.erasureLogId))
      .limit(1);
    assert.ok(eLog);
    const eJson = JSON.stringify(eLog);
    assert.ok(!eJson.includes("Secret Guardian Name"));
    assert.ok(!eJson.includes("9866600099"));
    assert.ok(!eJson.includes("Erase Target Student"));
  });

  test("Assignment rules and custom fields still work in EDUCATION mode", async () => {
    const cf = await api("POST", "/api/crm/custom-fields", {
      token: tokens.admin,
      body: {
        label: "Entrance Exam",
        fieldType: "DROPDOWN",
        options: ["JEE", "NEET", "CAT"],
      },
    });
    assert.equal(cf.status, 201);

    const rule = await api("POST", "/api/crm/assignment-rules", {
      token: tokens.admin,
      body: {
        name: "Edu City Rule",
        matchCity: "Lucknow",
        assigneeIds: [ids.agentA, ids.agentB],
        priority: 10,
      },
    });
    assert.equal(rule.status, 201);

    const l1 = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "RR One",
        phone: "+91 9877700011",
        city: "Lucknow",
        customFields: { [cf.body.data.fieldKey]: "JEE" },
      },
    });
    const l2 = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "RR Two",
        phone: "+91 9877700022",
        city: "Lucknow",
        customFields: { [cf.body.data.fieldKey]: "CAT" },
      },
    });
    assert.equal(l1.status, 201);
    assert.equal(l2.status, 201);
    assert.notEqual(l1.body.data.ownerId, l2.body.data.ownerId);
  });
});
