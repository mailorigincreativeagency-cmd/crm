import { v4 as uuidv4 } from "uuid";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  announcements,
  announcementTargets,
  notifications,
  roles,
  teams,
  users,
  workspaceMembers,
} from "../../db/schema";
import { emailOutboxService } from "../email/email-outbox.service";
import { notificationService } from "../notifications/notification.service";
import { ActivityService } from "../activity/activity.service";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { formatCronError, sanitizeLogText } from "../../utils/cronLogger";
import { AppError } from "../../utils/AppError";

export const ANNOUNCEMENT_TYPES = [
  "company.announcement.important",
  "company.announcement.normal",
  "company.info_rollout",
  "company.achievement",
] as const;

export type AnnouncementType = (typeof ANNOUNCEMENT_TYPES)[number];
export type AnnouncementPriority = "normal" | "high" | "critical";
export type AnnouncementAudienceType = "all" | "team" | "role" | "users";
export type AnnouncementStatus =
  | "scheduled"
  | "processing"
  | "sent"
  | "cancelled"
  | "failed";

export interface AnnouncementInput {
  type: AnnouncementType;
  priority?: AnnouncementPriority;
  sendEmail?: boolean;
  audienceType: AnnouncementAudienceType;
  targetIds?: string[];
  title: string;
  body: string;
  scheduledAt?: string | null;
}

const STUCK_PROCESSING_MINUTES = 10;
const activityService = new ActivityService();

function isValidType(raw: unknown): raw is AnnouncementType {
  return typeof raw === "string" && (ANNOUNCEMENT_TYPES as readonly string[]).includes(raw);
}

function isValidAudience(raw: unknown): raw is AnnouncementAudienceType {
  return raw === "all" || raw === "team" || raw === "role" || raw === "users";
}

function normalizePlainText(raw: unknown, maxLen: number): string {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, maxLen);
}

function normalizeTitle(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 255);
}

function resolvePolicy(
  type: AnnouncementType,
  requestedPriority?: AnnouncementPriority,
  requestedSendEmail?: boolean,
): { priority: AnnouncementPriority; sendEmail: boolean; skipEmail: boolean } {
  if (type === "company.announcement.important") {
    const sendEmail = requestedSendEmail !== undefined ? Boolean(requestedSendEmail) : true;
    const priority: AnnouncementPriority =
      requestedPriority === "critical" ? "critical" : "high";
    return { priority, sendEmail, skipEmail: !sendEmail };
  }
  if (type === "company.achievement") {
    // Achievements are strictly bell-only
    return { priority: "normal", sendEmail: false, skipEmail: true };
  }
  // Normal announcement and Info roll-out go into daily digest per user preferences
  return { priority: "normal", sendEmail: false, skipEmail: false };
}

function parseScheduledDate(raw?: string | null): Date | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return null;
  }
  const d = new Date(String(raw).trim());
  if (Number.isNaN(d.getTime())) {
    throw new AppError("Invalid scheduledAt date/time", 400, "INVALID_SCHEDULE");
  }
  if (d.getTime() <= Date.now()) {
    throw new AppError(
      "Scheduled time must be in the future",
      400,
      "SCHEDULE_IN_PAST",
    );
  }
  return d;
}

function uniqueStrings(arr?: unknown[]): string[] {
  if (!Array.isArray(arr)) return [];
  return Array.from(
    new Set(
      arr
        .map((v) => String(v ?? "").trim())
        .filter(Boolean),
    ),
  );
}

function targetKindForAudience(
  audienceType: AnnouncementAudienceType,
): "team" | "role" | "user" | null {
  if (audienceType === "team") return "team";
  if (audienceType === "role") return "role";
  if (audienceType === "users") return "user";
  return null;
}

