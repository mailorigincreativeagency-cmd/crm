process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST = "mail.example.test";
process.env.SMTP_PORT = "465";
process.env.SMTP_USER = "sender@example.test";
process.env.SMTP_PASS = "secret-pass";

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { v4 as uuidv4 } from "uuid";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../src/db/drizzle";
import {
  workspaces,
  users,
  roles,
  permissions,
  rolePermissions,
  workspaceMembers,
  tasks,
  taskComments,
  userEvents,
  leaves,
  leaveTypes,
  activityLogs,
  mcpSettings,
  mcpOauthClients,
  mcpAuthRequests,
  mcpAuthCodes,
  mcpTokens,
  mcpAuditLogs,
  mcpIdempotencyKeys,
} from "../src/db/schema";
import { app } from "../src/server";
import { generateTokens } from "../src/utils/jwt";
import {
  computePkceS256Challenge,
  sha256Hex,
} from "../src/modules/mcp/mcp.security";
import { deriveRequestKeyHash } from "../src/modules/mcp/mcp.idempotency";
import { resetMcpMemoryBucketsForTesting } from "../src/modules/mcp/mcp.rateLimit";

interface HttpResp {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  json: any;
}

async function req(
  baseUrl: string,
  method: string,
  path: string,
  options?: { headers?: Record<string, string>; body?: any },
): Promise<HttpResp> {
  const url = new URL(path, baseUrl);
  const headers: Record<string, string> = { ...(options?.headers || {}) };
  let payload: string | undefined;
  if (options?.body !== undefined) {
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
    payload =
      headers["Content-Type"] === "application/x-www-form-urlencoded"
        ? new URLSearchParams(options.body).toString()
        : JSON.stringify(options.body);
    headers["Content-Length"] = String(Buffer.byteLength(payload));
  }
  return new Promise<HttpResp>((resolve, reject) => {
    const r = http.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json: any = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {}
          resolve({ status: res.statusCode || 0, headers: res.headers, text, json });
        });
      },
    );
    r.on("error", reject);
    if (payload !== undefined) r.write(payload);
    r.end();
  });
}

async function mcpRpc(
  baseUrl: string,
  accessToken: string,
  method: string,
  params: Record<string, unknown> = {},
) {
  return req(baseUrl, "POST", "/mcp", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
    },
    body: { jsonrpc: "2.0", id: 1, method, params },
  });
}

async function ensurePermission(name: string): Promise<string> {
  const [existing] = await db
    .select({ id: permissions.id })
    .from(permissions)
    .where(eq(permissions.name, name))
    .limit(1);
  if (existing) return existing.id;
  const id = uuidv4();
  await db.insert(permissions).values({ id, name, description: name });
  return id;
}

