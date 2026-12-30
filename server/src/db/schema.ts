// src/db/schema.ts
import {
  mysqlTable,
  varchar,
  text,
  mediumtext,
  timestamp,
  boolean,
  mysqlEnum,
  json,
  index,
  unique,
  primaryKey,
  int,
  bigint,
  date,
  decimal,
  char,
  type AnyMySqlColumn,
} from "drizzle-orm/mysql-core";
import { relations, sql } from "drizzle-orm";
import { foreignKey } from "drizzle-orm/mysql-core";

// ==================== TABLES ====================

// Workspace Members (Junction Table - Multi-workspace support)
export const workspaceMembers = mysqlTable(
  "workspace_members",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    roleId: varchar("role_id", { length: 36 })
      .notNull()
      .references(() => roles.id),
    teamId: varchar("team_id", { length: 36 }).references(() => teams.id, {
      onDelete: "set null",
    }),
    joinedAt: timestamp("joined_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("user_workspace_unique").on(table.userId, table.workspaceId),
    index("wm_user_idx").on(table.userId),
    index("wm_workspace_idx").on(table.workspaceId),
  ],
);

// Workspaces
export const workspaces = mysqlTable("workspaces", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  timezone: varchar("timezone", { length: 100 }).default("UTC").notNull(),
  ownerId: varchar("owner_id", { length: 36 }),
  verticalType: mysqlEnum("vertical_type", ["EDUCATION", "SALES", "BPO"])
    .default("SALES")
    .notNull(),
  terminologyJson: json("terminology_json"),
  servicesJson: json("services_json"),
  setupCompletedAt: timestamp("setup_completed_at", { mode: "date" }),
  createdAt: timestamp("created_at", {
    mode: "date",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    mode: "date",
  })
    .defaultNow()
    .onUpdateNow(),
});

// Roles
export const roles = mysqlTable("roles", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  name: varchar("name", { length: 100 }).notNull().unique(),
  description: text("description"),
  isSystem: boolean("is_system").default(false),
});

// Permissions
export const permissions = mysqlTable("permissions", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  name: varchar("name", { length: 100 }).notNull().unique(),
  description: text("description"),
  module: varchar("module", { length: 50 }),
});

// Role <-> Permission
export const rolePermissions = mysqlTable(
  "role_permissions",
  {
    roleId: varchar("role_id", { length: 36 })
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: varchar("permission_id", { length: 36 })
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })],
);

// User-level permission overrides
export const userPermissions = mysqlTable(
  "user_permissions",
  {
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permissionId: varchar("permission_id", { length: 36 })
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    granted: boolean("granted").default(true),
  },
  (table) => [primaryKey({ columns: [table.userId, table.permissionId] })],
);

// Users
export const users = mysqlTable(
  "users",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    email: varchar("email", { length: 255 }).notNull().unique(),
    name: varchar("name", { length: 150 }).notNull(),
    phone: varchar("phone", { length: 20 }),
    password: text("password").notNull(),

    userType: mysqlEnum("user_type", ["INTERNAL", "CLIENT"])
      .default("INTERNAL")
      .notNull(),
    companyId: varchar("company_id", { length: 36 }).references(
      (): AnyMySqlColumn => companies.id,
      { onDelete: "restrict" },
    ),

    emailVerified: boolean("email_verified").default(false),
    emailVerificationToken: text("email_verification_token"),
    emailVerificationExpires: timestamp("email_verification_expires", {
      mode: "date",
    }),
    passwordResetToken: text("password_reset_token"),
    passwordResetExpires: timestamp("password_reset_expires", {
      mode: "date",
    }),
    refreshToken: text("refresh_token"),
    lastLoginAt: timestamp("last_login_at", {
      mode: "date",
    }),
    lastLoginIp: varchar("last_login_ip", { length: 45 }),

    avatar: varchar("avatar", { length: 500 }),
    employmentType: mysqlEnum("employment_type", [
      "Full-time",
      "Contract",
      "Remote",
    ]).default("Full-time"),
    isActive: mysqlEnum("is_active", ["Active", "Deactivated"])
      .default("Deactivated")
      .notNull(),
    createdAt: timestamp("created_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {
      mode: "date",
    })
      .defaultNow()
      .onUpdateNow(),
  },
  (table) => [
    index("users_user_type_idx").on(table.userType),
    index("users_company_idx").on(table.companyId),
  ],
);

// Teams
export const teams = mysqlTable("teams", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  name: varchar("name", { length: 150 }).notNull(),
  description: text("description"),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  color: varchar("color", { length: 20 }),
});

// Tasks
export const tasks = mysqlTable(
  "tasks",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    title: varchar("title", { length: 500 }).notNull(),
    description: text("description"),
    status: mysqlEnum("status", [
      "TODO",
      "IN_PROGRESS",
      "REVIEW",
      "DONE",
      "CANCELLED",
      "ON_HOLD",
    ]).default("TODO"),
    priority: mysqlEnum("priority", [
      "LOW",
      "MEDIUM",
      "HIGH",
      "URGENT",
    ]).default("MEDIUM"),
    dueDate: timestamp("due_date", {
      mode: "date",
    }),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    teamId: varchar("team_id", { length: 36 }).references(() => teams.id),
    assigneeId: varchar("assignee_id", { length: 36 }).references(
      () => users.id,
    ),
    createdById: varchar("created_by_id", { length: 36 })
      .notNull()
      .references(() => users.id),
    updatedById: varchar("updated_by_id", { length: 36 }).references(
      () => users.id,
    ),
    parentTaskId: varchar("parent_task_id", { length: 36 }).references(
      (): AnyMySqlColumn => tasks.id,
      { onDelete: "cascade" },
    ),
    crmEntityType: mysqlEnum("crm_entity_type", [
      "LEAD",
      "COMPANY",
      "CONTACT",
      "DEAL",
    ]),
    crmEntityId: varchar("crm_entity_id", { length: 36 }),
    companyId: varchar("company_id", { length: 36 }),
    isClientVisible: boolean("is_client_visible").default(false).notNull(),
    createdAt: timestamp("created_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {
      mode: "date",
    })
      .defaultNow()
      .onUpdateNow(),
  },
  (table) => [
    index("tasks_workspace_idx").on(table.workspaceId),
    index("tasks_assignee_idx").on(table.assigneeId),
    index("tasks_status_idx").on(table.status),
    index("tasks_parent_idx").on(table.parentTaskId),
    index("tasks_ws_parent_idx").on(table.workspaceId, table.parentTaskId),
    index("tasks_company_idx").on(table.companyId),
    index("tasks_crm_entity_idx").on(
      table.workspaceId,
      table.crmEntityType,
      table.crmEntityId,
    ),
    foreignKey({
      name: "fk_tasks_company",
      columns: [table.companyId],
      foreignColumns: [companies.id],
    }).onDelete("set null"),
  ],
);

