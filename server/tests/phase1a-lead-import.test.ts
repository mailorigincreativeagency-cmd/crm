import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { v4 as uuidv4 } from "uuid";
import { eq, inArray } from "drizzle-orm";
import writeXlsxFile from "write-excel-file/node";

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
  crmImportLogs,
  leads,
  permissions,
  rolePermissions,
  roles,
  users,
  workspaceMembers,
  workspaces,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";
import { sanitizeSpreadsheetCell } from "../src/modules/crm/crm-import.service";

let server: http.Server;
let baseUrl = "";

const tag = uuidv4().slice(0, 8);
const ids = {
  ws: uuidv4(),
  roleAdmin: "",
  roleManager: "",
  roleTeamLead: "",
  roleAgent: "",
  roleEmployee: "",
  admin: uuidv4(),
  manager: uuidv4(),
  teamLead: uuidv4(),
  agentA: uuidv4(),
  agentB: uuidv4(),
  employee: uuidv4(),
  client: uuidv4(),
};
const tokens = {
  admin: "",
  manager: "",
  teamLead: "",
  agentA: "",
  agentB: "",
  employee: "",
  client: "",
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
  const ct = res.headers.get("content-type") || "";
  let body: any = null;
  if (ct.includes("application/json")) {
    body = await res.json();
  } else {
    body = Buffer.from(await res.arrayBuffer());
  }
  return { status: res.status, body, headers: res.headers };
}