test("MCP Stage 2: write tools, dual kill switches, read/write consent, @everyone block, atomic idempotency, stuck recovery, activity badge & rate limit", async () => {
  const prevEnabled = process.env.MCP_ENABLED;
  const prevWrites = process.env.MCP_WRITES_ENABLED;
  const prevApi = process.env.MCP_API_BASE_URL;
  const prevFront = process.env.MCP_FRONTEND_URL;

  const wsId = uuidv4();
  const roleId = uuidv4();
  const adminId = uuidv4();
  const leaveTypeId = uuidv4();
  const uniq = Date.now();
  let dcrClientId: string | null = null;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  process.env.MCP_API_BASE_URL = baseUrl;
  process.env.MCP_FRONTEND_URL = "http://localhost:5173";
  process.env.MCP_ENABLED = "true";
  delete process.env.MCP_WRITES_ENABLED;
  resetMcpMemoryBucketsForTesting();

  try {
    await db.insert(workspaces).values({
      id: wsId,
      name: "MCP Stage2 WS",
      timezone: "Asia/Kolkata",
    });

    const pDash = await ensurePermission("dashboard_access");
    const pUserMgmt = await ensurePermission("user_management");
    const pTasks = await ensurePermission("my_tasks");
    const pActivity = await ensurePermission("activity_logs");

    await db.insert(roles).values({ id: roleId, name: `MCPS2Admin_${uniq}` });
    await db.insert(rolePermissions).values([
      { roleId, permissionId: pDash },
      { roleId, permissionId: pUserMgmt },
      { roleId, permissionId: pTasks },
      { roleId, permissionId: pActivity },
    ]);

    await db.insert(users).values({
      id: adminId,
      name: "Stage2 Admin",
      email: `mcp-s2-${uniq}@test.local`,
      password: "hash",
      isActive: "Active",
      emailVerified: true,
    });
    await db.insert(workspaceMembers).values({
      id: uuidv4(),
      workspaceId: wsId,
      userId: adminId,
      roleId,
    });
    await db.insert(leaveTypes).values({
      id: leaveTypeId,
      workspaceId: wsId,
      name: "Casual Leave",
      color: "#10b981",
      isPaid: true,
      defaultDays: 12,
      requiresApproval: true,
      isActive: true,
    });

    const adminJwt = generateTokens({
      userId: adminId,
      email: `mcp-s2-${uniq}@test.local`,
      workspaceId: wsId,
      roleId,
    }).accessToken;

    // Register DCR client
    const reg = await req(baseUrl, "POST", "/oauth/register", {
      body: {
        client_name: "Claude Stage2 Test",
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      },
    });
    assert.equal(reg.status, 201);
    dcrClientId = reg.json.client_id;

    async function issueToken(allowWrite: boolean): Promise<string> {
      const verifier = crypto.randomBytes(32).toString("base64url");
      const challenge = computePkceS256Challenge(verifier);
      const az = await req(
        baseUrl,
        "GET",
        `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId!)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&scope=${encodeURIComponent("mcp:read mcp:write")}&state=s2`,
      );
      assert.equal(az.status, 302);
      const rid = new URL(String(az.headers.location)).searchParams.get("request_id")!;
      const dec = await req(baseUrl, "POST", `/api/mcp/consent/${rid}/decision`, {
        headers: { Authorization: `Bearer ${adminJwt}` },
        body: { approve: true, workspaceId: wsId, allowWrite },
      });
      assert.equal(dec.status, 200);
      const code = new URL(dec.json.data.redirectUrl).searchParams.get("code")!;
      const tok = await req(baseUrl, "POST", "/oauth/token", {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: {
          grant_type: "authorization_code",
          code,
          redirect_uri: "https://claude.ai/api/mcp/auth_callback",
          client_id: dcrClientId!,
          code_verifier: verifier,
        },
      });
      assert.equal(tok.status, 200);
      return tok.json.access_token;
    }

    // 1. MCP_WRITES_ENABLED unset -> discovery lists mcp:read only, writes blocked even if requested
    const asmOff = await req(baseUrl, "GET", "/.well-known/oauth-authorization-server");
    assert.deepEqual(asmOff.json.scopes_supported, ["mcp:read"]);

    await req(baseUrl, "PATCH", "/api/mcp/settings", {
      headers: { Authorization: `Bearer ${adminJwt}` },
      body: { mcpEnabled: true, writesEnabled: true },
    });
    const envOffTok = await issueToken(true);
    const envOffTools = await mcpRpc(baseUrl, envOffTok, "tools/list");
    assert.equal(envOffTools.json.result.tools.length, 10, "No write tools when MCP_WRITES_ENABLED unset");

    // 2. Enable MCP_WRITES_ENABLED=true, test workspace toggle OFF blocks writes
    process.env.MCP_WRITES_ENABLED = "true";
    const asmOn = await req(baseUrl, "GET", "/.well-known/oauth-authorization-server");
    assert.deepEqual(asmOn.json.scopes_supported, ["mcp:read", "mcp:write"]);

    await req(baseUrl, "PATCH", "/api/mcp/settings", {
      headers: { Authorization: `Bearer ${adminJwt}` },
      body: { mcpEnabled: true, writesEnabled: false },
    });
    const wsOffTok = await issueToken(true);
    const wsOffTools = await mcpRpc(baseUrl, wsOffTok, "tools/list");
    assert.equal(wsOffTools.json.result.tools.length, 10, "No write tools when workspace writesEnabled=false");

    // Turn workspace writes ON
    await req(baseUrl, "PATCH", "/api/mcp/settings", {
      headers: { Authorization: `Bearer ${adminJwt}` },
      body: { mcpEnabled: true, writesEnabled: true },
    });

    // 3. Separate read-only vs read+write consent
    const readOnlyTok = await issueToken(false);
    const readOnlyTools = await mcpRpc(baseUrl, readOnlyTok, "tools/list");
    assert.equal(readOnlyTools.json.result.tools.length, 10, "Read-only token must NEVER see write tools");

    const rwTok = await issueToken(true);
    const rwToolsResp = await mcpRpc(baseUrl, rwTok, "tools/list");
    const rwTools = rwToolsResp.json.result.tools as any[];
    assert.equal(rwTools.length, 16, "Read+write token should expose 10 read + 6 write tools");
    const byName = new Map(rwTools.map((t) => [t.name, t]));
    for (const cname of ["create_task", "create_subtask", "add_task_comment", "create_calendar_event", "apply_leave"]) {
      assert.equal(byName.get(cname).annotations.idempotentHint, false);
      assert.equal(byName.get(cname).annotations.readOnlyHint, false);
    }
    assert.equal(byName.get("update_task").annotations.destructiveHint, true);
    assert.equal(byName.get("update_task").annotations.idempotentHint, true);

    // 4. create_task + atomic deduplication WITHOUT explicit key
    const taskArgs = {
      title: "AI Created Task",
      description: "Created via Stage 2 MCP",
      priority: "HIGH",
      status: "TODO",
    };
    const ct1 = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "create_task",
      arguments: taskArgs,
    });
    const ct1Json = JSON.parse(ct1.json.result.content[0].text);
    assert.ok(ct1Json.data.id);
    const createdTaskId = ct1Json.data.id as string;

    const ct2 = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "create_task",
      arguments: taskArgs,
    });
    const ct2Json = JSON.parse(ct2.json.result.content[0].text);
    assert.equal(ct2Json.deduplicated, true);
    assert.equal(ct2Json.data.id, createdTaskId);

    const taskCount = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, wsId), eq(tasks.title, "AI Created Task")));
    assert.equal(taskCount.length, 1, "Auto idempotency MUST prevent duplicate task without explicit key");

    // 5. create_subtask
    const cs = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "create_subtask",
      arguments: {
        parentTaskId: createdTaskId,
        title: "AI Subtask One",
        priority: "MEDIUM",
        idempotencyKey: "subtask-key-1",
      },
    });
    const csJson = JSON.parse(cs.json.result.content[0].text);
    assert.ok(csJson.data.id);

    // 6. update_task (allowlisted fields only)
    const ut = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "update_task",
      arguments: {
        taskId: createdTaskId,
        status: "IN_PROGRESS",
        priority: "URGENT",
      },
    });
    const utJson = JSON.parse(ut.json.result.content[0].text);
    assert.equal(utJson.data.status, "IN_PROGRESS");
    assert.equal(utJson.data.priority, "URGENT");

    // 7. add_task_comment blocks @everyone even for Admin!
    const badComment = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "add_task_comment",
      arguments: {
        taskId: createdTaskId,
        content: "Hey @everyone please check this!",
      },
    });
    assert.equal(badComment.json.result.isError, true);
    assert.match(badComment.json.result.content[0].text, /@everyone/i);

    const okComment = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "add_task_comment",
      arguments: {
        taskId: createdTaskId,
        content: "Looks good from AI!",
      },
    });
    assert.ok(!okComment.json.result.isError);

    // 8. create_calendar_event (tomorrow) & apply_leave
    const tomorrowIso = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const ev = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "create_calendar_event",
      arguments: {
        title: "AI Sync Event",
        eventDate: tomorrowIso,
        isAllDay: true,
      },
    });
    assert.ok(!ev.json.result.isError, `create_calendar_event failed: ${ev.text}`);

    const lv = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "apply_leave",
      arguments: {
        leaveTypeId,
        startDate: tomorrowIso,
        endDate: tomorrowIso,
        reason: "Personal day via AI",
      },
    });
    assert.ok(!lv.json.result.isError, `apply_leave failed: ${lv.text}`);

    // 9. Stuck IN_PROGRESS recovery when entity WAS ALREADY SAVED -> MUST recover without duplicate!
    const stuckTitle = "Already Saved Stuck Task";
    const startedAt = new Date(Date.now() - 60_000);
    const [existingStuckTaskId] = [uuidv4()];
    await db.insert(tasks).values({
      id: existingStuckTaskId,
      workspaceId: wsId,
      title: stuckTitle,
      priority: "LOW",
      status: "TODO",
      createdById: adminId,
      createdAt: new Date(Date.now() - 55_000),
    });
    const stuckKeyHash = deriveRequestKeyHash("stuck-saved-key", {});
    await db.insert(mcpIdempotencyKeys).values({
      id: uuidv4(),
      workspaceId: wsId,
      userId: adminId,
      toolName: "create_task",
      requestKeyHash: stuckKeyHash,
      status: "IN_PROGRESS",
      lockedUntil: new Date(Date.now() - 10_000),
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: startedAt,
    });
    const recRes = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "create_task",
      arguments: {
        title: stuckTitle,
        priority: "LOW",
        status: "TODO",
        idempotencyKey: "stuck-saved-key",
      },
    });
    const recJson = JSON.parse(recRes.json.result.content[0].text);
    assert.equal(recJson.recoveredExisting, true);
    assert.equal(recJson.data.id, existingStuckTaskId);
    const stuckRows = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, wsId), eq(tasks.title, stuckTitle)));
    assert.equal(stuckRows.length, 1, "Stuck recovery must NOT create duplicate when first save succeeded");

    // 10. Stuck IN_PROGRESS recovery when NOT found -> marks STUCK_NEEDS_CHECK and refuses blind retry
    const uncertHash = deriveRequestKeyHash("stuck-uncertain-key", {});
    await db.insert(mcpIdempotencyKeys).values({
      id: uuidv4(),
      workspaceId: wsId,
      userId: adminId,
      toolName: "create_task",
      requestKeyHash: uncertHash,
      status: "IN_PROGRESS",
      lockedUntil: new Date(Date.now() - 10_000),
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: startedAt,
    });
    const uncertRes = await mcpRpc(baseUrl, rwTok, "tools/call", {
      name: "create_task",
      arguments: {
        title: "Uncertain Stuck Task Never Created",
        priority: "LOW",
        status: "TODO",
        idempotencyKey: "stuck-uncertain-key",
      },
    });
    assert.equal(uncertRes.json.result.isError, true);
    assert.match(uncertRes.json.result.content[0].text, /check Origin CRM/i);

    // 11. Activity Logs records "via <AI app>" and supports source=mcp filter
    const actRes = await req(baseUrl, "GET", "/api/activities?source=mcp", {
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    assert.equal(actRes.status, 200);
    assert.ok(actRes.json.data.length >= 3, "Expected >=3 MCP activity log entries");
    assert.ok(
      actRes.json.data.every(
        (l: any) => l.source === "mcp" && l.ai_app_name === "Claude Stage2 Test",
      ),
    );

    // 12. Write burst rate limit (10/min) triggers cleanly
    resetMcpMemoryBucketsForTesting();
    let hitRateLimit = false;
    for (let i = 0; i < 12; i++) {
      const r = await mcpRpc(baseUrl, rwTok, "tools/call", {
        name: "update_task",
        arguments: {
          taskId: createdTaskId,
          priority: i % 2 === 0 ? "HIGH" : "URGENT",
          idempotencyKey: `rl-upd-${i}`,
        },
      });
      if (r.json?.result?.isError && /rate limit/i.test(r.json.result.content[0].text)) {
        hitRateLimit = true;
        break;
      }
    }
    assert.equal(hitRateLimit, true, "Write burst limit (10/min) must trigger");

    // 13. Live shutoff: flipping writesEnabled=false hides write tools immediately
    await req(baseUrl, "PATCH", "/api/mcp/settings", {
      headers: { Authorization: `Bearer ${adminJwt}` },
      body: { writesEnabled: false },
    });
    const afterOff = await mcpRpc(baseUrl, rwTok, "tools/list");
    assert.equal(afterOff.json.result.tools.length, 10, "Disabling writes must hide write tools immediately");
  } finally {
    server.close();
    if (prevEnabled === undefined) delete process.env.MCP_ENABLED;
    else process.env.MCP_ENABLED = prevEnabled;
    if (prevWrites === undefined) delete process.env.MCP_WRITES_ENABLED;
    else process.env.MCP_WRITES_ENABLED = prevWrites;
    if (prevApi === undefined) delete process.env.MCP_API_BASE_URL;
    else process.env.MCP_API_BASE_URL = prevApi;
    if (prevFront === undefined) delete process.env.MCP_FRONTEND_URL;
    else process.env.MCP_FRONTEND_URL = prevFront;

    await db.delete(mcpIdempotencyKeys).where(eq(mcpIdempotencyKeys.workspaceId, wsId));
    await db.delete(mcpAuditLogs).where(eq(mcpAuditLogs.workspaceId, wsId));
    await db.delete(mcpTokens).where(eq(mcpTokens.workspaceId, wsId));
    await db.delete(mcpAuthCodes).where(eq(mcpAuthCodes.workspaceId, wsId));
    await db.delete(mcpSettings).where(eq(mcpSettings.workspaceId, wsId));
    if (dcrClientId) {
      const h = sha256Hex(dcrClientId);
      await db.delete(mcpAuthRequests).where(eq(mcpAuthRequests.clientIdHash, h));
      await db.delete(mcpOauthClients).where(eq(mcpOauthClients.clientIdHash, h));
      await db.delete(mcpAuditLogs).where(eq(mcpAuditLogs.clientIdHash, h));
    }
    await db.delete(activityLogs).where(eq(activityLogs.workspaceId, wsId));
    await db.delete(leaves).where(eq(leaves.workspaceId, wsId));
    await db.delete(leaveTypes).where(eq(leaveTypes.workspaceId, wsId));
    await db.delete(userEvents).where(eq(userEvents.workspaceId, wsId));
    await db.delete(tasks).where(eq(tasks.workspaceId, wsId));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, wsId));
    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
    await db.delete(roles).where(eq(roles.id, roleId));
    await db.delete(workspaces).where(eq(workspaces.id, wsId));
    await db.delete(users).where(eq(users.id, adminId));
  }
});
