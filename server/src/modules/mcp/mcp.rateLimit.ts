import type { Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { mcpAuditLogs } from "../../db/schema";
import { getRateLimitIp } from "../../middlewares/rateLimit.middleware";
import { sha256Hex } from "./mcp.security";

export const MCP_RATE_LIMITS = {
  wellKnownMaxPerMin: 300,
  registerMaxPer15Min: 30,
  authorizeMaxPer15Min: 120,
  tokenIpSafetyMaxPerMin: 600,
  tokenClientMaxPerMin: 120,
  tokenRefreshMaxPerMin: 10,
  mcpUnauthIpMaxPerMin: 300,
  mcpUserMaxPerMin: 60,
  mcpWriteMaxPerMin: 10,
  mcpWriteMaxPerDay: 100,
} as const;

function sendMcpRateLimited(
  req: Request,
  res: Response,
  windowMs: number,
  message: string,
  oauthStyle = false,
): void {
  const resetTime = (req as any).rateLimit?.resetTime as Date | undefined;
  const retryAfterSeconds = resetTime
    ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
    : Math.ceil(windowMs / 1000);
  res.setHeader("Retry-After", String(retryAfterSeconds));
  if (oauthStyle) {
    res.status(429).json({
      error: "temporarily_unavailable",
      error_description: message,
      retry_after: retryAfterSeconds,
    });
    return;
  }
  res.status(429).json({
    jsonrpc: "2.0",
    id: null,
    error: {
      code: -32000,
      message,
    },
  });
}

function getClientKey(req: Request): string {
  const body = req.body as Record<string, unknown> | undefined;
  const rawClient =
    (typeof body?.client_id === "string" && body.client_id.trim()) ||
    (typeof req.query?.client_id === "string" && req.query.client_id.trim()) ||
    "";
  return rawClient ? sha256Hex(rawClient).slice(0, 32) : "missing";
}

function getRefreshTokenKey(req: Request): string | null {
  const body = req.body as Record<string, unknown> | undefined;
  if (body?.grant_type !== "refresh_token") return null;
  const rt = typeof body?.refresh_token === "string" ? body.refresh_token.trim() : "";
  return rt ? sha256Hex(rt).slice(0, 32) : null;
}

export const wellKnownIpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: MCP_RATE_LIMITS.wellKnownMaxPerMin,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === "OPTIONS",
  keyGenerator: (req) => `mcp-wk:${getRateLimitIp(req)}`,
  handler: (req, res) =>
    sendMcpRateLimited(req, res, 60 * 1000, "Too many discovery requests.", true),
  validate: { trustProxy: false, keyGeneratorIpFallback: false },
});

export const oauthRegisterIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: MCP_RATE_LIMITS.registerMaxPer15Min,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === "OPTIONS",
  keyGenerator: (req) => `mcp-reg:${getRateLimitIp(req)}`,
  handler: (req, res) =>
    sendMcpRateLimited(req, res, 15 * 60 * 1000, "Too many client registrations.", true),
  validate: { trustProxy: false, keyGeneratorIpFallback: false },
});

export const oauthAuthorizeIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: MCP_RATE_LIMITS.authorizeMaxPer15Min,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === "OPTIONS",
  keyGenerator: (req) => `mcp-authz:${getRateLimitIp(req)}`,
  handler: (req, res) =>
    sendMcpRateLimited(req, res, 15 * 60 * 1000, "Too many authorization requests.", true),
  validate: { trustProxy: false, keyGeneratorIpFallback: false },
});

// Generous IP safety valve for shared AI app egress IPs on /oauth/token
export const oauthTokenIpSafetyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: MCP_RATE_LIMITS.tokenIpSafetyMaxPerMin,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === "OPTIONS",
  keyGenerator: (req) => `mcp-tok-ip:${getRateLimitIp(req)}`,
  handler: (req, res) =>
    sendMcpRateLimited(req, res, 60 * 1000, "Token endpoint temporarily busy.", true),
  validate: { trustProxy: false, keyGeneratorIpFallback: false },
});

export const oauthTokenClientLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: MCP_RATE_LIMITS.tokenClientMaxPerMin,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === "OPTIONS",
  keyGenerator: (req) => `mcp-tok-cid:${getClientKey(req)}`,
  handler: (req, res) =>
    sendMcpRateLimited(req, res, 60 * 1000, "Too many token requests for this client.", true),
  validate: { trustProxy: false, keyGeneratorIpFallback: false },
});

export const oauthTokenRefreshLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: MCP_RATE_LIMITS.tokenRefreshMaxPerMin,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === "OPTIONS" || !getRefreshTokenKey(req),
  keyGenerator: (req) => `mcp-tok-rt:${getRefreshTokenKey(req)}`,
  handler: (req, res) =>
    sendMcpRateLimited(req, res, 60 * 1000, "Too many token refreshes.", true),
  validate: { trustProxy: false, keyGeneratorIpFallback: false },
});

// In-memory sliding window counters for verified MCP userId and unauth IP safety valve
interface WindowBucket {
  count: number;
  resetAt: number;
}

const mcpUserBuckets = new Map<string, WindowBucket>();
const mcpUserWriteBuckets = new Map<string, WindowBucket>();
const mcpUnauthIpBuckets = new Map<string, WindowBucket>();

function checkBucket(
  store: Map<string, WindowBucket>,
  key: string,
  max: number,
  windowMs: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  // Lazy sweep when map grows large
  if (store.size > 5000) {
    for (const [k, b] of store.entries()) {
      if (b.resetAt <= now) store.delete(k);
    }
  }
  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (existing.count >= max) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function checkMcpUserRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  return checkBucket(
    mcpUserBuckets,
    `u:${userId}`,
    MCP_RATE_LIMITS.mcpUserMaxPerMin,
    60 * 1000,
  );
}

export function checkMcpUnauthIpRateLimit(req: Request): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  return checkBucket(
    mcpUnauthIpBuckets,
    `ip:${getRateLimitIp(req)}`,
    MCP_RATE_LIMITS.mcpUnauthIpMaxPerMin,
    60 * 1000,
  );
}

export function checkMcpWriteRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  return checkBucket(
    mcpUserWriteBuckets,
    `uw:${userId}`,
    MCP_RATE_LIMITS.mcpWriteMaxPerMin,
    60 * 1000,
  );
}

export async function checkMcpWriteDailyCap(
  workspaceId: string,
  userId: string,
): Promise<{ allowed: boolean; used: number; max: number }> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({ cnt: sql<number>`CAST(COUNT(*) AS SIGNED)` })
    .from(mcpAuditLogs)
    .where(
      and(
        eq(mcpAuditLogs.workspaceId, workspaceId),
        eq(mcpAuditLogs.userId, userId),
        eq(mcpAuditLogs.actionType, "write"),
        eq(mcpAuditLogs.outcome, "ok"),
        gte(mcpAuditLogs.createdAt, since),
      ),
    );
  const used = Number(row?.cnt || 0);
  return {
    allowed: used < MCP_RATE_LIMITS.mcpWriteMaxPerDay,
    used,
    max: MCP_RATE_LIMITS.mcpWriteMaxPerDay,
  };
}

export function resetMcpMemoryBucketsForTesting(): void {
  mcpUserBuckets.clear();
  mcpUserWriteBuckets.clear();
  mcpUnauthIpBuckets.clear();
}