async function uploadFile(
  token: string,
  fileName: string,
  content: Buffer | string,
  contentType = "text/csv",
) {
  const fd = new FormData();
  const bytes =
    typeof content === "string" ? Buffer.from(content, "utf8") : content;
  fd.append(
    "file",
    new Blob([new Uint8Array(bytes)], { type: contentType }),
    fileName,
  );
  const res = await fetch(`${baseUrl}/api/crm/leads/import/parse`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const body = await res.json();
  return { status: res.status, body };
}

describe("Phase 1A — Lead CSV/Excel Import, Duplicates, Privacy, Security & 10k Benchmark", () => {
  before(async () => {
    await db.insert(workspaces).values({
      id: ids.ws,
      name: `Import WS ${tag}`,
      timezone: "Asia/Kolkata",
    });

    const roleRows = await db.select().from(roles);
    const rMap = new Map(roleRows.map((r) => [r.name, r.id]));
    for (const [k, name] of [
      ["roleAdmin", "Admin"],
      ["roleManager", "Manager"],
      ["roleTeamLead", "Team Lead"],
      ["roleAgent", "Counsellor/Agent"],
      ["roleEmployee", "Employee"],
    ] as const) {
      const id = rMap.get(name);
      assert.ok(id, `Seeded role ${name} missing`);
      (ids as any)[k] = id;
    }

    const userSpecs = [
      { id: ids.admin, name: "Imp Admin", email: `impadm-${tag}@example.test`, userType: "INTERNAL" as const, roleId: ids.roleAdmin },
      { id: ids.manager, name: "Imp Manager", email: `impmgr-${tag}@example.test`, userType: "INTERNAL" as const, roleId: ids.roleManager },
      { id: ids.teamLead, name: "Imp TL", email: `imptl-${tag}@example.test`, userType: "INTERNAL" as const, roleId: ids.roleTeamLead },
      { id: ids.agentA, name: "Imp Agent A", email: `impaga-${tag}@example.test`, userType: "INTERNAL" as const, roleId: ids.roleAgent },
      { id: ids.agentB, name: "Imp Agent B", email: `impagb-${tag}@example.test`, userType: "INTERNAL" as const, roleId: ids.roleAgent },
      { id: ids.employee, name: "Imp Emp", email: `impemp-${tag}@example.test`, userType: "INTERNAL" as const, roleId: ids.roleEmployee },
      { id: ids.client, name: "Imp Client", email: `impcli-${tag}@example.test`, userType: "CLIENT" as const, roleId: ids.roleAdmin },
    ];
    await db.insert(users).values(
      userSpecs.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        password: "",
        userType: u.userType,
        isActive: "Active" as const,
        emailVerified: true,
      })),
    );
    await db.insert(workspaceMembers).values(
      userSpecs.map((u) => ({
        id: uuidv4(),
        userId: u.id,
        workspaceId: ids.ws,
        roleId: u.roleId,
        teamId: null,
      })),
    );

    const tok = (userId: string, roleId: string) =>
      generateTokens({ userId, email: "", workspaceId: ids.ws, roleId }).accessToken;
    tokens.admin = tok(ids.admin, ids.roleAdmin);
    tokens.manager = tok(ids.manager, ids.roleManager);
    tokens.teamLead = tok(ids.teamLead, ids.roleTeamLead);
    tokens.agentA = tok(ids.agentA, ids.roleAgent);
    tokens.agentB = tok(ids.agentB, ids.roleAgent);
    tokens.employee = tok(ids.employee, ids.roleEmployee);
    tokens.client = tok(ids.client, ids.roleAdmin);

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
    await db.delete(crmImportLogs).where(eq(crmImportLogs.workspaceId, ids.ws));
    await db.delete(leads).where(eq(leads.workspaceId, ids.ws));
    await db.delete(activityLogs).where(eq(activityLogs.workspaceId, ids.ws));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ids.ws));
    await db.delete(users).where(
      inArray(users.id, [ids.admin, ids.manager, ids.teamLead, ids.agentA, ids.agentB, ids.employee, ids.client]),
    );
    await db.delete(workspaces).where(eq(workspaces.id, ids.ws));
  });

  test("formula injection sanitizer prefixes dangerous cells", () => {
    assert.equal(sanitizeSpreadsheetCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
    assert.equal(sanitizeSpreadsheetCell("+1+1"), "'+1+1");
    assert.equal(sanitizeSpreadsheetCell("-cmd"), "'-cmd");
    assert.equal(sanitizeSpreadsheetCell("@foo"), "'@foo");
    assert.equal(sanitizeSpreadsheetCell("Safe Text"), "Safe Text");
  });

  test("permissions: only Admin and Manager can access import endpoints", async () => {
    for (const denied of [tokens.teamLead, tokens.agentA, tokens.employee, tokens.client]) {
      const r = await api("GET", "/api/crm/leads/import/template?format=csv", {
        token: denied,
      });
      assert.equal(r.status, 403);
      const u = await uploadFile(denied, "test.csv", "Full Name\nFoo\n");
      assert.equal(u.status, 403);
    }

    const csvTpl = await api("GET", "/api/crm/leads/import/template?format=csv", {
      token: tokens.manager,
    });
    assert.equal(csvTpl.status, 200);
    assert.match(csvTpl.body.toString("utf8"), /Full Name/);

    const xlsxTpl = await api("GET", "/api/crm/leads/import/template?format=xlsx", {
      token: tokens.admin,
    });
    assert.equal(xlsxTpl.status, 200);
    assert.ok(xlsxTpl.body.length > 500);
  });

  test("rejects unsupported file type and >10,000 rows", async () => {
    const badExt = await uploadFile(tokens.admin, "bad.txt", "hello");
    assert.equal(badExt.status, 400);

    const lines = ["Full Name"];
    for (let i = 0; i < 10001; i++) lines.push(`Lead ${i}`);
    const tooMany = await uploadFile(tokens.admin, "too-big.csv", lines.join("\n"));
    assert.equal(tooMany.status, 400);
  });

  test("single lead add/edit duplicate check is privacy-safe", async () => {
    const bLead = await api("POST", "/api/crm/leads", {
      token: tokens.agentB,
      body: {
        fullName: "Secret Bravo Lead",
        email: `secret-${tag}@example.test`,
        phone: "+91 98222-33344",
      },
    });
    assert.equal(bLead.status, 201);

    // Agent A tries to add lead with same phone digits (different formatting) -> 409, NO reveal!
    const dupA = await api("POST", "/api/crm/leads", {
      token: tokens.agentA,
      body: {
        fullName: "Attempt A",
        phone: "919822233344",
      },
    });
    assert.equal(dupA.status, 409);
    assert.equal(dupA.body?.error?.code, "DUPLICATE_LEAD");
    assert.equal(dupA.body?.error?.details?.match, null);
    assert.ok(!JSON.stringify(dupA.body).includes("Secret Bravo Lead"));
    assert.ok(!JSON.stringify(dupA.body).includes(bLead.body.data.id));

    // Admin tries same normalized email -> 409 WITH visible match details
    const dupAdm = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Attempt Admin",
        email: `SECRET-${tag}@EXAMPLE.TEST`,
      },
    });
    assert.equal(dupAdm.status, 409);
    assert.equal(dupAdm.body?.error?.details?.match?.id, bLead.body.data.id);
    assert.equal(dupAdm.body?.error?.details?.match?.fullName, "Secret Bravo Lead");
  });

  test("CSV import: skip vs update (no blank overwrite), never sets consent, formula-safe error report, logs", async () => {
    // Seed existing lead with city & notes
    const existing = await api("POST", "/api/crm/leads", {
      token: tokens.admin,
      body: {
        fullName: "Original Name",
        email: `dup-${tag}@example.test`,
        phone: "+91 90000-11111",
        city: "Jaipur",
        notes: "Keep this note",
      },
    });
    assert.equal(existing.status, 201);

    const csv = [
      "Full Name,Email,Phone,City,Service,Budget,Consent Status,Notes",
      `New Lead 1,new1-${tag}@example.test,+91 91111-22222,Mumbai,SEO,45000,GRANTED,Hello`,
      `Duplicate Row,DUP-${tag}@EXAMPLE.TEST,, ,MBA,60000,GRANTED,`, // blank city/notes must NOT overwrite!
      `=CMD|' /C calc'!A0,not-an-email,123,Delhi,SEO,abc,GRANTED,Bad row`,
      `Intra Dup,new1-${tag}@example.test,,Pune,PPC,10000,GRANTED,`,
    ].join("\n");

    const parsed = await uploadFile(tokens.manager, "leads-sample.csv", csv);
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.data.totalRows, 4);

    // 1) Preview in default SKIP mode
    const prevSkip = await api("POST", "/api/crm/leads/import/preview", {
      token: tokens.manager,
      body: {
        uploadId: parsed.body.data.uploadId,
        mapping: parsed.body.data.suggestedMapping,
        duplicateMode: "SKIP",
      },
    });
    assert.equal(prevSkip.status, 200);
    assert.equal(prevSkip.body.data.validNewCount, 1);
    assert.equal(prevSkip.body.data.duplicateCount, 2);
    assert.equal(prevSkip.body.data.errorCount, 1);

    // 2) Confirm in UPDATE mode
    const conf = await api("POST", "/api/crm/leads/import/confirm", {
      token: tokens.manager,
      body: {
        uploadId: parsed.body.data.uploadId,
        mapping: parsed.body.data.suggestedMapping,
        duplicateMode: "UPDATE",
      },
    });
    assert.equal(conf.status, 201);
    assert.equal(conf.body.data.importedCount, 1);
    assert.equal(conf.body.data.updatedCount, 2);
    assert.equal(conf.body.data.errorCount, 1);
    assert.equal(conf.body.data.hasErrorReport, true);

    // Verify new lead NEVER got consent automatically
    const [newRow] = await db
      .select()
      .from(leads)
      .where(eq(leads.emailNorm, `new1-${tag}@example.test`));
    assert.equal(newRow.consentStatus, "UNKNOWN");
    assert.equal(newRow.dndCall, false);
    assert.equal(newRow.consentSource, null);

    // Verify UPDATE never overwrote non-empty city/notes with blank
    const [updRow] = await db
      .select()
      .from(leads)
      .where(eq(leads.id, existing.body.data.id));
    assert.equal(updRow.city, "Jaipur");
    assert.equal(updRow.notes, "Keep this note");
    assert.equal(updRow.service, "MBA"); // updated non-empty field

    // Verify formula injection neutralized in error report CSV
    const errReport = await api(
      "GET",
      `/api/crm/leads/import/error-report/${conf.body.data.logId}`,
      { token: tokens.manager },
    );
    assert.equal(errReport.status, 200);
    assert.match(errReport.body.toString("utf8"), /'=CMD/);

    // Verify import log persisted
    const logs = await api("GET", "/api/crm/leads/import/logs", {
      token: tokens.admin,
    });
    assert.equal(logs.status, 200);
    assert.ok(logs.body.data.some((l: any) => l.id === conf.body.data.logId));
  });

  test("XLSX import end-to-end with write-excel-file / read-excel-file", async () => {
    const out = await writeXlsxFile(
      [
        [{ value: "Full Name" }, { value: "Email" }, { value: "Phone" }, { value: "City" }],
        [{ value: "Excel Fake 1" }, { value: `xls1-${tag}@example.test` }, { value: "9833344455" }, { value: "Kolkata" }],
      ] as any,
      { buffer: true } as any,
    );
    const buf: Buffer = await (out as any).toBuffer();
    const parsed = await uploadFile(
      tokens.admin,
      "leads.xlsx",
      buf,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.data.fileType, "XLSX");
    assert.equal(parsed.body.data.totalRows, 1);

    const conf = await api("POST", "/api/crm/leads/import/confirm", {
      token: tokens.admin,
      body: {
        uploadId: parsed.body.data.uploadId,
        mapping: parsed.body.data.suggestedMapping,
        duplicateMode: "SKIP",
      },
    });
    assert.equal(conf.status, 201);
    assert.equal(conf.body.data.importedCount, 1);
  });

  test("10,000-row fake CSV import benchmark", async () => {
    const lines = ["Full Name,Company Name,Email,Phone,City,Service,Budget"];
    for (let i = 1; i <= 10000; i++) {
      lines.push(
        `Fake Lead ${i},Demo Co ${i % 50},bulk${i}-${tag}@example.test,97${String(i).padStart(8, "0")},Mumbai,SEO,${10000 + (i % 9) * 5000}`,
      );
    }
    const csvBuf = Buffer.from(lines.join("\n"), "utf8");
    const t0 = Date.now();
    const parsed = await uploadFile(tokens.admin, "bulk-10000.csv", csvBuf);
    const tParse = Date.now() - t0;
    assert.equal(parsed.status, 200);
    assert.equal(parsed.body.data.totalRows, 10000);

    const t1 = Date.now();
    const conf = await api("POST", "/api/crm/leads/import/confirm", {
      token: tokens.admin,
      body: {
        uploadId: parsed.body.data.uploadId,
        mapping: parsed.body.data.suggestedMapping,
        duplicateMode: "SKIP",
      },
    });
    const tConfirm = Date.now() - t1;
    assert.equal(conf.status, 201);
    assert.equal(conf.body.data.importedCount, 10000);
    assert.equal(conf.body.data.errorCount, 0);
    console.log(
      `[BENCHMARK 10,000 rows] parse=${tParse}ms confirm=${tConfirm}ms total=${tParse + tConfirm}ms size=${(csvBuf.length / 1024).toFixed(1)}KB`,
    );
  });
});
