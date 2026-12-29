-- Rollback Migration 0021: Stage 2 MCP Write Actions & Atomic Idempotency
-- Safe to run via phpMyAdmin. Existing TaskFlow tables and Stage 1 MCP tables remain intact.

DROP TABLE IF EXISTS `mcp_idempotency_keys`;

ALTER TABLE `mcp_settings`
  DROP COLUMN `writes_enabled`;