export class AnnouncementService {
  /**
   * Options for composer dropdowns (teams, roles, active members in workspace).
   * Scoped strictly to `workspaceId` so HR doesn't need `user_management`.
   */
  async getComposerOptions(workspaceId: string) {
    const timezone = await getWorkspaceTimezone(workspaceId);

    const [teamRows, roleRows, memberRows] = await Promise.all([
      db
        .select({ id: teams.id, name: teams.name, color: teams.color })
        .from(teams)
        .where(eq(teams.workspaceId, workspaceId))
        .orderBy(asc(teams.name)),
      db
        .select({ id: roles.id, name: roles.name })
        .from(roles)
        .orderBy(asc(roles.name)),
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          avatar: users.avatar,
          roleName: roles.name,
          teamName: teams.name,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .innerJoin(roles, eq(workspaceMembers.roleId, roles.id))
        .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.isActive, "Active"),
          ),
        )
        .orderBy(asc(users.name)),
    ]);

    return {
      timezone,
      teams: teamRows,
      roles: roleRows,
      members: memberRows,
    };
  }

  /**
   * Validate targets belong to the workspace and return deduplicated active recipients.
   */
  async resolveRecipients(
    workspaceId: string,
    audienceType: AnnouncementAudienceType,
    rawTargetIds: string[],
    options?: { validateTargets?: boolean },
  ): Promise<{
    targetIds: string[];
    recipients: Array<{ id: string; name: string; email: string; avatar: string | null }>;
  }> {
    const targetIds = uniqueStrings(rawTargetIds);
    const shouldValidate = options?.validateTargets ?? true;

    if (audienceType === "all") {
      const recipients = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          avatar: users.avatar,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.isActive, "Active"),
          ),
        )
        .orderBy(asc(users.name));
      return { targetIds: [], recipients };
    }

    if (targetIds.length === 0) {
      if (shouldValidate) {
        throw new AppError(
          `Please select at least one ${audienceType === "users" ? "person" : audienceType}`,
          400,
          "TARGETS_REQUIRED",
        );
      }
      return { targetIds: [], recipients: [] };
    }

    if (audienceType === "team") {
      const validTeams = await db
        .select({ id: teams.id })
        .from(teams)
        .where(and(eq(teams.workspaceId, workspaceId), inArray(teams.id, targetIds)));
      if (shouldValidate && validTeams.length !== targetIds.length) {
        throw new AppError(
          "One or more selected teams do not belong to this workspace",
          400,
          "INVALID_TEAM_TARGET",
        );
      }
      const validIds = validTeams.map((t) => t.id);
      if (validIds.length === 0) return { targetIds: [], recipients: [] };

      const recipients = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          avatar: users.avatar,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.isActive, "Active"),
            inArray(workspaceMembers.teamId, validIds),
          ),
        )
        .orderBy(asc(users.name));
      return { targetIds: validIds, recipients: this.dedupeUsers(recipients) };
    }

    if (audienceType === "role") {
      const validRoles = await db
        .select({ id: roles.id })
        .from(roles)
        .where(inArray(roles.id, targetIds));
      if (shouldValidate && validRoles.length !== targetIds.length) {
        throw new AppError(
          "One or more selected roles are invalid",
          400,
          "INVALID_ROLE_TARGET",
        );
      }
      const validIds = validRoles.map((r) => r.id);
      if (validIds.length === 0) return { targetIds: [], recipients: [] };

      const recipients = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          avatar: users.avatar,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(users.isActive, "Active"),
            inArray(workspaceMembers.roleId, validIds),
          ),
        )
        .orderBy(asc(users.name));
      return { targetIds: validIds, recipients: this.dedupeUsers(recipients) };
    }

    // Specific users
    const recipients = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, "Active"),
          inArray(users.id, targetIds),
        ),
      )
      .orderBy(asc(users.name));

    const deduped = this.dedupeUsers(recipients);
    if (shouldValidate && deduped.length !== targetIds.length) {
      throw new AppError(
        "One or more selected people are inactive or not in this workspace",
        400,
        "INVALID_USER_TARGET",
      );
    }
    return { targetIds: deduped.map((u) => u.id), recipients: deduped };
  }

  private dedupeUsers<T extends { id: string }>(rows: T[]): T[] {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
    }
    return out;
  }

  async previewRecipients(
    workspaceId: string,
    audienceType: AnnouncementAudienceType,
    targetIds: string[],
  ) {
    if (!isValidAudience(audienceType)) {
      throw new AppError("Invalid audienceType", 400, "INVALID_AUDIENCE");
    }
    const resolved = await this.resolveRecipients(
      workspaceId,
      audienceType,
      targetIds,
      { validateTargets: audienceType !== "all" && targetIds.length > 0 },
    );
    return {
      count: resolved.recipients.length,
      sample: resolved.recipients.slice(0, 8),
    };
  }

  private async logAudit(params: {
    workspaceId: string;
    userId: string;
    action: string;
    actionTitle: string;
    announcementId: string;
    details: Record<string, any>;
    ipAddress?: string;
  }) {
    try {
      // Keep action/actionTitle strictly ASCII for live latin1 `activity_logs` columns;
      // UTF-8 title/body metadata goes safely into `details` (utf8mb4_bin JSON).
      await activityService.logActivity({
        workspaceId: params.workspaceId,
        userId: params.userId,
        action: params.action,
        actionTitle: params.actionTitle,
        entityType: "announcement",
        entityId: params.announcementId,
        details: params.details,
        ipAddress: params.ipAddress,
      });
    } catch (err) {
      console.error("[ANNOUNCEMENT_AUDIT_ERROR]", err);
    }
  }

  async create(
    workspaceId: string,
    actorId: string,
    input: AnnouncementInput,
    ipAddress?: string,
  ) {
    if (!isValidType(input.type)) {
      throw new AppError("Invalid announcement type", 400, "INVALID_TYPE");
    }
    if (!isValidAudience(input.audienceType)) {
      throw new AppError("Invalid audience type", 400, "INVALID_AUDIENCE");
    }
    const title = normalizeTitle(input.title);
    if (!title) {
      throw new AppError("Title is required", 400, "TITLE_REQUIRED");
    }
    const body = normalizePlainText(input.body, 10_000);
    if (!body) {
      throw new AppError("Message body is required", 400, "BODY_REQUIRED");
    }

    const scheduledDate = parseScheduledDate(input.scheduledAt);
    const policy = resolvePolicy(input.type, input.priority, input.sendEmail);
    const resolved = await this.resolveRecipients(
      workspaceId,
      input.audienceType,
      input.targetIds || [],
      { validateTargets: true },
    );

    if (resolved.recipients.length === 0) {
      throw new AppError(
        "No active recipients match the selected audience",
        400,
        "NO_RECIPIENTS",
      );
    }

    const id = uuidv4();
    const isScheduled = scheduledDate !== null;
    const targetKind = targetKindForAudience(input.audienceType);

    await db.insert(announcements).values({
      id,
      workspaceId,
      createdById: actorId,
      updatedById: actorId,
      type: input.type,
      priority: policy.priority,
      sendEmail: policy.sendEmail,
      audienceType: input.audienceType,
      title,
      body,
      status: isScheduled ? "scheduled" : "processing",
      scheduledAt: scheduledDate,
      lockedAt: isScheduled ? null : sql`UTC_TIMESTAMP()`,
      recipientCount: resolved.recipients.length,
    });

    if (targetKind && resolved.targetIds.length > 0) {
      await db.insert(announcementTargets).values(
        resolved.targetIds.map((targetId) => ({
          id: uuidv4(),
          announcementId: id,
          targetKind,
          targetId,
        })),
      );
    }

    await this.logAudit({
      workspaceId,
      userId: actorId,
      action: isScheduled ? "announcement.scheduled" : "announcement.sent",
      actionTitle: isScheduled ? "Scheduled announcement" : "Sent announcement",
      announcementId: id,
      details: {
        title,
        type: input.type,
        audienceType: input.audienceType,
        recipientCount: resolved.recipients.length,
        scheduledAt: scheduledDate ? scheduledDate.toISOString() : null,
      },
      ipAddress,
    });

    if (!isScheduled) {
      await this.dispatchAnnouncementById(id);
    }

    return this.getByIdForManager(id, workspaceId);
  }

  async updateScheduled(
    id: string,
    workspaceId: string,
    actorId: string,
    input: AnnouncementInput,
    ipAddress?: string,
  ) {
    const [existing] = await db
      .select()
      .from(announcements)
      .where(and(eq(announcements.id, id), eq(announcements.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new AppError("Announcement not found", 404, "NOT_FOUND");
    }
    if (existing.status !== "scheduled") {
      throw new AppError(
        "Only scheduled announcements can be edited",
        409,
        "NOT_SCHEDULED",
      );
    }

    if (!isValidType(input.type)) {
      throw new AppError("Invalid announcement type", 400, "INVALID_TYPE");
    }
    if (!isValidAudience(input.audienceType)) {
      throw new AppError("Invalid audience type", 400, "INVALID_AUDIENCE");
    }
    const title = normalizeTitle(input.title);
    if (!title) throw new AppError("Title is required", 400, "TITLE_REQUIRED");
    const body = normalizePlainText(input.body, 10_000);
    if (!body) throw new AppError("Message body is required", 400, "BODY_REQUIRED");

    const scheduledDate = parseScheduledDate(input.scheduledAt);
    if (!scheduledDate) {
      throw new AppError(
        "A future scheduled time is required when editing a scheduled announcement",
        400,
        "SCHEDULE_REQUIRED",
      );
    }

    const policy = resolvePolicy(input.type, input.priority, input.sendEmail);
    const resolved = await this.resolveRecipients(
      workspaceId,
      input.audienceType,
      input.targetIds || [],
      { validateTargets: true },
    );

    if (resolved.recipients.length === 0) {
      throw new AppError(
        "No active recipients match the selected audience",
        400,
        "NO_RECIPIENTS",
      );
    }

    const [updateRes] = await db
      .update(announcements)
      .set({
        updatedById: actorId,
        type: input.type,
        priority: policy.priority,
        sendEmail: policy.sendEmail,
        audienceType: input.audienceType,
        title,
        body,
        scheduledAt: scheduledDate,
        recipientCount: resolved.recipients.length,
      })
      .where(
        and(
          eq(announcements.id, id),
          eq(announcements.workspaceId, workspaceId),
          eq(announcements.status, "scheduled"),
        ),
      );

    if (Number((updateRes as any)?.affectedRows ?? 0) !== 1) {
      throw new AppError(
        "Announcement is no longer scheduled and cannot be edited",
        409,
        "NOT_SCHEDULED",
      );
    }

    await db
      .delete(announcementTargets)
      .where(eq(announcementTargets.announcementId, id));

    const targetKind = targetKindForAudience(input.audienceType);
    if (targetKind && resolved.targetIds.length > 0) {
      await db.insert(announcementTargets).values(
        resolved.targetIds.map((targetId) => ({
          id: uuidv4(),
          announcementId: id,
          targetKind,
          targetId,
        })),
      );
    }

    await this.logAudit({
      workspaceId,
      userId: actorId,
      action: "announcement.updated",
      actionTitle: "Updated scheduled announcement",
      announcementId: id,
      details: {
        title,
        type: input.type,
        audienceType: input.audienceType,
        recipientCount: resolved.recipients.length,
        scheduledAt: scheduledDate.toISOString(),
      },
      ipAddress,
    });

    return this.getByIdForManager(id, workspaceId);
  }

  async cancelScheduled(
    id: string,
    workspaceId: string,
    actorId: string,
    ipAddress?: string,
  ) {
    const [existing] = await db
      .select({ id: announcements.id, status: announcements.status, title: announcements.title })
      .from(announcements)
      .where(and(eq(announcements.id, id), eq(announcements.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new AppError("Announcement not found", 404, "NOT_FOUND");
    }

    const [res] = await db
      .update(announcements)
      .set({
        status: "cancelled",
        cancelledAt: sql`UTC_TIMESTAMP()`,
        lockedAt: null,
        updatedById: actorId,
      })
      .where(
        and(
          eq(announcements.id, id),
          eq(announcements.workspaceId, workspaceId),
          eq(announcements.status, "scheduled"),
        ),
      );

    if (Number((res as any)?.affectedRows ?? 0) !== 1) {
      throw new AppError(
        "Only scheduled announcements can be cancelled",
        409,
        "NOT_SCHEDULED",
      );
    }

    await this.logAudit({
      workspaceId,
      userId: actorId,
      action: "announcement.cancelled",
      actionTitle: "Cancelled announcement",
      announcementId: id,
      details: { title: existing.title },
      ipAddress,
    });

    return this.getByIdForManager(id, workspaceId);
  }

  async list(
    workspaceId: string,
    options?: { status?: string; limit?: number; offset?: number },
  ) {
    const limit = Math.max(1, Math.min(100, options?.limit ?? 30));
    const offset = Math.max(0, options?.offset ?? 0);
    const conditions = [eq(announcements.workspaceId, workspaceId)];

    const allowedStatuses = ["scheduled", "processing", "sent", "cancelled", "failed"];
    if (options?.status && allowedStatuses.includes(options.status)) {
      conditions.push(eq(announcements.status, options.status as AnnouncementStatus));
    }

    const [{ total }] = await db
      .select({ total: count() })
      .from(announcements)
      .where(and(...conditions));

    const rows = await db
      .select({
        id: announcements.id,
        type: announcements.type,
        priority: announcements.priority,
        sendEmail: announcements.sendEmail,
        audienceType: announcements.audienceType,
        title: announcements.title,
        body: announcements.body,
        status: announcements.status,
        scheduledAt: announcements.scheduledAt,
        sentAt: announcements.sentAt,
        cancelledAt: announcements.cancelledAt,
        recipientCount: announcements.recipientCount,
        inAppCreated: announcements.inAppCreated,
        emailsQueued: announcements.emailsQueued,
        lastError: announcements.lastError,
        createdAt: announcements.createdAt,
        createdById: announcements.createdById,
        createdByName: users.name,
        createdByAvatar: users.avatar,
      })
      .from(announcements)
      .leftJoin(users, eq(announcements.createdById, users.id))
      .where(and(...conditions))
      .orderBy(desc(announcements.createdAt))
      .limit(limit)
      .offset(offset);

    const targetMap = await this.loadTargetsMap(rows.map((r) => r.id));

    return {
      total: Number(total ?? 0),
      items: rows.map((r) => ({
        ...r,
        targetIds: targetMap.get(r.id)?.map((t) => t.targetId) || [],
        targets: targetMap.get(r.id) || [],
      })),
    };
  }

  private async loadTargetsMap(announcementIds: string[]) {
    const map = new Map<string, Array<{ targetKind: string; targetId: string }>>();
    if (announcementIds.length === 0) return map;

    const targetRows = await db
      .select({
        announcementId: announcementTargets.announcementId,
        targetKind: announcementTargets.targetKind,
        targetId: announcementTargets.targetId,
      })
      .from(announcementTargets)
      .where(inArray(announcementTargets.announcementId, announcementIds));

    for (const row of targetRows) {
      const list = map.get(row.announcementId) || [];
      list.push({ targetKind: row.targetKind, targetId: row.targetId });
      map.set(row.announcementId, list);
    }
    return map;
  }

  async getByIdForManager(id: string, workspaceId: string) {
    const [row] = await db
      .select({
        id: announcements.id,
        workspaceId: announcements.workspaceId,
        type: announcements.type,
        priority: announcements.priority,
        sendEmail: announcements.sendEmail,
        audienceType: announcements.audienceType,
        title: announcements.title,
        body: announcements.body,
        status: announcements.status,
        scheduledAt: announcements.scheduledAt,
        sentAt: announcements.sentAt,
        cancelledAt: announcements.cancelledAt,
        recipientCount: announcements.recipientCount,
        inAppCreated: announcements.inAppCreated,
        emailsQueued: announcements.emailsQueued,
        lastError: announcements.lastError,
        createdAt: announcements.createdAt,
        updatedAt: announcements.updatedAt,
        createdById: announcements.createdById,
        createdByName: users.name,
        createdByAvatar: users.avatar,
      })
      .from(announcements)
      .leftJoin(users, eq(announcements.createdById, users.id))
      .where(and(eq(announcements.id, id), eq(announcements.workspaceId, workspaceId)))
      .limit(1);

    if (!row) {
      throw new AppError("Announcement not found", 404, "NOT_FOUND");
    }

    const targetMap = await this.loadTargetsMap([row.id]);
    return {
      ...row,
      targetIds: targetMap.get(row.id)?.map((t) => t.targetId) || [],
      targets: targetMap.get(row.id) || [],
    };
  }

  /**
   * Recipient-safe detail view used by `/dashboard/announcements/:id`
   * (bell, Notification Center, and email links).
   * Allowed ONLY if user has `hr_dashboard` OR received a notification for it.
   */
  async getByIdForViewer(
    id: string,
    workspaceId: string,
    userId: string,
    canManage: boolean,
  ) {
    if (canManage) {
      return this.getByIdForManager(id, workspaceId);
    }

    const [row] = await db
      .select({
        id: announcements.id,
        type: announcements.type,
        priority: announcements.priority,
        title: announcements.title,
        body: announcements.body,
        status: announcements.status,
        sentAt: announcements.sentAt,
        createdAt: announcements.createdAt,
        createdByName: users.name,
        createdByAvatar: users.avatar,
      })
      .from(announcements)
      .leftJoin(users, eq(announcements.createdById, users.id))
      .where(and(eq(announcements.id, id), eq(announcements.workspaceId, workspaceId)))
      .limit(1);

    if (!row) {
      throw new AppError("Announcement not found", 404, "NOT_FOUND");
    }

    const [received] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.workspaceId, workspaceId),
          eq(notifications.recipientId, userId),
          eq(notifications.entityType, "announcement"),
          eq(notifications.entityId, id),
        ),
      )
      .limit(1);

    if (!received) {
      throw new AppError(
        "You don't have access to this announcement",
        403,
        "FORBIDDEN",
      );
    }

    return row;
  }

  /**
   * Dispatch an already-claimed (`status = 'processing'`) announcement.
   * Dedupe keys (`announcement:${id}`) make retries after a mid-send restart safe
   * with zero duplicate notifications or emails.
   */
  async dispatchAnnouncementById(id: string): Promise<{
    recipientCount: number;
    inAppCreated: number;
    emailsQueued: number;
    skippedDuplicates: number;
  }> {
    const [row] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, id))
      .limit(1);

    if (!row || row.status !== "processing") {
      return {
        recipientCount: 0,
        inAppCreated: 0,
        emailsQueued: 0,
        skippedDuplicates: 0,
      };
    }

    try {
      const targetRows = await db
        .select({ targetId: announcementTargets.targetId })
        .from(announcementTargets)
        .where(eq(announcementTargets.announcementId, row.id));

      const resolved = await this.resolveRecipients(
        row.workspaceId,
        row.audienceType,
        targetRows.map((t) => t.targetId),
        { validateTargets: false },
      );

      const policy = resolvePolicy(row.type, row.priority, row.sendEmail);
      const dispatchResult =
        resolved.recipients.length > 0
          ? await notificationService.dispatch({
              workspaceId: row.workspaceId,
              recipientIds: resolved.recipients.map((r) => r.id),
              actorId: row.createdById || null,
              type: row.type,
              priority: policy.priority,
              title: row.title,
              body: row.body,
              entityType: "announcement",
              entityId: row.id,
              linkUrl: `/dashboard/announcements/${row.id}`,
              dedupeKeyPrefix: `announcement:${row.id}`,
              ctaLabel: "View Announcement",
              skipEmail: policy.skipEmail,
              linkifyBody: true,
            })
          : { inAppCreated: 0, emailsQueued: 0, skippedDuplicates: 0 };

      await db
        .update(announcements)
        .set({
          status: "sent",
          sentAt: sql`UTC_TIMESTAMP()`,
          lockedAt: null,
          recipientCount: resolved.recipients.length,
          inAppCreated: sql`${announcements.inAppCreated} + ${dispatchResult.inAppCreated}`,
          emailsQueued: sql`${announcements.emailsQueued} + ${dispatchResult.emailsQueued}`,
          lastError: null,
        })
        .where(eq(announcements.id, row.id));

      return {
        recipientCount: resolved.recipients.length,
        ...dispatchResult,
      };
    } catch (err: any) {
      const safeErr = sanitizeLogText(formatCronError(err));
      await db
        .update(announcements)
        .set({
          status: "failed",
          lockedAt: null,
          lastError: safeErr,
        })
        .where(eq(announcements.id, row.id));
      throw err;
    }
  }

  /**
   * Cron worker:
   * - Publishes due `scheduled` announcements (`scheduled_at <= UTC_TIMESTAMP()`)
   * - Retries `processing` announcements stuck longer than 10 minutes after a restart
   * Protected by `cron_locks` DB mutex + atomic claim + notification/outbox dedupe keys.
   */
  async processDueAnnouncements(options?: {
    maxPerRun?: number;
    workerId?: string;
    skipLock?: boolean;
  }): Promise<{
    locked: boolean;
    claimed: number;
    sent: number;
    retriedStuck: number;
    failed: number;
  }> {
    const maxPerRun = Math.max(1, Math.min(50, options?.maxPerRun ?? 10));
    const workerId = options?.workerId || `ann-${uuidv4().slice(0, 8)}`;

    if (!options?.skipLock) {
      const gotLock = await emailOutboxService.acquireCronLock(
        "announcements_worker",
        workerId,
      );
      if (!gotLock) {
        return { locked: true, claimed: 0, sent: 0, retriedStuck: 0, failed: 0 };
      }
    }

    let claimed = 0;
    let sent = 0;
    let retriedStuck = 0;
    let failed = 0;

    try {
      const stuckCutoffSql = sql`TIMESTAMPADD(MINUTE, -${STUCK_PROCESSING_MINUTES}, UTC_TIMESTAMP())`;
      const isDueCondition = or(
        and(
          eq(announcements.status, "scheduled"),
          lte(announcements.scheduledAt, sql`UTC_TIMESTAMP()`),
        ),
        and(
          eq(announcements.status, "processing"),
          or(
            lte(announcements.lockedAt, stuckCutoffSql),
            and(
              isNull(announcements.lockedAt),
              lte(announcements.updatedAt, stuckCutoffSql),
            ),
          ),
        ),
      );

      const candidates = await db
        .select({
          id: announcements.id,
          status: announcements.status,
        })
        .from(announcements)
        .where(isDueCondition)
        .orderBy(asc(announcements.scheduledAt), asc(announcements.createdAt))
        .limit(maxPerRun);

      for (const candidate of candidates) {
        const [claimRes] = await db
          .update(announcements)
          .set({
            status: "processing",
            lockedAt: sql`UTC_TIMESTAMP()`,
          })
          .where(and(eq(announcements.id, candidate.id), isDueCondition));

        if (Number((claimRes as any)?.affectedRows ?? 0) !== 1) {
          continue;
        }

        claimed += 1;
        if (candidate.status === "processing") {
          retriedStuck += 1;
        }

        try {
          await this.dispatchAnnouncementById(candidate.id);
          sent += 1;
        } catch {
          failed += 1;
        }
      }

      const summary = { locked: false, claimed, sent, retriedStuck, failed };
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(
          "announcements_worker",
          workerId,
          failed > 0 ? "warn" : "ok",
          summary,
        );
      }
      return summary;
    } catch (err: any) {
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(
          "announcements_worker",
          workerId,
          "error",
          { error: sanitizeLogText(formatCronError(err)) },
        );
      }
      throw err;
    }
  }
}

export const announcementService = new AnnouncementService();
