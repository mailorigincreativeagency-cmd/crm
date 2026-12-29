-- Migration 0023: Expand mcp_auth_requests.state from VARCHAR(512) to TEXT (utf8mb4)
-- Some OAuth 2.1 clients (e.g. Gemini) send state values longer than 512 characters.
-- Compatible with MariaDB 10.11 and MySQL 8.0.

ALTER TABLE `mcp_auth_requests`
  MODIFY COLUMN `state` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL;
