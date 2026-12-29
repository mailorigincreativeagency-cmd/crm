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
export const users = mysqlTable("users", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  email: varchar("email", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 150 }).notNull(),
  phone: varchar("phone", { length: 20 }),
  password: text("password").notNull(),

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
});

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
    parentTaskId: varchar("parent_task_id", { length: 36 }),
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

// 1. Attendance (One row per employee per "Business Day")
export const attendance = mysqlTable(
  "attendance",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),

    // The "Business Date" (e.g., 2026-05-27)
    // For night shifts, this is the date the shift STARTED.
    date: date("date", { mode: "string" }).notNull(),

    // Detailed Timestamps
    checkInTime: timestamp("check_in_time", {
      mode: "date",
    }), // First punch of the day
    checkOutTime: timestamp("check_out_time", {
      mode: "date",
    }), // Last punch of the day

    // Calculations
    totalMinutes: int("total_minutes").default(0),
    status: mysqlEnum("status", [
      "PRESENT",
      "LATE",
      "ABSENT",
      "HALF_DAY",
      "ON_LEAVE",
      "SYSTEM_CLOSED",
    ])
      .default("ABSENT")
      .notNull(),

    // Flags for the Cron Job
    isSystemGenerated: boolean("is_system_generated").default(false),
    notes: text("notes"),
  },
  (table) => [
    unique("user_workspace_date_unique").on(
      table.userId,
      table.workspaceId,
      table.date,
    ),
  ],
);

export const attendanceSettings = mysqlTable(
  "attendance_settings",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),

    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),

    // minimun working minutes required to be considered PRESENT
    minimumPresentMinutes: int("minimum_present_minutes")
      .notNull()
      .default(480),

    // minimun working minutes required to be considered HALF_DAY
    minimumHalfDayMinutes: int("minimum_half_day_minutes")
      .notNull()
      .default(240),

    // Missed punch-in reminder settings (Migration 0015)
    missedPunchInEnabled: boolean("missed_punch_in_enabled")
      .notNull()
      .default(false),
    missedPunchInTime: varchar("missed_punch_in_time", { length: 5 })
      .notNull()
      .default("11:30"),
    weeklyOffDays: varchar("weekly_off_days", { length: 20 })
      .notNull()
      .default("0"),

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
    //One attendance setting record per workspace
    unique("attendance_settings_workspace_unique").on(table.workspaceId),
  ],
);

// Workspace Holidays (Migration 0015)
export const workspaceHolidays = mysqlTable(
  "workspace_holidays",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    holidayDate: date("holiday_date", { mode: "string" }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    createdById: varchar("created_by_id", { length: 36 }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    unique("ws_holidays_ws_date_unique").on(
      table.workspaceId,
      table.holidayDate,
    ),
    index("ws_holidays_date_idx").on(table.holidayDate),
    index("ws_holidays_creator_fk_idx").on(table.createdById),
  ],
);

// 2. Attendance Logs (Every single Punch-In and Punch-Out)
export const attendanceLogs = mysqlTable("attendance_logs", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  attendanceId: varchar("attendance_id", { length: 36 })
    .notNull()
    .references(() => attendance.id, { onDelete: "cascade" }),
  type: mysqlEnum("type", ["IN", "OUT"]).notNull(),
  timestamp: timestamp("timestamp", {
    mode: "date",
  })
    .defaultNow()
    .notNull(),
});

// Leaves
export const leaves = mysqlTable(
  "leaves",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leaveTypeId: varchar("leave_type_id", { length: 36 })
      .notNull()
      .references(() => leaveTypes.id, { onDelete: "restrict" }),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    status: mysqlEnum("status", ["PENDING", "APPROVED", "REJECTED"])
      .default("PENDING")
      .notNull(),
    reason: text("reason"),
    approvedById: varchar("approved_by_id", { length: 36 }).references(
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
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    // 1. Prevents identical double-submissions
    unique("user_leave_exact_unique").on(
      table.userId,
      table.workspaceId,
      table.startDate,
      table.endDate,
    ),
    // 2. Optimizes the "Overlap Search" we're about to write
    index("leave_overlap_idx").on(
      table.userId,
      table.workspaceId,
      table.startDate,
      table.endDate,
    ),
  ],
);

