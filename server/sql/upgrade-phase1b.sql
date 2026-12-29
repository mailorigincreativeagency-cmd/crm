-- ============================================================================
-- Origin CRM — Phase 1B Upgrade SQL (MariaDB 10.11 & MySQL 8.0 compatible)
-- Run via phpMyAdmin AFTER baseline.sql + upgrade-phase1a.sql.
-- Safe to run on an existing Origin CRM database.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- 1. Widen leads.status for custom lead stages + add custom_fields_json
ALTER TABLE `leads`
  MODIFY COLUMN `status` varchar(64) NOT NULL DEFAULT 'NEW';

-- MariaDB 10.11 supports ADD COLUMN IF NOT EXISTS
ALTER TABLE `leads`
  ADD COLUMN IF NOT EXISTS `custom_fields_json` json NULL AFTER `status`;

-- 2. Persist import error reports in DB (multi-process Passenger / restart safe)
ALTER TABLE `crm_import_logs`
  ADD COLUMN IF NOT EXISTS `error_report_csv` longtext NULL AFTER `status`,
  ADD COLUMN IF NOT EXISTS `error_report_expires_at` timestamp NULL DEFAULT NULL AFTER `error_report_csv`;

-- 3. DB-backed import upload sessions (multi-process Passenger / restart safe)
CREATE TABLE IF NOT EXISTS `crm_import_sessions` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `file_type` enum('CSV','XLSX') NOT NULL,
  `headers_json` json NOT NULL,
  `rows_json` longtext NOT NULL,
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_import_sessions_expires` (`expires_at`),
  KEY `idx_crm_import_sessions_ws_user` (`workspace_id`, `user_id`),
  CONSTRAINT `fk_crm_import_sessions_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_import_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Round-robin assignment rules & logs
CREATE TABLE IF NOT EXISTS `crm_assignment_rules` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `match_source` varchar(40) NULL,
  `match_service` varchar(150) NULL,
  `match_city` varchar(120) NULL,
  `assignee_ids_json` json NOT NULL,
  `cursor_index` int NOT NULL DEFAULT 0,
  `priority` int NOT NULL DEFAULT 0,
  `fallback_unassigned` tinyint(1) NOT NULL DEFAULT 1,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_assign_rules_ws_prio` (`workspace_id`, `priority`),
  CONSTRAINT `fk_crm_assign_rules_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_assign_rules_creator` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_assignment_logs` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `lead_id` varchar(36) NULL,
  `rule_id` varchar(36) NULL,
  `assigned_to_id` varchar(36) NULL,
  `reason` varchar(255) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_assign_logs_ws_created` (`workspace_id`, `created_at`),
  CONSTRAINT `fk_crm_assign_logs_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_assign_logs_lead` FOREIGN KEY (`lead_id`) REFERENCES `leads` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_crm_assign_logs_rule` FOREIGN KEY (`rule_id`) REFERENCES `crm_assignment_rules` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_crm_assign_logs_user` FOREIGN KEY (`assigned_to_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Custom lead stages
CREATE TABLE IF NOT EXISTS `crm_lead_stages` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `slug` varchar(64) NOT NULL,
  `label` varchar(100) NOT NULL,
  `color` varchar(20) NULL,
  `position` int NOT NULL DEFAULT 0,
  `is_default` tinyint(1) NOT NULL DEFAULT 0,
  `is_converted` tinyint(1) NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_lead_stages_ws_slug` (`workspace_id`, `slug`),
  KEY `idx_crm_lead_stages_ws_pos` (`workspace_id`, `position`),
  CONSTRAINT `fk_crm_lead_stages_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Custom fields for leads
CREATE TABLE IF NOT EXISTS `crm_custom_fields` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `entity_type` enum('LEAD') NOT NULL DEFAULT 'LEAD',
  `field_key` varchar(64) NOT NULL,
  `label` varchar(120) NOT NULL,
  `field_type` enum('TEXT','NUMBER','DATE','DROPDOWN') NOT NULL,
  `options_json` json NULL,
  `is_required` tinyint(1) NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `position` int NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_custom_fields_ws_key` (`workspace_id`, `entity_type`, `field_key`),
  KEY `idx_crm_custom_fields_ws_pos` (`workspace_id`, `position`),
  CONSTRAINT `fk_crm_custom_fields_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. PII-free privacy erasure logs
CREATE TABLE IF NOT EXISTS `crm_erasure_logs` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `entity_type` enum('LEAD','CONTACT') NOT NULL,
  `entity_ref_hash` varchar(64) NOT NULL,
  `actor_id` varchar(36) NULL,
  `reason` varchar(255) NULL,
  `summary_json` json NULL,
  `erased_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_erasure_logs_ws_erased` (`workspace_id`, `erased_at`),
  CONSTRAINT `fk_crm_erasure_logs_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_erasure_logs_actor` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
