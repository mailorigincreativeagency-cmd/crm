import type { Request } from "express";
import rateLimit from "express-rate-limit";
import { verifyAccessToken } from "../utils/jwt";

let loggedProxyIpWarning = false;

/**
 * Reset one-time warning flag (for automated tests only).
 */
export function resetProxyIpWarningForTesting(): void {
  loggedProxyIpWarning = false;
}

/**
 * Resolve verified user ID from Bearer token ONLY if cryptographically valid
 * and not expired. Never trusts unverified payloads or arbitrary headers.
 */
export function getVerifiedUserId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const decoded = verifyAccessToken(token) as { userId?: unknown } | null;
    if (decoded && typeof decoded.userId === "string" && decoded.userId.length > 0) {
      return decoded.userId;
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeIp(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (trimmed.startsWith("::ffff:")) {
    return trimmed.slice(7);
  }
  return trimmed;
}

export function isLoopbackOrProxyIp(ip: string): boolean {
  if (!ip) return true;
  if (ip === "127.0.0.1" || ip === "::1" || ip === "localhost" || ip === "unknown") {
    return true;
  }
  if (/^10\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  return false;
}

/**
 * Trust-proxy-aware IP for anonymous / auth endpoints.
 * Strictly uses Express's `req.ip` (which obeys `app.set("trust proxy", 1)` and
 * selects the right-most untrusted entry in X-Forwarded-For so clients cannot
 * spoof a left-most X-Forwarded-For header). Falls back ONLY to the socket
 * remoteAddress — never directly to raw X-Forwarded-For.
 *
 * Logs a single warning per process start in production if the resolved IP is
 * empty, loopback, or a private/proxy address.
 */
export function getRateLimitIp(req: Request): string {
  const ip = normalizeIp(req.ip || req.socket?.remoteAddress || "");

  if (
    process.env.NODE_ENV === "production" &&
    !loggedProxyIpWarning &&
    isLoopbackOrProxyIp(ip)
  ) {
    loggedProxyIpWarning = true;
    console.warn(
      `[RATE_LIMIT_PROXY_WARNING] Resolved client IP "${ip || "empty"}" appears to be empty, loopback, or a private proxy address. Verify Express "trust proxy" and proxy forwarding headers under Phusion Passenger.`,
    );
  }

  return ip || "unknown";
}

function isMcpProtocolPath(req: Request): boolean {
  const p = req.path || "";
  return (
    p === "/mcp" ||
    p.startsWith("/mcp/") ||
    p === "/authorize" ||
    p === "/token" ||
    p === "/register" ||
    p === "/revoke" ||
    p.startsWith("/oauth/") ||
    p.startsWith("/.well-known/oauth-")
  );
}

function skipPreflightAndHealth(req: Request): boolean {
  return req.method === "OPTIONS" || req.path === "/health" || isMcpProtocolPath(req);
}

function sendRateLimitResponse(req: Request, res: any, windowMs: number, message: string) {
  const resetTime = (req as any).rateLimit?.resetTime as Date | undefined;
  const retryAfterSeconds = resetTime
    ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
    : Math.ceil(windowMs / 1000);

  res.setHeader("Retry-After", String(retryAfterSeconds));
  res.status(429).json({
    success: false,
    message,
    error: {
      code: "RATE_LIMITED",
      message,
      retryAfterSeconds,
    },
  });
}

const AUTHENTICATED_WINDOW_MS = 60 * 1000;
const AUTHENTICATED_MAX = 300; // per verified user ID per minute

const ANONYMOUS_WINDOW_MS = 60 * 1000;
const ANONYMOUS_MAX = 60; // per IP per minute

/**
 * Tiered API rate limiter:
 * - OPTIONS preflights & /health are never counted.
 * - Verified signed-in users are limited per verified userId (300/min), so
 *   coworkers sharing an office/proxy IP do not throttle each other.
 * - Anonymous/unauthenticated/invalid-token requests stay strictly limited per IP (60/min).
 */
export const authenticatedUserLimiter = rateLimit({
  windowMs: AUTHENTICATED_WINDOW_MS,
  max: AUTHENTICATED_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => skipPreflightAndHealth(req) || !getVerifiedUserId(req),
  keyGenerator: (req) => `user:${getVerifiedUserId(req)}`,
  handler: (req, res) =>
    sendRateLimitResponse(
      req,
      res,
      AUTHENTICATED_WINDOW_MS,
      "Too many requests. Please wait a moment and try again.",
    ),
  validate: {
    trustProxy: false,
    keyGeneratorIpFallback: false,
  },
});

export const anonymousIpLimiter = rateLimit({
  windowMs: ANONYMOUS_WINDOW_MS,
  max: ANONYMOUS_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => skipPreflightAndHealth(req) || Boolean(getVerifiedUserId(req)),
  keyGenerator: (req) => `ip:${getRateLimitIp(req)}`,
  handler: (req, res) =>
    sendRateLimitResponse(
      req,
      res,
      ANONYMOUS_WINDOW_MS,
      "Too many requests. Please wait a minute and try again.",
    ),
  validate: {
    trustProxy: false,
    keyGeneratorIpFallback: false,
  },
});

export function createStrictAuthLimiter() {
  const windowMs = 15 * 60 * 1000;
  return rateLimit({
    windowMs,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.method === "OPTIONS",
    keyGenerator: (req) => `auth:${getRateLimitIp(req)}`,
    handler: (req, res) =>
      sendRateLimitResponse(
        req,
        res,
        windowMs,
        "Too many attempts, please try again later.",
      ),
    validate: {
      trustProxy: false,
      keyGeneratorIpFallback: false,
    },
  });
}

export const RATE_LIMIT_CONFIG = {
  authenticatedMax: AUTHENTICATED_MAX,
  authenticatedWindowMs: AUTHENTICATED_WINDOW_MS,
  anonymousMax: ANONYMOUS_MAX,
  anonymousWindowMs: ANONYMOUS_WINDOW_MS,
  strictAuthMax: 10,
  strictAuthWindowMs: 15 * 60 * 1000,
};
