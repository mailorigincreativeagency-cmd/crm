-- ============================================================================
-- Origin CRM — Lead Improvements Upgrade SQL (MariaDB 10.11 compatible)
-- Run via phpMyAdmin AFTER baseline.sql + upgrade-phase1a + 1b + 1c.
-- Safe & idempotent: keeps all existing data intact.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- Education-only fields (current status, school/college, age) + attribution (medium, campaign)
ALTER TABLE `leads`
  ADD COLUMN IF NOT EXISTS `current_status` varchar(80) NULL AFTER `guardian_consent_status`,
  ADD COLUMN IF NOT EXISTS `school_college` varchar(200) NULL AFTER `current_status`,
  ADD COLUMN IF NOT EXISTS `age` int NULL AFTER `school_college`,
  ADD COLUMN IF NOT EXISTS `medium` varchar(120) NULL AFTER `source`,
  ADD COLUMN IF NOT EXISTS `campaign` varchar(150) NULL AFTER `medium`;

-- Expand lead source enum while preserving all existing values
ALTER TABLE `leads`
  MODIFY COLUMN `source` enum('WEBSITE','FACEBOOK','GOOGLE','WALK_IN','SOCIAL','OFFLINE','EVENT','REFERRAL','OUTBOUND','OTHER') NOT NULL DEFAULT 'OTHER';

-- Indexes for state filter and created_at sorting
ALTER TABLE `leads`
  ADD INDEX IF NOT EXISTS `idx_leads_ws_state` (`workspace_id`, `state`),
  ADD INDEX IF NOT EXISTS `idx_leads_ws_created_at` (`workspace_id`, `created_at`);

-- Default initial lead stage label: "Untouched" (preserves protected slug "NEW")
UPDATE `crm_lead_stages`
  SET `label` = 'Untouched'
  WHERE `slug` = 'NEW' AND `label` = 'New';
