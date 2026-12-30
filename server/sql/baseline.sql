-- ============================================================================
-- Origin CRM — Clean Baseline Schema (MariaDB 10.11 & MySQL 8.0 compatible)
-- Import via phpMyAdmin into a fresh utf8mb4 database.
--
-- Notes:
--   * All tables use InnoDB + utf8mb4 / utf8mb4_unicode_ci.
--   * Every TIMESTAMP column specifies an explicit DEFAULT (and ON UPDATE
--     only where intended) so import works identically when
--     explicit_defaults_for_timestamp = OFF.
--   * No passwords or personal data are included here.
--   * Run seed.sql immediately after this file.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

-- ==================== CORE AUTH & RBAC ====================

CREATE TABLE IF NOT EXISTS `roles` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `name` varchar(100) NOT NULL,
  `description` text NULL,
  `is_system` tinyint(1) NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `roles_name_unique` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `permissions` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `name` varchar(100) NOT NULL,
  `description` text NULL,
  `module` varchar(50) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `permissions_name_unique` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `workspaces` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `name` varchar(255) NOT NULL,
  `description` text NULL,
  `timezone` varchar(100) NOT NULL DEFAULT 'UTC',
  `owner_id` varchar(36) NULL,
  `vertical_type` enum('EDUCATION','SALES','BPO') NOT NULL DEFAULT 'SALES',
  `terminology_json` json NULL,
  `services_json` json NULL,
  `setup_completed_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `email` varchar(255) NOT NULL,
  `name` varchar(150) NOT NULL,
  `phone` varchar(20) NULL,
  `password` text NOT NULL,
  `user_type` enum('INTERNAL','CLIENT') NOT NULL DEFAULT 'INTERNAL',
  `company_id` varchar(36) NULL,
  `email_verified` tinyint(1) NULL DEFAULT 0,
  `email_verification_token` text NULL,
  `email_verification_expires` timestamp NULL DEFAULT NULL,
  `password_reset_token` text NULL,
  `password_reset_expires` timestamp NULL DEFAULT NULL,
  `refresh_token` text NULL,
  `last_login_at` timestamp NULL DEFAULT NULL,
  `last_login_ip` varchar(45) NULL,
  `avatar` varchar(500) NULL,
  `employment_type` enum('Full-time','Contract','Remote') NULL DEFAULT 'Full-time',
  `is_active` enum('Active','Deactivated') NOT NULL DEFAULT 'Deactivated',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_email_unique` (`email`),
  KEY `users_user_type_idx` (`user_type`),
  KEY `users_company_idx` (`company_id`),
  CONSTRAINT `fk_users_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `role_permissions` (
  `role_id` varchar(36) NOT NULL,
  `permission_id` varchar(36) NOT NULL,
  PRIMARY KEY (`role_id`, `permission_id`),
  KEY `role_permissions_permission_idx` (`permission_id`),
  CONSTRAINT `fk_rp_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_rp_permission` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_permissions` (
  `user_id` varchar(36) NOT NULL,
  `permission_id` varchar(36) NOT NULL,
  `granted` tinyint(1) NULL DEFAULT 1,
  PRIMARY KEY (`user_id`, `permission_id`),
  KEY `user_permissions_permission_idx` (`permission_id`),
  CONSTRAINT `fk_up_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_up_permission` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== WORKSPACE & TEAMS ====================

CREATE TABLE IF NOT EXISTS `teams` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `name` varchar(150) NOT NULL,
  `description` text NULL,
  `workspace_id` varchar(36) NOT NULL,
  `color` varchar(20) NULL,
  PRIMARY KEY (`id`),
  KEY `teams_workspace_idx` (`workspace_id`),
  CONSTRAINT `fk_teams_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `workspace_members` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `role_id` varchar(36) NOT NULL,
  `team_id` varchar(36) NULL,
  `joined_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_workspace_unique` (`user_id`, `workspace_id`),
  KEY `wm_user_idx` (`user_id`),
  KEY `wm_workspace_idx` (`workspace_id`),
  KEY `wm_role_idx` (`role_id`),
  KEY `wm_team_idx` (`team_id`),
  CONSTRAINT `fk_wm_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_wm_workspace` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_wm_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`),
  CONSTRAINT `fk_wm_team` FOREIGN KEY (`team_id`) REFERENCES `teams` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== ORIGIN CRM v1 TABLES ====================