// Leave Types
export const leaveTypes = mysqlTable("leave_types", {
  id: varchar("id", { length: 36 })
    .primaryKey()
    .default(sql`(UUID())`),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  description: text("description"),
  color: varchar("color", { length: 7 }).notNull().default("#3b82f6"),
  isPaid: boolean("is_paid").notNull().default(true),
  defaultDays: int("default_days").notNull().default(0),
  requiresApproval: boolean("requires_approval").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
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
});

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

// ============================================================
// REIMBURSEMENT EXPENSE TYPES
// ============================================================

export const reimbursementExpenseTypes = mysqlTable(
  "reimbursement_expense_types",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),

    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),

    name: varchar("name", { length: 100 }).notNull(),

    description: text("description"),

    isActive: boolean("is_active").notNull().default(true),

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
    unique("reimbursement_expense_type_name_unique").on(
      table.workspaceId,
      table.name,
    ),
    index("reimbursement_expense_types_workspace_idx").on(table.workspaceId),
    index("reimbursement_expense_types_active_idx").on(
      table.workspaceId,
      table.isActive,
    ),
  ],
);

// ============================================================
// REIMBURSEMENTS
// ============================================================

export const reimbursements = mysqlTable(
  "reimbursements",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),

    // Workspace / company
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),

    // Employee who submitted the claim
    employeeId: varchar("employee_id", { length: 36 })
      .notNull()
      .references(() => users.id),

    // Human-readable claim number
    claimNumber: varchar("claim_number", { length: 50 }).notNull().unique(),

    // Expense type
    expenseTypeId: varchar("expense_type_id", { length: 36 })
      .notNull()
      .references(() => reimbursementExpenseTypes.id, {
        onDelete: "restrict",
      }),

    // Basic expense information
    title: varchar("title", { length: 255 }).notNull(),

    description: text("description").notNull(),

    // DECIMAL is preferable for monetary values.
    // API layer should convert this to Number before sending to frontend.
    amount: decimal("amount", {
      precision: 15,
      scale: 2,
    }).notNull(),

    // ISO 4217 currency code: INR, USD, EUR, etc.
    currency: varchar("currency", {
      length: 3,
    })
      .notNull()
      .default("INR"),

    expenseDate: date("expense_date", {
      mode: "string",
    }).notNull(),

    submittedAt: timestamp("submitted_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),

    additionalNotes: text("additional_notes"),

    // ========================================================
    // PAYMENT
    // ========================================================

    paymentMethod: mysqlEnum("payment_method", ["BANK", "UPI", "QR"]).notNull(),

    // ========================================================
    // STATUS
    // ========================================================

    status: mysqlEnum("status", ["PENDING", "APPROVED", "REJECTED", "PAID"])
      .default("PENDING")
      .notNull(),

    // ========================================================
    // APPROVAL
    // ========================================================

    approvedById: varchar("approved_by_id", { length: 36 }).references(
      () => users.id,
    ),

    approvedAt: timestamp("approved_at", {
      mode: "date",
    }),

    // ========================================================
    // REJECTION
    // ========================================================

    rejectedById: varchar("rejected_by_id", { length: 36 }).references(
      () => users.id,
    ),

    rejectedAt: timestamp("rejected_at", {
      mode: "date",
    }),

    rejectionReason: text("rejection_reason"),

    // ========================================================
    // PAYMENT COMPLETION
    // ========================================================

    paidById: varchar("paid_by_id", { length: 36 }).references(() => users.id),

    paidAt: timestamp("paid_at", {
      mode: "date",
    }),

    paymentReference: varchar("payment_reference", {
      length: 255,
    }),

    paymentNotes: text("payment_notes"),

    // ========================================================
    // AUDIT
    // ========================================================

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
    index("reimbursements_workspace_idx").on(table.workspaceId),

    index("reimbursements_employee_idx").on(table.employeeId),

    index("reimbursements_status_idx").on(table.workspaceId, table.status),

    index("reimbursements_submitted_idx").on(
      table.workspaceId,
      table.submittedAt,
    ),

    index("reimbursements_expense_date_idx").on(
      table.workspaceId,
      table.expenseDate,
    ),

    index("reimbursements_expense_type_idx").on(table.expenseTypeId),

    index("reimbursements_approved_by_idx").on(table.approvedById),

    index("reimbursements_rejected_by_idx").on(table.rejectedById),

    index("reimbursements_paid_by_idx").on(table.paidById),
  ],
);

