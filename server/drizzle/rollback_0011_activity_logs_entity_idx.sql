-- Rollback for Migration 0011: drop composite activity_logs lookup index
-- Compatible with MariaDB 10.11 / MySQL 8.0

DROP INDEX `activity_entity_lookup_idx` ON `activity_logs`;
