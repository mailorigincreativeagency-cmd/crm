-- Rollback for Migration 0015: Missed punch-in reminders, weekly offs, and workspace holidays
-- WARNING: Dropping workspace_holidays removes all configured holiday entries.

DROP TABLE IF EXISTS `workspace_holidays`;

ALTER TABLE `attendance_settings`
  DROP COLUMN `weekly_off_days`,
  DROP COLUMN `missed_punch_in_time`,
  DROP COLUMN `missed_punch_in_enabled`;
