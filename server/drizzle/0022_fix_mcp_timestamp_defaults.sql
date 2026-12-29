-- Migration 0022: Fix implicit ON UPDATE CURRENT_TIMESTAMP on MCP & cron_locks TIMESTAMP NOT NULL columns
-- Compatible with MariaDB 10.11 (where explicit_defaults_for_timestamp = OFF by default)
-- and MySQL 8.0.
-- Without an explicit DEFAULT, MariaDB promotes the FIRST TIMESTAMP NOT NULL column in a
-- table to DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, which silently overwrites
-- mcp_tokens.access_expires_at to NOW() whenever last_used_at is updated (30s after connect),
-- and resets cron_locks.locked_until whenever last_run_at/last_status is updated.

ALTER TABLE `mcp_tokens`
  MODIFY COLUMN `access_expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY COLUMN `refresh_expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `mcp_auth_requests`
  MODIFY COLUMN `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `mcp_auth_codes`
  MODIFY COLUMN `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `mcp_idempotency_keys`
  MODIFY COLUMN `locked_until` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  MODIFY COLUMN `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE `cron_locks`
  MODIFY COLUMN `locked_until` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP;
