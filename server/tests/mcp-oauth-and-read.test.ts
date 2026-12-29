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
import { eq, inArray } from "drizzle-orm";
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
  taskComments,
  taskAttachments,
  userEvents,
  mcpSettings,
  mcpOauthClients,
  mcpAuthRequests,
  mcpAuthCodes,
  mcpTokens,
  mcpAuditLogs,
} from "../src/db/schema";
import { app } from "../src/server";
import { generateTokens } from "../src/utils/jwt";
import {
  assertSafeCimdUrl,
  computePkceS256Challenge,
  sanitizeUntrustedText,
  sha256Hex,
  validateRedirectUri,
} from "../src/modules/mcp/mcp.security";
import {
  createPinnedLookup,
  mcpOAuthService,
  setCimdFetcherForTesting,
} from "../src/modules/mcp/mcp.oauth.service";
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
  options?: {
    headers?: Record<string, string>;
    body?: any;
    rawBody?: string;
  },
): Promise<HttpResp> {
  const url = new URL(path, baseUrl);
  const headers: Record<string, string> = { ...(options?.headers || {}) };
  let payload: string | undefined = options?.rawBody;
  if (options?.body !== undefined && payload === undefined) {
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
    payload =
      headers["Content-Type"] === "application/x-www-form-urlencoded"
        ? new URLSearchParams(options.body).toString()
        : JSON.stringify(options.body);
  }
  if (payload !== undefined) {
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
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, text, json });
        });
      },
    );
    r.on("error", reject);
    if (payload !== undefined) r.write(payload);
    r.end();
  });
}

function makePkcePair() {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = computePkceS256Challenge(verifier);
  return { verifier, challenge };
}

