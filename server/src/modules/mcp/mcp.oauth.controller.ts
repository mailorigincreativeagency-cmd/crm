import type { NextFunction, Request, Response } from "express";
import { getRateLimitIp } from "../../middlewares/rateLimit.middleware";
import { AppError } from "../../utils/AppError";
import {
  getMcpApiBaseUrl,
  getMcpResourceUrl,
  getSupportedScopes,
  isMcpGloballyEnabled,
} from "./mcp.security";
import { mcpOAuthService, OAuthProtocolError } from "./mcp.oauth.service";
import { mcpSettingsService } from "./mcp.settings.service";

function handleOAuthError(err: unknown, res: Response): void {
  if (err instanceof OAuthProtocolError) {
    res.status(err.statusCode).json({
      error: err.oauthError,
      error_description: err.message,
    });
    return;
  }
  console.error("[MCP_OAUTH_ERROR]", (err as any)?.message || err);
  res.status(500).json({
    error: "server_error",
    error_description: "Unexpected authorization server error.",
  });
}

export class McpOAuthController {
  /**
   * RFC 9728 OAuth Protected Resource Metadata.
   * Contains a single authorization_servers entry.
   */
  getProtectedResourceMetadata(req: Request, res: Response): void {
    if (!isMcpGloballyEnabled()) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const apiBase = getMcpApiBaseUrl(req);
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({
      resource: getMcpResourceUrl(req),
      authorization_servers: [apiBase],
      bearer_methods_supported: ["header"],
      scopes_supported: getSupportedScopes(),
      resource_name: "Origin CRM MCP",
    });
  }

  /**
   * RFC 8414 OAuth Authorization Server Metadata.
   */
  getAuthorizationServerMetadata(req: Request, res: Response): void {
    if (!isMcpGloballyEnabled()) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const apiBase = getMcpApiBaseUrl(req);
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({
      issuer: apiBase,
      authorization_endpoint: `${apiBase}/oauth/authorize`,
      token_endpoint: `${apiBase}/oauth/token`,
      registration_endpoint: `${apiBase}/oauth/register`,
      revocation_endpoint: `${apiBase}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      scopes_supported: getSupportedScopes(),
      client_id_metadata_document_supported: true,
    });
  }

  async register(req: Request, res: Response): Promise<void> {
    try {
      const result = await mcpOAuthService.registerClient(
        (req.body || {}) as Record<string, unknown>,
        getRateLimitIp(req),
      );
      res.status(201).json(result);
    } catch (err) {
      handleOAuthError(err, res);
    }
  }

  async authorize(req: Request, res: Response): Promise<void> {
    try {
      const { redirectToConsent } = await mcpOAuthService.createAuthRequest(
        req.query as Record<string, unknown>,
        getRateLimitIp(req),
      );
      res.redirect(302, redirectToConsent);
    } catch (err) {
      handleOAuthError(err, res);
    }
  }

  async token(req: Request, res: Response): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    try {
      const result = await mcpOAuthService.handleTokenEndpoint(
        (req.body || {}) as Record<string, unknown>,
        getRateLimitIp(req),
      );
      res.status(200).json(result);
    } catch (err) {
      handleOAuthError(err, res);
    }
  }

  async revoke(req: Request, res: Response): Promise<void> {
    res.setHeader("Cache-Control", "no-store");
    try {
      const token =
        typeof req.body?.token === "string" ? req.body.token : "";
      await mcpOAuthService.revokeRawToken(token, getRateLimitIp(req));
      res.status(200).json({ revoked: true });
    } catch (err) {
      handleOAuthError(err, res);
    }
  }

  // ==================== WEB-APP AUTHENTICATED ROUTES (/api/mcp/*) ====================

  async getConsent(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const reqId = String(req.params.reqId || "");
      const data = await mcpOAuthService.getConsentDetails(reqId, req.user.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async decideConsent(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const reqId = String(req.params.reqId || "");
      const approve = Boolean(req.body?.approve);
      const allowWrite = Boolean(req.body?.allowWrite);
      const workspaceId =
        typeof req.body?.workspaceId === "string"
          ? req.body.workspaceId
          : req.user.workspaceId;
      const result = await mcpOAuthService.decideConsent(
        reqId,
        req.user.id,
        { approve, workspaceId, allowWrite },
        getRateLimitIp(req),
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async listConnections(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const isAdmin = req.user.permissions.includes("user_management");
      const data = await mcpOAuthService.listConnections(
        req.user.workspaceId,
        req.user.id,
        isAdmin,
      );
      res.json({ success: true, data, isAdmin });
    } catch (err) {
      next(err);
    }
  }

  async disconnectConnection(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const isAdmin = req.user.permissions.includes("user_management");
      const id = String(req.params.id || "");
      await mcpOAuthService.disconnectConnection(
        req.user.workspaceId,
        id,
        req.user.id,
        isAdmin,
        getRateLimitIp(req),
      );
      res.json({ success: true, message: "AI app disconnected." });
    } catch (err) {
      next(err);
    }
  }

  async getSettings(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const data = await mcpSettingsService.getSettings(req.user.workspaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async updateSettings(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const patch: {
        mcpEnabled?: boolean;
        allowTaskComments?: boolean;
        writesEnabled?: boolean;
      } = {};
      if (typeof req.body?.mcpEnabled === "boolean") {
        patch.mcpEnabled = req.body.mcpEnabled;
      }
      if (typeof req.body?.allowTaskComments === "boolean") {
        patch.allowTaskComments = req.body.allowTaskComments;
      }
      if (typeof req.body?.writesEnabled === "boolean") {
        patch.writesEnabled = req.body.writesEnabled;
      }
      const data = await mcpSettingsService.updateSettings(
        req.user.workspaceId,
        req.user.id,
        patch,
        getRateLimitIp(req),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}

export const mcpOAuthController = new McpOAuthController();