CREATE TABLE IF NOT EXISTS `companies` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `name` varchar(200) NOT NULL,
  `industry` varchar(120) NULL,
  `institution_type` varchar(80) NULL,
  `gst_number` varchar(32) NULL,
  `city` varchar(120) NULL,
  `state` varchar(120) NULL,
  `courses_offered` text NULL,
  `contact_person` varchar(150) NULL,
  `website` varchar(255) NULL,
  `phone` varchar(40) NULL,
  `email` varchar(255) NULL,
  `address` text NULL,
  `status` enum('PROSPECT','ACTIVE','INACTIVE') NOT NULL DEFAULT 'PROSPECT',
  `owner_id` varchar(36) NULL,
  `created_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `companies_ws_idx` (`workspace_id`),
  KEY `companies_ws_status_idx` (`workspace_id`, `status`),
  KEY `companies_ws_name_idx` (`workspace_id`, `name`),
  KEY `companies_owner_idx` (`owner_id`),
  CONSTRAINT `fk_companies_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_companies_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_companies_created_by` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `contacts` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `company_id` varchar(36) NULL,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NULL,
  `email` varchar(255) NULL,
  `email_norm` varchar(255) NULL,
  `phone` varchar(40) NULL,
  `phone_digits` varchar(20) NULL,
  `city` varchar(120) NULL,
  `state` varchar(120) NULL,
  `contact_type` enum('GENERAL','STUDENT','GUARDIAN') NOT NULL DEFAULT 'GENERAL',
  `relation` varchar(60) NULL,
  `job_title` varchar(120) NULL,
  `is_primary` tinyint(1) NOT NULL DEFAULT 0,
  `is_client_visible` tinyint(1) NOT NULL DEFAULT 0,
  `consent_status` enum('UNKNOWN','GRANTED','WITHDRAWN') NOT NULL DEFAULT 'UNKNOWN',
  `dnd_call` tinyint(1) NOT NULL DEFAULT 0,
  `dnd_whatsapp` tinyint(1) NOT NULL DEFAULT 0,
  `dnd_email` tinyint(1) NOT NULL DEFAULT 0,
  `consent_updated_at` timestamp NULL DEFAULT NULL,
  `consent_source` varchar(100) NULL,
  `owner_id` varchar(36) NULL,
  `created_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `contacts_ws_idx` (`workspace_id`),
  KEY `contacts_company_idx` (`company_id`),
  KEY `contacts_ws_email_idx` (`workspace_id`, `email`),
  KEY `idx_contacts_ws_email_norm` (`workspace_id`, `email_norm`),
  KEY `idx_contacts_ws_phone_digits` (`workspace_id`, `phone_digits`),
  KEY `contacts_owner_idx` (`owner_id`),
  CONSTRAINT `fk_contacts_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_contacts_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_contacts_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_contacts_created_by` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pipeline_stages` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `name` varchar(100) NOT NULL,
  `position` int NOT NULL DEFAULT 0,
  `color` varchar(20) NULL,
  `is_won` tinyint(1) NOT NULL DEFAULT 0,
  `is_lost` tinyint(1) NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `pipeline_stages_ws_name_unique` (`workspace_id`, `name`),
  KEY `pipeline_stages_ws_pos_idx` (`workspace_id`, `position`),
  CONSTRAINT `fk_pipeline_stages_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `deals` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `company_id` varchar(36) NULL,
  `primary_contact_id` varchar(36) NULL,
  `stage_id` varchar(36) NOT NULL,
  `title` varchar(255) NOT NULL,
  `service` varchar(150) NULL,
  `value` decimal(15,2) NOT NULL DEFAULT 0.00,
  `currency` char(3) NOT NULL DEFAULT 'INR',
  `expected_close_date` date NULL,
  `status` enum('OPEN','WON','LOST') NOT NULL DEFAULT 'OPEN',
  `lost_reason` text NULL,
  `position` int NOT NULL DEFAULT 0,
  `owner_id` varchar(36) NULL,
  `created_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `deals_ws_idx` (`workspace_id`),
  KEY `deals_ws_stage_pos_idx` (`workspace_id`, `stage_id`, `position`),
  KEY `deals_company_idx` (`company_id`),
  KEY `deals_primary_contact_idx` (`primary_contact_id`),
  KEY `deals_ws_status_idx` (`workspace_id`, `status`),
  KEY `deals_owner_idx` (`owner_id`),
  CONSTRAINT `fk_deals_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_deals_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_deals_primary_contact` FOREIGN KEY (`primary_contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_deals_stage` FOREIGN KEY (`stage_id`) REFERENCES `pipeline_stages` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_deals_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_deals_created_by` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `leads` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `full_name` varchar(150) NOT NULL,
  `company_name` varchar(200) NULL,
  `email` varchar(255) NULL,
  `email_norm` varchar(255) NULL,
  `phone` varchar(40) NULL,
  `phone_digits` varchar(20) NULL,
  `alt_phone` varchar(40) NULL,
  `alt_phone_digits` varchar(20) NULL,
  `city` varchar(120) NULL,
  `state` varchar(120) NULL,
  `dob` date NULL,
  `guardian_name` varchar(150) NULL,
  `guardian_relation` varchar(60) NULL,
  `guardian_phone` varchar(40) NULL,
  `guardian_phone_digits` varchar(20) NULL,
  `guardian_email` varchar(255) NULL,
  `guardian_email_norm` varchar(255) NULL,
  `guardian_consent_status` enum('UNKNOWN','GRANTED','WITHDRAWN') NOT NULL DEFAULT 'UNKNOWN',
  `current_status` varchar(80) NULL,
  `school_college` varchar(200) NULL,
  `age` int NULL,
  `last_qualification` varchar(120) NULL,
  `board_university` varchar(150) NULL,
  `passing_year` int NULL,
  `marks_percent` varchar(40) NULL,
  `service` varchar(150) NULL,
  `course_level` varchar(80) NULL,
  `intake_year` int NULL,
  `preferred_college` varchar(200) NULL,
  `preferred_city` varchar(120) NULL,
  `budget` decimal(15,2) NULL,
  `designation` varchar(120) NULL,
  `industry` varchar(120) NULL,
  `company_size` varchar(60) NULL,
  `requirement` text NULL,
  `expected_value` decimal(15,2) NULL,
  `expected_close_date` date NULL,
  `client_account` varchar(200) NULL,
  `preferred_language` varchar(80) NULL,
  `call_outcome` varchar(80) NULL,
  `callback_at` timestamp NULL DEFAULT NULL,
  `call_attempts` int NOT NULL DEFAULT 0,
  `next_follow_up_at` timestamp NULL DEFAULT NULL,
  `source` enum('WEBSITE','FACEBOOK','GOOGLE','WALK_IN','SOCIAL','OFFLINE','EVENT','REFERRAL','OUTBOUND','OTHER') NOT NULL DEFAULT 'OTHER',
  `medium` varchar(120) NULL,
  `campaign` varchar(150) NULL,
  `status` varchar(64) NOT NULL DEFAULT 'NEW',
  `custom_fields_json` json NULL,
  `consent_status` enum('UNKNOWN','GRANTED','WITHDRAWN') NOT NULL DEFAULT 'UNKNOWN',
  `dnd_call` tinyint(1) NOT NULL DEFAULT 0,
  `dnd_whatsapp` tinyint(1) NOT NULL DEFAULT 0,
  `dnd_email` tinyint(1) NOT NULL DEFAULT 0,
  `consent_updated_at` timestamp NULL DEFAULT NULL,
  `consent_source` varchar(100) NULL,
  `notes` text NULL,
  `owner_id` varchar(36) NULL,
  `converted_company_id` varchar(36) NULL,
  `converted_contact_id` varchar(36) NULL,
  `converted_deal_id` varchar(36) NULL,
  `converted_at` timestamp NULL DEFAULT NULL,
  `created_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `leads_ws_idx` (`workspace_id`),
  KEY `leads_ws_status_idx` (`workspace_id`, `status`),
  KEY `leads_ws_email_idx` (`workspace_id`, `email`),
  KEY `idx_leads_ws_email_norm` (`workspace_id`, `email_norm`),
  KEY `idx_leads_ws_phone_digits` (`workspace_id`, `phone_digits`),
  KEY `idx_leads_ws_alt_phone_digits` (`workspace_id`, `alt_phone_digits`),
  KEY `idx_leads_ws_state` (`workspace_id`, `state`),
  KEY `idx_leads_ws_created_at` (`workspace_id`, `created_at`),
  KEY `leads_owner_idx` (`owner_id`),
  CONSTRAINT `fk_leads_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_leads_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_leads_conv_company` FOREIGN KEY (`converted_company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_leads_conv_contact` FOREIGN KEY (`converted_contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_leads_conv_deal` FOREIGN KEY (`converted_deal_id`) REFERENCES `deals` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_leads_created_by` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_activities` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `entity_type` enum('LEAD','COMPANY','CONTACT','DEAL') NOT NULL,
  `entity_id` varchar(36) NOT NULL,
  `type` enum('NOTE','CALL','EMAIL','MEETING','STATUS_CHANGE') NOT NULL,
  `subject` varchar(255) NULL,
  `body` text NULL,
  `visibility` enum('INTERNAL','CLIENT') NOT NULL DEFAULT 'INTERNAL',
  `created_by_id` varchar(36) NULL,
  `occurred_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `crm_act_ws_entity_idx` (`workspace_id`, `entity_type`, `entity_id`, `occurred_at`),
  KEY `crm_act_ws_vis_idx` (`workspace_id`, `visibility`),
  KEY `crm_act_created_by_idx` (`created_by_id`),
  CONSTRAINT `fk_crm_act_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_act_created_by` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_consent_logs` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `entity_type` enum('LEAD','CONTACT') NOT NULL,
  `entity_id` varchar(36) NOT NULL,
  `channel` enum('CALL','WHATSAPP','EMAIL','ALL') NOT NULL,
  `status` enum('GRANTED','WITHDRAWN') NOT NULL,
  `purpose` varchar(255) NULL,
  `source` varchar(100) NULL,
  `proof_note` text NULL,
  `captured_by_id` varchar(36) NULL,
  `ip_address` varchar(64) NULL,
  `captured_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_consent_ws_entity` (`workspace_id`, `entity_type`, `entity_id`),
  KEY `idx_crm_consent_captured_at` (`captured_at`),
  CONSTRAINT `fk_crm_consent_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_consent_actor` FOREIGN KEY (`captured_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_import_logs` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NULL,
  `file_name` varchar(255) NOT NULL,
  `file_type` enum('CSV','XLSX') NOT NULL,
  `duplicate_mode` enum('SKIP','UPDATE') NOT NULL DEFAULT 'SKIP',
  `total_rows` int NOT NULL DEFAULT 0,
  `imported_count` int NOT NULL DEFAULT 0,
  `updated_count` int NOT NULL DEFAULT 0,
  `skipped_count` int NOT NULL DEFAULT 0,
  `error_count` int NOT NULL DEFAULT 0,
  `status` enum('COMPLETED','FAILED') NOT NULL DEFAULT 'COMPLETED',
  `error_report_csv` longtext NULL,
  `error_report_expires_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_import_logs_ws_created` (`workspace_id`, `created_at`),
  CONSTRAINT `fk_crm_import_logs_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_import_logs_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_import_sessions` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `file_type` enum('CSV','XLSX') NOT NULL,
  `headers_json` json NOT NULL,
  `rows_json` longtext NOT NULL,
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_import_sessions_expires` (`expires_at`),
  KEY `idx_crm_import_sessions_ws_user` (`workspace_id`, `user_id`),
  CONSTRAINT `fk_crm_import_sessions_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_import_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_assignment_rules` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `name` varchar(150) NOT NULL,
  `match_source` varchar(40) NULL,
  `match_service` varchar(150) NULL,
  `match_city` varchar(120) NULL,
  `assignee_ids_json` json NOT NULL,
  `cursor_index` int NOT NULL DEFAULT 0,
  `priority` int NOT NULL DEFAULT 0,
  `fallback_unassigned` tinyint(1) NOT NULL DEFAULT 1,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_assign_rules_ws_prio` (`workspace_id`, `priority`),
  CONSTRAINT `fk_crm_assign_rules_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_assign_rules_creator` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_assignment_logs` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `lead_id` varchar(36) NULL,
  `rule_id` varchar(36) NULL,
  `assigned_to_id` varchar(36) NULL,
  `reason` varchar(255) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_assign_logs_ws_created` (`workspace_id`, `created_at`),
  CONSTRAINT `fk_crm_assign_logs_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_assign_logs_lead` FOREIGN KEY (`lead_id`) REFERENCES `leads` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_crm_assign_logs_rule` FOREIGN KEY (`rule_id`) REFERENCES `crm_assignment_rules` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_crm_assign_logs_user` FOREIGN KEY (`assigned_to_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_lead_stages` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `slug` varchar(64) NOT NULL,
  `label` varchar(100) NOT NULL,
  `color` varchar(20) NULL,
  `position` int NOT NULL DEFAULT 0,
  `is_default` tinyint(1) NOT NULL DEFAULT 0,
  `is_converted` tinyint(1) NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_lead_stages_ws_slug` (`workspace_id`, `slug`),
  KEY `idx_crm_lead_stages_ws_pos` (`workspace_id`, `position`),
  CONSTRAINT `fk_crm_lead_stages_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_custom_fields` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `entity_type` enum('LEAD') NOT NULL DEFAULT 'LEAD',
  `field_key` varchar(64) NOT NULL,
  `label` varchar(120) NOT NULL,
  `field_type` enum('TEXT','NUMBER','DATE','DROPDOWN') NOT NULL,
  `options_json` json NULL,
  `is_required` tinyint(1) NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `position` int NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_custom_fields_ws_key` (`workspace_id`, `entity_type`, `field_key`),
  KEY `idx_crm_custom_fields_ws_pos` (`workspace_id`, `position`),
  CONSTRAINT `fk_crm_custom_fields_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_erasure_logs` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `entity_type` enum('LEAD','CONTACT') NOT NULL,
  `entity_ref_hash` varchar(64) NOT NULL,
  `actor_id` varchar(36) NULL,
  `reason` varchar(255) NULL,
  `summary_json` json NULL,
  `erased_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_crm_erasure_logs_ws_erased` (`workspace_id`, `erased_at`),
  CONSTRAINT `fk_crm_erasure_logs_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_crm_erasure_logs_actor` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== TASKS & FOLLOW-UPS ====================

CREATE TABLE IF NOT EXISTS `tasks` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `title` varchar(500) NOT NULL,
  `description` text NULL,
  `status` enum('TODO','IN_PROGRESS','REVIEW','DONE','CANCELLED','ON_HOLD') NULL DEFAULT 'TODO',
  `priority` enum('LOW','MEDIUM','HIGH','URGENT') NULL DEFAULT 'MEDIUM',
  `due_date` timestamp NULL DEFAULT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `team_id` varchar(36) NULL,
  `assignee_id` varchar(36) NULL,
  `created_by_id` varchar(36) NOT NULL,
  `updated_by_id` varchar(36) NULL,
  `parent_task_id` varchar(36) NULL,
  `crm_entity_type` enum('LEAD','COMPANY','CONTACT','DEAL') NULL,
  `crm_entity_id` varchar(36) NULL,
  `company_id` varchar(36) NULL,
  `is_client_visible` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `tasks_workspace_idx` (`workspace_id`),
  KEY `tasks_assignee_idx` (`assignee_id`),
  KEY `tasks_status_idx` (`status`),
  KEY `tasks_parent_idx` (`parent_task_id`),
  KEY `tasks_ws_parent_idx` (`workspace_id`, `parent_task_id`),
  KEY `tasks_company_idx` (`company_id`),
  KEY `tasks_crm_entity_idx` (`workspace_id`, `crm_entity_type`, `crm_entity_id`),
  CONSTRAINT `fk_tasks_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tasks_team` FOREIGN KEY (`team_id`) REFERENCES `teams` (`id`),
  CONSTRAINT `fk_tasks_assignee` FOREIGN KEY (`assignee_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_tasks_created_by` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_tasks_updated_by` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_tasks_parent` FOREIGN KEY (`parent_task_id`) REFERENCES `tasks` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tasks_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `task_assignees` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `task_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `task_user_unique` (`task_id`, `user_id`),
  KEY `task_assignees_user_idx` (`user_id`),
  CONSTRAINT `fk_ta_task` FOREIGN KEY (`task_id`) REFERENCES `tasks` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ta_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `task_comments` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `task_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `content` text NOT NULL,
  `is_client_visible` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `task_comments_task_idx` (`task_id`),
  KEY `task_comments_user_idx` (`user_id`),
  KEY `task_comments_created_idx` (`created_at`),
  CONSTRAINT `fk_tc_task` FOREIGN KEY (`task_id`) REFERENCES `tasks` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tc_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `task_attachments` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `task_id` varchar(36) NOT NULL,
  `uploaded_by_id` varchar(36) NULL,
  `original_name` varchar(255) NOT NULL,
  `storage_key` varchar(191) NOT NULL,
  `mime_type` varchar(128) NOT NULL,
  `extension` varchar(20) NOT NULL,
  `size_bytes` bigint unsigned NOT NULL,
  `is_client_visible` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ta_storage_key_unique` (`storage_key`),
  KEY `ta_ws_task_created_idx` (`workspace_id`, `task_id`, `created_at`),
  KEY `ta_uploader_idx` (`uploaded_by_id`),
  CONSTRAINT `fk_taskatt_workspace` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_taskatt_task` FOREIGN KEY (`task_id`) REFERENCES `tasks` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_taskatt_uploader` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== EVENTS ====================

