-- Rollback Migration 0020: Stage 1 MCP OAuth 2.1 + PKCE, Settings & Audit Logs
-- Safe to run via phpMyAdmin. Existing TaskFlow tables are completely untouched.

DROP TABLE IF EXISTS `mcp_audit_logs`;
DROP TABLE IF EXISTS `mcp_tokens`;
DROP TABLE IF EXISTS `mcp_auth_codes`;
DROP TABLE IF EXISTS `mcp_auth_requests`;
DROP TABLE IF EXISTS `mcp_oauth_clients`;
DROP TABLE IF EXISTS `mcp_settings`;
