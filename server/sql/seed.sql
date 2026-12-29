-- ============================================================================
-- Origin CRM — Initial Seed Data (MariaDB 10.11 & MySQL 8.0 compatible)
-- Run via phpMyAdmin AFTER importing baseline.sql.
--
-- Notes:
--   * Fully idempotent (uses fixed UUIDs + INSERT IGNORE). Re-running never
--     overwrites existing users, passwords, or custom permissions.
--   * NO passwords are stored in this file. The initial Admin account has an
--     empty password hash, email_verified = 1, and is_active = 'Active' so it
--     cannot be logged into until you set a password via Forgot Password.
--   * MCP stays disabled (mcp_enabled = 0, writes_enabled = 0).
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- 1. System Roles
INSERT IGNORE INTO `roles` (`id`, `name`, `description`, `is_system`) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Admin',    'Administrator with full access',          1),
  ('10000000-0000-4000-8000-000000000002', 'Manager',  'Team Manager with team-level access',     1),
  ('10000000-0000-4000-8000-000000000003', 'Employee', 'Regular Employee with basic access',      1);

-- 2. Permissions Catalog
INSERT IGNORE INTO `permissions` (`id`, `name`, `description`, `module`) VALUES
  ('20000000-0000-4000-8000-000000000001', 'dashboard_access', 'DASHBOARD ACCESS', 'general'),
  ('20000000-0000-4000-8000-000000000002', 'my_tasks',         'MY TASKS',         'tasks'),
  ('20000000-0000-4000-8000-000000000003', 'kanban_board',     'KANBAN BOARD',     'tasks'),
  ('20000000-0000-4000-8000-000000000004', 'calendar',         'CALENDAR',         'tasks'),
  ('20000000-0000-4000-8000-000000000005', 'email_center',     'EMAIL CENTER',     'communication'),
  ('20000000-0000-4000-8000-000000000006', 'team_management',  'TEAM MANAGEMENT',  'teams'),
  ('20000000-0000-4000-8000-000000000007', 'analytics',        'ANALYTICS',        'analytics'),
  ('20000000-0000-4000-8000-000000000008', 'user_management',  'USER MANAGEMENT',  'admin'),
  ('20000000-0000-4000-8000-000000000009', 'role_management',  'ROLE MANAGEMENT',  'admin'),
  ('20000000-0000-4000-8000-000000000010', 'activity_logs',    'ACTIVITY LOGS',    'admin'),
  ('20000000-0000-4000-8000-000000000011', 'crm_leads',        'CRM LEADS',        'crm'),
  ('20000000-0000-4000-8000-000000000012', 'crm_companies',    'CRM COMPANIES',    'crm'),
  ('20000000-0000-4000-8000-000000000013', 'crm_contacts',     'CRM CONTACTS',     'crm'),
  ('20000000-0000-4000-8000-000000000014', 'crm_deals',        'CRM DEALS',        'crm');

-- 3. Role <-> Permission Mappings
-- Admin: all 14 permissions
INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`) VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000005'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000006'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000007'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000008'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000009'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000010'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000013'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000014');

-- Manager: dashboard, tasks, kanban, calendar, email, teams, crm
INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`) VALUES
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000005'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000006'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000013'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000014');

-- Employee: dashboard, tasks, kanban, calendar
INSERT IGNORE INTO `role_permissions` (`role_id`, `permission_id`) VALUES
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000004');

-- 4. Initial Admin User (NO password — set via Forgot Password / Reset Password)
INSERT IGNORE INTO `users` (
  `id`,
  `email`,
  `name`,
  `password`,
  `user_type`,
  `company_id`,
  `email_verified`,
  `is_active`
) VALUES (
  '30000000-0000-4000-8000-000000000001',
  'mail.origincreativeagency@gmail.com',
  'Origin Admin',
  '',
  'INTERNAL',
  NULL,
  1,
  'Active'
);

-- 5. Single Agency Workspace
INSERT IGNORE INTO `workspaces` (
  `id`,
  `name`,
  `description`,
  `timezone`,
  `owner_id`
) VALUES (
  '40000000-0000-4000-8000-000000000001',
  'Origin Creative Agency',
  'Primary agency workspace for Origin CRM',
  'Asia/Kolkata',
  '30000000-0000-4000-8000-000000000001'
);

-- 6. Admin Membership in Agency Workspace
INSERT IGNORE INTO `workspace_members` (
  `id`,
  `user_id`,
  `workspace_id`,
  `role_id`,
  `team_id`
) VALUES (
  '50000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  '40000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  NULL
);

-- 7. MCP Settings (disabled in v1)
INSERT IGNORE INTO `mcp_settings` (
  `workspace_id`,
  `mcp_enabled`,
  `allow_task_comments`,
  `writes_enabled`,
  `updated_by_id`
) VALUES (
  '40000000-0000-4000-8000-000000000001',
  0,
  0,
  0,
  '30000000-0000-4000-8000-000000000001'
);

-- 8. Default Sales Pipeline Stages
INSERT IGNORE INTO `pipeline_stages` (
  `id`,
  `workspace_id`,
  `name`,
  `position`,
  `color`,
  `is_won`,
  `is_lost`,
  `is_active`
) VALUES
  ('60000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'New',         0, '#64748b', 0, 0, 1),
  ('60000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000001', 'Qualified',   1, '#3b82f6', 0, 0, 1),
  ('60000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000001', 'Proposal',    2, '#8b5cf6', 0, 0, 1),
  ('60000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000001', 'Negotiation', 3, '#f59e0b', 0, 0, 1),
  ('60000000-0000-4000-8000-000000000005', '40000000-0000-4000-8000-000000000001', 'Won',         4, '#10b981', 1, 0, 1),
  ('60000000-0000-4000-8000-000000000006', '40000000-0000-4000-8000-000000000001', 'Lost',        5, '#ef4444', 0, 1, 1);
