-- Rollback for 0010_html_email.sql (MariaDB 10.11 / MySQL 8.0 compatible)
-- Before running, verify no template body exceeds 65,535 bytes (TEXT max):
--   SELECT id, name, OCTET_LENGTH(body) AS byte_len
--   FROM `email_templates`
--   WHERE OCTET_LENGTH(body) > 65535;
--
-- Note: Dropping `email_assets` automatically drops its indexes and foreign keys.

DROP TABLE IF EXISTS `email_assets`;
--> statement-breakpoint
ALTER TABLE `email_templates`
  DROP COLUMN `body_format`,
  MODIFY COLUMN `body` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL;