// Task Assignees
export const taskAssignees = mysqlTable(
  "task_assignees",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    taskId: varchar("task_id", { length: 36 })
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (table) => [unique("task_user_unique").on(table.taskId, table.userId)],
);

export const activityLogs = mysqlTable(
  "activity_logs",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id),
    workspaceId: varchar("workspace_id", { length: 36 }).references(
      () => workspaces.id,
    ),
    // NOW: 'status', 'delete', 'create', 'login'
    action: varchar("action", { length: 50 }).notNull(),
    // NOW: 'Moved Task "Design UI" to Done'
    actionTitle: varchar("action_title", { length: 500 }).notNull(),
    entityType: varchar("entity_type", { length: 50 }),
    entityId: varchar("entity_id", { length: 36 }),
    details: json("details"),
    ipAddress: varchar("ip_address", { length: 45 }),
    createdAt: timestamp("created_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("activity_user_idx").on(table.userId),
    index("activity_workspace_idx").on(table.workspaceId),
    index("activity_action_idx").on(table.action), // Add index for faster filtering
    index("activity_created_idx").on(table.createdAt),
    index("activity_entity_lookup_idx").on(
      table.workspaceId,
      table.entityType,
      table.entityId,
      table.createdAt,
    ),
  ],
);

// ==================== EMAIL TEMPLATES ====================

// Email Templates
export const emailTemplates = mysqlTable("email_templates", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  name: varchar("name", { length: 100 }).notNull(),
  subject: varchar("subject", { length: 255 }).notNull(),
  body: mediumtext("body").notNull(),
  bodyFormat: varchar("body_format", { length: 10 })
    .notNull()
    .default("plain"),
  category: varchar("category", { length: 50 }).default("General"),
  isSystem: boolean("is_system").default(false),
  createdById: varchar("created_by_id", { length: 36 }).references(
    () => users.id,
  ),
  createdAt: timestamp("created_at", {
    mode: "date",
  })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {
    mode: "date",
  })
    .defaultNow()
    .onUpdateNow(),
});

// Public Email Center Images (isolated from private uploads)
export const emailAssets = mysqlTable(
  "email_assets",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    uploadedById: varchar("uploaded_by_id", { length: 36 }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    filename: varchar("filename", { length: 64 }).notNull().unique(),
    originalName: varchar("original_name", { length: 255 }).notNull(),
    mimeType: varchar("mime_type", { length: 50 }).notNull(),
    sizeBytes: int("size_bytes").notNull(),
    createdAt: timestamp("created_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [index("email_assets_workspace_idx").on(table.workspaceId)],
);

// Email Logs
export const emailLogs = mysqlTable(
  "email_logs",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    senderId: varchar("sender_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recipientEmail: varchar("recipient_email", { length: 255 }).notNull(),
    subject: varchar("subject", { length: 255 }).notNull(),
    status: varchar("status", { length: 20 }).default("sent"),
    sentAt: timestamp("sent_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("email_logs_workspace_idx").on(table.workspaceId),
    index("email_logs_sender_idx").on(table.senderId),
    index("email_logs_status_idx").on(table.status),
    index("email_logs_sent_at_idx").on(table.sentAt),
  ],
);

// Persistent Email Outbox (replaces in-memory mail queue; Phase 1A)
export const emailOutbox = mysqlTable(
  "email_outbox",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).references(
      () => workspaces.id,
      { onDelete: "cascade" },
    ),
    senderId: varchar("sender_id", { length: 36 }).references(() => users.id, {
      onDelete: "set null",
    }),
    recipientUserId: varchar("recipient_user_id", { length: 36 }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    recipientEmail: varchar("recipient_email", { length: 255 }).notNull(),
    recipientName: varchar("recipient_name", { length: 150 }),
    kind: varchar("kind", { length: 64 }).notNull(),
    isEssential: boolean("is_essential").notNull().default(false),
    isRedacted: boolean("is_redacted").notNull().default(false),
    requireActiveMember: boolean("require_active_member")
      .notNull()
      .default(true),
    subject: varchar("subject", { length: 255 }).notNull(),
    htmlBody: mediumtext("html_body").notNull(),
    textBody: mediumtext("text_body").notNull(),
    attachmentsJson: mediumtext("attachments_json"),
    jobId: varchar("job_id", { length: 36 }),
    dedupeKey: varchar("dedupe_key", { length: 191 }).unique(),
    status: mysqlEnum("status", [
      "pending",
      "processing",
      "sent",
      "failed",
      "cancelled",
    ])
      .notNull()
      .default("pending"),
    attempts: int("attempts").notNull().default(0),
    maxAttempts: int("max_attempts").notNull().default(4),
    nextAttemptAt: timestamp("next_attempt_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    lockedAt: timestamp("locked_at", { mode: "date" }),
    lockedBy: varchar("locked_by", { length: 64 }),
    sentAt: timestamp("sent_at", { mode: "date" }),
    bodyClearedAt: timestamp("body_cleared_at", { mode: "date" }),
    lastError: text("last_error"),
    providerMessageId: varchar("provider_message_id", { length: 255 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("email_outbox_claim_idx").on(
      table.status,
      table.nextAttemptAt,
      table.createdAt,
    ),
    index("email_outbox_quota_idx").on(table.status, table.sentAt),
    index("email_outbox_processing_idx").on(table.status, table.lockedAt),
    index("email_outbox_ws_status_idx").on(
      table.workspaceId,
      table.status,
      table.createdAt,
    ),
    index("email_outbox_job_idx").on(table.jobId),
  ],
);

// DB Mutex Locks for server Cron Jobs (Phase 1A)
export const cronLocks = mysqlTable("cron_locks", {
  jobName: varchar("job_name", { length: 64 }).primaryKey(),
  lockedUntil: timestamp("locked_until", { mode: "date" }).notNull(),
  lockedBy: varchar("locked_by", { length: 64 }).notNull(),
  lastRunAt: timestamp("last_run_at", { mode: "date" }),
  lastStatus: varchar("last_status", { length: 20 }),
  lastSummary: json("last_summary"),
});

// In-App Notifications (Phase 1B)
export const notifications = mysqlTable(
  "notifications",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    recipientId: varchar("recipient_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorId: varchar("actor_id", { length: 36 }).references(() => users.id, {
      onDelete: "set null",
    }),
    type: varchar("type", { length: 64 }).notNull(),
    category: mysqlEnum("category", [
      "task",
      "hr",
      "company",
      "system",
      "direct",
    ]).notNull(),
    priority: mysqlEnum("priority", ["low", "normal", "high", "critical"])
      .notNull()
      .default("normal"),
    isEssential: boolean("is_essential").notNull().default(false),
    title: varchar("title", { length: 255 }).notNull(),
    body: text("body"),
    entityType: varchar("entity_type", { length: 50 }),
    entityId: varchar("entity_id", { length: 36 }),
    linkUrl: varchar("link_url", { length: 500 }),
    dedupeKey: varchar("dedupe_key", { length: 191 }),
    digestSentAt: timestamp("digest_sent_at", { mode: "date" }),
    readAt: timestamp("read_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    unique("notif_ws_recipient_dedupe_unique").on(
      table.workspaceId,
      table.recipientId,
      table.dedupeKey,
    ),
    index("notif_inbox_idx").on(
      table.workspaceId,
      table.recipientId,
      table.readAt,
      table.createdAt,
    ),
    index("notif_digest_idx").on(
      table.workspaceId,
      table.recipientId,
      table.digestSentAt,
      table.createdAt,
    ),
    index("notif_read_retention_idx").on(table.readAt),
  ],
);

// Per-user, per-workspace notification preferences (Phase 1B)
export const notificationPreferences = mysqlTable(
  "notification_preferences",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 64 }).notNull(),
    inAppEnabled: boolean("in_app_enabled").notNull().default(true),
    emailMode: mysqlEnum("email_mode", ["immediate", "digest", "off"])
      .notNull()
      .default("digest"),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    unique("notif_pref_ws_user_type_unique").on(
      table.workspaceId,
      table.userId,
      table.type,
    ),
  ],
);

