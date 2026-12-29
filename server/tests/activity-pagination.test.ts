import test, { describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import { app } from "../src/server";
import { db } from "../src/db/drizzle";
import {
  workspaces,
  roles,
  permissions,
  rolePermissions,
  users,
  workspaceMembers,
  tasks,
  taskAssignees,
  activityLogs,
} from "../src/db/schema";
import { generateTokens } from "../src/utils/jwt";

function startServer(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function apiGet(baseUrl: string, path: string, token: string, workspaceId?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (workspaceId) headers["x-workspace-id"] = workspaceId;
  const res = await fetch(`${baseUrl}${path}`, { headers });
  const body: any = await res.json();
  return { status: res.status, body };
}

describe("Activity Logs & Task Activity pagination, full-history filters, IST timezone & privacy (520+ rows)", () => {
  const tag = crypto.randomBytes(4).toString("hex");
  const wsId = `actp-ws-${tag}`;
  const adminRoleId = `actp-r-adm-${tag}`;
  const audRoleId = `actp-r-aud-${tag}`;
  const empRoleId = `actp-r-emp-${tag}`;
  const adminId = `actp-u-adm-${tag}`;
  const auditorId = `actp-u-aud-${tag}`;
  const empId = `actp-u-emp-${tag}`;
  const visibleTaskId = `actp-t-vis-${tag}`;
  const hiddenTaskId = `actp-t-hid-${tag}`;
  const hiddenNeedle = `TopSecretHiddenNeedle-${tag}`;
  const oldNeedle = `AncientRow520Needle-${tag}`;
  const oldAction = `archive_old_${tag}`;
  const hiddenOnlyAction = `hidden_only_${tag}`;

  let server: http.Server;
  let baseUrl = "";
  let adminToken = "";
  let auditorToken = "";
  let empToken = "";

  const createdIds = {
    ws: [wsId],
    roles: [adminRoleId, audRoleId, empRoleId],
    users: [adminId, auditorId, empId],
    tasks: [visibleTaskId, hiddenTaskId],
  };

  before(async () => {
    const started = await startServer();
    server = started.server;
    baseUrl = started.baseUrl;

    await db.insert(workspaces).values({
      id: wsId,
      name: `ActPag-${tag}`,
      timezone: "Asia/Kolkata",
      ownerId: adminId,
    } as any);

    await db.insert(roles).values([
      { id: adminRoleId, name: `ActPAdm-${tag}`, description: "Admin" },
      { id: audRoleId, name: `ActPAud-${tag}`, description: "Auditor" },
      { id: empRoleId, name: `ActPEmp-${tag}`, description: "Employee" },
    ] as any);

    const permRows = await db
      .select({ id: permissions.id, name: permissions.name })
      .from(permissions);
    const permId = (name: string) => permRows.find((p) => p.name === name)?.id;

    const actPermId = permId("activity_logs");
    const umPermId = permId("user_management");
    assert.ok(actPermId && umPermId, "Required permissions must exist");

    await db.insert(rolePermissions).values([
      { id: crypto.randomUUID(), roleId: adminRoleId, permissionId: actPermId },
      { id: crypto.randomUUID(), roleId: adminRoleId, permissionId: umPermId },
      { id: crypto.randomUUID(), roleId: audRoleId, permissionId: actPermId },
    ] as any);

    await db.insert(users).values([
      {
        id: adminId,
        name: `Admin ${tag}`,
        email: `actp-adm-${tag}@test.local`,
        password: "test-password-hash",
        isActive: "Active",
        emailVerified: true,
      },
      {
        id: auditorId,
        name: `Auditor ${tag}`,
        email: `actp-aud-${tag}@test.local`,
        password: "test-password-hash",
        isActive: "Active",
        emailVerified: true,
      },
      {
        id: empId,
        name: `Employee ${tag}`,
        email: `actp-emp-${tag}@test.local`,
        password: "test-password-hash",
        isActive: "Active",
        emailVerified: true,
      },
    ]);

    await db.insert(workspaceMembers).values([
      { id: crypto.randomUUID(), workspaceId: wsId, userId: adminId, roleId: adminRoleId },
      { id: crypto.randomUUID(), workspaceId: wsId, userId: auditorId, roleId: audRoleId },
      { id: crypto.randomUUID(), workspaceId: wsId, userId: empId, roleId: empRoleId },
    ]);

    await db.insert(tasks).values([
      {
        id: visibleTaskId,
        workspaceId: wsId,
        title: `Visible Task ${tag}`,
        status: "IN_PROGRESS",
        priority: "MEDIUM",
        createdById: auditorId,
      },
      {
        id: hiddenTaskId,
        workspaceId: wsId,
        title: hiddenNeedle,
        status: "TODO",
        priority: "HIGH",
        createdById: adminId,
      },
    ] as any);

    await db.insert(taskAssignees).values([
      { id: crypto.randomUUID(), taskId: visibleTaskId, userId: auditorId },
      { id: crypto.randomUUID(), taskId: hiddenTaskId, userId: adminId },
    ] as any);

    // Seed 520 activity logs:
    // - 60 rows on visibleTaskId sharing the EXACT same timestamp (tie-breaker test)
    // - 455 general system/task rows spread across timestamps
    // - 3 hidden task rows (with hiddenOnlyAction + hiddenNeedle)
    // - 1 IST boundary row at 2026-11-14T20:30:00Z (= 2026-11-15 02:00 IST)
    // - 1 oldest row #520 with oldAction + oldNeedle
    const sameTs = new Date("2026-12-10T10:00:00.000Z");
    const bulkRows: any[] = [];

    for (let i = 0; i < 60; i++) {
      bulkRows.push({
        userId: i % 2 === 0 ? adminId : auditorId,
        workspaceId: wsId,
        action: i === 59 ? "Status" : "Update",
        actionTitle: `Visible task update #${String(i + 1).padStart(2, "0")}`,
        entityType: "task",
        entityId: visibleTaskId,
        details: { seq: i + 1 },
        createdAt: sameTs,
      });
    }

    const baseMs = new Date("2026-12-09T12:00:00.000Z").getTime();
    for (let i = 0; i < 455; i++) {
      bulkRows.push({
        userId: i % 3 === 0 ? adminId : i % 3 === 1 ? auditorId : empId,
        workspaceId: wsId,
        action: i % 5 === 0 ? "Login" : "Update",
        actionTitle: `General activity entry #${i + 1}`,
        entityType: "system",
        entityId: null,
        details: { idx: i + 1 },
        createdAt: new Date(baseMs - i * 60_000),
      });
    }

    for (let i = 0; i < 3; i++) {
      bulkRows.push({
        userId: adminId,
        workspaceId: wsId,
        action: hiddenOnlyAction,
        actionTitle: `Secret ${hiddenNeedle} #${i + 1}`,
        entityType: "task",
        entityId: hiddenTaskId,
        details: { secret: hiddenNeedle },
        createdAt: new Date("2026-12-11T08:00:00.000Z"),
      });
    }

    // IST midnight boundary: 2026-11-14T20:30:00Z == 2026-11-15 02:00:00 IST
    bulkRows.push({
      userId: empId,
      workspaceId: wsId,
      action: "Status",
      actionTitle: `IST Boundary Check ${tag}`,
      entityType: "system",
      entityId: null,
      details: { tz: "IST" },
      createdAt: new Date("2026-11-14T20:30:00.000Z"),
    });

    // Oldest entry (#520) — well past old hard limit of 100
    bulkRows.push({
      userId: empId,
      workspaceId: wsId,
      action: oldAction,
      actionTitle: `Very old log ${oldNeedle}`,
      entityType: "system",
      entityId: null,
      details: { oldest: true },
      createdAt: new Date("2026-01-01T09:00:00.000Z"),
    });

    assert.equal(bulkRows.length, 520);

    // Insert in chunks of 100
    for (let i = 0; i < bulkRows.length; i += 100) {
      await db.insert(activityLogs).values(bulkRows.slice(i, i + 100));
    }

    adminToken = generateTokens({ userId: adminId, email: `actp-adm-${tag}@test.local`, roleId: adminRoleId, workspaceId: wsId }).accessToken;
    auditorToken = generateTokens({ userId: auditorId, email: `actp-aud-${tag}@test.local`, roleId: audRoleId, workspaceId: wsId }).accessToken;
    empToken = generateTokens({ userId: empId, email: `actp-emp-${tag}@test.local`, roleId: empRoleId, workspaceId: wsId }).accessToken;
  });

  after(async () => {
    try {
      await db.delete(activityLogs).where(eq(activityLogs.workspaceId, wsId));
      await db.delete(taskAssignees).where(inArray(taskAssignees.taskId, createdIds.tasks));
      await db.delete(tasks).where(inArray(tasks.id, createdIds.tasks));
      await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, wsId));
      await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, createdIds.roles));
      await db.delete(users).where(inArray(users.id, createdIds.users));
      await db.delete(roles).where(inArray(roles.id, createdIds.roles));
      await db.delete(workspaces).where(inArray(workspaces.id, createdIds.ws));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("paginates all 520 entries with 25/page, stable order, zero duplicates, and exact total", async () => {
    const seenIds = new Set<string>();
    let prevTs = Infinity;
    let prevId = BigInt("9999999999999999999");

    for (let p = 1; p <= 21; p++) {
      const res = await apiGet(baseUrl, `/api/activities?page=${p}&limit=25`, adminToken, wsId);
      assert.equal(res.status, 200);
      assert.equal(res.body.total, 520);
      assert.equal(res.body.pagination.totalPages, 21);
      assert.equal(res.body.pagination.page, p);
      assert.equal(res.body.pagination.hasPrevPage, p > 1);
      assert.equal(res.body.pagination.hasNextPage, p < 21);
      assert.equal(res.body.data.length, p === 21 ? 20 : 25);

      for (const row of res.body.data) {
        assert.equal(seenIds.has(row.id), false, `Duplicate id ${row.id} on page ${p}`);
        seenIds.add(row.id);

        const ts = new Date(row.created_at).getTime();
        const idNum = BigInt(row.id);
        assert.ok(
          ts < prevTs || (ts === prevTs && idNum < prevId),
          `Ordering violation on page ${p}: (${ts}, ${idNum}) after (${prevTs}, ${prevId})`,
        );
        prevTs = ts;
        prevId = idNum;
      }
    }

    assert.equal(seenIds.size, 520);
  });

  test("filter options and server-side search/action/user cover entries past #100 (row #520)", async () => {
    const filtersRes = await apiGet(baseUrl, "/api/activities/filters", adminToken, wsId);
    assert.equal(filtersRes.status, 200);
    assert.equal(filtersRes.body.data.timezone, "Asia/Kolkata");
    assert.ok(filtersRes.body.data.actions.includes(oldAction));
    assert.ok(filtersRes.body.data.actions.includes(hiddenOnlyAction));
    assert.equal(filtersRes.body.data.users.length, 3);

    const searchOld = await apiGet(baseUrl, `/api/activities?search=${oldNeedle}`, adminToken, wsId);
    assert.equal(searchOld.status, 200);
    assert.equal(searchOld.body.total, 1);
    assert.equal(searchOld.body.data[0].action, oldAction);

    const byAction = await apiGet(baseUrl, `/api/activities?eventType=${oldAction}`, adminToken, wsId);
    assert.equal(byAction.status, 200);
    assert.equal(byAction.body.total, 1);

    const byUser = await apiGet(baseUrl, `/api/activities?userId=${empId}&limit=25`, adminToken, wsId);
    assert.equal(byUser.status, 200);
    assert.ok(byUser.body.total > 100);
    assert.ok(byUser.body.data.every((r: any) => r.user_id === empId));
  });

  test("date filters respect workspace timezone (Asia/Kolkata IST midnight boundary)", async () => {
    const nov14 = await apiGet(
      baseUrl,
      `/api/activities?search=IST%20Boundary%20Check%20${tag}&dateFrom=2026-11-14&dateTo=2026-11-14`,
      adminToken,
      wsId,
    );
    assert.equal(nov14.status, 200);
    assert.equal(nov14.body.total, 0, "2026-11-14T20:30Z is 2026-11-15 in IST");

    const nov15 = await apiGet(
      baseUrl,
      `/api/activities?search=IST%20Boundary%20Check%20${tag}&dateFrom=2026-11-15&dateTo=2026-11-15`,
      adminToken,
      wsId,
    );
    assert.equal(nov15.status, 200);
    assert.equal(nov15.body.total, 1);
  });

  test("privacy: Auditor without user_management never sees hidden task rows, counts, search hits, or filter options", async () => {
    const listRes = await apiGet(baseUrl, "/api/activities?limit=25&page=1", auditorToken, wsId);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.total, 517, "520 total minus 3 hidden task rows");

    const searchHidden = await apiGet(baseUrl, `/api/activities?search=${hiddenNeedle}`, auditorToken, wsId);
    assert.equal(searchHidden.status, 200);
    assert.equal(searchHidden.body.total, 0);
    assert.equal(searchHidden.body.data.length, 0);

    const actionHidden = await apiGet(baseUrl, `/api/activities?eventType=${hiddenOnlyAction}`, auditorToken, wsId);
    assert.equal(actionHidden.status, 200);
    assert.equal(actionHidden.body.total, 0);

    const filtersRes = await apiGet(baseUrl, "/api/activities/filters", auditorToken, wsId);
    assert.equal(filtersRes.status, 200);
    assert.equal(filtersRes.body.data.actions.includes(hiddenOnlyAction), false);
    assert.ok(filtersRes.body.data.actions.includes(oldAction));

    // Employee without activity_logs permission gets 403
    const empDenied = await apiGet(baseUrl, "/api/activities", empToken, wsId);
    assert.equal(empDenied.status, 403);
  });

  test("per-task activity paginates 60 same-timestamp rows (25/chunk) with filters and zero duplicates", async () => {
    const seen = new Set<string>();
    for (const offset of [0, 25, 50]) {
      const res = await apiGet(
        baseUrl,
        `/api/tasks/${visibleTaskId}/activity?limit=25&offset=${offset}&includeFilters=1`,
        auditorToken,
        wsId,
      );
      assert.equal(res.status, 200);
      assert.equal(res.body.total, 60);
      assert.equal(res.body.timezone, "Asia/Kolkata");
      assert.equal(res.body.data.length, offset === 50 ? 10 : 25);
      assert.ok(res.body.filterOptions.actions.includes("Status"));
      assert.ok(res.body.filterOptions.actions.includes("Update"));
      for (const row of res.body.data) {
        assert.equal(seen.has(row.id), false);
        seen.add(row.id);
      }
    }
    assert.equal(seen.size, 60);

    // Filter by action=Status returns exact 1 entry
    const statusOnly = await apiGet(
      baseUrl,
      `/api/tasks/${visibleTaskId}/activity?action=Status`,
      auditorToken,
      wsId,
    );
    assert.equal(statusOnly.status, 200);
    assert.equal(statusOnly.body.total, 1);

    // Filter by userId returns exact 30 entries (even indices = admin, odd = auditor)
    const byAdmin = await apiGet(
      baseUrl,
      `/api/tasks/${visibleTaskId}/activity?userId=${adminId}`,
      auditorToken,
      wsId,
    );
    assert.equal(byAdmin.status, 200);
    assert.equal(byAdmin.body.total, 30);

    // Unauthorized employee cannot view hidden or visible task activity
    const denied = await apiGet(baseUrl, `/api/tasks/${hiddenTaskId}/activity`, auditorToken, wsId);
    assert.equal(denied.status, 403);
  });
});