// ============================================================
// REIMBURSEMENT PAYMENT DETAILS
// ============================================================

export const reimbursementPaymentDetails = mysqlTable(
  "reimbursement_payment_details",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),

    reimbursementId: varchar("reimbursement_id", { length: 36 }).notNull(),

    // ========================================================
    // UPI
    // ========================================================

    upiId: varchar("upi_id", {
      length: 255,
    }),

    // ========================================================
    // BANK
    // ========================================================

    accountHolderName: varchar("account_holder_name", {
      length: 150,
    }),

    bankName: varchar("bank_name", {
      length: 150,
    }),

    accountNumber: varchar("account_number", {
      length: 100,
    }),

    ifsc: varchar("ifsc", {
      length: 20,
    }),

    // ========================================================
    // QR CODE
    // ========================================================

    qrCodeUrl: varchar("qr_code_url", {
      length: 1000,
    }),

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
    unique("reimbursement_payment_details_unique").on(table.reimbursementId),

    index("reimbursement_payment_details_reimbursement_idx").on(
      table.reimbursementId,
    ),

    foreignKey({
      name: "fk_reimb_pay_details_reimb",
      columns: [table.reimbursementId],
      foreignColumns: [reimbursements.id],
    }).onDelete("cascade"),
  ],
);

// ============================================================
// REIMBURSEMENT ATTACHMENTS
// ============================================================

