-- Migration 0019: Convert task_comments.content only to utf8mb4_unicode_ci
-- Compatible with MariaDB 10.11 and MySQL 8.0.
-- Keeps task_comments.id, task_id, and user_id as latin1_swedish_ci (no FK changes).
-- No other table is modified.

ALTER TABLE `task_comments`
  MODIFY COLUMN `content` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL;
