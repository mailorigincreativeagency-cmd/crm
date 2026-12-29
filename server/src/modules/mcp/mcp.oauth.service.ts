import https from "https";
import { v4 as uuidv4 } from "uuid";
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  mcpAuthCodes,
  mcpAuthRequests,
  mcpOauthClients,
  mcpSettings,
  mcpTokens,
  rolePermissions,
  roles,
  permissions,
  teams,
  userPermissions,
  users,
  workspaceMembers,
  workspaces,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import {
  MCP_ACCESS_TOKEN_TTL_SECONDS,
  MCP_AUTH_CODE_TTL_MS,
  MCP_AUTH_REQUEST_TTL_MS,
  MCP_DEFAULT_SCOPE,
  MCP_REFRESH_GRACE_WINDOW_MS,
  MCP_REFRESH_TOKEN_TTL_SECONDS,
  assertSafeCimdUrl,
  generateOpaqueToken,
  getMcpFrontendBaseUrl,
  isCimdClientId,
  isMcpGloballyEnabled,
  isMcpWritesGloballyEnabled,
  isPrivateOrReservedIp,
  normalizeScopes,
  sanitizeClientName,
  sha256Hex,
  validateRedirectUri,
  verifyPkceS256,
} from "./mcp.security";
import { logMcpAudit } from "./mcp.audit";
import { mcpSettingsService } from "./mcp.settings.service";
import dns from "dns/promises";

const MAX_DCR_CLIENTS = 500;
const DCR_UNUSED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CIMD_MAX_BYTES = 64 * 1024;
const CIMD_TIMEOUT_MS = 5000;
const CIMD_CACHE_MS = 15 * 60 * 1000;
export const MCP_MAX_STATE_LENGTH = 4096;
export const MCP_MAX_RESOURCE_LENGTH = 512;

export interface ResolvedOAuthClient {
  id: string;
  clientId: string;
  clientIdHash: string;
  clientName: string;
  clientKind: "cimd" | "dcr" | "manual";
  redirectUris: string[];
  isVerified: boolean;
}

export interface VerifiedMcpPrincipal {
  tokenId: string;
  tokenFamilyId: string;
  workspaceId: string;
  userId: string;
  userName: string;
  userEmail: string;
  roleId: string;
  roleName: string;
  teamId: string | null;
  teamName: string | null;
  permissions: string[];
  clientId: string;
  clientIdHash: string;
  aiAppName: string;
  scope: string;
}

type CimdFetchResult = {
  status: number;
  contentType: string;
  body: string;
};

let customCimdFetcher:
  | ((url: string) => Promise<CimdFetchResult>)
  | null = null;

export function setCimdFetcherForTesting(
  fn: ((url: string) => Promise<CimdFetchResult>) | null,
): void {
  customCimdFetcher = fn;
}

class OAuthProtocolError extends Error {
  constructor(
    public readonly oauthError: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = "OAuthProtocolError";
  }
}

export { OAuthProtocolError };

export function createPinnedLookup(pinnedAddress: string) {
  const family = pinnedAddress.includes(":") ? 6 : 4;
  return (
    _host: string,
    opts: { all?: boolean } | number | undefined,
    cb: (...args: any[]) => void,
  ) => {
    if (opts && typeof opts === "object" && opts.all) {
      cb(null, [{ address: pinnedAddress, family }]);
      return;
    }
    cb(null, pinnedAddress, family);
  };
}

async function defaultFetchCimdJson(urlStr: string): Promise<CimdFetchResult> {
  const parsed = await assertSafeCimdUrl(urlStr);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  const pinnedIp = records.find((r) => !isPrivateOrReservedIp(r.address));
  if (!pinnedIp) {
    throw new Error("No safe public IP resolved for CIMD metadata host.");
  }

  return new Promise<CimdFetchResult>((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname,
        servername: hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: "GET",
        timeout: CIMD_TIMEOUT_MS,
        headers: {
          Accept: "application/json",
          Host: hostname,
          "User-Agent": "Origin-CRM-MCP-OAuth/1.0",
        },
        lookup: createPinnedLookup(pinnedIp.address) as any,
      },
      (res) => {
        const status = res.statusCode || 0;
        const contentType = String(res.headers["content-type"] || "");
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > CIMD_MAX_BYTES) {
            req.destroy(new Error("CIMD metadata response exceeded 64 KB limit."));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          resolve({
            status,
            contentType,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("CIMD metadata fetch timed out."));
    });
    req.on("error", reject);
    req.end();
  });
}

function parseRedirectUris(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === "string");
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function extractHost(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}

