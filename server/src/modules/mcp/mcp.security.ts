import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import type { Request } from "express";
import { stripLoneSurrogates } from "../../utils/safeText";

export const MCP_ACCESS_TOKEN_TTL_SECONDS = 60 * 60; // 60 minutes
export const MCP_REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const MCP_REFRESH_GRACE_WINDOW_MS = 15 * 1000; // 15s grace for retried refresh
export const MCP_AUTH_REQUEST_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MCP_AUTH_CODE_TTL_MS = 60 * 1000; // 60 seconds (single-use)
export const MCP_ALLOWED_SCOPES = ["mcp:read", "mcp:write"] as const;
export const MCP_DEFAULT_SCOPE = "mcp:read";
export const MCP_WRITE_SCOPE = "mcp:write";

const DEFAULT_ALLOWED_REDIRECT_HOSTS = ["claude.ai", "chatgpt.com"];

const PRODUCTION_API_BASE_URL = "https://taskflowapi.origincreativeagency.com";
const PRODUCTION_FRONTEND_BASE_URL = "https://taskflow.origincreativeagency.com";

// Control characters except \t (0x09), \n (0x0A), \r (0x0D)
const ASCII_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
// Unicode bidi override/isolate/directional formatting chars that can spoof text
const BIDI_OVERRIDE_RE = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export function isMcpGloballyEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return String(env.MCP_ENABLED ?? "").trim().toLowerCase() === "true";
}

export function isMcpWritesGloballyEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    isMcpGloballyEnabled(env) &&
    String(env.MCP_WRITES_ENABLED ?? "").trim().toLowerCase() === "true"
  );
}

export function getSupportedScopes(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  return isMcpWritesGloballyEnabled(env)
    ? ["mcp:read", "mcp:write"]
    : ["mcp:read"];
}

export function getMcpApiBaseUrl(req?: Request): string {
  const configured = String(
    process.env.MCP_API_BASE_URL || process.env.API_BASE_URL || "",
  )
    .trim()
    .replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    return PRODUCTION_API_BASE_URL;
  }
  if (req) {
    const proto =
      req.headers["x-forwarded-proto"]?.toString().split(",")[0].trim() ||
      req.protocol ||
      "http";
    const host =
      req.headers["x-forwarded-host"]?.toString().split(",")[0].trim() ||
      req.get("host") ||
      "localhost:5000";
    return `${proto}://${host}`.replace(/\/+$/, "");
  }
  return `http://localhost:${process.env.PORT || 5000}`;
}

export function getMcpFrontendBaseUrl(): string {
  const explicit = String(process.env.MCP_FRONTEND_URL || "")
    .trim()
    .replace(/\/+$/, "");
  if (explicit) return explicit;

  const fromFrontendEnv = String(process.env.FRONTEND_URL || "")
    .split(",")[0]
    ?.trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/\/+$/, "");
  if (fromFrontendEnv) return fromFrontendEnv;

  return process.env.NODE_ENV === "production"
    ? PRODUCTION_FRONTEND_BASE_URL
    : "http://localhost:5173";
}

export function getMcpResourceUrl(req?: Request): string {
  return `${getMcpApiBaseUrl(req)}/mcp`;
}

export function getAllowedRedirectHosts(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const rawExtra = String(env.MCP_ALLOWED_REDIRECT_HOSTS || "").trim();
  const extras = rawExtra
    ? rawExtra
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean)
    : [];
  return Array.from(new Set([...DEFAULT_ALLOWED_REDIRECT_HOSTS, ...extras]));
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function computePkceS256Challenge(codeVerifier: string): string {
  return crypto.createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
}

export function verifyPkceS256(
  codeVerifier: string,
  expectedChallenge: string,
): boolean {
  if (!codeVerifier || !expectedChallenge) return false;
  // RFC 7636 verifier length: 43-128 chars, unreserved ASCII characters
  if (codeVerifier.length < 43 || codeVerifier.length > 128) return false;
  if (!/^[A-Za-z0-9\-._~]+$/.test(codeVerifier)) return false;

  const actual = computePkceS256Challenge(codeVerifier);
  const aBuf = Buffer.from(actual, "utf8");
  const bBuf = Buffer.from(expectedChallenge, "utf8");
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function formatRedirectUriForLog(rawUri: string): string {
  try {
    const parsed = new URL(rawUri);
    // Log strictly origin + pathname ONLY — never query, hash, or embedded secrets
    return `${parsed.origin}${parsed.pathname}`.slice(0, 240);
  } catch {
    return "<unparseable-redirect-uri>";
  }
}

export function logRejectedRedirectUri(reason: string, rawUri: string): void {
  const safeTarget = formatRedirectUriForLog(rawUri);
  console.warn(
    `[MCP_REDIRECT_REJECTED] reason=${reason} target=${safeTarget}`,
  );
}

export function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower === "::1";
}

function hostMatchesAllowlist(hostname: string, allowlist: string[]): boolean {
  const lower = hostname.toLowerCase();
  for (const pattern of allowlist) {
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1); // ".example.com"
      if (lower.endsWith(suffix) && lower.length > suffix.length) {
        return true;
      }
    } else if (lower === pattern) {
      return true;
    }
  }
  return false;
}

