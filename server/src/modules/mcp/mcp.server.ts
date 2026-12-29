import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { getRateLimitIp } from "../../middlewares/rateLimit.middleware";
import {
  getMcpApiBaseUrl,
  isMcpGloballyEnabled,
} from "./mcp.security";
import {
  checkMcpUnauthIpRateLimit,
  checkMcpUserRateLimit,
} from "./mcp.rateLimit";
import { mcpOAuthService } from "./mcp.oauth.service";
import { registerStage1ReadTools } from "./mcp.read-tools";
import { registerStage2WriteTools } from "./mcp.write-tools";
import { mcpSettingsService } from "./mcp.settings.service";
import { logMcpAudit } from "./mcp.audit";

function setWwwAuthenticateChallenge(req: Request, res: Response, error?: string): void {
  const metadataUrl = `${getMcpApiBaseUrl(req)}/.well-known/oauth-protected-resource`;
  const parts = [
    `Bearer resource_metadata="${metadataUrl}"`,
    'scope="mcp:read"',
  ];
  if (error) parts.push(`error="${error}"`);
  res.setHeader("WWW-Authenticate", parts.join(", "));
}

/**
 * Stateless Streamable HTTP MCP endpoint mounted at /mcp.
 * - Fails closed (404/503) when MCP_ENABLED != "true".
 * - Always authenticates opaque Bearer tokens live against DB (never trusts JWTs).
 * - Rate limits unauthenticated requests generously per IP (300/min), and
 *   authenticated requests strictly per verified userId (60/min), so 50+ users
 *   behind a shared AI app IP never throttle each other.
 * - Rejects GET/DELETE with 405 in stateless mode (per Streamable HTTP spec).
 */
export async function handleMcpRequest(
  req: Request,
  res: Response,
): Promise<void> {
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }

  if (!isMcpGloballyEnabled()) {
    res.status(503).json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32000,
        message: "Origin CRM MCP integration is currently disabled.",
      },
    });
    return;
  }

  const authHeader = req.headers.authorization;
  const rawToken =
    typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";

  if (!rawToken) {
    const ipLimit = checkMcpUnauthIpRateLimit(req);
    if (!ipLimit.allowed) {
      res.setHeader("Retry-After", String(ipLimit.retryAfterSeconds));
      res.status(429).json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32000, message: "Too many unauthenticated requests." },
      });
      return;
    }
    setWwwAuthenticateChallenge(req, res);
    res.status(401).json({
      error: "unauthorized",
      error_description: "Bearer access token required.",
    });
    return;
  }

  let principal = null;
  try {
    principal = await mcpOAuthService.authenticateMcpBearer(rawToken);
  } catch (err: any) {
    console.error("[MCP_AUTH_ERROR]", err?.message || err);
    res.status(503).json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32000,
        message: "MCP service temporarily unavailable.",
      },
    });
    return;
  }
  if (!principal) {
    const ipLimit = checkMcpUnauthIpRateLimit(req);
    if (!ipLimit.allowed) {
      res.setHeader("Retry-After", String(ipLimit.retryAfterSeconds));
      res.status(429).json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32000, message: "Too many unauthenticated requests." },
      });
      return;
    }
    setWwwAuthenticateChallenge(req, res, "invalid_token");
    res.status(401).json({
      error: "invalid_token",
      error_description: "Access token is invalid, expired, revoked, or MCP is disabled.",
    });
    return;
  }

  // Strictly rate-limit authenticated calls by verified userId (NOT IP!)
  const userLimit = checkMcpUserRateLimit(principal.userId);
  if (!userLimit.allowed) {
    res.setHeader("Retry-After", String(userLimit.retryAfterSeconds));
    await logMcpAudit({
      workspaceId: principal.workspaceId,
      userId: principal.userId,
      clientIdHash: principal.clientIdHash,
      aiAppName: principal.aiAppName,
      toolName: "mcp.transport",
      actionType: "read",
      outcome: "rate_limited",
      ipAddress: getRateLimitIp(req),
    });
    res.status(429).json({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32000,
        message: "Rate limit exceeded for your account. Please retry shortly.",
      },
    });
    return;
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    res.status(405).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: "Method not allowed. Use POST." },
    });
    return;
  }

  const server = new McpServer(
    {
      name: "origin-crm-mcp",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  registerStage1ReadTools(server, principal, getRateLimitIp(req));

  // Register Stage 2 write tools ONLY when token has mcp:write AND both write toggles are ON
  const hasWriteScope = principal.scope.split(/\s+/).includes("mcp:write");
  if (hasWriteScope) {
    const writesAllowed = await mcpSettingsService
      .isWorkspaceWritesEnabled(principal.workspaceId)
      .catch(() => false);
    if (writesAllowed) {
      registerStage2WriteTools(server, principal, getRateLimitIp(req));
    }
  }

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on("close", () => {
    void transport.close().catch(() => {});
    void server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err: any) {
    console.error("[MCP_TRANSPORT_ERROR]", err?.message || err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal MCP server error." },
      });
    }
  }
}