// Per-user digest schedule settings (Phase 1B)
export const notificationUserSettings = mysqlTable(
  "notification_user_settings",
  {
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    digestLocalHour: int("digest_local_hour").notNull().default(9),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.userId] })],
);

// ==================== TASK COMMENTS ====================
export const taskComments = mysqlTable(
  "task_comments",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    taskId: varchar("task_id", { length: 36 })
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id),
    content: text("content").notNull(),
    isClientVisible: boolean("is_client_visible").default(false).notNull(),
    createdAt: timestamp("created_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {
      mode: "date",
    })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("task_comments_task_idx").on(table.taskId),
    index("task_comments_user_idx").on(table.userId),
    index("task_comments_created_idx").on(table.createdAt),
  ],
);

// ==================== RELATIONS ====================

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  members: many(workspaceMembers),
  teams: many(teams),
  tasks: many(tasks),
  activityLogs: many(activityLogs),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  company: one(companies, {
    fields: [users.companyId],
    references: [companies.id],
    relationName: "ClientCompany",
  }),
  ownedCompanies: many(companies, { relationName: "CompanyOwner" }),
  workspaceMemberships: many(workspaceMembers),
  customPermissions: many(userPermissions),
  assignedTasks: many(tasks, { relationName: "TaskAssignee" }),
  createdTasks: many(tasks, { relationName: "TaskCreator" }),
  updatedTasks: many(tasks, { relationName: "TaskUpdater" }),
  activityLogs: many(activityLogs),
  sentEmails: many(emailLogs, { relationName: "EmailSender" }),
  taskComments: many(taskComments),
}));

export const workspaceMembersRelations = relations(
  workspaceMembers,
  ({ one }) => ({
    user: one(users, {
      fields: [workspaceMembers.userId],
      references: [users.id],
    }),
    workspace: one(workspaces, {
      fields: [workspaceMembers.workspaceId],
      references: [workspaces.id],
    }),
    role: one(roles, {
      fields: [workspaceMembers.roleId],
      references: [roles.id],
    }),
    team: one(teams, {
      fields: [workspaceMembers.teamId],
      references: [teams.id],
    }),
  }),
);

export const rolesRelations = relations(roles, ({ many }) => ({
  workspaceMembers: many(workspaceMembers),
  rolePermissions: many(rolePermissions),
}));

export const teamsRelations = relations(teams, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [teams.workspaceId],
    references: [workspaces.id],
  }),
  members: many(workspaceMembers),
  tasks: many(tasks),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [tasks.workspaceId],
    references: [workspaces.id],
  }),
  team: one(teams, { fields: [tasks.teamId], references: [teams.id] }),
  assignee: one(users, {
    fields: [tasks.assigneeId],
    references: [users.id],
    relationName: "TaskAssignee", // Must match usersRelations
  }),
  creator: one(users, {
    fields: [tasks.createdById],
    references: [users.id],
    relationName: "TaskCreator", // Must match usersRelations
  }),
  // FIX: Added missing updater relation
  updater: one(users, {
    fields: [tasks.updatedById],
    references: [users.id],
    relationName: "TaskUpdater",
  }),
  assignees: many(taskAssignees),
  comments: many(taskComments),
}));

export const taskAssigneesRelations = relations(taskAssignees, ({ one }) => ({
  task: one(tasks, { fields: [taskAssignees.taskId], references: [tasks.id] }),
  user: one(users, { fields: [taskAssignees.userId], references: [users.id] }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  user: one(users, { fields: [activityLogs.userId], references: [users.id] }),
  workspace: one(workspaces, {
    fields: [activityLogs.workspaceId],
    references: [workspaces.id],
  }),
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  rolePermissions: many(rolePermissions),
  userPermissions: many(userPermissions),
}));

export const rolePermissionsRelations = relations(
  rolePermissions,
  ({ one }) => ({
    role: one(roles, {
      fields: [rolePermissions.roleId],
      references: [roles.id],
    }),
    permission: one(permissions, {
      fields: [rolePermissions.permissionId],
      references: [permissions.id],
    }),
  }),
);

export const userPermissionsRelations = relations(
  userPermissions,
  ({ one }) => ({
    user: one(users, {
      fields: [userPermissions.userId],
      references: [users.id],
    }),
    permission: one(permissions, {
      fields: [userPermissions.permissionId],
      references: [permissions.id],
    }),
  }),
);

export const emailTemplatesRelations = relations(emailTemplates, ({ one }) => ({
  createdBy: one(users, {
    fields: [emailTemplates.createdById],
    references: [users.id],
  }),
}));

export const emailAssetsRelations = relations(emailAssets, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [emailAssets.workspaceId],
    references: [workspaces.id],
  }),
  uploadedBy: one(users, {
    fields: [emailAssets.uploadedById],
    references: [users.id],
  }),
}));

