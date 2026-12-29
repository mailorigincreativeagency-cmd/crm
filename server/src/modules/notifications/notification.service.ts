import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  notInArray,
  sql,
} from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  notifications,
  notificationPreferences,
  notificationUserSettings,
  taskAssignees,
  tasks,
  users,
  workspaceMembers,
  workspaces,
} from "../../db/schema";
import { emailOutboxService } from "../email/email-outbox.service";
import {
  NOTIFICATION_CATALOG,
  getNotificationDefinition,
  sanitizeNotificationLink,
  type NotificationCategory,
  type NotificationEmailMode,
  type NotificationPriority,
} from "./notification.catalog";
import {
  buildDailyDigestEmail,
  buildNotificationEmail,
} from "./notification.templates";
import { getWorkspaceDateString } from "../../utils/timezone";
import { AppError } from "../../utils/AppError";
import { stripLoneSurrogates, truncateSafe } from "../../utils/safeText";

const READ_RETENTION_DAYS = 90;

export interface DispatchNotificationInput {
  workspaceId: string;
  recipientIds: string[];
  actorId?: string | null;
  type: string;
  priority?: NotificationPriority;
  title: string;
  body?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  linkUrl?: string | null;
  dedupeKeyPrefix?: string | null;
  ctaLabel?: string;
  skipEmail?: boolean;
  linkifyBody?: boolean;
}

function getLocalHour(timeZone: string, date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  return Number(hourStr);
}

function diffCalendarDays(targetIso: string, todayIso: string): number {
  const a = new Date(`${targetIso}T00:00:00Z`).getTime();
  const b = new Date(`${todayIso}T00:00:00Z`).getTime();
  return Math.round((a - b) / (24 * 60 * 60 * 1000));
}

function isDuplicateKeyError(err: any): boolean {
  return (
    err?.code === "ER_DUP_ENTRY" ||
    err?.cause?.code === "ER_DUP_ENTRY" ||
    err?.errno === 1062 ||
    err?.cause?.errno === 1062
  );
}

export class NotificationService {
  /**
   * Dispatch an in-app notification + email (immediate via `email_outbox` or
   * deferred for daily digest) respecting workspace membership, active status,
   * and per-user preferences. Essential notices can never be disabled.
   */
  async dispatch(input: DispatchNotificationInput): Promise<{
    inAppCreated: number;
    emailsQueued: number;
    skippedDuplicates: number;
  }> {
    const def = getNotificationDefinition(input.type);
    if (!def) {
      throw new AppError(
        `Unknown notification type: ${input.type}`,
        400,
        "UNKNOWN_NOTIFICATION_TYPE",
      );
    }

    const uniqueIds = Array.from(new Set(input.recipientIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return { inAppCreated: 0, emailsQueued: 0, skippedDuplicates: 0 };
    }

    // Strictly restrict to ACTIVE members of this workspace
    const recipients = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .where(
        and(
          eq(workspaceMembers.workspaceId, input.workspaceId),
          eq(users.isActive, "Active"),
          inArray(users.id, uniqueIds),
        ),
      );

    if (recipients.length === 0) {
      return { inAppCreated: 0, emailsQueued: 0, skippedDuplicates: 0 };
    }

    const [ws] = await db
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, input.workspaceId))
      .limit(1);
    const workspaceName = ws?.name || "TaskFlow";

