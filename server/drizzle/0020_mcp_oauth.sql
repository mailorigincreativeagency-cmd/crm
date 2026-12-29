-- Migration 0020: Stage 1 MCP OAuth 2.1 + PKCE, Settings & Audit Logs
-- Compatible with MariaDB 10.11 and MySQL 8.0.
-- Foreign-key columns linking to live latin1_swedish_ci tables
-- (workspaces.id, users.id) match latin1_swedish_ci;
-- new IDs, names, and metadata columns use utf8mb4_unicode_ci.
-- client_id_hash char(64) keeps unique keys well under InnoDB index limits
-- even for long HTTPS CIMD client_id URLs.

CREATE TABLE IF NOT EXISTS `mcp_settings` (
  `workspace_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `mcp_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `allow_task_comments` tinyint(1) NOT NULL DEFAULT 0,
  `updated_by_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`workspace_id`),
  CONSTRAINT `fk_mcpset_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcpset_upd` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_oauth_clients` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_id_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `client_id` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_kind` enum('cimd','dcr','manual') NOT NULL DEFAULT 'dcr',
  `redirect_uris` json NOT NULL,
  `is_verified` tinyint(1) NOT NULL DEFAULT 0,
  `registered_ip` varchar(45) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `last_used_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_clients_cidhash_unique` (`client_id_hash`),
  KEY `mcp_clients_kind_created_idx` (`client_kind`, `created_at`),
  KEY `mcp_clients_last_used_idx` (`last_used_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_auth_requests` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_id` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_id_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `client_name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_kind` enum('cimd','dcr','manual') NOT NULL DEFAULT 'dcr',
  `redirect_uri` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `code_challenge` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `code_challenge_method` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `scope` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `state` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `resource` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('PENDING','APPROVED','DENIED','EXPIRED') NOT NULL DEFAULT 'PENDING',
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `mcp_ar_expires_idx` (`expires_at`),
  KEY `mcp_ar_cidhash_idx` (`client_id_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_auth_codes` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `code_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token_family_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `workspace_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `user_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `client_id_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `client_id` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `redirect_uri` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `code_challenge` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `scope` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `resource` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `used_at` timestamp NULL DEFAULT NULL,
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_ac_hash_unique` (`code_hash`),
  KEY `mcp_ac_family_idx` (`token_family_id`),
  KEY `mcp_ac_expires_idx` (`expires_at`),
  CONSTRAINT `fk_mcpac_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcpac_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_tokens` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `token_family_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `access_token_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `refresh_token_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `workspace_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `user_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `client_id_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `client_id` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `client_name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `scope` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `resource` varchar(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `access_expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `refresh_expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_used_at` timestamp NULL DEFAULT NULL,
  `rotated_at` timestamp NULL DEFAULT NULL,
  `grace_retry_used` tinyint(1) NOT NULL DEFAULT 0,
  `revoked_at` timestamp NULL DEFAULT NULL,
  `revoke_reason` varchar(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_tok_access_unique` (`access_token_hash`),
  UNIQUE KEY `mcp_tok_refresh_unique` (`refresh_token_hash`),
  KEY `mcp_tok_family_idx` (`token_family_id`),
  KEY `mcp_tok_ws_user_idx` (`workspace_id`, `user_id`),
  KEY `mcp_tok_user_idx` (`user_id`),
  CONSTRAINT `fk_mcptok_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcptok_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_audit_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci DEFAULT NULL,
  `user_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci DEFAULT NULL,
  `client_id_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `ai_app_name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `tool_name` varchar(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `action_type` enum('oauth','read','write') NOT NULL DEFAULT 'read',
  `entity_type` varchar(50) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `entity_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outcome` enum('ok','replayed','denied','ambiguous','rate_limited','error') NOT NULL DEFAULT 'ok',
  `details` json DEFAULT NULL,
  `ip_address` varchar(45) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `mcp_aud_ws_created_idx` (`workspace_id`, `created_at`),
  KEY `mcp_aud_user_created_idx` (`user_id`, `created_at`),
  KEY `mcp_aud_tool_outcome_idx` (`tool_name`, `outcome`, `created_at`),
  CONSTRAINT `fk_mcpaud_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_mcpaud_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