export const emailLogsRelations = relations(emailLogs, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [emailLogs.workspaceId],
    references: [workspaces.id],
  }),
  sender: one(users, {
    fields: [emailLogs.senderId],
    references: [users.id],
    relationName: "EmailSender",
  }),
}));

// Add new relations
export const taskCommentsRelations = relations(taskComments, ({ one }) => ({
  task: one(tasks, {
    fields: [taskComments.taskId],
    references: [tasks.id],
  }),
  user: one(users, {
    fields: [taskComments.userId],
    references: [users.id],
  }),
}));

// ==================== USER EVENTS (Migration 0017) ====================
export const userEvents = mysqlTable(
  "user_events",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdById: varchar("created_by_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    eventDate: date("event_date", { mode: "string" }).notNull(),
    isAllDay: boolean("is_all_day").notNull().default(false),
    startTime: varchar("start_time", { length: 5 }),
    endTime: varchar("end_time", { length: 5 }),
    reminderMinutes: int("reminder_minutes").default(30),
    eventStartUtc: timestamp("event_start_utc", { mode: "date" }),
    reminderAtUtc: timestamp("reminder_at_utc", { mode: "date" }),
    reminderSentAt: timestamp("reminder_sent_at", { mode: "date" }),
    companyId: varchar("company_id", { length: 36 }),
    isClientVisible: boolean("is_client_visible").default(false).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("ue_ws_date_idx").on(table.workspaceId, table.eventDate),
    index("ue_ws_creator_idx").on(table.workspaceId, table.createdById),
    index("ue_company_idx").on(table.companyId),
    index("ue_reminder_due_idx").on(
      table.reminderSentAt,
      table.reminderAtUtc,
      table.eventStartUtc,
    ),
    foreignKey({
      name: "fk_ue_company",
      columns: [table.companyId],
      foreignColumns: [companies.id],
    }).onDelete("set null"),
  ],
);

export const userEventInvitees = mysqlTable(
  "user_event_invitees",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    eventId: varchar("event_id", { length: 36 })
      .notNull()
      .references(() => userEvents.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    unique("uei_event_user_unique").on(table.eventId, table.userId),
    index("uei_user_idx").on(table.userId),
  ],
);