    const prefRows = await db
      .select({
        userId: notificationPreferences.userId,
        inAppEnabled: notificationPreferences.inAppEnabled,
        emailMode: notificationPreferences.emailMode,
      })
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.workspaceId, input.workspaceId),
          eq(notificationPreferences.type, input.type),
          inArray(
            notificationPreferences.userId,
            recipients.map((r) => r.id),
          ),
        ),
      );

    const prefByUser = new Map<
      string,
      { inAppEnabled: boolean; emailMode: NotificationEmailMode }
    >();
    for (const p of prefRows) {
      prefByUser.set(p.userId, {
        inAppEnabled: p.inAppEnabled,
        emailMode: p.emailMode,
      });
    }

    const safeLink = sanitizeNotificationLink(input.linkUrl);
    const safeTitle = truncateSafe(
      String(input.title || "").replace(/[\r\n]+/g, " ").trim(),
      255,
    );
    const safeBody = input.body
      ? stripLoneSurrogates(String(input.body)).trim()
      : null;

    let inAppCreated = 0;
    let emailsQueued = 0;
    let skippedDuplicates = 0;

    for (const recipient of recipients) {
      const pref = prefByUser.get(recipient.id);
      const inAppEnabled = def.isEssential
        ? true
        : (pref?.inAppEnabled ?? def.defaultInApp);
      const emailMode: NotificationEmailMode = input.skipEmail
        ? "off"
        : def.isEssential
          ? "immediate"
          : (pref?.emailMode ?? def.defaultEmailMode);

      const dedupeKey = input.dedupeKeyPrefix
        ? `${input.dedupeKeyPrefix}:${recipient.id}`.slice(0, 191)
        : null;

      let insertedInApp = false;
      let hadDuplicateInApp = false;
      if (inAppEnabled || emailMode === "digest") {
        // Store row if in-app is enabled OR needed to be picked up by daily digest
        try {
          await db.insert(notifications).values({
            id: uuidv4(),
            workspaceId: input.workspaceId,
            recipientId: recipient.id,
            actorId: input.actorId || null,
            type: def.type,
            category: def.category,
            priority: input.priority || (def.isEssential ? "high" : "normal"),
            isEssential: def.isEssential,
            title: safeTitle,
            body: safeBody,
            entityType: input.entityType || null,
            entityId: input.entityId || null,
            linkUrl: safeLink,
            dedupeKey,
            // If user opted out of in-app but wants digest, mark read immediately so bell stays clean
            readAt: inAppEnabled ? null : sql`UTC_TIMESTAMP()`,
            digestSentAt: emailMode === "digest" ? null : sql`UTC_TIMESTAMP()`,
          });
          insertedInApp = true;
          if (inAppEnabled) inAppCreated += 1;
        } catch (err: any) {
          if (dedupeKey && isDuplicateKeyError(err)) {
            hadDuplicateInApp = true;
            skippedDuplicates += 1;
            // Do NOT blindly skip immediate email on retry: a prior crash could have
            // inserted the bell row right before enqueuing the email. `email_outbox`
            // enforces its own unique `notif:<dedupeKey>` so no duplicate email is sent.
          } else {
            throw err;
          }
        }
      }

      if (emailMode === "immediate") {
        const emailLink =
          (def.type === "task.comment" || def.type === "task.mention") &&
          safeLink &&
          !safeLink.includes("tab=")
            ? `${safeLink}${safeLink.includes("?") ? "&" : "?"}tab=comments`
            : safeLink;
        const emailContent = buildNotificationEmail({
          workspaceName,
          recipientName: recipient.name,
          title: safeTitle,
          body: safeBody,
          linkUrl: emailLink,
          ctaLabel: input.ctaLabel,
          linkifyBody: input.linkifyBody,
        });

        const enq = await emailOutboxService.enqueue({
          workspaceId: input.workspaceId,
          senderId: input.actorId || null,
          recipientUserId: recipient.id,
          recipientEmail: recipient.email,
          recipientName: recipient.name,
          kind: def.type,
          subject: emailContent.subject,
          htmlBody: emailContent.htmlBody,
          textBody: emailContent.textBody,
          isEssential: def.isEssential,
          requireActiveMember: true,
          dedupeKey: dedupeKey ? `notif:${dedupeKey}` : null,
        });
        if (enq.queued) emailsQueued += 1;
        else if (enq.reason === "duplicate" && !insertedInApp && !hadDuplicateInApp) {
          skippedDuplicates += 1;
        }
      }
    }

    return { inAppCreated, emailsQueued, skippedDuplicates };
  }

  /**
   * Resolve task notification recipients: assignees + creator, excluding actor.
   * Team managers are EXCLUDED unless they are an assignee or creator.
   */
  async getTaskParticipantIds(
    taskId: string,
    workspaceId: string,
    excludeActorId?: string | null,
  ): Promise<string[]> {
    const [taskRow] = await db
      .select({
        createdById: tasks.createdById,
        assigneeId: tasks.assigneeId,
      })
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)))
      .limit(1);

    if (!taskRow) return [];

    const extraRows = await db
      .select({ userId: taskAssignees.userId })
      .from(taskAssignees)
      .where(eq(taskAssignees.taskId, taskId));

    const ids = new Set<string>();
    if (taskRow.createdById) ids.add(taskRow.createdById);
    if (taskRow.assigneeId) ids.add(taskRow.assigneeId);
    for (const r of extraRows) {
      if (r.userId) ids.add(r.userId);
    }
    if (excludeActorId) ids.delete(excludeActorId);
    return Array.from(ids);
  }

  /**
   * Lightweight bell polling summary with weak ETag for server/Passenger efficiency.
   */
  async getSummary(workspaceId: string, userId: string) {
    const [unreadRow] = await db
      .select({ total: count() })
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, workspaceId),
          eq(notifications.recipientId, userId),
          isNull(notifications.readAt),
        ),
      );

    const [latestRow] = await db
      .select({ id: notifications.id, createdAt: notifications.createdAt })
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, workspaceId),
          eq(notifications.recipientId, userId),
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(1);

    const unreadCount = Number(unreadRow?.total ?? 0);
    const latestId = latestRow?.id || null;
    const latestAt = latestRow?.createdAt ? latestRow.createdAt.toISOString() : null;
    const etag = `W/"${crypto
      .createHash("sha1")
      .update(`${unreadCount}:${latestId || ""}:${latestAt || ""}`)
      .digest("hex")
      .slice(0, 16)}"`;

    return { unreadCount, latestId, latestAt, etag };
  }

  async listInbox(
    workspaceId: string,
    userId: string,
    filters: {
      filter?: string;
      category?: string;
      type?: string;
      tab?: string;
      limit?: number;
      offset?: number;
    } = {},
  ) {
    const limit = Math.min(100, Math.max(1, filters.limit ?? 30));
    const offset = Math.max(0, filters.offset ?? 0);

    const baseWhere = and(
      eq(notifications.workspaceId, workspaceId),
      eq(notifications.recipientId, userId),
    );

    const conditions: any[] = [baseWhere];

    const normalizedTab = filters.tab ? filters.tab.toLowerCase() : undefined;
    if (normalizedTab === "unread" || filters.filter === "unread") {
      conditions.push(isNull(notifications.readAt));
    }
    if (normalizedTab === "mentions") {
      conditions.push(eq(notifications.type, "task.mention"));
    } else if (normalizedTab === "tasks") {
      conditions.push(eq(notifications.category, "task"));
    } else if (normalizedTab === "hr") {
      conditions.push(eq(notifications.category, "hr"));
    } else if (normalizedTab === "announcements") {
      conditions.push(eq(notifications.category, "company"));
    } else {
      const validCategories: NotificationCategory[] = [
        "task",
        "hr",
        "company",
        "system",
        "direct",
      ];
      if (
        filters.category &&
        validCategories.includes(filters.category as NotificationCategory)
      ) {
        conditions.push(
          eq(notifications.category, filters.category as NotificationCategory),
        );
      }
      if (filters.type && getNotificationDefinition(filters.type)) {
        conditions.push(eq(notifications.type, filters.type));
      }
    }

    const [[countsRow], [totalRow], rows] = await Promise.all([
      db
        .select({
          all: count(),
          unread: sql<number>`COALESCE(SUM(CASE WHEN ${notifications.readAt} IS NULL THEN 1 ELSE 0 END), 0)`,
          mentions: sql<number>`COALESCE(SUM(CASE WHEN ${notifications.type} = 'task.mention' THEN 1 ELSE 0 END), 0)`,
          tasks: sql<number>`COALESCE(SUM(CASE WHEN ${notifications.category} = 'task' THEN 1 ELSE 0 END), 0)`,
          hr: sql<number>`COALESCE(SUM(CASE WHEN ${notifications.category} = 'hr' THEN 1 ELSE 0 END), 0)`,
          announcements: sql<number>`COALESCE(SUM(CASE WHEN ${notifications.category} = 'company' THEN 1 ELSE 0 END), 0)`,
        })
        .from(notifications)
        .where(baseWhere),
      db
        .select({ total: count() })
        .from(notifications)
        .where(and(...conditions)),
      db
        .select({
          id: notifications.id,
          type: notifications.type,
          category: notifications.category,
          priority: notifications.priority,
          isEssential: notifications.isEssential,
          title: notifications.title,
          body: notifications.body,
          entityType: notifications.entityType,
          entityId: notifications.entityId,
          linkUrl: notifications.linkUrl,
          readAt: notifications.readAt,
          createdAt: notifications.createdAt,
          actorName: users.name,
          actorAvatar: users.avatar,
        })
        .from(notifications)
        .leftJoin(users, eq(notifications.actorId, users.id))
        .where(and(...conditions))
        .orderBy(desc(notifications.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    return {
      total: Number(totalRow?.total ?? 0),
      counts: {
        all: Number(countsRow?.all ?? 0),
        unread: Number(countsRow?.unread ?? 0),
        mentions: Number(countsRow?.mentions ?? 0),
        tasks: Number(countsRow?.tasks ?? 0),
        hr: Number(countsRow?.hr ?? 0),
        announcements: Number(countsRow?.announcements ?? 0),
      },
      items: rows,
    };
  }

  async markRead(id: string, workspaceId: string, userId: string) {
    const [existing] = await db
      .select({ id: notifications.id, readAt: notifications.readAt })
      .from(notifications)
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.workspaceId, workspaceId),
          eq(notifications.recipientId, userId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("Notification not found", 404, "NOT_FOUND");
    }

    if (!existing.readAt) {
      await db
        .update(notifications)
        .set({ readAt: sql`UTC_TIMESTAMP()` })
        .where(eq(notifications.id, id));
    }

    return { success: true, id };
  }

  async markUnread(id: string, workspaceId: string, userId: string) {
    const [existing] = await db
      .select({ id: notifications.id, readAt: notifications.readAt })
      .from(notifications)
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.workspaceId, workspaceId),
          eq(notifications.recipientId, userId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("Notification not found", 404, "NOT_FOUND");
    }

    if (existing.readAt) {
      await db
        .update(notifications)
        .set({ readAt: null })
        .where(eq(notifications.id, id));
    }

    return { success: true, id };
  }

  async markAllRead(
    workspaceId: string,
    userId: string,
    options?: { tab?: string },
  ) {
    const conditions: any[] = [
      eq(notifications.workspaceId, workspaceId),
      eq(notifications.recipientId, userId),
      isNull(notifications.readAt),
    ];
    const tab = options?.tab?.toLowerCase();
    if (tab === "mentions") {
      conditions.push(eq(notifications.type, "task.mention"));
    } else if (tab === "tasks") {
      conditions.push(eq(notifications.category, "task"));
    } else if (tab === "hr") {
      conditions.push(eq(notifications.category, "hr"));
    } else if (tab === "announcements") {
      conditions.push(eq(notifications.category, "company"));
    }

    const [result] = await db
      .update(notifications)
      .set({ readAt: sql`UTC_TIMESTAMP()` })
      .where(and(...conditions));
    return {
      success: true,
      updated: Number((result as any)?.affectedRows ?? 0),
    };
  }

  async getPreferences(workspaceId: string, userId: string) {
    const rows = await db
      .select({
        type: notificationPreferences.type,
        inAppEnabled: notificationPreferences.inAppEnabled,
        emailMode: notificationPreferences.emailMode,
      })
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.workspaceId, workspaceId),
          eq(notificationPreferences.userId, userId),
        ),
      );

    const byType = new Map(rows.map((r) => [r.type, r]));

    const [settings] = await db
      .select({ digestLocalHour: notificationUserSettings.digestLocalHour })
      .from(notificationUserSettings)
      .where(
        and(
          eq(notificationUserSettings.workspaceId, workspaceId),
          eq(notificationUserSettings.userId, userId),
        ),
      )
      .limit(1);

    return {
      digestLocalHour: settings?.digestLocalHour ?? 9,
      preferences: NOTIFICATION_CATALOG.map((def) => {
        const saved = byType.get(def.type);
        return {
          ...def,
          inAppEnabled: def.isEssential
            ? true
            : (saved?.inAppEnabled ?? def.defaultInApp),
          emailMode: def.isEssential
            ? ("immediate" as NotificationEmailMode)
            : (saved?.emailMode ?? def.defaultEmailMode),
        };
      }),
    };
  }

  async updatePreferences(
    workspaceId: string,
    userId: string,
    input: {
      digestLocalHour?: number;
      preferences?: Array<{
        type: string;
        inAppEnabled?: boolean;
        emailMode?: NotificationEmailMode;
      }>;
    },
  ) {
    if (input.digestLocalHour !== undefined) {
      const hour = Math.floor(Number(input.digestLocalHour));
      if (!Number.isFinite(hour) || hour < 0 || hour > 23) {
        throw new AppError(
          "digestLocalHour must be between 0 and 23",
          400,
          "INVALID_HOUR",
        );
      }
      await db
        .insert(notificationUserSettings)
        .values({ workspaceId, userId, digestLocalHour: hour })
        .onDuplicateKeyUpdate({ set: { digestLocalHour: hour } });
    }

    const allowedModes = new Set<string>(["immediate", "digest", "off"]);

    for (const item of input.preferences || []) {
      const def = getNotificationDefinition(item.type);
      if (!def) continue;

      if (def.isEssential) {
        if (item.inAppEnabled === false || (item.emailMode && item.emailMode !== "immediate")) {
          throw new AppError(
            `Essential notification "${def.label}" cannot be disabled`,
            400,
            "ESSENTIAL_LOCKED",
          );
        }
        continue;
      }

      const inAppEnabled =
        item.inAppEnabled !== undefined ? Boolean(item.inAppEnabled) : def.defaultInApp;
      const emailMode: NotificationEmailMode =
        item.emailMode && allowedModes.has(item.emailMode)
          ? item.emailMode
          : def.defaultEmailMode;

      await db
        .insert(notificationPreferences)
        .values({
          id: uuidv4(),
          workspaceId,
          userId,
          type: def.type,
          inAppEnabled,
          emailMode,
        })
        .onDuplicateKeyUpdate({
          set: { inAppEnabled, emailMode },
        });
    }

    return this.getPreferences(workspaceId, userId);
  }

  /**
   * Cron job: Task due reminders at 09:00 workspace time.
   * - due_soon: tomorrow (+1 day)
   * - due_today: today (0 days)
   * - overdue: day 1 (-1) and day 3 (-3) ONLY
   * - No reminders for DONE or CANCELLED tasks
   * - Strict deduplication per task x recipient x local date
   */
  async runTaskReminders(options?: {
    now?: Date;
    ignoreHour?: boolean;
    skipLock?: boolean;
    workspaceId?: string;
  }) {
    const workerId = `reminders-${uuidv4().slice(0, 8)}`;
    if (!options?.skipLock) {
      const locked = await emailOutboxService.acquireCronLock(
        "task_reminders",
        workerId,
      );
      if (!locked) {
        return { locked: true, checkedTasks: 0, created: 0, emailsQueued: 0 };
      }
    }

    let checkedTasks = 0;
    let created = 0;
    let emailsQueued = 0;

    try {
      const now = options?.now ?? new Date();
      const wsRows = options?.workspaceId
        ? await db
            .select({ id: workspaces.id, name: workspaces.name, timezone: workspaces.timezone })
            .from(workspaces)
            .where(eq(workspaces.id, options.workspaceId))
        : await db
            .select({ id: workspaces.id, name: workspaces.name, timezone: workspaces.timezone })
            .from(workspaces);

      for (const ws of wsRows) {
        const tz = ws.timezone || "UTC";
        const localHour = getLocalHour(tz, now);
        if (!options?.ignoreHour && localHour !== 9) {
          continue;
        }
        const todayIso = getWorkspaceDateString(tz, now);

        const openTasks = await db
          .select({
            id: tasks.id,
            title: tasks.title,
            dueDate: tasks.dueDate,
            status: tasks.status,
            createdById: tasks.createdById,
            assigneeId: tasks.assigneeId,
          })
          .from(tasks)
          .where(
            and(
              eq(tasks.workspaceId, ws.id),
              isNotNull(tasks.dueDate),
              notInArray(tasks.status, ["DONE", "CANCELLED"]),
            ),
          );

        for (const task of openTasks) {
          if (!task.dueDate) continue;
          checkedTasks += 1;
          const dueIso = getWorkspaceDateString(tz, new Date(task.dueDate));
          const delta = diffCalendarDays(dueIso, todayIso);

          let type: string | null = null;
          let title = "";
          let body = "";
          let priority: NotificationPriority = "normal";

          if (delta === 1) {
            type = "task.due_soon";
            title = `Due tomorrow: ${task.title}`;
            body = `This task is due on ${dueIso}.`;
            priority = "high";
          } else if (delta === 0) {
            type = "task.due_today";
            title = `Due today: ${task.title}`;
            body = `This task is due today (${dueIso}).`;
            priority = "high";
          } else if (delta === -1) {
            type = "task.overdue";
            title = `Overdue (1 day): ${task.title}`;
            body = `This task was due on ${dueIso}.`;
            priority = "high";
          } else if (delta === -3) {
            type = "task.overdue";
            title = `Overdue (3 days): ${task.title}`;
            body = `This task has been overdue since ${dueIso}.`;
            priority = "high";
          } else {
            continue;
          }

          const recipients = await this.getTaskParticipantIds(task.id, ws.id);
          if (recipients.length === 0) continue;

          const res = await this.dispatch({
            workspaceId: ws.id,
            recipientIds: recipients,
            type,
            priority,
            title,
            body,
            entityType: "task",
            entityId: task.id,
            linkUrl: `/dashboard/tasks?taskId=${task.id}`,
            dedupeKeyPrefix: `task_due:${type}:${task.id}:${todayIso}:d${delta}`,
            ctaLabel: "Open Task",
          });
          created += res.inAppCreated;
          emailsQueued += res.emailsQueued;
        }
      }

      const summary = { locked: false, checkedTasks, created, emailsQueued };
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(
          "task_reminders",
          workerId,
          "ok",
          summary,
        );
      }
      return summary;
    } catch (err: any) {
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(
          "task_reminders",
          workerId,
          "error",
          { error: String(err?.message || err).slice(0, 200) },
        );
      }
      throw err;
    }
  }

  /**
   * Cron job: Hourly daily digest batcher (matches each user's digest_local_hour
   * in their workspace timezone).
   */
  async runDailyDigest(options?: {
    now?: Date;
    ignoreHour?: boolean;
    skipLock?: boolean;
    workspaceId?: string;
  }) {
    const workerId = `digest-${uuidv4().slice(0, 8)}`;
    if (!options?.skipLock) {
      const locked = await emailOutboxService.acquireCronLock(
        "daily_digest",
        workerId,
      );
      if (!locked) {
        return { locked: true, digestsQueued: 0, itemsBundled: 0 };
      }
    }

    let digestsQueued = 0;
    let itemsBundled = 0;

    try {
      const now = options?.now ?? new Date();
      const wsRows = options?.workspaceId
        ? await db
            .select({ id: workspaces.id, name: workspaces.name, timezone: workspaces.timezone })
            .from(workspaces)
            .where(eq(workspaces.id, options.workspaceId))
        : await db
            .select({ id: workspaces.id, name: workspaces.name, timezone: workspaces.timezone })
            .from(workspaces);

      const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      for (const ws of wsRows) {
        const tz = ws.timezone || "UTC";
        const localHour = getLocalHour(tz, now);
        const todayIso = getWorkspaceDateString(tz, now);

        const members = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            digestLocalHour: notificationUserSettings.digestLocalHour,
          })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .leftJoin(
            notificationUserSettings,
            and(
              eq(notificationUserSettings.workspaceId, ws.id),
              eq(notificationUserSettings.userId, users.id),
            ),
          )
          .where(
            and(
              eq(workspaceMembers.workspaceId, ws.id),
              eq(users.isActive, "Active"),
            ),
          );

        for (const member of members) {
          const targetHour = member.digestLocalHour ?? 9;
          if (!options?.ignoreHour && localHour !== targetHour) {
            continue;
          }

          const pendingItems = await db
            .select({
              id: notifications.id,
              type: notifications.type,
              category: notifications.category,
              title: notifications.title,
              body: notifications.body,
              linkUrl: notifications.linkUrl,
              createdAt: notifications.createdAt,
            })
            .from(notifications)
            .where(
              and(
                eq(notifications.workspaceId, ws.id),
                eq(notifications.recipientId, member.id),
                isNull(notifications.digestSentAt),
                gte(notifications.createdAt, since),
              ),
            )
            .orderBy(desc(notifications.createdAt));

          if (pendingItems.length === 0) continue;

          const emailData = buildDailyDigestEmail({
            workspaceName: ws.name,
            recipientName: member.name,
            localDate: todayIso,
            items: pendingItems.map((item) => ({
              ...item,
              linkUrl:
                (item.type === "task.comment" || item.type === "task.mention") &&
                item.linkUrl &&
                !item.linkUrl.includes("tab=")
                  ? `${item.linkUrl}${item.linkUrl.includes("?") ? "&" : "?"}tab=comments`
                  : item.linkUrl,
            })),
          });

          const enq = await emailOutboxService.enqueue({
            workspaceId: ws.id,
            recipientUserId: member.id,
            recipientEmail: member.email,
            recipientName: member.name,
            kind: "notification.digest",
            subject: emailData.subject,
            htmlBody: emailData.htmlBody,
            textBody: emailData.textBody,
            requireActiveMember: true,
            dedupeKey: `digest:${ws.id}:${member.id}:${todayIso}`,
          });

          if (enq.queued || enq.reason === "duplicate") {
            await db
              .update(notifications)
              .set({ digestSentAt: sql`UTC_TIMESTAMP()` })
              .where(
                inArray(
                  notifications.id,
                  pendingItems.map((i) => i.id),
                ),
              );
          }

          if (enq.queued) {
            digestsQueued += 1;
            itemsBundled += pendingItems.length;
          }
        }
      }

      const summary = { locked: false, digestsQueued, itemsBundled };
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(
          "daily_digest",
          workerId,
          "ok",
          summary,
        );
      }
      return summary;
    } catch (err: any) {
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(
          "daily_digest",
          workerId,
          "error",
          { error: String(err?.message || err).slice(0, 200) },
        );
      }
      throw err;
    }
  }

  /**
   * Retention cleanup: delete read notifications older than 90 days.
   */
  async clearOldReadNotifications(
    retentionDays = READ_RETENTION_DAYS,
  ): Promise<number> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const [result] = await db
      .delete(notifications)
      .where(
        and(
          isNotNull(notifications.readAt),
          lt(notifications.readAt, cutoff),
        ),
      );
    return Number((result as any)?.affectedRows ?? 0);
  }
}

export const notificationService = new NotificationService();
