-- Migration 0015: Missed punch-in reminders, weekly offs, and workspace holidays
-- Compatible with MariaDB 10.11 and MySQL 8.0.
-- Foreign-key columns linking to live latin1_swedish_ci tables (workspaces.id, users.id)
-- match latin1_swedish_ci; holiday name and setting strings use utf8mb4_unicode_ci.
-- Defaults: reminder disabled (0), time 11:30 workspace time, Sunday off ('0').
-- No 2027 holidays are seeded; Admin/HR add them via the Attendance settings screen.

ALTER TABLE `attendance_settings`
  ADD COLUMN `missed_punch_in_enabled` tinyint(1) NOT NULL DEFAULT 0,
  ADD COLUMN `missed_punch_in_time` varchar(5) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '11:30',
  ADD COLUMN `weekly_off_days` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '0';

CREATE TABLE IF NOT EXISTS `workspace_holidays` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `workspace_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `holiday_date` date NOT NULL,
  `name` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_by_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ws_holidays_ws_date_unique` (`workspace_id`, `holiday_date`),
  KEY `ws_holidays_date_idx` (`holiday_date`),
  KEY `ws_holidays_creator_fk_idx` (`created_by_id`),
  CONSTRAINT `fk_ws_holidays_workspace` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ws_holidays_creator` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