CREATE TABLE IF NOT EXISTS `user_events` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `created_by_id` varchar(36) NOT NULL,
  `title` varchar(255) NOT NULL,
  `description` text NULL,
  `event_date` date NOT NULL,
  `is_all_day` tinyint(1) NOT NULL DEFAULT 0,
  `start_time` varchar(5) NULL,
  `end_time` varchar(5) NULL,
  `reminder_minutes` int NULL DEFAULT 30,
  `event_start_utc` timestamp NULL DEFAULT NULL,
  `reminder_at_utc` timestamp NULL DEFAULT NULL,
  `reminder_sent_at` timestamp NULL DEFAULT NULL,
  `company_id` varchar(36) NULL,
  `is_client_visible` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `ue_ws_date_idx` (`workspace_id`, `event_date`),
  KEY `ue_ws_creator_idx` (`workspace_id`, `created_by_id`),
  KEY `ue_company_idx` (`company_id`),
  KEY `ue_reminder_due_idx` (`reminder_sent_at`, `reminder_at_utc`, `event_start_utc`),
  CONSTRAINT `fk_ue_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ue_creator` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ue_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_event_invitees` (
  `id` varchar(36) NOT NULL,
  `event_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uei_event_user_unique` (`event_id`, `user_id`),
  KEY `uei_user_idx` (`user_id`),
  CONSTRAINT `fk_uei_event` FOREIGN KEY (`event_id`) REFERENCES `user_events` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_uei_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== ACTIVITY, EMAIL, CRON & NOTIFICATIONS ====================

CREATE TABLE IF NOT EXISTS `activity_logs` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `user_id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NULL,
  `action` varchar(50) NOT NULL,
  `action_title` varchar(500) NOT NULL,
  `entity_type` varchar(50) NULL,
  `entity_id` varchar(36) NULL,
  `details` json NULL,
  `ip_address` varchar(45) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `activity_user_idx` (`user_id`),
  KEY `activity_workspace_idx` (`workspace_id`),
  KEY `activity_action_idx` (`action`),
  KEY `activity_created_idx` (`created_at`),
  KEY `activity_entity_lookup_idx` (`workspace_id`, `entity_type`, `entity_id`, `created_at`),
  CONSTRAINT `fk_activity_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_activity_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_templates` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `name` varchar(100) NOT NULL,
  `subject` varchar(255) NOT NULL,
  `body` mediumtext NOT NULL,
  `body_format` varchar(10) NOT NULL DEFAULT 'plain',
  `category` varchar(50) NULL DEFAULT 'General',
  `is_system` tinyint(1) NULL DEFAULT 0,
  `created_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `email_templates_creator_idx` (`created_by_id`),
  CONSTRAINT `fk_et_creator` FOREIGN KEY (`created_by_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_assets` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `uploaded_by_id` varchar(36) NULL,
  `filename` varchar(64) NOT NULL,
  `original_name` varchar(255) NOT NULL,
  `mime_type` varchar(50) NOT NULL,
  `size_bytes` int NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email_assets_filename_unique` (`filename`),
  KEY `email_assets_workspace_idx` (`workspace_id`),
  CONSTRAINT `fk_ea_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ea_uploader` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_logs` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `workspace_id` varchar(36) NOT NULL,
  `sender_id` varchar(36) NOT NULL,
  `recipient_email` varchar(255) NOT NULL,
  `subject` varchar(255) NOT NULL,
  `status` varchar(20) NULL DEFAULT 'sent',
  `sent_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `email_logs_workspace_idx` (`workspace_id`),
  KEY `email_logs_sender_idx` (`sender_id`),
  KEY `email_logs_status_idx` (`status`),
  KEY `email_logs_sent_at_idx` (`sent_at`),
  CONSTRAINT `fk_el_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_el_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `email_outbox` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NULL,
  `sender_id` varchar(36) NULL,
  `recipient_user_id` varchar(36) NULL,
  `recipient_email` varchar(255) NOT NULL,
  `recipient_name` varchar(150) NULL,
  `kind` varchar(64) NOT NULL,
  `is_essential` tinyint(1) NOT NULL DEFAULT 0,
  `is_redacted` tinyint(1) NOT NULL DEFAULT 0,
  `require_active_member` tinyint(1) NOT NULL DEFAULT 1,
  `subject` varchar(255) NOT NULL,
  `html_body` mediumtext NOT NULL,
  `text_body` mediumtext NOT NULL,
  `attachments_json` mediumtext NULL,
  `job_id` varchar(36) NULL,
  `dedupe_key` varchar(191) NULL,
  `status` enum('pending','processing','sent','failed','cancelled') NOT NULL DEFAULT 'pending',
  `attempts` int NOT NULL DEFAULT 0,
  `max_attempts` int NOT NULL DEFAULT 4,
  `next_attempt_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `locked_at` timestamp NULL DEFAULT NULL,
  `locked_by` varchar(64) NULL,
  `sent_at` timestamp NULL DEFAULT NULL,
  `body_cleared_at` timestamp NULL DEFAULT NULL,
  `last_error` text NULL,
  `provider_message_id` varchar(255) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email_outbox_dedupe_key_unique` (`dedupe_key`),
  KEY `email_outbox_claim_idx` (`status`, `next_attempt_at`, `created_at`),
  KEY `email_outbox_quota_idx` (`status`, `sent_at`),
  KEY `email_outbox_processing_idx` (`status`, `locked_at`),
  KEY `email_outbox_ws_status_idx` (`workspace_id`, `status`, `created_at`),
  KEY `email_outbox_job_idx` (`job_id`),
  CONSTRAINT `fk_eo_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_eo_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_eo_recipient` FOREIGN KEY (`recipient_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cron_locks` (
  `job_name` varchar(64) NOT NULL,
  `locked_until` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `locked_by` varchar(64) NOT NULL,
  `last_run_at` timestamp NULL DEFAULT NULL,
  `last_status` varchar(20) NULL,
  `last_summary` json NULL,
  PRIMARY KEY (`job_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notifications` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `recipient_id` varchar(36) NOT NULL,
  `actor_id` varchar(36) NULL,
  `type` varchar(64) NOT NULL,
  `category` enum('task','hr','company','system','direct') NOT NULL,
  `priority` enum('low','normal','high','critical') NOT NULL DEFAULT 'normal',
  `is_essential` tinyint(1) NOT NULL DEFAULT 0,
  `title` varchar(255) NOT NULL,
  `body` text NULL,
  `entity_type` varchar(50) NULL,
  `entity_id` varchar(36) NULL,
  `link_url` varchar(500) NULL,
  `dedupe_key` varchar(191) NULL,
  `digest_sent_at` timestamp NULL DEFAULT NULL,
  `read_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notif_ws_recipient_dedupe_unique` (`workspace_id`, `recipient_id`, `dedupe_key`),
  KEY `notif_inbox_idx` (`workspace_id`, `recipient_id`, `read_at`, `created_at`),
  KEY `notif_digest_idx` (`workspace_id`, `recipient_id`, `digest_sent_at`, `created_at`),
  KEY `notif_read_retention_idx` (`read_at`),
  CONSTRAINT `fk_notif_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_notif_recipient` FOREIGN KEY (`recipient_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_notif_actor` FOREIGN KEY (`actor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notification_preferences` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `type` varchar(64) NOT NULL,
  `in_app_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `email_mode` enum('immediate','digest','off') NOT NULL DEFAULT 'digest',
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `notif_pref_ws_user_type_unique` (`workspace_id`, `user_id`, `type`),
  CONSTRAINT `fk_np_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_np_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notification_user_settings` (
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `digest_local_hour` int NOT NULL DEFAULT 9,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`workspace_id`, `user_id`),
  CONSTRAINT `fk_nus_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_nus_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== MCP (DORMANT IN v1) ====================

CREATE TABLE IF NOT EXISTS `mcp_settings` (
  `workspace_id` varchar(36) NOT NULL,
  `mcp_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `allow_task_comments` tinyint(1) NOT NULL DEFAULT 0,
  `writes_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `updated_by_id` varchar(36) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`workspace_id`),
  CONSTRAINT `fk_mcpset_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcpset_upd` FOREIGN KEY (`updated_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_oauth_clients` (
  `id` varchar(36) NOT NULL,
  `client_id_hash` varchar(64) NOT NULL,
  `client_id` varchar(512) NOT NULL,
  `client_name` varchar(120) NOT NULL,
  `client_kind` enum('cimd','dcr','manual') NOT NULL DEFAULT 'dcr',
  `redirect_uris` json NOT NULL,
  `is_verified` tinyint(1) NOT NULL DEFAULT 0,
  `registered_ip` varchar(45) NULL,
  `last_used_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_clients_cidhash_unique` (`client_id_hash`),
  KEY `mcp_clients_kind_created_idx` (`client_kind`, `created_at`),
  KEY `mcp_clients_last_used_idx` (`last_used_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_auth_requests` (
  `id` varchar(36) NOT NULL,
  `client_id` varchar(512) NOT NULL,
  `client_id_hash` varchar(64) NOT NULL,
  `client_name` varchar(120) NOT NULL,
  `client_kind` enum('cimd','dcr','manual') NOT NULL DEFAULT 'dcr',
  `redirect_uri` varchar(512) NOT NULL,
  `code_challenge` varchar(128) NOT NULL,
  `code_challenge_method` varchar(16) NOT NULL,
  `scope` varchar(255) NOT NULL,
  `state` text NULL,
  `resource` varchar(512) NULL,
  `status` enum('PENDING','APPROVED','DENIED','EXPIRED') NOT NULL DEFAULT 'PENDING',
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `mcp_ar_expires_idx` (`expires_at`),
  KEY `mcp_ar_cidhash_idx` (`client_id_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_auth_codes` (
  `id` varchar(36) NOT NULL,
  `code_hash` varchar(64) NOT NULL,
  `token_family_id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `client_id_hash` varchar(64) NOT NULL,
  `client_id` varchar(512) NOT NULL,
  `client_name` varchar(120) NOT NULL,
  `redirect_uri` varchar(512) NOT NULL,
  `code_challenge` varchar(128) NOT NULL,
  `scope` varchar(255) NOT NULL,
  `resource` varchar(512) NULL,
  `used_at` timestamp NULL DEFAULT NULL,
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_ac_hash_unique` (`code_hash`),
  KEY `mcp_ac_family_idx` (`token_family_id`),
  KEY `mcp_ac_expires_idx` (`expires_at`),
  CONSTRAINT `fk_mcpac_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcpac_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_tokens` (
  `id` varchar(36) NOT NULL,
  `token_family_id` varchar(36) NOT NULL,
  `access_token_hash` varchar(64) NOT NULL,
  `refresh_token_hash` varchar(64) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `client_id_hash` varchar(64) NOT NULL,
  `client_id` varchar(512) NOT NULL,
  `client_name` varchar(120) NOT NULL,
  `scope` varchar(255) NOT NULL,
  `resource` varchar(512) NULL,
  `access_expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `refresh_expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_used_at` timestamp NULL DEFAULT NULL,
  `rotated_at` timestamp NULL DEFAULT NULL,
  `grace_retry_used` tinyint(1) NOT NULL DEFAULT 0,
  `revoked_at` timestamp NULL DEFAULT NULL,
  `revoke_reason` varchar(64) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_tok_access_unique` (`access_token_hash`),
  UNIQUE KEY `mcp_tok_refresh_unique` (`refresh_token_hash`),
  KEY `mcp_tok_family_idx` (`token_family_id`),
  KEY `mcp_tok_ws_user_idx` (`workspace_id`, `user_id`),
  KEY `mcp_tok_user_idx` (`user_id`),
  CONSTRAINT `fk_mcptok_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcptok_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_audit_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `workspace_id` varchar(36) NULL,
  `user_id` varchar(36) NULL,
  `client_id_hash` varchar(64) NULL,
  `ai_app_name` varchar(120) NULL,
  `tool_name` varchar(100) NOT NULL,
  `action_type` enum('oauth','read','write') NOT NULL DEFAULT 'read',
  `entity_type` varchar(50) NULL,
  `entity_id` varchar(36) NULL,
  `outcome` enum('ok','replayed','denied','ambiguous','rate_limited','error') NOT NULL DEFAULT 'ok',
  `details` json NULL,
  `ip_address` varchar(45) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `mcp_aud_ws_created_idx` (`workspace_id`, `created_at`),
  KEY `mcp_aud_user_created_idx` (`user_id`, `created_at`),
  KEY `mcp_aud_tool_outcome_idx` (`tool_name`, `outcome`, `created_at`),
  CONSTRAINT `fk_mcpaud_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_mcpaud_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mcp_idempotency_keys` (
  `id` varchar(36) NOT NULL,
  `workspace_id` varchar(36) NOT NULL,
  `user_id` varchar(36) NOT NULL,
  `tool_name` varchar(100) NOT NULL,
  `request_key_hash` varchar(64) NOT NULL,
  `status` enum('IN_PROGRESS','SUCCEEDED','FAILED','STUCK_NEEDS_CHECK') NOT NULL DEFAULT 'IN_PROGRESS',
  `response_json` json NULL,
  `entity_type` varchar(50) NULL,
  `entity_id` varchar(36) NULL,
  `error_message` varchar(255) NULL,
  `locked_until` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `mcp_idem_unique` (`workspace_id`, `user_id`, `tool_name`, `request_key_hash`),
  KEY `mcp_idem_expires_idx` (`expires_at`),
  KEY `mcp_idem_status_lock_idx` (`status`, `locked_until`),
  CONSTRAINT `fk_mcpidem_ws` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mcpidem_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