export const reimbursementAttachments = mysqlTable(
  "reimbursement_attachments",
  {
    id: varchar("id", { length: 36 })
      .primaryKey()
      .default(sql`(UUID())`),

    reimbursementId: varchar("reimbursement_id", { length: 36 }).notNull(),

    uploadedById: varchar("uploaded_by_id", { length: 36 }).notNull(),

    name: varchar("name", {
      length: 255,
    }).notNull(),

    // Storage path / key
    storageKey: varchar("storage_key", {
      length: 1000,
    }).notNull(),

    // Public/signed URL if your storage strategy uses one
    url: varchar("url", {
      length: 1500,
    }),

    mimeType: varchar("mime_type", {
      length: 100,
    }).notNull(),

    sizeBytes: int("size_bytes").notNull(),

    attachmentType: mysqlEnum("attachment_type", [
      "RECEIPT",
      "INVOICE",
      "PAYMENT_PROOF",
      "QR_CODE",
      "OTHER",
    ])
      .default("RECEIPT")
      .notNull(),

    createdAt: timestamp("created_at", {
      mode: "date",
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("reimbursement_attachments_claim_idx").on(table.reimbursementId),

    index("reimbursement_attachments_uploaded_by_idx").on(table.uploadedById),

    foreignKey({
      name: "fk_reimb_att_reimb",
      columns: [table.reimbursementId],
      foreignColumns: [reimbursements.id],
    }).onDelete("cascade"),

    foreignKey({
      name: "fk_reimb_att_uploader",
      columns: [table.uploadedById],
      foreignColumns: [users.id],
    }),
  ],
);

// ==================== RELATIONS ====================

export const workspacesRelations = relations(workspaces, ({ one, many }) => ({
  members: many(workspaceMembers),
  teams: many(teams),
  tasks: many(tasks),
  activityLogs: many(activityLogs),
  leaveTypes: many(leaveTypes),

  attendanceSettings: one(attendanceSettings),

  reimbursementExpenseTypes: many(reimbursementExpenseTypes),

  reimbursements: many(reimbursements),
}));

export const usersRelations = relations(users, ({ many }) => ({
  workspaceMemberships: many(workspaceMembers),
  customPermissions: many(userPermissions),
  assignedTasks: many(tasks, { relationName: "TaskAssignee" }),
  createdTasks: many(tasks, { relationName: "TaskCreator" }),
  updatedTasks: many(tasks, { relationName: "TaskUpdater" }),
  activityLogs: many(activityLogs),
  attendance: many(attendance),
  leaves: many(leaves, { relationName: "LeaveApplicant" }),
  approvedLeaves: many(leaves, { relationName: "LeaveApprover" }),
  sentEmails: many(emailLogs, { relationName: "EmailSender" }),
  taskComments: many(taskComments),

  // ========================================================
  // REIMBURSEMENTS
  // ========================================================

  reimbursementClaims: many(reimbursements, {
    relationName: "ReimbursementEmployee",
  }),

  approvedReimbursements: many(reimbursements, {
    relationName: "ReimbursementApprover",
  }),

  rejectedReimbursements: many(reimbursements, {
    relationName: "ReimbursementRejector",
  }),

  paidReimbursements: many(reimbursements, {
    relationName: "ReimbursementPayer",
  }),

  reimbursementAttachments: many(reimbursementAttachments),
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

export const attendanceRelations = relations(attendance, ({ one, many }) => ({
  user: one(users, { fields: [attendance.userId], references: [users.id] }),
  workspace: one(workspaces, {
    fields: [attendance.workspaceId],
    references: [workspaces.id],
  }),
  logs: many(attendanceLogs),
}));

export const attendanceSettingsRelations = relations(
  attendanceSettings,
  ({ one }) => ({
    workspace: one(workspaces, {
      fields: [attendanceSettings.workspaceId],
      references: [workspaces.id],
    }),
  }),
);

export const attendanceLogsRelations = relations(attendanceLogs, ({ one }) => ({
  attendance: one(attendance, {
    fields: [attendanceLogs.attendanceId],
    references: [attendance.id],
  }),
}));

export const leavesRelations = relations(leaves, ({ one }) => ({
  user: one(users, {
    fields: [leaves.userId],
    references: [users.id],
    relationName: "LeaveApplicant", // FIX: Added relationName
  }),
  workspace: one(workspaces, {
    fields: [leaves.workspaceId],
    references: [workspaces.id],
  }),
  leaveType: one(leaveTypes, {
    fields: [leaves.leaveTypeId],
    references: [leaveTypes.id],
  }),
  approvedBy: one(users, {
    fields: [leaves.approvedById],
    references: [users.id],
    relationName: "LeaveApprover", // Matches usersRelations.approvedLeaves
  }),
}));

export const leaveTypesRelations = relations(leaveTypes, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [leaveTypes.workspaceId],
    references: [workspaces.id],
  }),
  leaves: many(leaves),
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

export const reimbursementExpenseTypesRelations = relations(
  reimbursementExpenseTypes,
  ({ one, many }) => ({
    workspace: one(workspaces, {
      fields: [reimbursementExpenseTypes.workspaceId],
      references: [workspaces.id],
    }),

    reimbursements: many(reimbursements),
  }),
);

export const reimbursementsRelations = relations(
  reimbursements,
  ({ one, many }) => ({
    workspace: one(workspaces, {
      fields: [reimbursements.workspaceId],
      references: [workspaces.id],
    }),

    employee: one(users, {
      fields: [reimbursements.employeeId],
      references: [users.id],
      relationName: "ReimbursementEmployee",
    }),

    expenseType: one(reimbursementExpenseTypes, {
      fields: [reimbursements.expenseTypeId],
      references: [reimbursementExpenseTypes.id],
    }),

    paymentDetails: one(reimbursementPaymentDetails),

    attachments: many(reimbursementAttachments),

    approvedBy: one(users, {
      fields: [reimbursements.approvedById],
      references: [users.id],
      relationName: "ReimbursementApprover",
    }),

    rejectedBy: one(users, {
      fields: [reimbursements.rejectedById],
      references: [users.id],
      relationName: "ReimbursementRejector",
    }),

    paidBy: one(users, {
      fields: [reimbursements.paidById],
      references: [users.id],
      relationName: "ReimbursementPayer",
    }),
  }),
);

export const reimbursementPaymentDetailsRelations = relations(
  reimbursementPaymentDetails,
  ({ one }) => ({
    reimbursement: one(reimbursements, {
      fields: [reimbursementPaymentDetails.reimbursementId],
      references: [reimbursements.id],
    }),
  }),
);

export const reimbursementAttachmentsRelations = relations(
  reimbursementAttachments,
  ({ one }) => ({
    reimbursement: one(reimbursements, {
      fields: [reimbursementAttachments.reimbursementId],
      references: [reimbursements.id],
    }),

    uploadedBy: one(users, {
      fields: [reimbursementAttachments.uploadedById],
      references: [users.id],
    }),
  }),
);

// ============================================================
// ANNOUNCEMENTS (Phase 3)
// ============================================================

export const announcements = mysqlTable(
  "announcements",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdById: varchar("created_by_id", { length: 36 }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    updatedById: varchar("updated_by_id", { length: 36 }).references(
      () => users.id,
      { onDelete: "set null" },
    ),
    type: mysqlEnum("type", [
      "company.announcement.important",
      "company.announcement.normal",
      "company.info_rollout",
      "company.achievement",
    ]).notNull(),
    priority: mysqlEnum("priority", ["normal", "high", "critical"])
      .default("normal")
      .notNull(),
    sendEmail: boolean("send_email").default(false).notNull(),
    audienceType: mysqlEnum("audience_type", [
      "all",
      "team",
      "role",
      "users",
    ]).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    body: mediumtext("body").notNull(),
    status: mysqlEnum("status", [
      "scheduled",
      "processing",
      "sent",
      "cancelled",
      "failed",
    ])
      .default("scheduled")
      .notNull(),
    scheduledAt: timestamp("scheduled_at", { mode: "date" }),
    lockedAt: timestamp("locked_at", { mode: "date" }),
    sentAt: timestamp("sent_at", { mode: "date" }),
    cancelledAt: timestamp("cancelled_at", { mode: "date" }),
    recipientCount: int("recipient_count").default(0).notNull(),
    inAppCreated: int("in_app_created").default(0).notNull(),
    emailsQueued: int("emails_queued").default(0).notNull(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("announcements_ws_status_sched_idx").on(
      table.workspaceId,
      table.status,
      table.scheduledAt,
    ),
    index("announcements_cron_due_idx").on(table.status, table.scheduledAt),
    index("announcements_cron_stuck_idx").on(table.status, table.lockedAt),
    index("announcements_ws_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const announcementTargets = mysqlTable(
  "announcement_targets",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    announcementId: varchar("announcement_id", { length: 36 })
      .notNull()
      .references(() => announcements.id, { onDelete: "cascade" }),
    targetKind: mysqlEnum("target_kind", ["team", "role", "user"]).notNull(),
    targetId: varchar("target_id", { length: 36 }).notNull(),
  },
  (table) => [
    unique("announcement_target_unique").on(
      table.announcementId,
      table.targetKind,
      table.targetId,
    ),
    index("announcement_targets_lookup_idx").on(
      table.targetKind,
      table.targetId,
    ),
  ],
);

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
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .onUpdateNow()
      .notNull(),
  },
  (table) => [
    index("ue_ws_date_idx").on(table.workspaceId, table.eventDate),
    index("ue_ws_creator_idx").on(table.workspaceId, table.createdById),
    index("ue_reminder_due_idx").on(
      table.reminderSentAt,
      table.reminderAtUtc,
      table.eventStartUtc,
    ),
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