export class McpOAuthService {
  /**
   * Hardened RFC 7591 Dynamic Client Registration (public PKCE clients only).
   */
  async registerClient(
    body: Record<string, unknown>,
    ipAddress?: string,
  ): Promise<Record<string, unknown>> {
    if (!isMcpGloballyEnabled()) {
      throw new OAuthProtocolError(
        "temporarily_unavailable",
        "MCP integration is currently disabled.",
        503,
      );
    }

    const authMethod = body.token_endpoint_auth_method;
    if (authMethod !== undefined && authMethod !== "none") {
      console.warn(
        `[MCP_REGISTER_REJECTED] field=token_endpoint_auth_method value=${String(authMethod).slice(0, 40)}`,
      );
      throw new OAuthProtocolError(
        "invalid_client_metadata",
        "Only public PKCE clients (token_endpoint_auth_method: 'none') are supported.",
      );
    }

    if (body.grant_types !== undefined) {
      if (!Array.isArray(body.grant_types)) {
        console.warn("[MCP_REGISTER_REJECTED] field=grant_types reason=not_array");
        throw new OAuthProtocolError(
          "invalid_client_metadata",
          "grant_types must be an array.",
        );
      }
      const grants = body.grant_types.map((g) => String(g));
      if (grants.includes("client_credentials")) {
        console.warn(
          "[MCP_REGISTER_REJECTED] field=grant_types reason=client_credentials_disallowed",
        );
        throw new OAuthProtocolError(
          "invalid_client_metadata",
          "client_credentials grant is not allowed.",
        );
      }
      if (!grants.includes("authorization_code")) {
        console.warn(
          `[MCP_REGISTER_REJECTED] field=grant_types reason=missing_authorization_code grants=${grants.join(",").slice(0, 80)}`,
        );
        throw new OAuthProtocolError(
          "invalid_client_metadata",
          "grant_types must include authorization_code.",
        );
      }
    }

    if (body.response_types !== undefined) {
      if (
        !Array.isArray(body.response_types) ||
        !body.response_types.map(String).includes("code")
      ) {
        console.warn("[MCP_REGISTER_REJECTED] field=response_types reason=missing_code");
        throw new OAuthProtocolError(
          "invalid_client_metadata",
          "Only response_type 'code' is supported.",
        );
      }
    }

    const rawRedirects = body.redirect_uris;
    if (!Array.isArray(rawRedirects) || rawRedirects.length === 0) {
      throw new OAuthProtocolError(
        "invalid_redirect_uri",
        "At least one redirect_uri is required.",
      );
    }
    if (rawRedirects.length > 10) {
      throw new OAuthProtocolError(
        "invalid_redirect_uri",
        "Too many redirect_uris (max 10).",
      );
    }

    const validatedRedirects: string[] = [];
    for (const candidate of rawRedirects) {
      if (typeof candidate !== "string") {
        throw new OAuthProtocolError(
          "invalid_redirect_uri",
          "Each redirect_uri must be a string.",
        );
      }
      const check = validateRedirectUri(candidate);
      if (!check.ok) {
        throw new OAuthProtocolError("invalid_redirect_uri", check.reason);
      }
      validatedRedirects.push(check.normalized);
    }

    // Cleanup stale unused DCR clients before enforcing cap
    const staleBefore = new Date(Date.now() - DCR_UNUSED_TTL_MS);
    await db
      .delete(mcpOauthClients)
      .where(
        and(
          eq(mcpOauthClients.clientKind, "dcr"),
          isNull(mcpOauthClients.lastUsedAt),
          lt(mcpOauthClients.createdAt, staleBefore),
        ),
      );

    const [dcrCountRow] = await db
      .select({ cnt: sql<number>`CAST(COUNT(*) AS SIGNED)` })
      .from(mcpOauthClients)
      .where(eq(mcpOauthClients.clientKind, "dcr"));

    if (Number(dcrCountRow?.cnt || 0) >= MAX_DCR_CLIENTS) {
      throw new OAuthProtocolError(
        "temporarily_unavailable",
        "Client registration limit reached. Please contact workspace administrator.",
        503,
      );
    }

    const id = uuidv4();
    const clientId = `tf_dcr_${generateOpaqueToken(16)}`;
    const clientIdHash = sha256Hex(clientId);
    const clientName = sanitizeClientName(body.client_name, "AI App");
    const uniqueRedirects = Array.from(new Set(validatedRedirects));

    await db.insert(mcpOauthClients).values({
      id,
      clientIdHash,
      clientId,
      clientName,
      clientKind: "dcr",
      redirectUris: uniqueRedirects,
      isVerified: false,
      registeredIp: ipAddress ? ipAddress.slice(0, 45) : null,
      lastUsedAt: null,
    });

    await logMcpAudit({
      clientIdHash,
      aiAppName: clientName,
      toolName: "oauth.register",
      actionType: "oauth",
      outcome: "ok",
      details: { clientKind: "dcr", redirectCount: uniqueRedirects.length },
      ipAddress: ipAddress || null,
    });

    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName,
      redirect_uris: uniqueRedirects,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: MCP_DEFAULT_SCOPE,
    };
  }

  /**
   * Resolve OAuth client from DB (DCR/manual) or fetch CIMD JSON with SSRF guards.
   */
  async resolveClient(clientId: string): Promise<ResolvedOAuthClient> {
    if (!clientId || typeof clientId !== "string" || clientId.length > 512) {
      throw new OAuthProtocolError("invalid_client", "Invalid client_id.");
    }

    const clientIdHash = sha256Hex(clientId);
    const [existing] = await db
      .select()
      .from(mcpOauthClients)
      .where(eq(mcpOauthClients.clientIdHash, clientIdHash))
      .limit(1);

    if (existing && existing.clientKind !== "cimd") {
      return {
        id: existing.id,
        clientId: existing.clientId,
        clientIdHash: existing.clientIdHash,
        clientName: existing.clientName,
        clientKind: existing.clientKind,
        redirectUris: parseRedirectUris(existing.redirectUris),
        isVerified: Boolean(existing.isVerified),
      };
    }

    if (
      existing &&
      existing.clientKind === "cimd" &&
      existing.lastUsedAt &&
      Date.now() - existing.lastUsedAt.getTime() < CIMD_CACHE_MS
    ) {
      return {
        id: existing.id,
        clientId: existing.clientId,
        clientIdHash: existing.clientIdHash,
        clientName: existing.clientName,
        clientKind: "cimd",
        redirectUris: parseRedirectUris(existing.redirectUris),
        isVerified: Boolean(existing.isVerified),
      };
    }

    if (!isCimdClientId(clientId)) {
      const safeShape = clientId.startsWith("http")
        ? (() => {
            try {
              const u = new URL(clientId);
              return `url:${u.origin}${u.pathname}`;
            } catch {
              return `url:unparseable`;
            }
          })()
        : `opaque:len=${clientId.length}:prefix=${clientId.slice(0, 8)}`;
      console.warn(`[MCP_UNKNOWN_CLIENT] shape=${safeShape}`);
      throw new OAuthProtocolError("invalid_client", "Unknown client_id.");
    }

    let fetched: CimdFetchResult;
    try {
      const fetcher = customCimdFetcher || defaultFetchCimdJson;
      if (customCimdFetcher) {
        // Still validate URL syntax/host rules for non-mock safety
        const parsed = new URL(clientId);
        if (parsed.protocol !== "https:" || (parsed.port && parsed.port !== "443")) {
          throw new Error("CIMD client_id must use HTTPS port 443.");
        }
      }
      fetched = await fetcher(clientId);
    } catch (err: any) {
      throw new OAuthProtocolError(
        "invalid_client",
        `Unable to fetch client metadata: ${err?.message || "network error"}`,
      );
    }

    if (fetched.status !== 200) {
      throw new OAuthProtocolError(
        "invalid_client",
        "Client metadata endpoint returned non-200 status.",
      );
    }
    if (!fetched.contentType.toLowerCase().includes("application/json")) {
      throw new OAuthProtocolError(
        "invalid_client",
        "Client metadata must be served as application/json.",
      );
    }

    let meta: Record<string, unknown>;
    try {
      meta = JSON.parse(fetched.body);
    } catch {
      throw new OAuthProtocolError(
        "invalid_client",
        "Client metadata is not valid JSON.",
      );
    }

    if (meta.client_id !== clientId) {
      throw new OAuthProtocolError(
        "invalid_client",
        "Client metadata client_id does not match requested client_id.",
      );
    }

    const rawRedirects = meta.redirect_uris;
    if (!Array.isArray(rawRedirects) || rawRedirects.length === 0) {
      throw new OAuthProtocolError(
        "invalid_redirect_uri",
        "CIMD metadata must contain redirect_uris.",
      );
    }

    const validRedirects: string[] = [];
    for (const r of rawRedirects) {
      if (typeof r !== "string") continue;
      const check = validateRedirectUri(r);
      if (check.ok) validRedirects.push(check.normalized);
    }
    if (validRedirects.length === 0) {
      throw new OAuthProtocolError(
        "invalid_redirect_uri",
        "CIMD metadata contains no allowed redirect_uris.",
      );
    }

    const clientName = sanitizeClientName(meta.client_name, extractHost(clientId));
    const now = new Date();
    const isVerified = true;

    if (existing) {
      await db
        .update(mcpOauthClients)
        .set({
          clientName,
          redirectUris: validRedirects,
          isVerified,
          lastUsedAt: now,
        })
        .where(eq(mcpOauthClients.id, existing.id));
      return {
        id: existing.id,
        clientId,
        clientIdHash,
        clientName,
        clientKind: "cimd",
        redirectUris: validRedirects,
        isVerified,
      };
    }

    const id = uuidv4();
    await db.insert(mcpOauthClients).values({
      id,
      clientIdHash,
      clientId,
      clientName,
      clientKind: "cimd",
      redirectUris: validRedirects,
      isVerified,
      registeredIp: null,
      lastUsedAt: now,
    });

    return {
      id,
      clientId,
      clientIdHash,
      clientName,
      clientKind: "cimd",
      redirectUris: validRedirects,
      isVerified,
    };
  }

  /**
   * Create a pending OAuth authorization request and return the frontend consent URL.
   */
  async createAuthRequest(
    query: Record<string, unknown>,
    ipAddress?: string,
  ): Promise<{ redirectToConsent: string; requestId: string }> {
    if (!isMcpGloballyEnabled()) {
      throw new OAuthProtocolError(
        "temporarily_unavailable",
        "MCP integration is currently disabled.",
        503,
      );
    }

    const responseType =
      typeof query.response_type === "string" ? query.response_type : "";
    const clientId =
      typeof query.client_id === "string" ? query.client_id.trim() : "";
    const redirectUri =
      typeof query.redirect_uri === "string" ? query.redirect_uri.trim() : "";
    const codeChallenge =
      typeof query.code_challenge === "string"
        ? query.code_challenge.trim()
        : "";
    const codeChallengeMethod =
      typeof query.code_challenge_method === "string"
        ? query.code_challenge_method.trim()
        : "";

    if (query.scope !== undefined && typeof query.scope !== "string") {
      throw new OAuthProtocolError(
        "invalid_request",
        "The scope parameter must be a single string.",
      );
    }
    const scope = normalizeScopes(
      typeof query.scope === "string" ? query.scope : null,
    ).join(" ");

    let state: string | null = null;
    if (query.state !== undefined) {
      if (typeof query.state !== "string") {
        throw new OAuthProtocolError(
          "invalid_request",
          "The state parameter must be a single string.",
        );
      }
      if (query.state.length > MCP_MAX_STATE_LENGTH) {
        throw new OAuthProtocolError(
          "invalid_request",
          `The state parameter exceeds the maximum length of ${MCP_MAX_STATE_LENGTH} characters.`,
        );
      }
      state = query.state;
    }

    let resource: string | null = null;
    if (query.resource !== undefined) {
      if (typeof query.resource !== "string") {
        throw new OAuthProtocolError(
          "invalid_request",
          "The resource parameter must be a single string.",
        );
      }
      if (query.resource.length > MCP_MAX_RESOURCE_LENGTH) {
        throw new OAuthProtocolError(
          "invalid_target",
          `The resource parameter exceeds the maximum length of ${MCP_MAX_RESOURCE_LENGTH} characters.`,
        );
      }
      resource = query.resource.trim() || null;
    }

    if (responseType !== "code") {
      throw new OAuthProtocolError(
        "unsupported_response_type",
        "Only response_type=code is supported.",
      );
    }

    if (codeChallengeMethod !== "S256" || !codeChallenge || codeChallenge.length > 128) {
      throw new OAuthProtocolError(
        "invalid_request",
        "PKCE with code_challenge_method=S256 is required.",
      );
    }

    const redirectCheck = validateRedirectUri(redirectUri);
    if (!redirectCheck.ok) {
      throw new OAuthProtocolError("invalid_redirect_uri", redirectCheck.reason);
    }

    const client = await this.resolveClient(clientId);
    if (!client.redirectUris.includes(redirectCheck.normalized)) {
      await logMcpAudit({
        clientIdHash: client.clientIdHash,
        aiAppName: client.clientName,
        toolName: "oauth.authorize",
        actionType: "oauth",
        outcome: "denied",
        details: { reason: "redirect_uri_mismatch" },
        ipAddress: ipAddress || null,
      });
      throw new OAuthProtocolError(
        "invalid_redirect_uri",
        "redirect_uri does not match registered URIs for this client.",
      );
    }

    // Best-effort cleanup of expired pending requests
    await db
      .delete(mcpAuthRequests)
      .where(lt(mcpAuthRequests.expiresAt, new Date(Date.now() - 60 * 60 * 1000)));

    const requestId = uuidv4();
    const expiresAt = new Date(Date.now() + MCP_AUTH_REQUEST_TTL_MS);

    await db.insert(mcpAuthRequests).values({
      id: requestId,
      clientId: client.clientId,
      clientIdHash: client.clientIdHash,
      clientName: client.clientName,
      clientKind: client.clientKind,
      redirectUri: redirectCheck.normalized,
      codeChallenge,
      codeChallengeMethod: "S256",
      scope,
      state,
      resource,
      status: "PENDING",
      expiresAt,
    });

    const consentUrl = `${getMcpFrontendBaseUrl()}/oauth/consent?request_id=${encodeURIComponent(requestId)}`;
    return { redirectToConsent: consentUrl, requestId };
  }

  /**
   * Fetch consent screen details for an authenticated Origin CRM user.
   */
  async getConsentDetails(requestId: string, userId: string) {
    if (!requestId || requestId.length > 64) {
      throw new AppError("Invalid authorization request ID.", 400, "INVALID_REQUEST");
    }

    const [reqRow] = await db
      .select()
      .from(mcpAuthRequests)
      .where(eq(mcpAuthRequests.id, requestId))
      .limit(1);

    if (!reqRow) {
      throw new AppError("Authorization request not found.", 404, "NOT_FOUND");
    }

    if (reqRow.status !== "PENDING") {
      throw new AppError(
        "This authorization request has already been handled.",
        409,
        "REQUEST_ALREADY_HANDLED",
      );
    }

    if (reqRow.expiresAt.getTime() <= Date.now()) {
      await db
        .update(mcpAuthRequests)
        .set({ status: "EXPIRED" })
        .where(eq(mcpAuthRequests.id, requestId));
      throw new AppError(
        "This authorization request has expired. Please restart from your AI app.",
        410,
        "REQUEST_EXPIRED",
      );
    }

    const [clientRow] = await db
      .select({ isVerified: mcpOauthClients.isVerified })
      .from(mcpOauthClients)
      .where(eq(mcpOauthClients.clientIdHash, reqRow.clientIdHash))
      .limit(1);

    const memberships = await db
      .select({
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        roleName: roles.name,
        mcpEnabled: mcpSettings.mcpEnabled,
        allowTaskComments: mcpSettings.allowTaskComments,
        writesEnabled: mcpSettings.writesEnabled,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .leftJoin(mcpSettings, eq(mcpSettings.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.userId, userId));

    const globalEnabled = isMcpGloballyEnabled();
    const globalWritesEnabled = isMcpWritesGloballyEnabled();

    return {
      requestId: reqRow.id,
      clientName: reqRow.clientName,
      clientKind: reqRow.clientKind,
      isVerified: Boolean(clientRow?.isVerified),
      redirectHost: extractHost(reqRow.redirectUri),
      scopes: normalizeScopes(reqRow.scope, globalWritesEnabled),
      globalEnabled,
      globalWritesEnabled,
      expiresAt: reqRow.expiresAt.toISOString(),
      workspaces: memberships.map((m) => ({
        id: m.workspaceId,
        name: m.workspaceName,
        roleName: m.roleName,
        mcpEnabled: Boolean(m.mcpEnabled),
        allowTaskComments: Boolean(m.allowTaskComments),
        writesEnabled: Boolean(m.writesEnabled),
        effectiveEnabled: globalEnabled && Boolean(m.mcpEnabled),
        effectiveWritesEnabled:
          globalEnabled &&
          globalWritesEnabled &&
          Boolean(m.mcpEnabled) &&
          Boolean(m.writesEnabled),
      })),
    };
  }

  /**
   * Process user's Approve / Deny decision on the frontend consent screen.
   */
  async decideConsent(
    requestId: string,
    userId: string,
    input: { approve: boolean; workspaceId?: string; allowWrite?: boolean },
    ipAddress?: string,
  ): Promise<{ redirectUrl: string }> {
    const [reqRow] = await db
      .select()
      .from(mcpAuthRequests)
      .where(eq(mcpAuthRequests.id, requestId))
      .limit(1);

    if (!reqRow) {
      throw new AppError("Authorization request not found.", 404, "NOT_FOUND");
    }

    if (reqRow.expiresAt.getTime() <= Date.now()) {
      await db
        .update(mcpAuthRequests)
        .set({ status: "EXPIRED" })
        .where(eq(mcpAuthRequests.id, requestId));
      throw new AppError(
        "This authorization request has expired.",
        410,
        "REQUEST_EXPIRED",
      );
    }

    const redirectUrlObj = new URL(reqRow.redirectUri);

    if (!input.approve) {
      const [deniedUpdate] = await db
        .update(mcpAuthRequests)
        .set({ status: "DENIED" })
        .where(
          and(
            eq(mcpAuthRequests.id, requestId),
            eq(mcpAuthRequests.status, "PENDING"),
          ),
        );
      if ((deniedUpdate as any)?.affectedRows === 0) {
        throw new AppError(
          "Authorization request already handled.",
          409,
          "REQUEST_ALREADY_HANDLED",
        );
      }

      await logMcpAudit({
        workspaceId: input.workspaceId || null,
        userId,
        clientIdHash: reqRow.clientIdHash,
        aiAppName: reqRow.clientName,
        toolName: "oauth.consent.deny",
        actionType: "oauth",
        outcome: "denied",
        ipAddress: ipAddress || null,
      });

      redirectUrlObj.searchParams.set("error", "access_denied");
      if (reqRow.state !== null) {
        redirectUrlObj.searchParams.set("state", reqRow.state);
      }
      return { redirectUrl: redirectUrlObj.toString() };
    }

    if (!isMcpGloballyEnabled()) {
      throw new AppError(
        "AI app integration is disabled on this server.",
        403,
        "MCP_DISABLED",
      );
    }

    const targetWorkspaceId = String(input.workspaceId || "").trim();
    if (!targetWorkspaceId) {
      throw new AppError(
        "Please select a workspace.",
        400,
        "WORKSPACE_REQUIRED",
      );
    }

    const [userRow] = await db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!userRow || userRow.isActive !== "Active") {
      throw new AppError("Your account is not active.", 403, "ACCOUNT_INACTIVE");
    }

    const [membership] = await db
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, targetWorkspaceId),
        ),
      )
      .limit(1);

    if (!membership) {
      throw new AppError(
        "You are not a member of the selected workspace.",
        403,
        "WORKSPACE_FORBIDDEN",
      );
    }

    const wsEnabled = await mcpSettingsService.isWorkspaceMcpEnabled(targetWorkspaceId);
    if (!wsEnabled) {
      throw new AppError(
        "AI app connections are disabled for this workspace by your Admin.",
        403,
        "MCP_WORKSPACE_DISABLED",
      );
    }

    const wsWritesEnabled = await mcpSettingsService.isWorkspaceWritesEnabled(targetWorkspaceId);
    const wantsWrite = Boolean(input.allowWrite);
    const grantedScope =
      wantsWrite && wsWritesEnabled ? "mcp:read mcp:write" : "mcp:read";

    // Atomically claim the PENDING request so double-clicks cannot issue 2 codes
    const [claimed] = await db
      .update(mcpAuthRequests)
      .set({ status: "APPROVED" })
      .where(
        and(
          eq(mcpAuthRequests.id, requestId),
          eq(mcpAuthRequests.status, "PENDING"),
        ),
      );
    if ((claimed as any)?.affectedRows === 0) {
      throw new AppError(
        "Authorization request already handled.",
        409,
        "REQUEST_ALREADY_HANDLED",
      );
    }

    const rawCode = generateOpaqueToken(32);
    const codeHash = sha256Hex(rawCode);
    const tokenFamilyId = uuidv4();
    const expiresAt = new Date(Date.now() + MCP_AUTH_CODE_TTL_MS);

    await db.insert(mcpAuthCodes).values({
      id: uuidv4(),
      codeHash,
      tokenFamilyId,
      workspaceId: targetWorkspaceId,
      userId,
      clientIdHash: reqRow.clientIdHash,
      clientId: reqRow.clientId,
      clientName: reqRow.clientName,
      redirectUri: reqRow.redirectUri,
      codeChallenge: reqRow.codeChallenge,
      scope: grantedScope,
      resource: reqRow.resource,
      expiresAt,
    });

    await db
      .update(mcpOauthClients)
      .set({ lastUsedAt: new Date() })
      .where(eq(mcpOauthClients.clientIdHash, reqRow.clientIdHash));

    await logMcpAudit({
      workspaceId: targetWorkspaceId,
      userId,
      clientIdHash: reqRow.clientIdHash,
      aiAppName: reqRow.clientName,
      toolName: "oauth.consent.approve",
      actionType: "oauth",
      outcome: "ok",
      details: { scope: grantedScope },
      ipAddress: ipAddress || null,
    });

    redirectUrlObj.searchParams.set("code", rawCode);
    if (reqRow.state !== null) {
      redirectUrlObj.searchParams.set("state", reqRow.state);
    }
    return { redirectUrl: redirectUrlObj.toString() };
  }

  /**
   * Handle POST /oauth/token (authorization_code and refresh_token grants).
   */
  async handleTokenEndpoint(
    body: Record<string, unknown>,
    ipAddress?: string,
  ): Promise<Record<string, unknown>> {
    const grantType = String(body.grant_type || "");
    if (grantType === "authorization_code") {
      return this.exchangeAuthorizationCode(body, ipAddress);
    }
    if (grantType === "refresh_token") {
      return this.exchangeRefreshToken(body, ipAddress);
    }
    throw new OAuthProtocolError(
      "unsupported_grant_type",
      "Only authorization_code and refresh_token grants are supported.",
    );
  }

  private async issueTokenPair(params: {
    tokenFamilyId: string;
    workspaceId: string;
    userId: string;
    clientIdHash: string;
    clientId: string;
    clientName: string;
    scope: string;
    resource: string | null;
  }) {
    const rawAccess = generateOpaqueToken(32);
    const rawRefresh = generateOpaqueToken(32);
    const now = Date.now();
    const accessExpiresAt = new Date(now + MCP_ACCESS_TOKEN_TTL_SECONDS * 1000);
    const refreshExpiresAt = new Date(now + MCP_REFRESH_TOKEN_TTL_SECONDS * 1000);

    await db.insert(mcpTokens).values({
      id: uuidv4(),
      tokenFamilyId: params.tokenFamilyId,
      accessTokenHash: sha256Hex(rawAccess),
      refreshTokenHash: sha256Hex(rawRefresh),
      workspaceId: params.workspaceId,
      userId: params.userId,
      clientIdHash: params.clientIdHash,
      clientId: params.clientId,
      clientName: params.clientName,
      scope: params.scope,
      resource: params.resource,
      accessExpiresAt,
      refreshExpiresAt,
    });

    return {
      access_token: rawAccess,
      token_type: "Bearer",
      expires_in: MCP_ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: rawRefresh,
      scope: params.scope,
    };
  }

  private async verifyAccountAndWorkspaceActive(
    userId: string,
    workspaceId: string,
  ): Promise<boolean> {
    if (!isMcpGloballyEnabled()) return false;
    const wsEnabled = await mcpSettingsService.isWorkspaceMcpEnabled(workspaceId);
    if (!wsEnabled) return false;

    const [row] = await db
      .select({ isActive: users.isActive })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    return row?.isActive === "Active";
  }

  private async exchangeAuthorizationCode(
    body: Record<string, unknown>,
    ipAddress?: string,
  ): Promise<Record<string, unknown>> {
    const rawCode = String(body.code || "").trim();
    const redirectUri = String(body.redirect_uri || "").trim();
    const clientId = String(body.client_id || "").trim();
    const codeVerifier = String(body.code_verifier || "").trim();

    if (!rawCode || !redirectUri || !clientId || !codeVerifier) {
      throw new OAuthProtocolError(
        "invalid_request",
        "code, redirect_uri, client_id, and code_verifier are required.",
      );
    }

    const codeHash = sha256Hex(rawCode);
    const [codeRow] = await db
      .select()
      .from(mcpAuthCodes)
      .where(eq(mcpAuthCodes.codeHash, codeHash))
      .limit(1);

    if (!codeRow) {
      throw new OAuthProtocolError("invalid_grant", "Invalid authorization code.");
    }

    // Atomically mark code used
    const [claimRes] = await db
      .update(mcpAuthCodes)
      .set({ usedAt: new Date() })
      .where(
        and(eq(mcpAuthCodes.id, codeRow.id), isNull(mcpAuthCodes.usedAt)),
      );

    if ((claimRes as any)?.affectedRows === 0) {
      // Authorization code replay -> revoke entire family immediately!
      await this.revokeFamily(codeRow.tokenFamilyId, "code_replay");
      await logMcpAudit({
        workspaceId: codeRow.workspaceId,
        userId: codeRow.userId,
        clientIdHash: codeRow.clientIdHash,
        aiAppName: codeRow.clientName,
        toolName: "oauth.token.code_replay",
        actionType: "oauth",
        outcome: "replayed",
        ipAddress: ipAddress || null,
      });
      throw new OAuthProtocolError(
        "invalid_grant",
        "Authorization code has already been used.",
      );
    }

    if (codeRow.expiresAt.getTime() <= Date.now()) {
      throw new OAuthProtocolError("invalid_grant", "Authorization code expired.");
    }

    if (codeRow.clientIdHash !== sha256Hex(clientId)) {
      throw new OAuthProtocolError("invalid_grant", "client_id mismatch.");
    }

    const normRedirect = validateRedirectUri(redirectUri);
    if (!normRedirect.ok || normRedirect.normalized !== codeRow.redirectUri) {
      throw new OAuthProtocolError("invalid_grant", "redirect_uri mismatch.");
    }

    if (!verifyPkceS256(codeVerifier, codeRow.codeChallenge)) {
      await logMcpAudit({
        workspaceId: codeRow.workspaceId,
        userId: codeRow.userId,
        clientIdHash: codeRow.clientIdHash,
        aiAppName: codeRow.clientName,
        toolName: "oauth.token.pkce_failed",
        actionType: "oauth",
        outcome: "denied",
        ipAddress: ipAddress || null,
      });
      throw new OAuthProtocolError("invalid_grant", "PKCE verification failed.");
    }

    const active = await this.verifyAccountAndWorkspaceActive(
      codeRow.userId,
      codeRow.workspaceId,
    );
    if (!active) {
      throw new OAuthProtocolError(
        "invalid_grant",
        "Account, workspace membership, or MCP access is no longer active.",
      );
    }

    const tokenPair = await this.issueTokenPair({
      tokenFamilyId: codeRow.tokenFamilyId,
      workspaceId: codeRow.workspaceId,
      userId: codeRow.userId,
      clientIdHash: codeRow.clientIdHash,
      clientId: codeRow.clientId,
      clientName: codeRow.clientName,
      scope: codeRow.scope,
      resource: codeRow.resource,
    });

    await logMcpAudit({
      workspaceId: codeRow.workspaceId,
      userId: codeRow.userId,
      clientIdHash: codeRow.clientIdHash,
      aiAppName: codeRow.clientName,
      toolName: "oauth.token.issue",
      actionType: "oauth",
      outcome: "ok",
      ipAddress: ipAddress || null,
    });

    return tokenPair;
  }

  private async exchangeRefreshToken(
    body: Record<string, unknown>,
    ipAddress?: string,
  ): Promise<Record<string, unknown>> {
    const rawRefresh = String(body.refresh_token || "").trim();
    const clientId = String(body.client_id || "").trim();

    if (!rawRefresh) {
      throw new OAuthProtocolError("invalid_request", "refresh_token is required.");
    }

    const refreshHash = sha256Hex(rawRefresh);
    const [tokRow] = await db
      .select()
      .from(mcpTokens)
      .where(eq(mcpTokens.refreshTokenHash, refreshHash))
      .limit(1);

    if (!tokRow) {
      console.warn("[MCP_REFRESH_RESULT] outcome=invalid_token");
      throw new OAuthProtocolError("invalid_grant", "Invalid refresh token.");
    }

    if (clientId && tokRow.clientIdHash !== sha256Hex(clientId)) {
      console.warn(
        `[MCP_REFRESH_RESULT] outcome=client_mismatch tokenId=${tokRow.id} app=${tokRow.clientName}`,
      );
      throw new OAuthProtocolError("invalid_grant", "client_id mismatch.");
    }

    if (tokRow.revokedAt) {
      console.warn(
        `[MCP_REFRESH_RESULT] outcome=revoked tokenId=${tokRow.id} app=${tokRow.clientName} reason=${tokRow.revokeReason || "unknown"}`,
      );
      throw new OAuthProtocolError("invalid_grant", "Token has been revoked.");
    }

    if (tokRow.refreshExpiresAt.getTime() <= Date.now()) {
      console.warn(
        `[MCP_REFRESH_RESULT] outcome=expired tokenId=${tokRow.id} app=${tokRow.clientName} refreshExpiresAt=${tokRow.refreshExpiresAt.toISOString()} createdAt=${tokRow.createdAt.toISOString()}`,
      );
      throw new OAuthProtocolError("invalid_grant", "Refresh token expired.");
    }

    const active = await this.verifyAccountAndWorkspaceActive(
      tokRow.userId,
      tokRow.workspaceId,
    );
    if (!active) {
      console.warn(
        `[MCP_REFRESH_RESULT] outcome=inactive_or_disabled tokenId=${tokRow.id} app=${tokRow.clientName}`,
      );
      await this.revokeFamily(tokRow.tokenFamilyId, "inactive_or_disabled");
      throw new OAuthProtocolError(
        "invalid_grant",
        "Account, workspace membership, or MCP access is no longer active.",
      );
    }

    let usedGraceRetry = false;

    if (!tokRow.rotatedAt) {
      // Normal rotation: atomically mark rotated_at
      const [rotRes] = await db
        .update(mcpTokens)
        .set({ rotatedAt: new Date() })
        .where(
          and(
            eq(mcpTokens.id, tokRow.id),
            isNull(mcpTokens.rotatedAt),
            isNull(mcpTokens.revokedAt),
          ),
        );

      if ((rotRes as any)?.affectedRows === 0) {
        // Concurrent retry hit simultaneously; re-read row for grace check
        const [fresh] = await db
          .select()
          .from(mcpTokens)
          .where(eq(mcpTokens.id, tokRow.id))
          .limit(1);
        if (!fresh || fresh.revokedAt) {
          throw new OAuthProtocolError("invalid_grant", "Token has been revoked.");
        }
        const okGrace = await this.tryClaimGraceRetry(fresh, ipAddress);
        if (!okGrace) {
          throw new OAuthProtocolError(
            "invalid_grant",
            "Refresh token reuse detected. Session revoked.",
          );
        }
        usedGraceRetry = true;
      }
    } else {
      const okGrace = await this.tryClaimGraceRetry(tokRow, ipAddress);
      if (!okGrace) {
        throw new OAuthProtocolError(
          "invalid_grant",
          "Refresh token reuse detected. Session revoked.",
        );
      }
      usedGraceRetry = true;
    }

    const tokenPair = await this.issueTokenPair({
      tokenFamilyId: tokRow.tokenFamilyId,
      workspaceId: tokRow.workspaceId,
      userId: tokRow.userId,
      clientIdHash: tokRow.clientIdHash,
      clientId: tokRow.clientId,
      clientName: tokRow.clientName,
      scope: tokRow.scope,
      resource: tokRow.resource,
    });

    console.info(
      `[MCP_REFRESH_RESULT] outcome=${usedGraceRetry ? "grace_ok" : "ok"} tokenId=${tokRow.id} app=${tokRow.clientName}`,
    );

    await logMcpAudit({
      workspaceId: tokRow.workspaceId,
      userId: tokRow.userId,
      clientIdHash: tokRow.clientIdHash,
      aiAppName: tokRow.clientName,
      toolName: usedGraceRetry
        ? "oauth.token.refresh_grace"
        : "oauth.token.refresh",
      actionType: "oauth",
      outcome: "ok",
      ipAddress: ipAddress || null,
    });

    return tokenPair;
  }

  /**
   * Allow a SINGLE retry of the immediately previous rotated refresh token within
   * MCP_REFRESH_GRACE_WINDOW_MS (15s) without revoking the session family.
   * Any retry after the grace window or a second retry revokes the whole family.
   */
  private async tryClaimGraceRetry(
    tokRow: typeof mcpTokens.$inferSelect,
    ipAddress?: string,
  ): Promise<boolean> {
    const rotatedMs = tokRow.rotatedAt ? tokRow.rotatedAt.getTime() : 0;
    const withinGrace =
      rotatedMs > 0 && Date.now() - rotatedMs <= MCP_REFRESH_GRACE_WINDOW_MS;

    if (withinGrace && !tokRow.graceRetryUsed) {
      const [graceRes] = await db
        .update(mcpTokens)
        .set({ graceRetryUsed: true })
        .where(
          and(
            eq(mcpTokens.id, tokRow.id),
            eq(mcpTokens.graceRetryUsed, false),
            isNull(mcpTokens.revokedAt),
          ),
        );
      if ((graceRes as any)?.affectedRows === 1) {
        return true;
      }
    }

    // Outside grace window or repeated reuse -> revoke entire family
    console.warn(
      `[MCP_REFRESH_RESULT] outcome=reuse_revoked tokenId=${tokRow.id} app=${tokRow.clientName} withinGrace=${withinGrace} graceAlreadyUsed=${Boolean(tokRow.graceRetryUsed)}`,
    );
    await this.revokeFamily(tokRow.tokenFamilyId, "refresh_reuse");
    await logMcpAudit({
      workspaceId: tokRow.workspaceId,
      userId: tokRow.userId,
      clientIdHash: tokRow.clientIdHash,
      aiAppName: tokRow.clientName,
      toolName: "oauth.token.refresh_reuse",
      actionType: "oauth",
      outcome: "replayed",
      details: { withinGrace, graceAlreadyUsed: Boolean(tokRow.graceRetryUsed) },
      ipAddress: ipAddress || null,
    });
    return false;
  }

  /**
   * RFC 7009 token revocation endpoint. Always resolves 200 even for unknown tokens.
   */
  async revokeRawToken(rawToken: string, ipAddress?: string): Promise<void> {
    if (!rawToken || typeof rawToken !== "string") return;
    const hash = sha256Hex(rawToken.trim());
    const [tokRow] = await db
      .select({
        tokenFamilyId: mcpTokens.tokenFamilyId,
        workspaceId: mcpTokens.workspaceId,
        userId: mcpTokens.userId,
        clientIdHash: mcpTokens.clientIdHash,
        clientName: mcpTokens.clientName,
      })
      .from(mcpTokens)
      .where(
        or(
          eq(mcpTokens.accessTokenHash, hash),
          eq(mcpTokens.refreshTokenHash, hash),
        ),
      )
      .limit(1);

    if (!tokRow) return;
    await this.revokeFamily(tokRow.tokenFamilyId, "client_revoke");
    await logMcpAudit({
      workspaceId: tokRow.workspaceId,
      userId: tokRow.userId,
      clientIdHash: tokRow.clientIdHash,
      aiAppName: tokRow.clientName,
      toolName: "oauth.revoke",
      actionType: "oauth",
      outcome: "ok",
      ipAddress: ipAddress || null,
    });
  }

  async revokeFamily(tokenFamilyId: string, reason: string): Promise<void> {
    await db
      .update(mcpTokens)
      .set({ revokedAt: new Date(), revokeReason: reason.slice(0, 64) })
      .where(
        and(
          eq(mcpTokens.tokenFamilyId, tokenFamilyId),
          isNull(mcpTokens.revokedAt),
        ),
      );
  }

  /**
   * Immediate revocation hook for account deactivation, password change/reset,
   * or removal from a workspace. Best-effort never breaks caller transactions.
   */
  async revokeUserTokens(
    userId: string,
    workspaceId?: string | null,
    reason: string = "account_security_event",
  ): Promise<void> {
    try {
      const now = new Date();
      const tokenWhere = workspaceId
        ? and(
            eq(mcpTokens.userId, userId),
            eq(mcpTokens.workspaceId, workspaceId),
            isNull(mcpTokens.revokedAt),
          )
        : and(eq(mcpTokens.userId, userId), isNull(mcpTokens.revokedAt));

      await db
        .update(mcpTokens)
        .set({ revokedAt: now, revokeReason: reason.slice(0, 64) })
        .where(tokenWhere);

      const codeWhere = workspaceId
        ? and(
            eq(mcpAuthCodes.userId, userId),
            eq(mcpAuthCodes.workspaceId, workspaceId),
            isNull(mcpAuthCodes.usedAt),
          )
        : and(eq(mcpAuthCodes.userId, userId), isNull(mcpAuthCodes.usedAt));

      await db
        .update(mcpAuthCodes)
        .set({ usedAt: now })
        .where(codeWhere);
    } catch (err: any) {
      console.warn("[MCP_REVOKE_HOOK_ERROR]", err?.message || err);
    }
  }

  /**
   * Authenticate an opaque MCP Bearer access token against the database on every request.
   * Checks global switch, workspace switch, revocation, expiry, active user status,
   * workspace membership, and loads fresh role_permissions + user_permissions.
   */
  async authenticateMcpBearer(
    rawToken: string,
  ): Promise<VerifiedMcpPrincipal | null> {
    if (!rawToken || rawToken.length < 16 || rawToken.length > 256) return null;
    if (!isMcpGloballyEnabled()) return null;

    const hash = sha256Hex(rawToken);
    const now = new Date();

    const [tokRow] = await db
      .select({
        id: mcpTokens.id,
        tokenFamilyId: mcpTokens.tokenFamilyId,
        workspaceId: mcpTokens.workspaceId,
        userId: mcpTokens.userId,
        clientId: mcpTokens.clientId,
        clientIdHash: mcpTokens.clientIdHash,
        clientName: mcpTokens.clientName,
        scope: mcpTokens.scope,
        lastUsedAt: mcpTokens.lastUsedAt,
        accessExpiresAt: mcpTokens.accessExpiresAt,
        revokedAt: mcpTokens.revokedAt,
        userName: users.name,
        userEmail: users.email,
        userIsActive: users.isActive,
        mcpEnabled: mcpSettings.mcpEnabled,
      })
      .from(mcpTokens)
      .innerJoin(users, eq(mcpTokens.userId, users.id))
      .leftJoin(mcpSettings, eq(mcpSettings.workspaceId, mcpTokens.workspaceId))
      .where(eq(mcpTokens.accessTokenHash, hash))
      .limit(1);

    if (!tokRow) return null;
    if (tokRow.revokedAt) return null;
    if (tokRow.accessExpiresAt.getTime() <= now.getTime()) {
      console.warn(
        `[MCP_TOKEN_EXPIRED] tokenId=${tokRow.id} app=${tokRow.clientName} accessExpiresAt=${tokRow.accessExpiresAt.toISOString()} lastUsedAt=${tokRow.lastUsedAt ? tokRow.lastUsedAt.toISOString() : "null"} now=${now.toISOString()}`,
      );
      return null;
    }
    if (tokRow.userIsActive !== "Active") return null;
    if (!tokRow.mcpEnabled) return null;

    const [membership] = await db
      .select({
        roleId: workspaceMembers.roleId,
        roleName: roles.name,
        teamId: workspaceMembers.teamId,
        teamName: teams.name,
      })
      .from(workspaceMembers)
      .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(
        and(
          eq(workspaceMembers.userId, tokRow.userId),
          eq(workspaceMembers.workspaceId, tokRow.workspaceId),
        ),
      )
      .limit(1);

    if (!membership) return null;

    // Load fresh role permissions + user-level overrides (same as AuthService)
    const [rolePerms, overrides] = await Promise.all([
      db
        .select({ name: permissions.name })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(eq(rolePermissions.roleId, membership.roleId)),
      db
        .select({
          name: permissions.name,
          granted: userPermissions.granted,
        })
        .from(userPermissions)
        .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
        .where(eq(userPermissions.userId, tokRow.userId)),
    ]);

    const permSet = new Set(rolePerms.map((p) => p.name));
    for (const ov of overrides) {
      if (ov.granted) permSet.add(ov.name);
      else permSet.delete(ov.name);
    }

    // Throttle last_used_at writes to once per 30s
    if (!tokRow.lastUsedAt || now.getTime() - tokRow.lastUsedAt.getTime() > 30_000) {
      db.update(mcpTokens)
        .set({ lastUsedAt: now })
        .where(eq(mcpTokens.id, tokRow.id))
        .catch(() => {});
    }

    return {
      tokenId: tokRow.id,
      tokenFamilyId: tokRow.tokenFamilyId,
      workspaceId: tokRow.workspaceId,
      userId: tokRow.userId,
      userName: tokRow.userName,
      userEmail: tokRow.userEmail,
      roleId: membership.roleId,
      roleName: membership.roleName,
      teamId: membership.teamId ?? null,
      teamName: membership.teamName ?? null,
      permissions: Array.from(permSet),
      clientId: tokRow.clientId,
      clientIdHash: tokRow.clientIdHash,
      aiAppName: tokRow.clientName,
      scope: tokRow.scope,
    };
  }

  /**
   * List active AI app connections grouped by tokenFamilyId.
   * Admin (user_management) sees all workspace connections; regular users see own only.
   */
  async listConnections(
    workspaceId: string,
    actorUserId: string,
    isAdmin: boolean,
  ) {
    const now = new Date();
    const whereClause = isAdmin
      ? and(
          eq(mcpTokens.workspaceId, workspaceId),
          isNull(mcpTokens.revokedAt),
          gt(mcpTokens.refreshExpiresAt, now),
        )
      : and(
          eq(mcpTokens.workspaceId, workspaceId),
          eq(mcpTokens.userId, actorUserId),
          isNull(mcpTokens.revokedAt),
          gt(mcpTokens.refreshExpiresAt, now),
        );

    const rows = await db
      .select({
        id: mcpTokens.id,
        tokenFamilyId: mcpTokens.tokenFamilyId,
        userId: mcpTokens.userId,
        userName: users.name,
        userEmail: users.email,
        userAvatar: users.avatar,
        clientName: mcpTokens.clientName,
        clientId: mcpTokens.clientId,
        scope: mcpTokens.scope,
        lastUsedAt: mcpTokens.lastUsedAt,
        createdAt: mcpTokens.createdAt,
        accessExpiresAt: mcpTokens.accessExpiresAt,
      })
      .from(mcpTokens)
      .innerJoin(users, eq(mcpTokens.userId, users.id))
      .where(whereClause)
      .orderBy(desc(mcpTokens.createdAt));

    // Group rotated tokens into one logical app connection per tokenFamilyId
    const byFamily = new Map<
      string,
      {
        id: string;
        tokenFamilyId: string;
        userId: string;
        userName: string;
        userEmail: string;
        userAvatar: string | null;
        appName: string;
        scope: string;
        isOwn: boolean;
        connectedAt: string;
        lastUsedAt: string | null;
        accessExpiresAt: string;
      }
    >();

    for (const r of rows) {
      const existing = byFamily.get(r.tokenFamilyId);
      if (!existing) {
        byFamily.set(r.tokenFamilyId, {
          id: r.tokenFamilyId,
          tokenFamilyId: r.tokenFamilyId,
          userId: r.userId,
          userName: r.userName,
          userEmail: r.userEmail,
          userAvatar: r.userAvatar ?? null,
          appName: r.clientName,
          scope: r.scope,
          isOwn: r.userId === actorUserId,
          connectedAt: r.createdAt.toISOString(),
          lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
          accessExpiresAt: r.accessExpiresAt.toISOString(),
        });
      } else {
        // Keep earliest connectedAt and latest lastUsedAt / accessExpiresAt
        if (r.createdAt.toISOString() < existing.connectedAt) {
          existing.connectedAt = r.createdAt.toISOString();
        }
        if (
          r.lastUsedAt &&
          (!existing.lastUsedAt ||
            r.lastUsedAt.toISOString() > existing.lastUsedAt)
        ) {
          existing.lastUsedAt = r.lastUsedAt.toISOString();
        }
        if (r.accessExpiresAt.toISOString() > existing.accessExpiresAt) {
          existing.accessExpiresAt = r.accessExpiresAt.toISOString();
        }
      }
    }

    return Array.from(byFamily.values());
  }

  /**
   * Disconnect a logical AI app connection by tokenFamilyId (or token id).
   * Regular users can disconnect own connections only; Admins can disconnect any in workspace.
   */
  async disconnectConnection(
    workspaceId: string,
    idOrFamily: string,
    actorUserId: string,
    isAdmin: boolean,
    ipAddress?: string,
  ): Promise<void> {
    const [row] = await db
      .select({
        tokenFamilyId: mcpTokens.tokenFamilyId,
        userId: mcpTokens.userId,
        clientIdHash: mcpTokens.clientIdHash,
        clientName: mcpTokens.clientName,
      })
      .from(mcpTokens)
      .where(
        and(
          eq(mcpTokens.workspaceId, workspaceId),
          or(
            eq(mcpTokens.tokenFamilyId, idOrFamily),
            eq(mcpTokens.id, idOrFamily),
          ),
        ),
      )
      .limit(1);

    if (!row) {
      throw new AppError("Connected AI app not found.", 404, "NOT_FOUND");
    }

    if (!isAdmin && row.userId !== actorUserId) {
      throw new AppError(
        "You can only disconnect your own AI apps.",
        403,
        "FORBIDDEN",
      );
    }

    await this.revokeFamily(
      row.tokenFamilyId,
      row.userId === actorUserId ? "user_disconnect" : "admin_disconnect",
    );

    await logMcpAudit({
      workspaceId,
      userId: actorUserId,
      clientIdHash: row.clientIdHash,
      aiAppName: row.clientName,
      toolName:
        row.userId === actorUserId
          ? "oauth.connection.disconnect_self"
          : "oauth.connection.disconnect_admin",
      actionType: "oauth",
      entityType: "mcp_connection",
      entityId: row.tokenFamilyId.slice(0, 36),
      outcome: "ok",
      details: { targetUserId: row.userId },
      ipAddress: ipAddress || null,
    });
  }
}

export const mcpOAuthService = new McpOAuthService();
