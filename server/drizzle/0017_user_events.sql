-- Migration 0017: User Events & Invitees
-- Compatible with MariaDB 10.11 and MySQL 8.0.
-- Foreign-key columns linking to live latin1_swedish_ci tables (workspaces.id, users.id)
-- match latin1_swedish_ci; new IDs and text columns use utf8mb4_unicode_ci.
-- event_date is DATE (YYYY-MM-DD, no timezone shift).
-- event_start_utc and reminder_at_utc are UTC timestamps computed in the workspace timezone.

CREATE TABLE IF NOT EXISTS `user_events` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `workspace_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `created_by_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `title` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `event_date` date NOT NULL,
  `is_all_day` tinyint(1) NOT NULL DEFAULT 0,
  `start_time` varchar(5) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `end_time` varchar(5) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reminder_minutes` int unsigned DEFAULT 30,
  `event_start_utc` timestamp NULL DEFAULT NULL,
  `reminder_at_utc` timestamp NULL DEFAULT NULL,
  `reminder_sent_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `ue_ws_date_idx` (`workspace_id`, `event_date`),
  KEY `ue_ws_creator_idx` (`workspace_id`, `created_by_id`),
  KEY `ue_reminder_due_idx` (`reminder_sent_at`, `reminder_at_utc`, `event_start_utc`),
  CONSTRAINT `fk_ue_workspace` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ue_creator` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_event_invitees` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `event_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(36) CHARACTER SET latin1 COLLATE latin1_swedish_ci NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uei_event_user_unique` (`event_id`, `user_id`),
  KEY `uei_user_idx` (`user_id`),
  CONSTRAINT `fk_uei_event` FOREIGN KEY (`event_id`) REFERENCES `user_events` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_uei_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
