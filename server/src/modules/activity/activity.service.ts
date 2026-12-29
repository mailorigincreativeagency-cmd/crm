// src/modules/activity/activity.service.ts

import { db } from "../../db/drizzle";
import {
  activityLogs,
  companies,
  contacts,
  deals,
  leads,
  tasks,
  users,
  workspaceMembers,
} from "../../db/schema";
import {
  eq,
  and,
  like,
  or,
  ne,
  desc,
  asc,
  gte,
  lt,
  count,
  inArray,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  buildTaskVisibilityConditions,
  hasAllVisibilityScope,
  type TaskAccessActor,
} from "../tasks/task.access";
import {
  buildMentionDictionaryForViewer,
  formatCommentForPlainText,
} from "../tasks/comment-mentions";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getUTCFromLocal } from "../../utils/timezone";
import { getMcpContext } from "../mcp/mcp.context";

export interface ActivityFilters {
  search?: string;
  action?: string;
  userId?: string;
  source?: string; // "mcp" | "web" | "all"
  dateFrom?: string; // YYYY-MM-DD (workspace timezone)
  dateTo?: string; // YYYY-MM-DD (workspace timezone)
  limit?: number;
  offset?: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDate(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) return null;
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return trimmed;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export class ActivityService {
  /**
   * Build visibility guard for task rows in workspace-wide feeds (Activity Logs
   * & Live Activity). Users without user_management may NEVER see task titles,
   * descriptions, comments, or old values for tasks they cannot currently open.
   */
  private buildTaskPrivacyCondition(actor?: TaskAccessActor): SQL | null {
    if (!actor || hasAllVisibilityScope(actor.permissions)) {
      return null;
    }

    const visibleTaskIdsSubquery = db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(...buildTaskVisibilityConditions(actor)));

    const isTeamScope =
      actor.permissions.includes("crm_scope_team") && Boolean(actor.teamId);

    const ownerCond = (ownerCol: any) =>
      isTeamScope
        ? inArray(
            ownerCol,
            db
              .select({ userId: workspaceMembers.userId })
              .from(workspaceMembers)
              .where(
                and(
                  eq(workspaceMembers.workspaceId, actor.workspaceId),
                  eq(workspaceMembers.teamId, actor.teamId!),
                ),
              ),
          )
        : eq(ownerCol, actor.id);

    const visibleLeadIds = db
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(eq(leads.workspaceId, actor.workspaceId), ownerCond(leads.ownerId)),
      );
    const visibleCompanyIds = db
      .select({ id: companies.id })
      .from(companies)
      .where(
        and(
          eq(companies.workspaceId, actor.workspaceId),
          ownerCond(companies.ownerId),
        ),
      );
    const visibleContactIds = db
      .select({ id: contacts.id })
      .from(contacts)
      .where(
        and(
          eq(contacts.workspaceId, actor.workspaceId),
          ownerCond(contacts.ownerId),
        ),
      );
    const visibleDealIds = db
      .select({ id: deals.id })
      .from(deals)
      .where(
        and(eq(deals.workspaceId, actor.workspaceId), ownerCond(deals.ownerId)),
      );

