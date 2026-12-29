-- ============================================================================
-- Origin CRM — Vertical CRM Forms Upgrade SQL (MariaDB 10.11 compatible)
-- Run via phpMyAdmin AFTER baseline.sql + upgrade-phase1a.sql + upgrade-phase1b.sql.
-- Safe & idempotent: keeps all existing data intact. No ID/Aadhaar fields.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- Companies (Institutions in Education mode)
ALTER TABLE `companies`
  ADD COLUMN IF NOT EXISTS `institution_type` varchar(80) NULL AFTER `industry`,
  ADD COLUMN IF NOT EXISTS `state` varchar(120) NULL AFTER `city`,
  ADD COLUMN IF NOT EXISTS `courses_offered` text NULL AFTER `state`,
  ADD COLUMN IF NOT EXISTS `contact_person` varchar(150) NULL AFTER `courses_offered`;

-- Contacts (Students & Guardians in Education mode)
ALTER TABLE `contacts`
  ADD COLUMN IF NOT EXISTS `state` varchar(120) NULL AFTER `city`,
  ADD COLUMN IF NOT EXISTS `contact_type` enum('GENERAL','STUDENT','GUARDIAN') NOT NULL DEFAULT 'GENERAL' AFTER `state`,
  ADD COLUMN IF NOT EXISTS `relation` varchar(60) NULL AFTER `contact_type`;

-- Leads (Education / Sales / BPO fields)
ALTER TABLE `leads`
  ADD COLUMN IF NOT EXISTS `alt_phone` varchar(40) NULL AFTER `phone_digits`,
  ADD COLUMN IF NOT EXISTS `alt_phone_digits` varchar(20) NULL AFTER `alt_phone`,
  ADD COLUMN IF NOT EXISTS `state` varchar(120) NULL AFTER `city`,
  ADD COLUMN IF NOT EXISTS `dob` date NULL AFTER `state`,
  ADD COLUMN IF NOT EXISTS `guardian_name` varchar(150) NULL AFTER `dob`,
  ADD COLUMN IF NOT EXISTS `guardian_relation` varchar(60) NULL AFTER `guardian_name`,
  ADD COLUMN IF NOT EXISTS `guardian_phone` varchar(40) NULL AFTER `guardian_relation`,
  ADD COLUMN IF NOT EXISTS `guardian_phone_digits` varchar(20) NULL AFTER `guardian_phone`,
  ADD COLUMN IF NOT EXISTS `guardian_email` varchar(255) NULL AFTER `guardian_phone_digits`,
  ADD COLUMN IF NOT EXISTS `guardian_email_norm` varchar(255) NULL AFTER `guardian_email`,
  ADD COLUMN IF NOT EXISTS `guardian_consent_status` enum('UNKNOWN','GRANTED','WITHDRAWN') NOT NULL DEFAULT 'UNKNOWN' AFTER `guardian_email_norm`,
  ADD COLUMN IF NOT EXISTS `last_qualification` varchar(120) NULL AFTER `guardian_consent_status`,
  ADD COLUMN IF NOT EXISTS `board_university` varchar(150) NULL AFTER `last_qualification`,
  ADD COLUMN IF NOT EXISTS `passing_year` int NULL AFTER `board_university`,
  ADD COLUMN IF NOT EXISTS `marks_percent` varchar(40) NULL AFTER `passing_year`,
  ADD COLUMN IF NOT EXISTS `course_level` varchar(80) NULL AFTER `service`,
  ADD COLUMN IF NOT EXISTS `intake_year` int NULL AFTER `course_level`,
  ADD COLUMN IF NOT EXISTS `preferred_college` varchar(200) NULL AFTER `intake_year`,
  ADD COLUMN IF NOT EXISTS `preferred_city` varchar(120) NULL AFTER `preferred_college`,
  ADD COLUMN IF NOT EXISTS `designation` varchar(120) NULL AFTER `budget`,
  ADD COLUMN IF NOT EXISTS `industry` varchar(120) NULL AFTER `designation`,
  ADD COLUMN IF NOT EXISTS `company_size` varchar(60) NULL AFTER `industry`,
  ADD COLUMN IF NOT EXISTS `requirement` text NULL AFTER `company_size`,
  ADD COLUMN IF NOT EXISTS `expected_value` decimal(15,2) NULL AFTER `requirement`,
  ADD COLUMN IF NOT EXISTS `expected_close_date` date NULL AFTER `expected_value`,
  ADD COLUMN IF NOT EXISTS `client_account` varchar(200) NULL AFTER `expected_close_date`,
  ADD COLUMN IF NOT EXISTS `preferred_language` varchar(80) NULL AFTER `client_account`,
  ADD COLUMN IF NOT EXISTS `call_outcome` varchar(80) NULL AFTER `preferred_language`,
  ADD COLUMN IF NOT EXISTS `callback_at` timestamp NULL DEFAULT NULL AFTER `call_outcome`,
  ADD COLUMN IF NOT EXISTS `call_attempts` int NOT NULL DEFAULT 0 AFTER `callback_at`,
  ADD COLUMN IF NOT EXISTS `next_follow_up_at` timestamp NULL DEFAULT NULL AFTER `call_attempts`;

ALTER TABLE `leads`
  ADD INDEX IF NOT EXISTS `idx_leads_ws_alt_phone_digits` (`workspace_id`, `alt_phone_digits`);