export function validateRedirectUri(
  rawUri: string,
  env: NodeJS.ProcessEnv = process.env,
): { ok: true; normalized: string; host: string; isLoopback: boolean } | { ok: false; reason: string } {
  if (typeof rawUri !== "string" || rawUri.trim() === "" || rawUri.length > 512) {
    logRejectedRedirectUri("invalid_length", String(rawUri || ""));
    return { ok: false, reason: "Redirect URI is missing or too long." };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUri);
  } catch {
    logRejectedRedirectUri("invalid_url", rawUri);
    return { ok: false, reason: "Redirect URI is not a valid URL." };
  }

  if (parsed.hash) {
    logRejectedRedirectUri("fragment_not_allowed", rawUri);
    return { ok: false, reason: "Redirect URI must not contain a fragment." };
  }

  if (parsed.username || parsed.password) {
    logRejectedRedirectUri("userinfo_not_allowed", rawUri);
    return { ok: false, reason: "Redirect URI must not contain credentials." };
  }

  const isLoopback = isLoopbackHostname(parsed.hostname);
  if (isLoopback) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      logRejectedRedirectUri("loopback_scheme", rawUri);
      return { ok: false, reason: "Loopback redirect URI must use http or https." };
    }
    return {
      ok: true,
      normalized: parsed.toString(),
      host: parsed.hostname.toLowerCase(),
      isLoopback: true,
    };
  }

  if (parsed.protocol !== "https:") {
    logRejectedRedirectUri("non_https", rawUri);
    return { ok: false, reason: "Redirect URI must use https." };
  }

  const allowlist = getAllowedRedirectHosts(env);
  if (!hostMatchesAllowlist(parsed.hostname, allowlist)) {
    logRejectedRedirectUri("host_not_allowlisted", rawUri);
    return {
      ok: false,
      reason: `Redirect host "${parsed.hostname}" is not in the allowed list.`,
    };
  }

  return {
    ok: true,
    normalized: parsed.toString(),
    host: parsed.hostname.toLowerCase(),
    isLoopback: false,
  };
}

export function normalizeScopes(
  rawScope?: string | null,
  includeWriteIfAllowed: boolean = isMcpWritesGloballyEnabled(),
): string[] {
  if (!rawScope || typeof rawScope !== "string") return [MCP_DEFAULT_SCOPE];
  const requested = rawScope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (requested.length === 0) return [MCP_DEFAULT_SCOPE];
  const allowed = includeWriteIfAllowed ? ["mcp:read", "mcp:write"] : ["mcp:read"];
  const granted = requested.filter((s) => allowed.includes(s));
  if (granted.length === 0) return [MCP_DEFAULT_SCOPE];
  // Always include mcp:read whenever mcp:write is granted
  const set = new Set(granted);
  set.add(MCP_DEFAULT_SCOPE);
  return Array.from(set);
}

export function hasOnlyUnsupportedScopes(rawScope?: string | null): boolean {
  if (!rawScope || rawScope.trim() === "") return false;
  const requested = rawScope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (requested.length === 0) return false;
  return requested.every(
    (s) => !(MCP_ALLOWED_SCOPES as readonly string[]).includes(s),
  );
}

/**
 * Strip lone surrogates, ASCII control chars (keeping \n/\r/\t),
 * and Unicode bidi override/isolate chars from user-authored text
 * before returning it to AI clients.
 */
export function sanitizeUntrustedText(
  value: string | null | undefined,
  maxLength?: number,
): string | null {
  if (value === null || value === undefined) return null;
  let cleaned = stripLoneSurrogates(String(value))
    .replace(ASCII_CTRL_RE, "")
    .replace(BIDI_OVERRIDE_RE, "");
  if (typeof maxLength === "number" && maxLength > 0 && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength) + "…";
  }
  return cleaned;
}

export function sanitizeClientName(raw: unknown, fallback = "AI App"): string {
  const cleaned = sanitizeUntrustedText(
    typeof raw === "string" ? raw : "",
    120,
  )?.trim();
  return cleaned || fallback;
}

/**
 * Check whether an IPv4 or IPv6 address belongs to private, loopback,
 * link-local, CGNAT, multicast, or unspecified ranges.
 */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 (::ffff:a.b.c.d)
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIp(mapped);
    }
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // fc00::/7 ULA
    if (ip.startsWith("ff")) return true; // multicast
    if (ip.startsWith("2001:db8:")) return true; // documentation
    return false;
  }

  return true;
}

export function isCimdClientId(clientId: string): boolean {
  if (!clientId || clientId.length > 512) return false;
  try {
    const parsed = new URL(clientId);
    return parsed.protocol === "https:" && parsed.pathname !== "/" && parsed.pathname !== "";
  } catch {
    return false;
  }
}

/**
 * Validate a CIMD client_id URL and ensure its resolved DNS records
 * are all public unicast IPs (blocks SSRF to localhost/internal/metadata IPs).
 */
export async function assertSafeCimdUrl(
  clientId: string,
  lookupFn: (hostname: string) => Promise<Array<{ address: string }>> = (host) =>
    dns.lookup(host, { all: true, verbatim: true }),
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(clientId);
  } catch {
    throw new Error("CIMD client_id must be a valid HTTPS URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("CIMD client_id must use HTTPS.");
  }
  if (parsed.port && parsed.port !== "443") {
    throw new Error("CIMD client_id must use standard HTTPS port 443.");
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error("CIMD client_id must not contain credentials or fragments.");
  }
  if (!parsed.pathname || parsed.pathname === "/") {
    throw new Error("CIMD client_id must include a path component.");
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) !== 0 || isLoopbackHostname(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("CIMD client_id host is not permitted.");
  }

  const records = await lookupFn(host);
  if (!records || records.length === 0) {
    throw new Error("CIMD client_id host could not be resolved.");
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error("CIMD client_id resolves to a private or reserved IP address.");
    }
  }
  return parsed;
}