async function mcpRpc(
  baseUrl: string,
  accessToken: string,
  method: string,
  params: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
) {
  return req(baseUrl, "POST", "/mcp", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: {
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    },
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

test("MCP Stage 1: OAuth 2.1 + PKCE, off switches, privacy, revocation, and 50 users behind one IP", async () => {
  const prevMcpEnabled = process.env.MCP_ENABLED;
  const prevAllowedHosts = process.env.MCP_ALLOWED_REDIRECT_HOSTS;
  const prevApiBase = process.env.MCP_API_BASE_URL;
  const prevFrontBase = process.env.MCP_FRONTEND_URL;

  const createdWsIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdRoleIds: string[] = [];
  const createdClientIds: string[] = [];

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  process.env.MCP_API_BASE_URL = baseUrl;
  process.env.MCP_FRONTEND_URL = "http://localhost:5173";
  process.env.MCP_ENABLED = "false";
  resetMcpMemoryBucketsForTesting();

  try {
    // ── Seed two workspaces, roles, team, Admin, Employee, and OtherWS user ──
    const wsA = uuidv4();
    const wsB = uuidv4();
    createdWsIds.push(wsA, wsB);
    await db.insert(workspaces).values([
      { id: wsA, name: "MCP Test WS A", timezone: "Asia/Kolkata" },
      { id: wsB, name: "MCP Test WS B", timezone: "UTC" },
    ]);

    const pDash = await ensurePermission("dashboard_access");
    const pUserMgmt = await ensurePermission("user_management");
    const pTasks = await ensurePermission("my_tasks");

    const uniq = Date.now();
    const adminRoleId = uuidv4();
    const empRoleId = uuidv4();
    createdRoleIds.push(adminRoleId, empRoleId);
    await db.insert(roles).values([
      { id: adminRoleId, name: `MCPAdminTest_${uniq}` },
      { id: empRoleId, name: `MCPEmpTest_${uniq}` },
    ]);
    await db.insert(rolePermissions).values([
      { roleId: adminRoleId, permissionId: pDash },
      { roleId: adminRoleId, permissionId: pUserMgmt },
      { roleId: adminRoleId, permissionId: pTasks },
      { roleId: empRoleId, permissionId: pDash },
      { roleId: empRoleId, permissionId: pTasks },
    ]);

    const teamId = uuidv4();
    await db.insert(teams).values({ id: teamId, workspaceId: wsA, name: "MCP Team" });

    const adminId = uuidv4();
    const empId = uuidv4();
    const otherWsUserId = uuidv4();
    createdUserIds.push(adminId, empId, otherWsUserId);

    await db.insert(users).values([
      {
        id: adminId,
        name: "MCP Admin",
        email: `mcp-admin-${uniq}@test.local`,
        password: "hash",
        isActive: "Active",
        emailVerified: true,
      },
      {
        id: empId,
        name: "MCP Employee",
        email: `mcp-emp-${uniq}@test.local`,
        password: "hash",
        isActive: "Active",
        emailVerified: true,
      },
      {
        id: otherWsUserId,
        name: "MCP Outsider",
        email: `mcp-out-${uniq}@test.local`,
        password: "hash",
        isActive: "Active",
        emailVerified: true,
      },
    ]);

    await db.insert(workspaceMembers).values([
      { id: uuidv4(), workspaceId: wsA, userId: adminId, roleId: adminRoleId, teamId },
      { id: uuidv4(), workspaceId: wsA, userId: empId, roleId: empRoleId, teamId },
      { id: uuidv4(), workspaceId: wsB, userId: otherWsUserId, roleId: adminRoleId },
    ]);

    const adminJwt = generateTokens({
      userId: adminId,
      email: `mcp-admin-${uniq}@test.local`,
      workspaceId: wsA,
      roleId: adminRoleId,
    }).accessToken;

    const empJwt = generateTokens({
      userId: empId,
      email: `mcp-emp-${uniq}@test.local`,
      workspaceId: wsA,
      roleId: empRoleId,
    }).accessToken;

    // Seed tasks, comment with bidi override char, private attachment, and private event
    const adminTaskId = uuidv4();
    const empTaskId = uuidv4();
    const otherWsTaskId = uuidv4();
    await db.insert(tasks).values([
      {
        id: adminTaskId,
        workspaceId: wsA,
        title: "Admin Secret Task",
        createdById: adminId,
        assigneeId: adminId,
        status: "TODO",
        priority: "HIGH",
      },
      {
        id: empTaskId,
        workspaceId: wsA,
        title: "Employee Task \u202Eevil\u202C",
        description: "Check \u0007control chars",
        createdById: empId,
        assigneeId: empId,
        status: "IN_PROGRESS",
        priority: "MEDIUM",
      },
      {
        id: otherWsTaskId,
        workspaceId: wsB,
        title: "Other Workspace Task",
        createdById: otherWsUserId,
        assigneeId: otherWsUserId,
        status: "TODO",
        priority: "LOW",
      },
    ]);

    await db.insert(taskComments).values({
      id: uuidv4(),
      taskId: empTaskId,
      userId: empId,
      content: "Hello \u202Espoofed\u202C comment",
    });

    await db.insert(taskAttachments).values({
      id: uuidv4(),
      workspaceId: wsA,
      taskId: empTaskId,
      uploadedById: empId,
      originalName: "secret-contract.pdf",
      storageKey: "tasks/secret-random-key.pdf",
      mimeType: "application/pdf",
      extension: "pdf",
      sizeBytes: 1234,
    });

    await db.insert(userEvents).values({
      id: uuidv4(),
      workspaceId: wsA,
      createdById: empId,
      title: "Employee Private Event",
      eventDate: "2026-12-30",
      isAllDay: true,
    });

    // ── 1. Global off switch (MCP_ENABLED=false) fails closed ──
    const wkOff = await req(baseUrl, "GET", "/.well-known/oauth-protected-resource");
    assert.equal(wkOff.status, 404);
    const mcpOff = await req(baseUrl, "POST", "/mcp", { body: {} });
    assert.equal(mcpOff.status, 503);
    const regOff = await req(baseUrl, "POST", "/oauth/register", {
      body: { redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] },
    });
    assert.equal(regOff.status, 503);

    // ── 2. Web app CORS untouched (unknown origin still 403) ──
    const evilWeb = await req(baseUrl, "GET", "/api/tasks", {
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(evilWeb.status, 403);

    // Turn global switch ON; workspace toggle is still DEFAULT OFF!
    process.env.MCP_ENABLED = "true";

    // ── 3. Discovery metadata & Bearer-only CORS ──
    const prm = await req(baseUrl, "GET", "/.well-known/oauth-protected-resource", {
      headers: { Origin: "https://claude.ai" },
    });
    assert.equal(prm.status, 200);
    assert.equal(prm.headers["access-control-allow-origin"], "*");
    assert.equal(prm.headers["access-control-allow-credentials"], undefined);
    assert.deepEqual(prm.json.authorization_servers, [baseUrl]);
    assert.equal(prm.json.resource, `${baseUrl}/mcp`);

    const asm = await req(baseUrl, "GET", "/.well-known/oauth-authorization-server");
    assert.equal(asm.status, 200);
    assert.deepEqual(asm.json.code_challenge_methods_supported, ["S256"]);
    assert.equal(asm.json.client_id_metadata_document_supported, true);

    // Path-inserted RFC 9728 / RFC 8414 discovery routes (used by Claude MCP connector)
    const prmMcp = await req(baseUrl, "GET", "/.well-known/oauth-protected-resource/mcp");
    assert.equal(prmMcp.status, 200);
    assert.deepEqual(prmMcp.json.authorization_servers, [baseUrl]);
    const asmMcp = await req(baseUrl, "GET", "/.well-known/oauth-authorization-server/mcp");
    assert.equal(asmMcp.status, 200);
    assert.equal(asmMcp.json.authorization_endpoint, `${baseUrl}/oauth/authorize`);

    // Root fallback /authorize alias must NOT return 404 Cannot GET /authorize
    const rootAuthz = await req(baseUrl, "GET", "/authorize?response_type=code");
    assert.equal(rootAuthz.status, 400);
    assert.equal(rootAuthz.json.error, "invalid_request");

    // Unauth /mcp returns 401 + WWW-Authenticate challenge
    const unauth = await req(baseUrl, "POST", "/mcp", { body: {} });
    assert.equal(unauth.status, 401);
    assert.match(
      String(unauth.headers["www-authenticate"] || ""),
      /oauth-protected-resource/,
    );

    // ── 4. Redirect URI allowlist + secret-free logging + SSRF guard ──
    const warnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: any[]) => {
      warnings.push(args.join(" "));
    };
    try {
      const badRedir = validateRedirectUri(
        "https://evil.example/cb?code=SUPER_SECRET_TOKEN&state=XYZ",
      );
      assert.equal(badRedir.ok, false);
      assert.ok(
        warnings.some(
          (w) =>
            w.includes("https://evil.example/cb") &&
            !w.includes("SUPER_SECRET_TOKEN") &&
            !w.includes("XYZ"),
        ),
        "Rejected redirect log must contain origin+path only and NO query secrets",
      );
    } finally {
      console.warn = origWarn;
    }

    assert.equal(
      validateRedirectUri("https://claude.ai/api/mcp/auth_callback").ok,
      true,
    );
    assert.equal(
      validateRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect").ok,
      true,
    );
    assert.equal(validateRedirectUri("http://127.0.0.1:4321/callback").ok, true);
    process.env.MCP_ALLOWED_REDIRECT_HOSTS = "gemini.example.test";
    assert.equal(validateRedirectUri("https://gemini.example.test/cb").ok, true);
    delete process.env.MCP_ALLOWED_REDIRECT_HOSTS;

    // SSRF guards
    await assert.rejects(() => assertSafeCimdUrl("http://example.com/cimd.json"));
    await assert.rejects(() => assertSafeCimdUrl("https://127.0.0.1/cimd.json"));
    await assert.rejects(() => assertSafeCimdUrl("https://169.254.169.254/latest/meta-data"));
    await assert.rejects(() => assertSafeCimdUrl("https://internal.example:8443/cimd.json"));
    await assert.rejects(() =>
      assertSafeCimdUrl("https://rebind.example/cimd.json", async () => [
        { address: "10.0.0.5" },
      ]),
    );
    await assertSafeCimdUrl("https://public.example/cimd.json", async () => [
      { address: "93.184.216.34" },
    ]);

    // ── 5. DCR hardening ──
    const badDcrAuth = await req(baseUrl, "POST", "/oauth/register", {
      body: {
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
        token_endpoint_auth_method: "client_secret_basic",
      },
    });
    assert.equal(badDcrAuth.status, 400);

    const badDcrGrant = await req(baseUrl, "POST", "/oauth/register", {
      body: {
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
        grant_types: ["client_credentials"],
      },
    });
    assert.equal(badDcrGrant.status, 400);

    const regOk = await req(baseUrl, "POST", "/oauth/register", {
      body: {
        client_name: "Test AI Client",
        redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      },
    });
    assert.equal(regOk.status, 201);
    const dcrClientId = regOk.json.client_id as string;
    createdClientIds.push(dcrClientId);
    assert.equal(regOk.json.token_endpoint_auth_method, "none");

    // Verify pinned DNS lookup supports Node 20+/24+ opts.all=true (prevents "Invalid IP address: undefined")
    const pinnedLookup = createPinnedLookup("93.184.216.34");
    await new Promise<void>((resolve, reject) => {
      pinnedLookup("example.com", { all: true }, (err: any, list: any) => {
        if (err) return reject(err);
        assert.deepEqual(list, [{ address: "93.184.216.34", family: 4 }]);
        resolve();
      });
    });
    await new Promise<void>((resolve, reject) => {
      pinnedLookup("example.com", {}, (err: any, addr: any, family: any) => {
        if (err) return reject(err);
        assert.equal(addr, "93.184.216.34");
        assert.equal(family, 4);
        resolve();
      });
    });

    // CIMD fetch mock check
    const cimdUrl = `https://cimd-test-${uniq}.example/mcp-client.json`;
    setCimdFetcherForTesting(async () => ({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        client_id: cimdUrl,
        client_name: "Verified CIMD App",
        redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      }),
    }));
    try {
      const resolvedCimd = await mcpOAuthService.resolveClient(cimdUrl);
      assert.equal(resolvedCimd.isVerified, true);
      assert.equal(resolvedCimd.clientKind, "cimd");
      createdClientIds.push(cimdUrl);
    } finally {
      setCimdFetcherForTesting(null);
    }

    // ── 6. PKCE enforcement & Workspace Default-OFF check ──
    const plainRes = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=abc&code_challenge_method=plain`,
    );
    assert.equal(plainRes.status, 400);

    const pkce1 = makePkcePair();
    const authz1 = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkce1.challenge)}&code_challenge_method=S256&state=st1`,
    );
    assert.equal(authz1.status, 302);
    const consentLoc = new URL(String(authz1.headers.location));
    const reqId1 = consentLoc.searchParams.get("request_id")!;
    assert.ok(reqId1);

    // Default workspace setting is OFF -> consent approval rejected with 403!
    const deniedOff = await req(baseUrl, "POST", `/api/mcp/consent/${reqId1}/decision`, {
      headers: { Authorization: `Bearer ${empJwt}` },
      body: { approve: true, workspaceId: wsA },
    });
    assert.equal(deniedOff.status, 403);

    // Non-admin cannot update settings
    const nonAdminSet = await req(baseUrl, "PATCH", "/api/mcp/settings", {
      headers: { Authorization: `Bearer ${empJwt}` },
      body: { mcpEnabled: true },
    });
    assert.equal(nonAdminSet.status, 403);

    // Admin enables workspace MCP (comments remain default OFF!)
    const adminSetOn = await req(baseUrl, "PATCH", "/api/mcp/settings", {
      headers: { Authorization: `Bearer ${adminJwt}` },
      body: { mcpEnabled: true },
    });
    assert.equal(adminSetOn.status, 200);
    assert.equal(adminSetOn.json.data.mcpEnabled, true);
    assert.equal(adminSetOn.json.data.allowTaskComments, false);

    // Helper to complete full OAuth code flow
    async function issueTokensFor(userJwt: string) {
      const pkce = makePkcePair();
      const authz = await req(
        baseUrl,
        "GET",
        `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkce.challenge)}&code_challenge_method=S256&state=xyz`,
      );
      assert.equal(authz.status, 302);
      const rid = new URL(String(authz.headers.location)).searchParams.get("request_id")!;
      const approve = await req(baseUrl, "POST", `/api/mcp/consent/${rid}/decision`, {
        headers: { Authorization: `Bearer ${userJwt}` },
        body: { approve: true, workspaceId: wsA },
      });
      assert.equal(approve.status, 200);
      const code = new URL(approve.json.data.redirectUrl).searchParams.get("code")!;
      const tok = await req(baseUrl, "POST", "/oauth/token", {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: {
          grant_type: "authorization_code",
          code,
          redirect_uri: "https://claude.ai/api/mcp/auth_callback",
          client_id: dcrClientId,
          code_verifier: pkce.verifier,
        },
      });
      assert.equal(tok.status, 200);
      assert.equal(tok.json.expires_in, 3600);
      return { code, pkce, ...tok.json };
    }

    // ── 7. Auth code replay revokes entire family ──
    const replayTest = await issueTokensFor(empJwt);
    const replayAttempt = await req(baseUrl, "POST", "/oauth/token", {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: {
        grant_type: "authorization_code",
        code: replayTest.code,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        client_id: dcrClientId,
        code_verifier: replayTest.pkce.verifier,
      },
    });
    assert.equal(replayAttempt.status, 400);
    const afterReplay = await mcpRpc(baseUrl, replayTest.access_token, "tools/list");
    assert.equal(afterReplay.status, 401);

    // ── 8. Refresh rotation + 15s grace retry does NOT revoke family ──
    const empTok = await issueTokensFor(empJwt);
    const ref1 = await req(baseUrl, "POST", "/oauth/token", {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: {
        grant_type: "refresh_token",
        refresh_token: empTok.refresh_token,
        client_id: dcrClientId,
      },
    });
    assert.equal(ref1.status, 200);

    // Immediate retry of empTok.refresh_token within 15s grace window MUST succeed
    const graceRetry = await req(baseUrl, "POST", "/oauth/token", {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: {
        grant_type: "refresh_token",
        refresh_token: empTok.refresh_token,
        client_id: dcrClientId,
      },
    });
    assert.equal(graceRetry.status, 200);
    const stillAlive = await mcpRpc(baseUrl, graceRetry.json.access_token, "tools/list");
    assert.equal(stillAlive.status, 200);

    // Second retry of same rotated refresh token MUST revoke entire family!
    const reuseAbuse = await req(baseUrl, "POST", "/oauth/token", {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: {
        grant_type: "refresh_token",
        refresh_token: empTok.refresh_token,
        client_id: dcrClientId,
      },
    });
    assert.equal(reuseAbuse.status, 400);
    const deadAfterAbuse = await mcpRpc(baseUrl, graceRetry.json.access_token, "tools/list");
    assert.equal(deadAfterAbuse.status, 401);

    // ── 9. Exact 10 Stage 1 tools, privacy, untrusted sanitization, comments toggle ──
    const empSession = await issueTokensFor(empJwt);
    const adminSession = await issueTokensFor(adminJwt);

    const toolsList = await mcpRpc(baseUrl, empSession.access_token, "tools/list");
    assert.equal(toolsList.status, 200);
    const toolNames = (toolsList.json.result.tools as any[]).map((t) => t.name).sort();
    assert.deepEqual(toolNames, [
      "get_leave_balances",
      "get_my_day",
      "get_task",
      "get_work_schedule",
      "list_events",
      "list_leave_types",
      "list_members",
      "list_own_leaves",
      "list_tasks",
      "list_teams",
    ]);
    for (const tool of toolsList.json.result.tools) {
      assert.equal(tool.annotations?.readOnlyHint, true);
      assert.equal(tool.annotations?.destructiveHint, false);
    }

    // Employee list_tasks hides Admin's task and other workspace's task
    const listTasksRes = await mcpRpc(baseUrl, empSession.access_token, "tools/call", {
      name: "list_tasks",
      arguments: {},
    });
    const listTasksPayload = JSON.parse(listTasksRes.json.result.content[0].text);
    assert.equal(listTasksPayload.untrustedUserData, true);
    const seenTaskIds = listTasksPayload.data.items.map((t: any) => t.id);
    assert.ok(seenTaskIds.includes(empTaskId));
    assert.ok(!seenTaskIds.includes(adminTaskId));
    assert.ok(!seenTaskIds.includes(otherWsTaskId));

    // Employee get_task: comments OFF by default, NO attachment URLs/storage keys, bidi stripped!
    const getTaskOff = await mcpRpc(baseUrl, empSession.access_token, "tools/call", {
      name: "get_task",
      arguments: { taskId: empTaskId },
    });
    const getTaskOffRaw = getTaskOff.json.result.content[0].text as string;
    const getTaskOffJson = JSON.parse(getTaskOffRaw);
    assert.equal(getTaskOffJson.data.commentsAllowed, false);
    assert.deepEqual(getTaskOffJson.data.comments, []);
    assert.ok(!getTaskOffJson.data.title.includes("\u202E"));
    assert.ok(!getTaskOffJson.data.description.includes("\u0007"));
    assert.ok(!getTaskOffRaw.includes("secret-random-key.pdf"));
    assert.ok(!getTaskOffRaw.includes("secret-contract.pdf"));

    // Admin enables allow_task_comments -> comments now included & sanitized!
    await req(baseUrl, "PATCH", "/api/mcp/settings", {
      headers: { Authorization: `Bearer ${adminJwt}` },
      body: { allowTaskComments: true },
    });
    const getTaskOn = await mcpRpc(baseUrl, empSession.access_token, "tools/call", {
      name: "get_task",
      arguments: { taskId: empTaskId },
    });
    const getTaskOnJson = JSON.parse(getTaskOn.json.result.content[0].text);
    assert.equal(getTaskOnJson.data.commentsAllowed, true);
    assert.equal(getTaskOnJson.data.comments.length, 1);
    assert.ok(!getTaskOnJson.data.comments[0].content.includes("\u202E"));

    // Admin CANNOT see Employee's private event via MCP!
    const adminEvents = await mcpRpc(baseUrl, adminSession.access_token, "tools/call", {
      name: "list_events",
      arguments: {},
    });
    assert.ok(!adminEvents.json.result.content[0].text.includes("Employee Private Event"));

    // list_members exposes NO email/phone
    const membersRes = await mcpRpc(baseUrl, empSession.access_token, "tools/call", {
      name: "list_members",
      arguments: {},
    });
    assert.ok(!membersRes.json.result.content[0].text.includes("@test.local"));

    // Admin connection management: Employee sees own only; Admin sees both and can disconnect Employee's!
    const empConns = await req(baseUrl, "GET", "/api/mcp/connections", {
      headers: { Authorization: `Bearer ${empJwt}` },
    });
    assert.equal(empConns.json.data.length, 1);
    const adminConns = await req(baseUrl, "GET", "/api/mcp/connections", {
      headers: { Authorization: `Bearer ${adminJwt}` },
    });
    assert.equal(adminConns.json.data.length, 2);

    const empConnId = empConns.json.data[0].id;
    const empTryDelAdmin = await req(
      baseUrl,
      "DELETE",
      `/api/mcp/connections/${adminConns.json.data.find((c: any) => c.isOwn).id}`,
      { headers: { Authorization: `Bearer ${empJwt}` } },
    );
    assert.equal(empTryDelAdmin.status, 403);

    const adminDelEmp = await req(
      baseUrl,
      "DELETE",
      `/api/mcp/connections/${empConnId}`,
      { headers: { Authorization: `Bearer ${adminJwt}` } },
    );
    assert.equal(adminDelEmp.status, 200);
    const empDead = await mcpRpc(baseUrl, empSession.access_token, "tools/list");
    assert.equal(empDead.status, 401);

    // Security hook: revokeUserTokens immediately kills Admin token
    await mcpOAuthService.revokeUserTokens(adminId, null, "password_changed");
    const adminDead = await mcpRpc(baseUrl, adminSession.access_token, "tools/list");
    assert.equal(adminDead.status, 401);

    // ── 10. 50 distinct verified users behind ONE shared IP -> ZERO false 429s! ──
    resetMcpMemoryBucketsForTesting();
    const sharedIp = "203.0.113.50";
    const bulkUsers: Array<{ id: string; rawAccess: string; rawRefresh: string }> = [];
    const clientHash = sha256Hex(dcrClientId);
    const expAccess = new Date(Date.now() + 3600 * 1000);
    const expRefresh = new Date(Date.now() + 30 * 86400 * 1000);

    for (let i = 0; i < 50; i++) {
      const uid = uuidv4();
      createdUserIds.push(uid);
      const rawAccess = crypto.randomBytes(32).toString("base64url");
      const rawRefresh = crypto.randomBytes(32).toString("base64url");
      bulkUsers.push({ id: uid, rawAccess, rawRefresh });
      await db.insert(users).values({
        id: uid,
        name: `Load User ${i}`,
        email: `mcp-load-${i}-${uniq}@test.local`,
        password: "hash",
        isActive: "Active",
        emailVerified: true,
      });
      await db.insert(workspaceMembers).values({
        id: uuidv4(),
        workspaceId: wsA,
        userId: uid,
        roleId: empRoleId,
      });
      await db.insert(mcpTokens).values({
        id: uuidv4(),
        tokenFamilyId: uuidv4(),
        accessTokenHash: sha256Hex(rawAccess),
        refreshTokenHash: sha256Hex(rawRefresh),
        workspaceId: wsA,
        userId: uid,
        clientIdHash: clientHash,
        clientId: dcrClientId,
        clientName: "Shared IP AI App",
        scope: "mcp:read",
        accessExpiresAt: expAccess,
        refreshExpiresAt: expRefresh,
      });
    }

    // 50 concurrent authenticated /mcp tool calls behind ONE shared IP
    const mcpResults = await Promise.all(
      bulkUsers.map((u) =>
        mcpRpc(
          baseUrl,
          u.rawAccess,
          "tools/call",
          { name: "get_work_schedule", arguments: {} },
          { "X-Forwarded-For": sharedIp },
        ),
      ),
    );
    const mcp429s = mcpResults.filter((r) => r.status === 429).length;
    assert.equal(mcp429s, 0, "Zero users behind shared IP should get 429 on /mcp");
    assert.ok(
      mcpResults.every((r) => r.status === 200),
      "All 50 concurrent users should receive 200 OK on /mcp",
    );

    // 50 concurrent /oauth/token refreshes behind ONE shared IP
    const refResults = await Promise.all(
      bulkUsers.map((u) =>
        req(baseUrl, "POST", "/oauth/token", {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Forwarded-For": sharedIp,
          },
          body: {
            grant_type: "refresh_token",
            refresh_token: u.rawRefresh,
            client_id: dcrClientId,
          },
        }),
      ),
    );
    const ref429s = refResults.filter((r) => r.status === 429).length;
    assert.equal(ref429s, 0, "Zero users behind shared IP should get 429 on /oauth/token");
    assert.ok(
      refResults.every((r) => r.status === 200),
      "All 50 concurrent refreshes should receive 200 OK",
    );

    // Confirm single-user limit (60/min) IS enforced
    const singleUserTok = refResults[0].json.access_token as string;
    let saw429 = false;
    for (let i = 0; i < 65; i++) {
      const r = await mcpRpc(baseUrl, singleUserTok, "tools/list", {}, {
        "X-Forwarded-For": sharedIp,
      });
      if (r.status === 429) {
        saw429 = true;
        break;
      }
    }
    assert.equal(saw429, true, "Single user exceeding 60/min MUST hit per-user 429");
    assert.equal(sanitizeUntrustedText("ok\u202Ebad\u0000"), "okbad");

    // ── 11. Long OAuth state (2000 & 4096 chars) & no silent dropping ──
    const longStateSpecial = ("ab+c/d=e&f_g-h.i~j😀").repeat(100); // 2000 UTF-16 code units (or exact length check)
    const state2000 = `st2000_${"A+b/c=d&e_f-1".repeat(160)}`.slice(0, 2000);
    assert.equal(state2000.length, 2000);
    const pkceLong = makePkcePair();
    const authz2000 = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&state=${encodeURIComponent(state2000)}&resource=${encodeURIComponent(`${baseUrl}/mcp`)}`,
    );
    assert.equal(authz2000.status, 302);
    const rid2000 = new URL(String(authz2000.headers.location)).searchParams.get("request_id")!;
    const approve2000 = await req(baseUrl, "POST", `/api/mcp/consent/${rid2000}/decision`, {
      headers: { Authorization: `Bearer ${empJwt}` },
      body: { approve: true, workspaceId: wsA },
    });
    assert.equal(approve2000.status, 200);
    const returned2000 = new URL(approve2000.json.data.redirectUrl).searchParams.get("state");
    assert.equal(returned2000, state2000, "2000-char state must round-trip verbatim on approve");

    // Deny path also returns long state verbatim (including non-ASCII/emoji)
    const authzDenyLong = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&state=${encodeURIComponent(longStateSpecial.slice(0, 2000))}`,
    );
    assert.equal(authzDenyLong.status, 302);
    const ridDenyLong = new URL(String(authzDenyLong.headers.location)).searchParams.get("request_id")!;
    const denyLong = await req(baseUrl, "POST", `/api/mcp/consent/${ridDenyLong}/decision`, {
      headers: { Authorization: `Bearer ${empJwt}` },
      body: { approve: false, workspaceId: wsA },
    });
    assert.equal(denyLong.status, 200);
    assert.equal(
      new URL(denyLong.json.data.redirectUrl).searchParams.get("state"),
      longStateSpecial.slice(0, 2000),
      "2000-char unicode state must round-trip verbatim on deny",
    );

    // Exactly 4096 chars accepted
    const state4096 = "x".repeat(4096);
    const authz4096 = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&state=${encodeURIComponent(state4096)}`,
    );
    assert.equal(authz4096.status, 302);

    // 4097 chars rejected with clear OAuth error (never silently dropped)
    const authz4097 = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&state=${"y".repeat(4097)}`,
    );
    assert.equal(authz4097.status, 400);
    assert.equal(authz4097.json.error, "invalid_request");
    assert.match(authz4097.json.error_description, /4096/);

    // Duplicate state / resource / scope arrays rejected instead of silently dropped
    const dupState = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&state=one&state=two`,
    );
    assert.equal(dupState.status, 400);
    assert.equal(dupState.json.error, "invalid_request");

    // Oversized resource (> 512 chars) rejected with invalid_target (never silently dropped)
    const longResource = `https://example.com/${"r".repeat(510)}`;
    const badRes = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&resource=${encodeURIComponent(longResource)}`,
    );
    assert.equal(badRes.status, 400);
    assert.equal(badRes.json.error, "invalid_target");

    const dupScope = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&scope=mcp:read&scope=mcp:write`,
    );
    assert.equal(dupScope.status, 400);
    assert.equal(dupScope.json.error, "invalid_request");

    // Empty string state="" is preserved verbatim (not dropped)
    const authzEmptyState = await req(
      baseUrl,
      "GET",
      `/oauth/authorize?response_type=code&client_id=${encodeURIComponent(dcrClientId)}&redirect_uri=${encodeURIComponent("https://claude.ai/api/mcp/auth_callback")}&code_challenge=${encodeURIComponent(pkceLong.challenge)}&code_challenge_method=S256&state=`,
    );
    assert.equal(authzEmptyState.status, 302);
    const ridEmptyState = new URL(String(authzEmptyState.headers.location)).searchParams.get("request_id")!;
    const denyEmptyState = await req(baseUrl, "POST", `/api/mcp/consent/${ridEmptyState}/decision`, {
      headers: { Authorization: `Bearer ${empJwt}` },
      body: { approve: false, workspaceId: wsA },
    });
    assert.equal(denyEmptyState.status, 200);
    const emptyStateParams = new URL(denyEmptyState.json.data.redirectUrl).searchParams;
    assert.equal(emptyStateParams.has("state"), true);
    assert.equal(emptyStateParams.get("state"), "");
  } finally {
    server.close();
    if (prevMcpEnabled === undefined) delete process.env.MCP_ENABLED;
    else process.env.MCP_ENABLED = prevMcpEnabled;
    if (prevAllowedHosts === undefined) delete process.env.MCP_ALLOWED_REDIRECT_HOSTS;
    else process.env.MCP_ALLOWED_REDIRECT_HOSTS = prevAllowedHosts;
    if (prevApiBase === undefined) delete process.env.MCP_API_BASE_URL;
    else process.env.MCP_API_BASE_URL = prevApiBase;
    if (prevFrontBase === undefined) delete process.env.MCP_FRONTEND_URL;
    else process.env.MCP_FRONTEND_URL = prevFrontBase;

    // Clean up all test rows cleanly
    if (createdWsIds.length > 0) {
      await db.delete(mcpAuditLogs).where(inArray(mcpAuditLogs.workspaceId, createdWsIds));
      await db.delete(mcpTokens).where(inArray(mcpTokens.workspaceId, createdWsIds));
      await db.delete(mcpAuthCodes).where(inArray(mcpAuthCodes.workspaceId, createdWsIds));
      await db.delete(mcpSettings).where(inArray(mcpSettings.workspaceId, createdWsIds));
      await db.delete(userEvents).where(inArray(userEvents.workspaceId, createdWsIds));
      await db.delete(tasks).where(inArray(tasks.workspaceId, createdWsIds));
      await db.delete(teams).where(inArray(teams.workspaceId, createdWsIds));
      await db.delete(workspaceMembers).where(inArray(workspaceMembers.workspaceId, createdWsIds));
      if (createdRoleIds.length > 0) {
        await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, createdRoleIds));
        await db.delete(roles).where(inArray(roles.id, createdRoleIds));
      }
      await db.delete(workspaces).where(inArray(workspaces.id, createdWsIds));
    }
    if (createdClientIds.length > 0) {
      const hashes = createdClientIds.map((c) => sha256Hex(c));
      await db.delete(mcpAuthRequests).where(inArray(mcpAuthRequests.clientIdHash, hashes));
      await db.delete(mcpOauthClients).where(inArray(mcpOauthClients.clientIdHash, hashes));
      await db.delete(mcpAuditLogs).where(inArray(mcpAuditLogs.clientIdHash, hashes));
    }
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
  }
});
