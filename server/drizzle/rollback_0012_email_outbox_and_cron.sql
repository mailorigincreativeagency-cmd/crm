-- Rollback for Migration 0012: drop email_outbox and cron_locks
-- Compatible with MariaDB 10.11 / MySQL 8.0
-- DROP TABLE removes all indexes automatically.

DROP TABLE IF EXISTS `email_outbox`;
DROP TABLE IF EXISTS `cron_locks`;
