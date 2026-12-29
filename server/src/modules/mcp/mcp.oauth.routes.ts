import express, { Router } from "express";
import cors from "cors";
import {
  authenticate,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";
import {
  oauthAuthorizeIpLimiter,
  oauthRegisterIpLimiter,
  oauthTokenClientLimiter,
  oauthTokenIpSafetyLimiter,
  oauthTokenRefreshLimiter,
  wellKnownIpLimiter,
} from "./mcp.rateLimit";
import { mcpOAuthController } from "./mcp.oauth.controller";
import { handleMcpRequest } from "./mcp.server";

// Route-scoped CORS for OAuth discovery, OAuth endpoints, and /mcp ONLY.
// Bearer-only (credentials: false) so cookies are never sent cross-origin to AI apps.
const mcpProtocolCors = cors({
  origin: "*",
  credentials: false,
  methods: ["GET", "POST", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "Accept",
    "MCP-Protocol-Version",
    "Mcp-Session-Id",
  ],
  exposedHeaders: ["WWW-Authenticate", "Retry-After", "Mcp-Session-Id"],
  optionsSuccessStatus: 204,
});

const smallJsonParser = express.json({ limit: "256kb" });
const smallFormParser = express.urlencoded({ extended: false, limit: "64kb" });

/**
 * Protocol-level router mounted BEFORE the web app's strict CORS, 50mb body parser,
 * and web rate limiters.
 */
export function createMcpProtocolRouter(): Router {
  const router = Router();

  router.options(
    [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/mcp",
      "/oauth/register",
      "/oauth/authorize",
      "/oauth/token",
      "/oauth/revoke",
      "/register",
      "/authorize",
      "/token",
      "/revoke",
      "/mcp",
    ],
    mcpProtocolCors,
  );

  // RFC 9728 & RFC 8414 discovery (root + path-inserted /mcp variants)
  router.get(
    [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ],
    mcpProtocolCors,
    wellKnownIpLimiter,
    (req, res) => mcpOAuthController.getProtectedResourceMetadata(req, res),
  );
  router.get(
    [
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/mcp",
    ],
    mcpProtocolCors,
    wellKnownIpLimiter,
    (req, res) => mcpOAuthController.getAuthorizationServerMetadata(req, res),
  );

  // OAuth 2.1 + PKCE endpoints (canonical /oauth/* + root fallback aliases for MCP clients)
  router.post(
    ["/oauth/register", "/register"],
    mcpProtocolCors,
    oauthRegisterIpLimiter,
    smallJsonParser,
    (req, res) => void mcpOAuthController.register(req, res),
  );
  router.get(
    ["/oauth/authorize", "/authorize"],
    mcpProtocolCors,
    oauthAuthorizeIpLimiter,
    (req, res) => void mcpOAuthController.authorize(req, res),
  );
  router.post(
    ["/oauth/token", "/token"],
    mcpProtocolCors,
    smallFormParser,
    smallJsonParser,
    oauthTokenIpSafetyLimiter,
    oauthTokenClientLimiter,
    oauthTokenRefreshLimiter,
    (req, res) => void mcpOAuthController.token(req, res),
  );
  router.post(
    ["/oauth/revoke", "/revoke"],
    mcpProtocolCors,
    smallFormParser,
    smallJsonParser,
    oauthTokenIpSafetyLimiter,
    (req, res) => void mcpOAuthController.revoke(req, res),
  );

  // MCP Streamable HTTP endpoint (stateless)
  router.all(
    "/mcp",
    mcpProtocolCors,
    smallJsonParser,
    (req, res) => void handleMcpRequest(req, res),
  );

  return router;
}

/**
 * Web-app authenticated management router mounted at /api/mcp
 * UNDER the web app's strict cors(corsOptions) and global rate limiters.
 */
export function createMcpApiRouter(): Router {
  const router = Router();
  router.use(authenticate, requireInternalUser);

  router.get("/consent/:reqId", (req, res, next) =>
    mcpOAuthController.getConsent(req, res, next),
  );
  router.post("/consent/:reqId/decision", (req, res, next) =>
    mcpOAuthController.decideConsent(req, res, next),
  );

  router.get("/connections", (req, res, next) =>
    mcpOAuthController.listConnections(req, res, next),
  );
  router.delete("/connections/:id", (req, res, next) =>
    mcpOAuthController.disconnectConnection(req, res, next),
  );

  router.get(
    "/settings",
    requirePermission("user_management"),
    (req, res, next) => mcpOAuthController.getSettings(req, res, next),
  );
  router.patch(
    "/settings",
    requirePermission("user_management"),
    (req, res, next) => mcpOAuthController.updateSettings(req, res, next),
  );

  return router;
}
