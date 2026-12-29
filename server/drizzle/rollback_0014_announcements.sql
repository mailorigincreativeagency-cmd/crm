-- Rollback for Migration 0014: drop announcement_targets and announcements
-- Compatible with MariaDB 10.11 / MySQL 8.0

DROP TABLE IF EXISTS `announcement_targets`;
DROP TABLE IF EXISTS `announcements`;
