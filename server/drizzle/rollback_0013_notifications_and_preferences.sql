-- Rollback for Migration 0013: drop notifications, notification_preferences, notification_user_settings
-- Compatible with MariaDB 10.11 / MySQL 8.0
-- DROP TABLE removes all indexes automatically.

DROP TABLE IF EXISTS `notification_preferences`;
DROP TABLE IF EXISTS `notification_user_settings`;
DROP TABLE IF EXISTS `notifications`;
