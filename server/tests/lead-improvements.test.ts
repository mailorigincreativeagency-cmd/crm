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
  crmErasureLogs,
  crmLeadStages,
  leads,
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
  const body: any = ct.includes("application/json") ? await res.json() : await res.text();
  return { status: res.status, body };
}

describe("Lead improvements — Quick Add, mobile-or-email, sources, Untouched, filters/sort, tabs", () => {
  before(async () => {
    await db.insert(workspaces).values({
      id: ids.ws,
      name: `LI WS ${tag}`,
      timezone: "Asia/Kolkata",
      verticalType: "EDUCATION",
    });

    const roleRows = await db.select().from(roles);
    const rMap = new Map(roleRows.map((r) => [r.name, r.id]));
    ids.roleAdmin = rMap.get("Admin")!;
    ids.roleAgent = rMap.get("Counsellor/Agent")!;

    await db.insert(users).values([
      { id: ids.admin, name: "LI Admin", email: `liadm-${tag}@example.test`, password: "", userType: "INTERNAL", isActive: "Active", emailVerified: true },
      { id: ids.agentA, name: "LI Agent A", email: `liaga-${tag}@example.test`, password: "", userType: "INTERNAL", isActive: "Active", emailVerified: true },
      { id: ids.agentB, name: "LI Agent B", email: `liagb-${tag}@example.test`, password: "", userType: "INTERNAL", isActive: "Active", emailVerified: true },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: ids.ws, userId: ids.admin, roleId: ids.roleAdmin },
      { id: uuidv4(), workspaceId: ids.ws, userId: ids.agentA, roleId: ids.roleAgent },
      { id: uuidv4(), workspaceId: ids.ws, userId: ids.agentB, roleId: ids.roleAgent },
    ]);

    tokens.admin = generateTokens({ userId: ids.admin, email: `liadm-${tag}@example.test`, workspaceId: ids.ws, roleId: ids.roleAdmin }).accessToken;
    tokens.agentA = generateTokens({ userId: ids.agentA, email: `liaga-${tag}@example.test`, workspaceId: ids.ws, roleId: ids.roleAgent }).accessToken;
    tokens.agentB = generateTokens({ userId: ids.agentB, email: `liagb-${tag}@example.test`, workspaceId: ids.ws, roleId: ids.roleAgent }).accessToken;

    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.delete(crmErasureLogs).where(eq(crmErasureLogs.workspaceId, ids.ws));
    await db.delete(crmActivities).where(eq(crmActivities.workspaceId, ids.ws));
    await db.delete(crmLeadStages).where(eq(crmLeadStages.workspaceId, ids.ws));
    await db.delete(leads).where(eq(leads.workspaceId, ids.ws));
    await db.delete(activityLogs).where(eq(activityLogs.workspaceId, ids.ws));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ids.ws));
    await db.delete(users).where(inArray(users.id, [ids.admin, ids.agentA, ids.agentB]));
    await db.delete(workspaces).where(eq(workspaces.id, ids.ws));
  });

  test("Default initial stage label is 'Untouched' (slug remains protected 'NEW')", async () => {
    const res = await api("GET", "/api/crm/lead-stages", { token: tokens.admin });
    assert.equal(res.status, 200);
    const first = res.body.data.find((s: any) => s.slug === "NEW");
    assert.ok(first);
    assert.equal(first.label, "Untouched");
    assert.equal(first.isDefault, true);
  });

  test("Mobile OR email required (not both); neither returns 400; clearing last contact returns 400", async () => {
    const neither = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: { fullName: "No Contact" },
    });
    assert.equal(neither.status, 400);

    // Email-only succeeds (even in EDUCATION mode!)
    const emailOnly = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: { fullName: "Email Only Student", email: `emailonly-${tag}@example.test` },
    });
    assert.equal(emailOnly.status, 201);
    assert.equal(emailOnly.body.data.status, "NEW");

    // Mobile-only succeeds
    const phoneOnly = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: { fullName: "Phone Only Student", phone: "+91 9810000011" },
    });
    assert.equal(phoneOnly.status, 201);

    // Clearing the only contact fails
    const cleared = await api("PUT", `/api/crm/leads/${phoneOnly.body.data.id}`, {
      token: tokens.agentA,
      body: { phone: null },
    });
    assert.equal(cleared.status, 400);
  });

  test("New sources, medium, campaign, and Education-only fields persist and are hidden/cleared outside Education", async () => {
    for (const src of ["WEBSITE", "FACEBOOK", "GOOGLE", "WALK_IN", "SOCIAL", "OFFLINE", "EVENT", "REFERRAL"]) {
      const r = await api("POST", "/api/crm/leads", {
        token: tokens.admin,
        body: {
          fullName: `Src ${src}`,
          phone: `+91 982000${String(src.length).padStart(2, "0")}${Math.floor(10 + Math.random() * 89)}`,
          source: src,
          medium: "Paid",
          campaign: "Admissions 2026",
          state: "Maharashtra",
          city: "Pune",
          currentStatus: "Studying in 12th",
          schoolCollege: "Demo Junior College",
          age: 18,
        },
      });
      assert.equal(r.status, 201, `Failed for source ${src}`);
      assert.equal(r.body.data.source, src);
      assert.equal(r.body.data.medium, "Paid");
      assert.equal(r.body.data.campaign, "Admissions 2026");
      assert.equal(r.body.data.currentStatus, "Studying in 12th");
      assert.equal(r.body.data.schoolCollege, "Demo Junior College");
      assert.equal(r.body.data.age, 18);
    }

    // Switch to SALES mode: Education-only fields are NOT stored on new leads
    await api("PUT", "/api/crm/setup", { token: tokens.admin, body: { verticalType: "SALES" } });
    const salesLead = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Sales Clean",
        phone: "+91 9830000099",
        source: "GOOGLE",
        medium: "CPC",
        campaign: "B2B Q1",
        currentStatus: "Should Be Null",
        schoolCollege: "Should Be Null",
        age: 22,
      },
    });
    assert.equal(salesLead.status, 201);
    assert.equal(salesLead.body.data.currentStatus, null);
    assert.equal(salesLead.body.data.schoolCollege, null);
    assert.equal(salesLead.body.data.age, null);
    assert.equal(salesLead.body.data.medium, "CPC");
    assert.equal(salesLead.body.data.campaign, "B2B Q1");

    await api("PUT", "/api/crm/setup", { token: tokens.admin, body: { verticalType: "EDUCATION" } });
  });

  test("Privacy-safe check-duplicate endpoint respects OWN/TEAM/ALL visibility", async () => {
    const ownerLead = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: { fullName: "Private A Lead", phone: "+91 9840000055" },
    });
    assert.equal(ownerLead.status, 201);

    // Agent B gets duplicate: true BUT match: null (zero leak!)
    const checkB = await api("GET", "/api/crm/leads/check-duplicate?phone=919840000055", { token: tokens.agentB });
    assert.equal(checkB.status, 200);
    assert.equal(checkB.body.data.duplicate, true);
    assert.equal(checkB.body.data.match, null);

    // Admin sees full match details
    const checkAdmin = await api("GET", "/api/crm/leads/check-duplicate?phone=919840000055", { token: tokens.admin });
    assert.equal(checkAdmin.status, 200);
    assert.equal(checkAdmin.body.data.duplicate, true);
    assert.equal(checkAdmin.body.data.match.fullName, "Private A Lead");
  });

  test("Filters (dateFrom/dateTo/source/state), sorting, stage change timeline log, and activity type filter", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const l1 = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "Alpha Lead", phone: "+91 9850000001", source: "WALK_IN", state: "Gujarat", city: "Surat" },
    });
    const l2 = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: { fullName: "Zeta Lead", phone: "+91 9850000002", source: "EVENT", state: "Gujarat", city: "Ahmedabad" },
    });
    assert.equal(l1.status, 201);
    assert.equal(l2.status, 201);

    const sortedAsc = await api(
      "GET",
      `/api/crm/leads?state=Gujarat&dateFrom=${today}&dateTo=${today}&sortBy=fullName&sortDir=asc`,
      { token: tokens.admin },
    );
    assert.equal(sortedAsc.status, 200);
    assert.equal(sortedAsc.body.items[0].fullName, "Alpha Lead");
    assert.equal(sortedAsc.body.items[sortedAsc.body.items.length - 1].fullName, "Zeta Lead");

    // Stage change creates STATUS_CHANGE timeline entry automatically
    await api("PUT", `/api/crm/leads/${l1.body.data.id}`, { token: tokens.admin, body: { status: "CONTACTED" } });
    await api("POST", "/api/crm/activities", {
      token: tokens.admin,
      body: { entityType: "LEAD", entityId: l1.body.data.id, type: "CALL", body: "Spoke briefly, callback tomorrow" },
    });
    await api("POST", "/api/crm/activities", {
      token: tokens.admin,
      body: { entityType: "LEAD", entityId: l1.body.data.id, type: "NOTE", body: "Interested in MBA" },
    });

    const allActs = await api("GET", `/api/crm/activities?entityType=LEAD&entityId=${l1.body.data.id}`, { token: tokens.admin });
    assert.ok(allActs.body.data.some((a: any) => a.type === "STATUS_CHANGE"));

    const callsOnly = await api("GET", `/api/crm/activities?entityType=LEAD&entityId=${l1.body.data.id}&type=CALL`, { token: tokens.admin });
    assert.equal(callsOnly.status, 200);
    assert.ok(callsOnly.body.data.length >= 1);
    assert.ok(callsOnly.body.data.every((a: any) => a.type === "CALL"));

    const notesOnly = await api("GET", `/api/crm/activities?entityType=LEAD&entityId=${l1.body.data.id}&type=NOTE`, { token: tokens.admin });
    assert.equal(notesOnly.status, 200);
    assert.ok(notesOnly.body.data.every((a: any) => a.type === "NOTE"));
  });

  test("Erase scrubs currentStatus, schoolCollege, age, medium, campaign", async () => {
    const r = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Erase Edu Target",
        phone: "+91 9860000099",
        currentStatus: "Studying in 12th",
        schoolCollege: "Secret School",
        age: 17,
        medium: "Instagram",
        campaign: "Secret Campaign",
      },
    });
    assert.equal(r.status, 201);
    const id = r.body.data.id;

    const e = await api("POST", "/api/crm/privacy/erase", {
      token: tokens.admin,
      body: { entityType: "LEAD", entityId: id, confirm: true },
    });
    assert.equal(e.status, 200);
    const [row] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
    assert.equal(row.currentStatus, null);
    assert.equal(row.schoolCollege, null);
    assert.equal(row.age, null);
    assert.equal(row.medium, null);
    assert.equal(row.campaign, null);
  });
});
