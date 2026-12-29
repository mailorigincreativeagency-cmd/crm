-- ============================================================================
-- Origin CRM — Phase 1A Upgrade SQL (MariaDB 10.11 & MySQL 8.0 compatible)
-- Run via phpMyAdmin on an existing Origin CRM database (after baseline.sql).
-- Fully idempotent (uses CREATE TABLE IF NOT EXISTS).
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS `crm_import_logs` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NULL,
  `file_name` varchar(255) NOT NULL,
  `file_type` enum('CSV','XLSX') NOT NULL,
  `duplicate_mode` enum('SKIP','UPDATE') NOT NULL DEFAULT 'SKIP',
  `total_rows` int NOT NULL DEFAULT 0,
  `imported_count` int NOT NULL DEFAULT 0,
  `updated_count` int NOT NULL DEFAULT 0,
  `skipped_count` int NOT NULL DEFAULT 0,
  `error_count` int NOT NULL DEFAULT 0,
  `status` enum('COMPLETED','FAILED') NOT NULL DEFAULT 'COMPLETED',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_import_logs_ws_created` (`workspace_id`, `created_at`),
  CONSTRAINT `fk_crm_import_logs_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_import_logs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
