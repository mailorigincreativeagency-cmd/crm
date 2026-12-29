-- Migration 0021: Stage 2 MCP Write Actions & Atomic Idempotency
-- Compatible with MariaDB 10.11 and MySQL 8.0.
-- Foreign-key columns linking to live latin1_swedish_ci tables
-- (workspaces.id, users.id) match latin1_swedish_ci.

ALTER TABLE `mcp_settings`
  ADD COLUMN `writes_enabled` tinyint(1) NOT NULL DEFAULT 0 AFTER `allow_task_comments`;

CREATE TABLE IF NOT EXISTS `mcp_idempotency_keys` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `workspace_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `user_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `tool_name` varchar(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_key_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `status` enum('IN_PROGRESS','SUCCEEDED','FAILED','STUCK_NEEDS_CHECK') NOT NULL DEFAULT 'IN_PROGRESS',
  `response_json` json DEFAULT NULL,
  `entity_type` varchar(50) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `entity_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `error_message` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `locked_until` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_idem_unique` (`workspace_id`, `user_id`, `tool_name`, `request_key_hash`),
  KEY `mcp_idem_expires_idx` (`expires_at`),
  KEY `mcp_idem_status_lock_idx` (`status`, `locked_until`),
  CONSTRAINT `fk_mcpidem_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcpidem_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