export const taskAttachments = mysqlTable(
  "task_attachments",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    taskId: varchar("task_id", { length: 36 }).notNull(),
    uploadedById: varchar("uploaded_by_id", { length: 36 }),
    originalName: varchar("original_name", { length: 255 }).notNull(),
    storageKey: varchar("storage_key", { length: 191 }).notNull(),
    mimeType: varchar("mime_type", { length: 128 }).notNull(),
    extension: varchar("extension", { length: 20 }).notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number", unsigned: true }).notNull(),
    isClientVisible: boolean("is_client_visible").default(false).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    unique("ta_storage_key_unique").on(table.storageKey),
    index("ta_ws_task_created_idx").on(
      table.workspaceId,
      table.taskId,
      table.createdAt,
    ),
    index("ta_uploader_idx").on(table.uploadedById),
    foreignKey({
      name: "fk_taskatt_workspace",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_taskatt_task",
      columns: [table.taskId],
      foreignColumns: [tasks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_taskatt_uploader",
      columns: [table.uploadedById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

// ==================== MCP STAGE 1 (OAuth 2.1 + PKCE, Settings & Audit) ====================

export const mcpSettings = mysqlTable(
  "mcp_settings",
  {
    workspaceId: varchar("workspace_id", { length: 36 }).primaryKey(),
    mcpEnabled: boolean("mcp_enabled").default(false).notNull(),
    allowTaskComments: boolean("allow_task_comments").default(false).notNull(),
    writesEnabled: boolean("writes_enabled").default(false).notNull(),
    updatedById: varchar("updated_by_id", { length: 36 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "fk_mcpset_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_mcpset_upd",
      columns: [table.updatedById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const mcpOauthClients = mysqlTable(
  "mcp_oauth_clients",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    clientIdHash: varchar("client_id_hash", { length: 64 }).notNull(),
    clientId: varchar("client_id", { length: 512 }).notNull(),
    clientName: varchar("client_name", { length: 120 }).notNull(),
    clientKind: mysqlEnum("client_kind", ["cimd", "dcr", "manual"])
      .default("dcr")
      .notNull(),
    redirectUris: json("redirect_uris").$type<string[]>().notNull(),
    isVerified: boolean("is_verified").default(false).notNull(),
    registeredIp: varchar("registered_ip", { length: 45 }),
    lastUsedAt: timestamp("last_used_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    unique("mcp_clients_cidhash_unique").on(table.clientIdHash),
    index("mcp_clients_kind_created_idx").on(table.clientKind, table.createdAt),
    index("mcp_clients_last_used_idx").on(table.lastUsedAt),
  ],
);

export const mcpAuthRequests = mysqlTable(
  "mcp_auth_requests",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    clientId: varchar("client_id", { length: 512 }).notNull(),
    clientIdHash: varchar("client_id_hash", { length: 64 }).notNull(),
    clientName: varchar("client_name", { length: 120 }).notNull(),
    clientKind: mysqlEnum("client_kind", ["cimd", "dcr", "manual"])
      .default("dcr")
      .notNull(),
    redirectUri: varchar("redirect_uri", { length: 512 }).notNull(),
    codeChallenge: varchar("code_challenge", { length: 128 }).notNull(),
    codeChallengeMethod: varchar("code_challenge_method", {
      length: 16,
    }).notNull(),
    scope: varchar("scope", { length: 255 }).notNull(),
    state: text("state"),
    resource: varchar("resource", { length: 512 }),
    status: mysqlEnum("status", ["PENDING", "APPROVED", "DENIED", "EXPIRED"])
      .default("PENDING")
      .notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("mcp_ar_expires_idx").on(table.expiresAt),
    index("mcp_ar_cidhash_idx").on(table.clientIdHash),
  ],
);

export const mcpAuthCodes = mysqlTable(
  "mcp_auth_codes",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    tokenFamilyId: varchar("token_family_id", { length: 36 }).notNull(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    clientIdHash: varchar("client_id_hash", { length: 64 }).notNull(),
    clientId: varchar("client_id", { length: 512 }).notNull(),
    clientName: varchar("client_name", { length: 120 }).notNull(),
    redirectUri: varchar("redirect_uri", { length: 512 }).notNull(),
    codeChallenge: varchar("code_challenge", { length: 128 }).notNull(),
    scope: varchar("scope", { length: 255 }).notNull(),
    resource: varchar("resource", { length: 512 }),
    usedAt: timestamp("used_at", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    unique("mcp_ac_hash_unique").on(table.codeHash),
    index("mcp_ac_family_idx").on(table.tokenFamilyId),
    index("mcp_ac_expires_idx").on(table.expiresAt),
    foreignKey({
      name: "fk_mcpac_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_mcpac_user",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
  ],
);

export const mcpTokens = mysqlTable(
  "mcp_tokens",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    tokenFamilyId: varchar("token_family_id", { length: 36 }).notNull(),
    accessTokenHash: varchar("access_token_hash", { length: 64 }).notNull(),
    refreshTokenHash: varchar("refresh_token_hash", { length: 64 }).notNull(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    clientIdHash: varchar("client_id_hash", { length: 64 }).notNull(),
    clientId: varchar("client_id", { length: 512 }).notNull(),
    clientName: varchar("client_name", { length: 120 }).notNull(),
    scope: varchar("scope", { length: 255 }).notNull(),
    resource: varchar("resource", { length: 512 }),
    accessExpiresAt: timestamp("access_expires_at", { mode: "date" }).notNull(),
    refreshExpiresAt: timestamp("refresh_expires_at", {
      mode: "date",
    }).notNull(),
    lastUsedAt: timestamp("last_used_at", { mode: "date" }),
    rotatedAt: timestamp("rotated_at", { mode: "date" }),
    graceRetryUsed: boolean("grace_retry_used").default(false).notNull(),
    revokedAt: timestamp("revoked_at", { mode: "date" }),
    revokeReason: varchar("revoke_reason", { length: 64 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    unique("mcp_tok_access_unique").on(table.accessTokenHash),
    unique("mcp_tok_refresh_unique").on(table.refreshTokenHash),
    index("mcp_tok_family_idx").on(table.tokenFamilyId),
    index("mcp_tok_ws_user_idx").on(table.workspaceId, table.userId),
    index("mcp_tok_user_idx").on(table.userId),
    foreignKey({
      name: "fk_mcptok_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_mcptok_user",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
  ],
);

export const mcpAuditLogs = mysqlTable(
  "mcp_audit_logs",
  {
    id: bigint("id", { mode: "number", unsigned: true })
      .autoincrement()
      .primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }),
    userId: varchar("user_id", { length: 36 }),
    clientIdHash: varchar("client_id_hash", { length: 64 }),
    aiAppName: varchar("ai_app_name", { length: 120 }),
    toolName: varchar("tool_name", { length: 100 }).notNull(),
    actionType: mysqlEnum("action_type", ["oauth", "read", "write"])
      .default("read")
      .notNull(),
    entityType: varchar("entity_type", { length: 50 }),
    entityId: varchar("entity_id", { length: 36 }),
    outcome: mysqlEnum("outcome", [
      "ok",
      "replayed",
      "denied",
      "ambiguous",
      "rate_limited",
      "error",
    ])
      .default("ok")
      .notNull(),
    details: json("details"),
    ipAddress: varchar("ip_address", { length: 45 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("mcp_aud_ws_created_idx").on(table.workspaceId, table.createdAt),
    index("mcp_aud_user_created_idx").on(table.userId, table.createdAt),
    index("mcp_aud_tool_outcome_idx").on(
      table.toolName,
      table.outcome,
      table.createdAt,
    ),
    foreignKey({
      name: "fk_mcpaud_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_mcpaud_user",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const mcpIdempotencyKeys = mysqlTable(
  "mcp_idempotency_keys",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    toolName: varchar("tool_name", { length: 100 }).notNull(),
    requestKeyHash: varchar("request_key_hash", { length: 64 }).notNull(),
    status: mysqlEnum("status", [
      "IN_PROGRESS",
      "SUCCEEDED",
      "FAILED",
      "STUCK_NEEDS_CHECK",
    ])
      .default("IN_PROGRESS")
      .notNull(),
    responseJson: json("response_json"),
    entityType: varchar("entity_type", { length: 50 }),
    entityId: varchar("entity_id", { length: 36 }),
    errorMessage: varchar("error_message", { length: 255 }),
    lockedUntil: timestamp("locked_until", { mode: "date" }).notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    unique("mcp_idem_unique").on(
      table.workspaceId,
      table.userId,
      table.toolName,
      table.requestKeyHash,
    ),
    index("mcp_idem_expires_idx").on(table.expiresAt),
    index("mcp_idem_status_lock_idx").on(table.status, table.lockedUntil),
    foreignKey({
      name: "fk_mcpidem_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_mcpidem_user",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
  ],
);

// ==================== ORIGIN CRM (v1 TABLES) ====================

export const companies = mysqlTable(
  "companies",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    name: varchar("name", { length: 200 }).notNull(),
    industry: varchar("industry", { length: 120 }),
    institutionType: varchar("institution_type", { length: 80 }),
    gstNumber: varchar("gst_number", { length: 32 }),
    city: varchar("city", { length: 120 }),
    state: varchar("state", { length: 120 }),
    coursesOffered: text("courses_offered"),
    contactPerson: varchar("contact_person", { length: 150 }),
    website: varchar("website", { length: 255 }),
    phone: varchar("phone", { length: 40 }),
    email: varchar("email", { length: 255 }),
    address: text("address"),
    status: mysqlEnum("status", ["PROSPECT", "ACTIVE", "INACTIVE"])
      .default("PROSPECT")
      .notNull(),
    ownerId: varchar("owner_id", { length: 36 }),
    createdById: varchar("created_by_id", { length: 36 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("companies_ws_idx").on(table.workspaceId),
    index("companies_ws_status_idx").on(table.workspaceId, table.status),
    index("companies_ws_name_idx").on(table.workspaceId, table.name),
    index("companies_owner_idx").on(table.ownerId),
    foreignKey({
      name: "fk_companies_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_companies_owner",
      columns: [table.ownerId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_companies_created_by",
      columns: [table.createdById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const contacts = mysqlTable(
  "contacts",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    companyId: varchar("company_id", { length: 36 }),
    firstName: varchar("first_name", { length: 100 }).notNull(),
    lastName: varchar("last_name", { length: 100 }),
    email: varchar("email", { length: 255 }),
    emailNorm: varchar("email_norm", { length: 255 }),
    phone: varchar("phone", { length: 40 }),
    phoneDigits: varchar("phone_digits", { length: 20 }),
    city: varchar("city", { length: 120 }),
    state: varchar("state", { length: 120 }),
    contactType: mysqlEnum("contact_type", ["GENERAL", "STUDENT", "GUARDIAN"])
      .default("GENERAL")
      .notNull(),
    relation: varchar("relation", { length: 60 }),
    jobTitle: varchar("job_title", { length: 120 }),
    isPrimary: boolean("is_primary").default(false).notNull(),
    isClientVisible: boolean("is_client_visible").default(false).notNull(),
    consentStatus: mysqlEnum("consent_status", [
      "UNKNOWN",
      "GRANTED",
      "WITHDRAWN",
    ])
      .default("UNKNOWN")
      .notNull(),
    dndCall: boolean("dnd_call").default(false).notNull(),
    dndWhatsapp: boolean("dnd_whatsapp").default(false).notNull(),
    dndEmail: boolean("dnd_email").default(false).notNull(),
    consentUpdatedAt: timestamp("consent_updated_at", { mode: "date" }),
    consentSource: varchar("consent_source", { length: 100 }),
    ownerId: varchar("owner_id", { length: 36 }),
    createdById: varchar("created_by_id", { length: 36 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("contacts_ws_idx").on(table.workspaceId),
    index("contacts_company_idx").on(table.companyId),
    index("contacts_ws_email_idx").on(table.workspaceId, table.email),
    index("idx_contacts_ws_email_norm").on(table.workspaceId, table.emailNorm),
    index("idx_contacts_ws_phone_digits").on(table.workspaceId, table.phoneDigits),
    index("contacts_owner_idx").on(table.ownerId),
    foreignKey({
      name: "fk_contacts_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_contacts_company",
      columns: [table.companyId],
      foreignColumns: [companies.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_contacts_owner",
      columns: [table.ownerId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_contacts_created_by",
      columns: [table.createdById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const pipelineStages = mysqlTable(
  "pipeline_stages",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    position: int("position").default(0).notNull(),
    color: varchar("color", { length: 20 }),
    isWon: boolean("is_won").default(false).notNull(),
    isLost: boolean("is_lost").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    unique("pipeline_stages_ws_name_unique").on(table.workspaceId, table.name),
    index("pipeline_stages_ws_pos_idx").on(table.workspaceId, table.position),
    foreignKey({
      name: "fk_pipeline_stages_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
  ],
);

export const deals = mysqlTable(
  "deals",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    companyId: varchar("company_id", { length: 36 }),
    primaryContactId: varchar("primary_contact_id", { length: 36 }),
    stageId: varchar("stage_id", { length: 36 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    service: varchar("service", { length: 150 }),
    value: decimal("value", { precision: 15, scale: 2 })
      .default("0.00")
      .notNull(),
    currency: char("currency", { length: 3 }).default("INR").notNull(),
    expectedCloseDate: date("expected_close_date", { mode: "string" }),
    status: mysqlEnum("status", ["OPEN", "WON", "LOST"])
      .default("OPEN")
      .notNull(),
    lostReason: text("lost_reason"),
    position: int("position").default(0).notNull(),
    ownerId: varchar("owner_id", { length: 36 }),
    createdById: varchar("created_by_id", { length: 36 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("deals_ws_idx").on(table.workspaceId),
    index("deals_ws_stage_pos_idx").on(
      table.workspaceId,
      table.stageId,
      table.position,
    ),
    index("deals_company_idx").on(table.companyId),
    index("deals_primary_contact_idx").on(table.primaryContactId),
    index("deals_ws_status_idx").on(table.workspaceId, table.status),
    index("deals_owner_idx").on(table.ownerId),
    foreignKey({
      name: "fk_deals_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_deals_company",
      columns: [table.companyId],
      foreignColumns: [companies.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_deals_primary_contact",
      columns: [table.primaryContactId],
      foreignColumns: [contacts.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_deals_stage",
      columns: [table.stageId],
      foreignColumns: [pipelineStages.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "fk_deals_owner",
      columns: [table.ownerId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_deals_created_by",
      columns: [table.createdById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const leads = mysqlTable(
  "leads",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    fullName: varchar("full_name", { length: 150 }).notNull(),
    companyName: varchar("company_name", { length: 200 }),
    email: varchar("email", { length: 255 }),
    emailNorm: varchar("email_norm", { length: 255 }),
    phone: varchar("phone", { length: 40 }),
    phoneDigits: varchar("phone_digits", { length: 20 }),
    altPhone: varchar("alt_phone", { length: 40 }),
    altPhoneDigits: varchar("alt_phone_digits", { length: 20 }),
    city: varchar("city", { length: 120 }),
    state: varchar("state", { length: 120 }),
    dob: date("dob", { mode: "string" }),
    // Education — Guardian
    guardianName: varchar("guardian_name", { length: 150 }),
    guardianRelation: varchar("guardian_relation", { length: 60 }),
    guardianPhone: varchar("guardian_phone", { length: 40 }),
    guardianPhoneDigits: varchar("guardian_phone_digits", { length: 20 }),
    guardianEmail: varchar("guardian_email", { length: 255 }),
    guardianEmailNorm: varchar("guardian_email_norm", { length: 255 }),
    guardianConsentStatus: mysqlEnum("guardian_consent_status", [
      "UNKNOWN",
      "GRANTED",
      "WITHDRAWN",
    ])
      .default("UNKNOWN")
      .notNull(),
    // Education — Academics
    currentStatus: varchar("current_status", { length: 80 }),
    schoolCollege: varchar("school_college", { length: 200 }),
    age: int("age"),
    lastQualification: varchar("last_qualification", { length: 120 }),
    boardUniversity: varchar("board_university", { length: 150 }),
    passingYear: int("passing_year"),
    marksPercent: varchar("marks_percent", { length: 40 }),
    // Education — Interest
    service: varchar("service", { length: 150 }),
    courseLevel: varchar("course_level", { length: 80 }),
    intakeYear: int("intake_year"),
    preferredCollege: varchar("preferred_college", { length: 200 }),
    preferredCity: varchar("preferred_city", { length: 120 }),
    budget: decimal("budget", { precision: 15, scale: 2 }),
    // Sales-specific
    designation: varchar("designation", { length: 120 }),
    industry: varchar("industry", { length: 120 }),
    companySize: varchar("company_size", { length: 60 }),
    requirement: text("requirement"),
    expectedValue: decimal("expected_value", { precision: 15, scale: 2 }),
    expectedCloseDate: date("expected_close_date", { mode: "string" }),
    // BPO-specific
    clientAccount: varchar("client_account", { length: 200 }),
    preferredLanguage: varchar("preferred_language", { length: 80 }),
    callOutcome: varchar("call_outcome", { length: 80 }),
    callbackAt: timestamp("callback_at", { mode: "date" }),
    callAttempts: int("call_attempts").default(0).notNull(),
    nextFollowUpAt: timestamp("next_follow_up_at", { mode: "date" }),
    source: mysqlEnum("source", [
      "WEBSITE",
      "FACEBOOK",
      "GOOGLE",
      "WALK_IN",
      "SOCIAL",
      "OFFLINE",
      "EVENT",
      "REFERRAL",
      "OUTBOUND",
      "OTHER",
    ])
      .default("OTHER")
      .notNull(),
    medium: varchar("medium", { length: 120 }),
    campaign: varchar("campaign", { length: 150 }),
    status: varchar("status", { length: 64 }).default("NEW").notNull(),
    customFieldsJson: json("custom_fields_json"),
    consentStatus: mysqlEnum("consent_status", [
      "UNKNOWN",
      "GRANTED",
      "WITHDRAWN",
    ])
      .default("UNKNOWN")
      .notNull(),
    dndCall: boolean("dnd_call").default(false).notNull(),
    dndWhatsapp: boolean("dnd_whatsapp").default(false).notNull(),
    dndEmail: boolean("dnd_email").default(false).notNull(),
    consentUpdatedAt: timestamp("consent_updated_at", { mode: "date" }),
    consentSource: varchar("consent_source", { length: 100 }),
    notes: text("notes"),
    ownerId: varchar("owner_id", { length: 36 }),
    convertedCompanyId: varchar("converted_company_id", { length: 36 }),
    convertedContactId: varchar("converted_contact_id", { length: 36 }),
    convertedDealId: varchar("converted_deal_id", { length: 36 }),
    convertedAt: timestamp("converted_at", { mode: "date" }),
    createdById: varchar("created_by_id", { length: 36 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("leads_ws_idx").on(table.workspaceId),
    index("leads_ws_status_idx").on(table.workspaceId, table.status),
    index("leads_ws_email_idx").on(table.workspaceId, table.email),
    index("idx_leads_ws_email_norm").on(table.workspaceId, table.emailNorm),
    index("idx_leads_ws_phone_digits").on(table.workspaceId, table.phoneDigits),
    index("idx_leads_ws_alt_phone_digits").on(
      table.workspaceId,
      table.altPhoneDigits,
    ),
    index("idx_leads_ws_state").on(table.workspaceId, table.state),
    index("idx_leads_ws_created_at").on(table.workspaceId, table.createdAt),
    index("leads_owner_idx").on(table.ownerId),
    foreignKey({
      name: "fk_leads_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_leads_owner",
      columns: [table.ownerId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_leads_conv_company",
      columns: [table.convertedCompanyId],
      foreignColumns: [companies.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_leads_conv_contact",
      columns: [table.convertedContactId],
      foreignColumns: [contacts.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_leads_conv_deal",
      columns: [table.convertedDealId],
      foreignColumns: [deals.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_leads_created_by",
      columns: [table.createdById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const crmActivities = mysqlTable(
  "crm_activities",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    entityType: mysqlEnum("entity_type", [
      "LEAD",
      "COMPANY",
      "CONTACT",
      "DEAL",
    ]).notNull(),
    entityId: varchar("entity_id", { length: 36 }).notNull(),
    type: mysqlEnum("type", [
      "NOTE",
      "CALL",
      "EMAIL",
      "MEETING",
      "STATUS_CHANGE",
    ]).notNull(),
    subject: varchar("subject", { length: 255 }),
    body: text("body"),
    visibility: mysqlEnum("visibility", ["INTERNAL", "CLIENT"])
      .default("INTERNAL")
      .notNull(),
    createdById: varchar("created_by_id", { length: 36 }),
    occurredAt: timestamp("occurred_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("crm_act_ws_entity_idx").on(
      table.workspaceId,
      table.entityType,
      table.entityId,
      table.occurredAt,
    ),
    index("crm_act_ws_vis_idx").on(table.workspaceId, table.visibility),
    index("crm_act_created_by_idx").on(table.createdById),
    foreignKey({
      name: "fk_crm_act_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_crm_act_created_by",
      columns: [table.createdById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const crmConsentLogs = mysqlTable(
  "crm_consent_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    entityType: mysqlEnum("entity_type", ["LEAD", "CONTACT"]).notNull(),
    entityId: varchar("entity_id", { length: 36 }).notNull(),
    channel: mysqlEnum("channel", [
      "CALL",
      "WHATSAPP",
      "EMAIL",
      "ALL",
    ]).notNull(),
    status: mysqlEnum("status", ["GRANTED", "WITHDRAWN"]).notNull(),
    purpose: varchar("purpose", { length: 255 }),
    source: varchar("source", { length: 100 }),
    proofNote: text("proof_note"),
    capturedById: varchar("captured_by_id", { length: 36 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    capturedAt: timestamp("captured_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("idx_crm_consent_ws_entity").on(
      table.workspaceId,
      table.entityType,
      table.entityId,
    ),
    index("idx_crm_consent_captured_at").on(table.capturedAt),
    foreignKey({
      name: "fk_crm_consent_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_crm_consent_actor",
      columns: [table.capturedById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const crmImportLogs = mysqlTable(
  "crm_import_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    fileType: mysqlEnum("file_type", ["CSV", "XLSX"]).notNull(),
    duplicateMode: mysqlEnum("duplicate_mode", ["SKIP", "UPDATE"])
      .default("SKIP")
      .notNull(),
    totalRows: int("total_rows").default(0).notNull(),
    importedCount: int("imported_count").default(0).notNull(),
    updatedCount: int("updated_count").default(0).notNull(),
    skippedCount: int("skipped_count").default(0).notNull(),
    errorCount: int("error_count").default(0).notNull(),
    status: mysqlEnum("status", ["COMPLETED", "FAILED"])
      .default("COMPLETED")
      .notNull(),
    errorReportCsv: text("error_report_csv"),
    errorReportExpiresAt: timestamp("error_report_expires_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("idx_crm_import_logs_ws_created").on(
      table.workspaceId,
      table.createdAt,
    ),
    foreignKey({
      name: "fk_crm_import_logs_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_crm_import_logs_user",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const crmImportSessions = mysqlTable(
  "crm_import_sessions",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    userId: varchar("user_id", { length: 36 }).notNull(),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    fileType: mysqlEnum("file_type", ["CSV", "XLSX"]).notNull(),
    headersJson: json("headers_json").notNull(),
    rowsJson: text("rows_json").notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("idx_crm_import_sessions_expires").on(table.expiresAt),
    index("idx_crm_import_sessions_ws_user").on(
      table.workspaceId,
      table.userId,
    ),
    foreignKey({
      name: "fk_crm_import_sessions_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_crm_import_sessions_user",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
  ],
);

export const crmAssignmentRules = mysqlTable(
  "crm_assignment_rules",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    matchSource: varchar("match_source", { length: 40 }),
    matchService: varchar("match_service", { length: 150 }),
    matchCity: varchar("match_city", { length: 120 }),
    assigneeIdsJson: json("assignee_ids_json").notNull(),
    cursorIndex: int("cursor_index").default(0).notNull(),
    priority: int("priority").default(0).notNull(),
    fallbackUnassigned: boolean("fallback_unassigned").default(true).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdById: varchar("created_by_id", { length: 36 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("idx_crm_assign_rules_ws_prio").on(table.workspaceId, table.priority),
    foreignKey({
      name: "fk_crm_assign_rules_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_crm_assign_rules_creator",
      columns: [table.createdById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const crmAssignmentLogs = mysqlTable(
  "crm_assignment_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    leadId: varchar("lead_id", { length: 36 }),
    ruleId: varchar("rule_id", { length: 36 }),
    assignedToId: varchar("assigned_to_id", { length: 36 }),
    reason: varchar("reason", { length: 255 }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_crm_assign_logs_ws_created").on(
      table.workspaceId,
      table.createdAt,
    ),
    foreignKey({
      name: "fk_crm_assign_logs_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_crm_assign_logs_lead",
      columns: [table.leadId],
      foreignColumns: [leads.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_crm_assign_logs_rule",
      columns: [table.ruleId],
      foreignColumns: [crmAssignmentRules.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_crm_assign_logs_user",
      columns: [table.assignedToId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const crmLeadStages = mysqlTable(
  "crm_lead_stages",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    slug: varchar("slug", { length: 64 }).notNull(),
    label: varchar("label", { length: 100 }).notNull(),
    color: varchar("color", { length: 20 }),
    position: int("position").default(0).notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    isConverted: boolean("is_converted").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    unique("uq_crm_lead_stages_ws_slug").on(table.workspaceId, table.slug),
    index("idx_crm_lead_stages_ws_pos").on(table.workspaceId, table.position),
    foreignKey({
      name: "fk_crm_lead_stages_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
  ],
);

export const crmCustomFields = mysqlTable(
  "crm_custom_fields",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    entityType: mysqlEnum("entity_type", ["LEAD"]).default("LEAD").notNull(),
    fieldKey: varchar("field_key", { length: 64 }).notNull(),
    label: varchar("label", { length: 120 }).notNull(),
    fieldType: mysqlEnum("field_type", [
      "TEXT",
      "NUMBER",
      "DATE",
      "DROPDOWN",
    ]).notNull(),
    optionsJson: json("options_json"),
    isRequired: boolean("is_required").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    position: int("position").default(0).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    unique("uq_crm_custom_fields_ws_key").on(
      table.workspaceId,
      table.entityType,
      table.fieldKey,
    ),
    index("idx_crm_custom_fields_ws_pos").on(table.workspaceId, table.position),
    foreignKey({
      name: "fk_crm_custom_fields_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
  ],
);

export const crmErasureLogs = mysqlTable(
  "crm_erasure_logs",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull(),
    entityType: mysqlEnum("entity_type", ["LEAD", "CONTACT"]).notNull(),
    entityRefHash: varchar("entity_ref_hash", { length: 64 }).notNull(),
    actorId: varchar("actor_id", { length: 36 }),
    reason: varchar("reason", { length: 255 }),
    summaryJson: json("summary_json"),
    erasedAt: timestamp("erased_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_crm_erasure_logs_ws_erased").on(
      table.workspaceId,
      table.erasedAt,
    ),
    foreignKey({
      name: "fk_crm_erasure_logs_ws",
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "fk_crm_erasure_logs_actor",
      columns: [table.actorId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
  ],
);

export const companiesRelations = relations(companies, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [companies.workspaceId],
    references: [workspaces.id],
  }),
  owner: one(users, {
    fields: [companies.ownerId],
    references: [users.id],
    relationName: "CompanyOwner",
  }),
  contacts: many(contacts),
  deals: many(deals),
  clientUsers: many(users, { relationName: "ClientCompany" }),
}));

export const contactsRelations = relations(contacts, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [contacts.workspaceId],
    references: [workspaces.id],
  }),
  company: one(companies, {
    fields: [contacts.companyId],
    references: [companies.id],
  }),
  owner: one(users, {
    fields: [contacts.ownerId],
    references: [users.id],
  }),
}));

export const pipelineStagesRelations = relations(
  pipelineStages,
  ({ one, many }) => ({
    workspace: one(workspaces, {
      fields: [pipelineStages.workspaceId],
      references: [workspaces.id],
    }),
    deals: many(deals),
  }),
);

export const dealsRelations = relations(deals, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [deals.workspaceId],
    references: [workspaces.id],
  }),
  company: one(companies, {
    fields: [deals.companyId],
    references: [companies.id],
  }),
  primaryContact: one(contacts, {
    fields: [deals.primaryContactId],
    references: [contacts.id],
  }),
  stage: one(pipelineStages, {
    fields: [deals.stageId],
    references: [pipelineStages.id],
  }),
  owner: one(users, {
    fields: [deals.ownerId],
    references: [users.id],
  }),
}));

export const leadsRelations = relations(leads, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [leads.workspaceId],
    references: [workspaces.id],
  }),
  owner: one(users, {
    fields: [leads.ownerId],
    references: [users.id],
  }),
  convertedCompany: one(companies, {
    fields: [leads.convertedCompanyId],
    references: [companies.id],
  }),
  convertedContact: one(contacts, {
    fields: [leads.convertedContactId],
    references: [contacts.id],
  }),
  convertedDeal: one(deals, {
    fields: [leads.convertedDealId],
    references: [deals.id],
  }),
}));

export const crmActivitiesRelations = relations(crmActivities, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [crmActivities.workspaceId],
    references: [workspaces.id],
  }),
  createdBy: one(users, {
    fields: [crmActivities.createdById],
    references: [users.id],
  }),
}));