    return and(
      or(
        ne(activityLogs.entityType, "task"),
        inArray(activityLogs.entityId, visibleTaskIdsSubquery),
      ),
      or(
        ne(activityLogs.entityType, "lead"),
        inArray(activityLogs.entityId, visibleLeadIds),
      ),
      or(
        ne(activityLogs.entityType, "company"),
        inArray(activityLogs.entityId, visibleCompanyIds),
      ),
      or(
        ne(activityLogs.entityType, "contact"),
        inArray(activityLogs.entityId, visibleContactIds),
      ),
      or(
        ne(activityLogs.entityType, "deal"),
        inArray(activityLogs.entityId, visibleDealIds),
      ),
    ) as SQL;
  }

  private async buildConditions(
    workspaceId: string,
    filters: ActivityFilters,
    actor?: TaskAccessActor,
  ): Promise<{ conditions: SQL[]; timeZone: string }> {
    const { search, action, userId, dateFrom, dateTo } = filters;
    const timeZone = await getWorkspaceTimezone(workspaceId);

    const conditions: SQL[] = [eq(activityLogs.workspaceId, workspaceId)];

    const taskPrivacy = this.buildTaskPrivacyCondition(actor);
    if (taskPrivacy) {
      conditions.push(taskPrivacy);
    }

    if (action && action !== "all") {
      conditions.push(eq(activityLogs.action, action));
    }

    if (userId && userId !== "all") {
      conditions.push(eq(activityLogs.userId, userId));
    }

    if (filters.source === "mcp") {
      conditions.push(
        sql`JSON_UNQUOTE(JSON_EXTRACT(${activityLogs.details}, '$.source')) = 'mcp'`,
      );
    } else if (filters.source === "web") {
      conditions.push(
        sql`COALESCE(JSON_UNQUOTE(JSON_EXTRACT(${activityLogs.details}, '$.source')), '') <> 'mcp'`,
      );
    }

    const validFrom = parseIsoDate(dateFrom);
    if (validFrom) {
      const startUtc = getUTCFromLocal(validFrom, "00:00", timeZone);
      conditions.push(gte(activityLogs.createdAt, startUtc));
    }

    const validTo = parseIsoDate(dateTo);
    if (validTo) {
      const nextDayIso = shiftIsoDate(validTo, 1);
      const endExclusiveUtc = getUTCFromLocal(nextDayIso, "00:00", timeZone);
      conditions.push(lt(activityLogs.createdAt, endExclusiveUtc));
    }

    const trimmedSearch = search?.trim();
    if (trimmedSearch) {
      const pattern = `%${trimmedSearch}%`;
      conditions.push(
        or(
          like(users.name, pattern),
          like(users.email, pattern),
          like(activityLogs.action, pattern),
          like(activityLogs.actionTitle, pattern),
        ) as SQL,
      );
    }

    return { conditions, timeZone };
  }

  async getActivityLogs(
    workspaceId: string,
    filters: ActivityFilters = {},
    actor?: TaskAccessActor,
  ) {
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 25));
    const offset = Math.max(0, Number(filters.offset) || 0);

    const { conditions } = await this.buildConditions(
      workspaceId,
      filters,
      actor,
    );

    const logs = await db
      .select({
        id: activityLogs.id,
        createdAt: activityLogs.createdAt,
        userId: activityLogs.userId,
        userName: users.name,
        userEmail: users.email,
        userAvatar: users.avatar,
        action: activityLogs.action,
        actionTitle: activityLogs.actionTitle,
        entityType: activityLogs.entityType,
        details: activityLogs.details,
        ipAddress: activityLogs.ipAddress,
      })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.userId, users.id))
      .where(and(...conditions))
      .orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
      .limit(limit)
      .offset(offset);

    const commentTexts = actor
      ? logs
          .filter(
            (l) =>
              l.action === "Comment" &&
              typeof (l.details as any)?.comment === "string",
          )
          .map((l) => String((l.details as any).comment))
      : [];
    const commentDict =
      actor && commentTexts.length > 0
        ? await buildMentionDictionaryForViewer(commentTexts, actor)
        : null;

    return logs.map((log) => {
      let safeDetails: any = log.details;
      if (
        log.action === "Comment" &&
        commentDict &&
        typeof safeDetails?.comment === "string"
      ) {
        safeDetails = {
          ...safeDetails,
          comment: formatCommentForPlainText(safeDetails.comment, commentDict),
        };
      }
      const mcpSource =
        safeDetails && safeDetails.source === "mcp" ? "mcp" : null;
      const aiAppName =
        mcpSource && typeof safeDetails.aiAppName === "string"
          ? safeDetails.aiAppName
          : null;
      return {
        id: String(log.id),
        created_at: log.createdAt,
        user_id: log.userId || null,
        user_name: log.userName || "Unknown User",
        user_email: log.userEmail || "",
        user_avatar: log.userAvatar || null,
        action: log.action,
        action_title: log.actionTitle,
        entity_type: log.entityType || null,
        details: safeDetails,
        source: mcpSource,
        ai_app_name: aiAppName,
        ip_address: log.ipAddress || "N/A",
      };
    });
  }

  async getActivityCount(
    workspaceId: string,
    filters: ActivityFilters = {},
    actor?: TaskAccessActor,
  ) {
    const { conditions } = await this.buildConditions(
      workspaceId,
      filters,
      actor,
    );

    const result = await db
      .select({
        total: count(),
      })
      .from(activityLogs)
      .leftJoin(users, eq(activityLogs.userId, users.id))
      .where(and(...conditions));

    return Number(result[0]?.total ?? 0);
  }

  /**
   * Fetch distinct actions and users across ALL activity rows visible to this
   * actor in the workspace, so dropdowns cover full history without leaking
   * hidden task actions/users.
   */
  async getFilterOptions(workspaceId: string, actor?: TaskAccessActor) {
    const timeZone = await getWorkspaceTimezone(workspaceId);
    const conditions: SQL[] = [eq(activityLogs.workspaceId, workspaceId)];

    const taskPrivacy = this.buildTaskPrivacyCondition(actor);
    if (taskPrivacy) {
      conditions.push(taskPrivacy);
    }

    const [actionRows, userRows] = await Promise.all([
      db
        .selectDistinct({ action: activityLogs.action })
        .from(activityLogs)
        .where(and(...conditions))
        .orderBy(asc(activityLogs.action)),
      db
        .selectDistinct({
          id: users.id,
          name: users.name,
          email: users.email,
          avatar: users.avatar,
        })
        .from(activityLogs)
        .innerJoin(users, eq(activityLogs.userId, users.id))
        .where(and(...conditions, sql`${activityLogs.userId} IS NOT NULL`))
        .orderBy(asc(users.name), asc(users.email)),
    ]);

    return {
      timezone: timeZone,
      actions: actionRows
        .map((r) => r.action)
        .filter((a): a is string => Boolean(a && a.trim())),
      users: userRows.map((u) => ({
        id: u.id,
        name: u.name || u.email || "Unknown User",
        email: u.email || "",
        avatar: u.avatar || null,
      })),
    };
  }

  async logActivity(
    data: {
      userId: string;
      workspaceId: string;
      action: string;
      actionTitle: string;
      entityType?: string;
      entityId?: string;
      details?: any;
      ipAddress?: string;
    },
    executor?: any,
  ) {
    const targetDb = executor ?? db;
    const mcpCtx = getMcpContext();
    const baseDetails =
      data.details && typeof data.details === "object" ? data.details : {};
    const mergedDetails = mcpCtx
      ? {
          ...baseDetails,
          source: "mcp",
          aiAppName: mcpCtx.aiAppName,
        }
      : baseDetails;
    await targetDb.insert(activityLogs).values({
      userId: data.userId,
      workspaceId: data.workspaceId,
      action: data.action,
      actionTitle: data.actionTitle,
      entityType: data.entityType || "system",
      entityId: data.entityId || null,
      details: mergedDetails,
      ipAddress: data.ipAddress || null,
    });

    return {
      success: true,
    };
  }
}
