import { v4 as uuidv4 } from "uuid";
import { and, asc, eq, exists, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  attendanceSettings,
  userEventInvitees,
  userEvents,
  users,
  workspaceHolidays,
  workspaceMembers,
  workspaces,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { getWorkspaceTimezone } from "../../utils/workspace";
import { getUTCFromLocal, getWorkspaceDateString } from "../../utils/timezone";
import { assertActiveAssigneesInWorkspace } from "../tasks/task.access";
import { notificationService } from "../notifications/notification.service";
import { emailOutboxService } from "../email/email-outbox.service";
import { truncatePreservingUrls } from "../email/email.html";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ALLOWED_REMINDER_MINUTES = new Set([15, 30, 60, 1440]);
const DEFAULT_WEEKLY_OFF_DAYS = [0]; // Sunday

export interface CreateUserEventInput {
  title: string;
  description?: string | null;
  eventDate: string; // YYYY-MM-DD
  isAllDay?: boolean;
  startTime?: string | null; // HH:mm
  endTime?: string | null; // HH:mm
  reminderMinutes?: number | null; // null = none; 15|30|60|1440
  inviteeIds?: string[];
}

export interface UpdateUserEventInput {
  title?: string;
  description?: string | null;
  eventDate?: string;
  isAllDay?: boolean;
  startTime?: string | null;
  endTime?: string | null;
  reminderMinutes?: number | null;
  inviteeIds?: string[];
}

export interface UserEventListFilters {
  search?: string;
  from?: string;
  to?: string;
}

export interface EventInviteeDTO {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
}

export interface UserEventDTO {
  id: string;
  itemType: "event";
  workspaceId: string;
  createdById: string;
  creatorName: string;
  creatorAvatar: string | null;
  isCreator: boolean;
  title: string;
  description: string | null;
  eventDate: string; // YYYY-MM-DD
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  reminderMinutes: number | null;
  reminderAtUtc: string | null;
  eventStartUtc: string | null;
  inviteeIds: string[];
  invitees: EventInviteeDTO[];
  createdAt: string;
  updatedAt: string;
}

function isValidIsoDate(val: string): boolean {
  if (!ISO_DATE_RE.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function formatDateDDMMYYYY(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatEventWhen(
  eventDate: string,
  isAllDay: boolean,
  startTime: string | null,
  endTime: string | null,
): string {
  const d = formatDateDDMMYYYY(eventDate);
  if (isAllDay) return `${d} (All day)`;
  if (startTime && endTime) return `${d}, ${startTime}–${endTime}`;
  if (startTime) return `${d}, ${startTime}`;
  return d;
}

function formatEventDescriptionSnippet(
  description?: string | null,
  maxLen = 180,
): string {
  return truncatePreservingUrls(description, maxLen);
}

function parseWeeklyOffDays(raw?: string | null): number[] {
  if (!raw || !raw.trim()) return DEFAULT_WEEKLY_OFF_DAYS;
  const parsed = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  return Array.from(new Set(parsed));
}

function getWeekdayOfIsoDate(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function normalizeReminderMinutes(
  val: number | null | undefined,
  defaultOnUndefined = true,
): number | null {
  if (val === undefined) return defaultOnUndefined ? 30 : null;
  if (val === null) return null;
  const num = Number(val);
  if (!ALLOWED_REMINDER_MINUTES.has(num)) {
    throw new AppError(
      "Reminder must be None, 15, 30, 60, or 1440 minutes before the event.",
      400,
      "INVALID_REMINDER",
    );
  }
  return num;
}

/**
 * Compute UTC event start and reminder timestamps in the workspace timezone.
 * - Timed event: eventStartUtc = eventDate startTime in tz; reminderAtUtc = start - reminderMinutes.
 * - All-day event: reminder fires at 09:00 workspace time that day;
 *   eventStartUtc = 23:59 workspace time that day so late same-day creation still gets one reminder.
 */
export function computeEventScheduleUtc(params: {
  eventDate: string;
  isAllDay: boolean;
  startTime: string | null;
  reminderMinutes: number | null;
  timeZone: string;
}): { eventStartUtc: Date; reminderAtUtc: Date | null } {
  const { eventDate, isAllDay, startTime, reminderMinutes, timeZone } = params;
  if (isAllDay) {
    const endOfDayUtc = getUTCFromLocal(eventDate, "23:59", timeZone);
    const reminderAtUtc =
      reminderMinutes !== null
        ? getUTCFromLocal(eventDate, "09:00", timeZone)
        : null;
    return { eventStartUtc: endOfDayUtc, reminderAtUtc };
  }

  const startUtc = getUTCFromLocal(eventDate, startTime || "09:00", timeZone);
  const reminderAtUtc =
    reminderMinutes !== null
      ? new Date(startUtc.getTime() - reminderMinutes * 60 * 1000)
      : null;
  return { eventStartUtc: startUtc, reminderAtUtc };
}

function assertNotInPast(params: {
  eventDate: string;
  isAllDay: boolean;
  startTime: string | null;
  timeZone: string;
  now?: Date;
}) {
  const { eventDate, isAllDay, startTime, timeZone } = params;
  const now = params.now ?? new Date();
  const todayIso = getWorkspaceDateString(timeZone, now);

  if (isAllDay) {
    if (eventDate < todayIso) {
      throw new AppError(
        "Events cannot be scheduled on a past date.",
        400,
        "EVENT_IN_PAST",
      );
    }
    return;
  }

  const startUtc = getUTCFromLocal(eventDate, startTime || "00:00", timeZone);
  if (startUtc.getTime() <= now.getTime()) {
    throw new AppError(
      "Events cannot be scheduled in the past.",
      400,
      "EVENT_IN_PAST",
    );
  }
}

export class UserEventService {
  private async verifyActiveMember(workspaceId: string, userId: string) {
    const [member] = await db
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userId),
          eq(users.isActive, "Active"),
        ),
      )
      .limit(1);

    if (!member) {
      throw new AppError(
        "Active workspace membership is required.",
        403,
        "FORBIDDEN",
      );
    }
  }

  private async getHolidayOrWeekOffWarning(
    workspaceId: string,
    eventDate: string,
  ): Promise<string | undefined> {
    const [[holiday], [settings]] = await Promise.all([
      db
        .select({ name: workspaceHolidays.name })
        .from(workspaceHolidays)
        .where(
          and(
            eq(workspaceHolidays.workspaceId, workspaceId),
            eq(workspaceHolidays.holidayDate, eventDate),
          ),
        )
        .limit(1),
      db
        .select({ weeklyOffDays: attendanceSettings.weeklyOffDays })
        .from(attendanceSettings)
        .where(eq(attendanceSettings.workspaceId, workspaceId))
        .limit(1),
    ]);

    const parts: string[] = [];
    if (holiday) {
      parts.push(`"${holiday.name}" (company holiday)`);
    }
    const weeklyOffSet = new Set(parseWeeklyOffDays(settings?.weeklyOffDays));
    if (weeklyOffSet.has(getWeekdayOfIsoDate(eventDate))) {
      parts.push("a weekly off day");
    }

    if (parts.length === 0) return undefined;
    return `Note: ${formatDateDDMMYYYY(eventDate)} falls on ${parts.join(" and ")}.`;
  }

  private async hydrateEvents(
    rows: (typeof userEvents.$inferSelect)[],
    viewerId: string,
  ): Promise<UserEventDTO[]> {
    if (rows.length === 0) return [];
    const eventIds = rows.map((r) => r.id);
    const creatorIds = Array.from(new Set(rows.map((r) => r.createdById)));

    const [creatorRows, inviteeRows] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          avatar: users.avatar,
        })
        .from(users)
        .where(inArray(users.id, creatorIds)),
      db
        .select({
          eventId: userEventInvitees.eventId,
          id: users.id,
          name: users.name,
          email: users.email,
          avatar: users.avatar,
        })
        .from(userEventInvitees)
        .innerJoin(users, eq(userEventInvitees.userId, users.id))
        .where(inArray(userEventInvitees.eventId, eventIds)),
    ]);

    const creatorMap = new Map(creatorRows.map((c) => [c.id, c]));
    const inviteeMap = new Map<string, EventInviteeDTO[]>();
    for (const row of inviteeRows) {
      if (!inviteeMap.has(row.eventId)) inviteeMap.set(row.eventId, []);
      inviteeMap.get(row.eventId)!.push({
        id: row.id,
        name: row.name || "Unknown",
        email: row.email || "",
        avatar: row.avatar || null,
      });
    }

    return rows.map((row) => {
      const creator = creatorMap.get(row.createdById);
      const invitees = inviteeMap.get(row.id) || [];
      return {
        id: row.id,
        itemType: "event",
        workspaceId: row.workspaceId,
        createdById: row.createdById,
        creatorName: creator?.name || "Unknown",
        creatorAvatar: creator?.avatar || null,
        isCreator: row.createdById === viewerId,
        title: row.title,
        description: row.description || null,
        eventDate: row.eventDate,
        isAllDay: Boolean(row.isAllDay),
        startTime: row.isAllDay ? null : row.startTime || null,
        endTime: row.isAllDay ? null : row.endTime || null,
        reminderMinutes: row.reminderMinutes ?? null,
        reminderAtUtc: row.reminderAtUtc ? row.reminderAtUtc.toISOString() : null,
        eventStartUtc: row.eventStartUtc ? row.eventStartUtc.toISOString() : null,
        inviteeIds: invitees.map((i) => i.id),
        invitees,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  /**
   * Strict privacy: ONLY events where caller is creator OR an explicit invitee.
   * Admins and Team Managers do NOT bypass this rule.
   */
  async listEvents(
    workspaceId: string,
    userId: string,
    filters?: UserEventListFilters,
  ): Promise<UserEventDTO[]> {
    await this.verifyActiveMember(workspaceId, userId);

    const conditions: any[] = [
      eq(userEvents.workspaceId, workspaceId),
      or(
        eq(userEvents.createdById, userId),
        exists(
          db
            .select({ id: userEventInvitees.id })
            .from(userEventInvitees)
            .where(
              and(
                eq(userEventInvitees.eventId, userEvents.id),
                eq(userEventInvitees.userId, userId),
              ),
            ),
        ),
      ),
    ];

    if (filters?.from && isValidIsoDate(filters.from)) {
      conditions.push(gte(userEvents.eventDate, filters.from));
    }
    if (filters?.to && isValidIsoDate(filters.to)) {
      conditions.push(lte(userEvents.eventDate, filters.to));
    }
    if (filters?.search && filters.search.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      conditions.push(
        or(
          sql`LOWER(${userEvents.title}) LIKE ${q}`,
          sql`LOWER(COALESCE(${userEvents.description}, '')) LIKE ${q}`,
        ),
      );
    }

    const rows = await db
      .select()
      .from(userEvents)
      .where(and(...conditions))
      .orderBy(asc(userEvents.eventDate), asc(userEvents.startTime), asc(userEvents.createdAt));

    return this.hydrateEvents(rows, userId);
  }

  async getEventById(
    eventId: string,
    workspaceId: string,
    userId: string,
  ): Promise<UserEventDTO> {
    await this.verifyActiveMember(workspaceId, userId);

    const [row] = await db
      .select()
      .from(userEvents)
      .where(
        and(eq(userEvents.id, eventId), eq(userEvents.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!row) {
      throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
    }

    if (row.createdById !== userId) {
      const [inv] = await db
        .select({ id: userEventInvitees.id })
        .from(userEventInvitees)
        .where(
          and(
            eq(userEventInvitees.eventId, eventId),
            eq(userEventInvitees.userId, userId),
          ),
        )
        .limit(1);
      if (!inv) {
        throw new AppError(
          "You don't have permission to view this event",
          403,
          "FORBIDDEN",
        );
      }
    }

    const [hydrated] = await this.hydrateEvents([row], userId);
    return hydrated;
  }

  async createEvent(
    input: CreateUserEventInput,
    workspaceId: string,
    creatorId: string,
    options?: { now?: Date },
  ) {
    await this.verifyActiveMember(workspaceId, creatorId);

    const title = String(input.title || "").trim();
    if (!title) {
      throw new AppError("Event title is required", 400, "INVALID_TITLE");
    }
    if (title.length > 255) {
      throw new AppError("Event title must be 255 characters or less", 400, "INVALID_TITLE");
    }

    const eventDate = String(input.eventDate || "").trim();
    if (!isValidIsoDate(eventDate)) {
      throw new AppError("Valid event date (YYYY-MM-DD) is required", 400, "INVALID_DATE");
    }

    const isAllDay = Boolean(input.isAllDay);
    const startTime = isAllDay ? null : String(input.startTime || "").trim();
    const endTime = isAllDay ? null : String(input.endTime || "").trim();

    if (!isAllDay) {
      if (!startTime || !TIME_RE.test(startTime)) {
        throw new AppError("Valid start time (HH:mm) is required", 400, "INVALID_TIME");
      }
      if (!endTime || !TIME_RE.test(endTime)) {
        throw new AppError("Valid end time (HH:mm) is required", 400, "INVALID_TIME");
      }
      if (endTime <= startTime) {
        throw new AppError("End time must be after start time", 400, "INVALID_TIME");
      }
    }

    const timeZone = await getWorkspaceTimezone(workspaceId);
    assertNotInPast({
      eventDate,
      isAllDay,
      startTime,
      timeZone,
      now: options?.now,
    });

    const reminderMinutes = normalizeReminderMinutes(input.reminderMinutes, true);
    const { eventStartUtc, reminderAtUtc } = computeEventScheduleUtc({
      eventDate,
      isAllDay,
      startTime,
      reminderMinutes,
      timeZone,
    });

    const inviteeIds = Array.from(
      new Set((input.inviteeIds || []).filter((id) => id && id !== creatorId)),
    );
    if (inviteeIds.length > 0) {
      await assertActiveAssigneesInWorkspace(inviteeIds, workspaceId);
    }

    const eventId = uuidv4();
    const description =
      input.description !== undefined && input.description !== null
        ? String(input.description).trim() || null
        : null;

    await db.transaction(async (tx) => {
      await tx.insert(userEvents).values({
        id: eventId,
        workspaceId,
        createdById: creatorId,
        title,
        description,
        eventDate,
        isAllDay,
        startTime,
        endTime,
        reminderMinutes,
        eventStartUtc,
        reminderAtUtc,
        reminderSentAt: null,
      });

      if (inviteeIds.length > 0) {
        await tx.insert(userEventInvitees).values(
          inviteeIds.map((userId) => ({
            id: uuidv4(),
            eventId,
            userId,
          })),
        );
      }
    });

    // Notify invitees (immediate email + bell, respecting user preferences)
    if (inviteeIds.length > 0) {
      const whenLabel = formatEventWhen(eventDate, isAllDay, startTime, endTime);
      void notificationService
        .dispatch({
          workspaceId,
          recipientIds: inviteeIds,
          actorId: creatorId,
          type: "event.invited",
          title: `Event invite: ${title}`,
          body: `${whenLabel} (${timeZone})${description ? ` — ${formatEventDescriptionSnippet(description)}` : ""}`,
          entityType: "event",
          entityId: eventId,
          linkUrl: `/dashboard/calendar?eventId=${eventId}`,
          dedupeKeyPrefix: `event_invited:${eventId}`,
          ctaLabel: "View Event",
          skipEmail: false,
          linkifyBody: true,
        })
        .catch((err) =>
          console.error("Event invite notification failed:", err?.message || err),
        );
    }

    const warning = await this.getHolidayOrWeekOffWarning(workspaceId, eventDate);
    const created = await this.getEventById(eventId, workspaceId, creatorId);

    return {
      success: true,
      data: created,
      ...(warning ? { warning, warnings: [warning] } : {}),
    };
  }

  async updateEvent(
    eventId: string,
    input: UpdateUserEventInput,
    workspaceId: string,
    actorId: string,
    options?: { now?: Date },
  ) {
    await this.verifyActiveMember(workspaceId, actorId);

    const [existing] = await db
      .select()
      .from(userEvents)
      .where(
        and(eq(userEvents.id, eventId), eq(userEvents.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
    }
    if (existing.createdById !== actorId) {
      throw new AppError(
        "Only the event creator can edit this event",
        403,
        "FORBIDDEN",
      );
    }

    const nextTitle =
      input.title !== undefined ? String(input.title || "").trim() : existing.title;
    if (!nextTitle) {
      throw new AppError("Event title is required", 400, "INVALID_TITLE");
    }
    if (nextTitle.length > 255) {
      throw new AppError("Event title must be 255 characters or less", 400, "INVALID_TITLE");
    }

    const nextDescription =
      input.description !== undefined
        ? input.description === null
          ? null
          : String(input.description).trim() || null
        : existing.description;

    const nextEventDate =
      input.eventDate !== undefined
        ? String(input.eventDate || "").trim()
        : existing.eventDate;
    if (!isValidIsoDate(nextEventDate)) {
      throw new AppError("Valid event date (YYYY-MM-DD) is required", 400, "INVALID_DATE");
    }

    const nextIsAllDay =
      input.isAllDay !== undefined ? Boolean(input.isAllDay) : Boolean(existing.isAllDay);
    const nextStartTime = nextIsAllDay
      ? null
      : input.startTime !== undefined
        ? String(input.startTime || "").trim()
        : existing.startTime || null;
    const nextEndTime = nextIsAllDay
      ? null
      : input.endTime !== undefined
        ? String(input.endTime || "").trim()
        : existing.endTime || null;

    if (!nextIsAllDay) {
      if (!nextStartTime || !TIME_RE.test(nextStartTime)) {
        throw new AppError("Valid start time (HH:mm) is required", 400, "INVALID_TIME");
      }
      if (!nextEndTime || !TIME_RE.test(nextEndTime)) {
        throw new AppError("Valid end time (HH:mm) is required", 400, "INVALID_TIME");
      }
      if (nextEndTime <= nextStartTime) {
        throw new AppError("End time must be after start time", 400, "INVALID_TIME");
      }
    }

    const dateOrTimeChanged =
      nextEventDate !== existing.eventDate ||
      nextIsAllDay !== Boolean(existing.isAllDay) ||
      nextStartTime !== (existing.isAllDay ? null : existing.startTime || null) ||
      nextEndTime !== (existing.isAllDay ? null : existing.endTime || null);

    const titleOrDescChanged =
      nextTitle !== existing.title ||
      (nextDescription || null) !== (existing.description || null);

    const timeZone = await getWorkspaceTimezone(workspaceId);
    // Reject moving date/time into the past (still allow typo edits on already-started events)
    if (dateOrTimeChanged) {
      assertNotInPast({
        eventDate: nextEventDate,
        isAllDay: nextIsAllDay,
        startTime: nextStartTime,
        timeZone,
        now: options?.now,
      });
    }

    const nextReminderMinutes =
      input.reminderMinutes !== undefined
        ? normalizeReminderMinutes(input.reminderMinutes, false)
        : existing.reminderMinutes ?? null;
    const reminderChanged =
      nextReminderMinutes !== (existing.reminderMinutes ?? null);

    const { eventStartUtc, reminderAtUtc } = computeEventScheduleUtc({
      eventDate: nextEventDate,
      isAllDay: nextIsAllDay,
      startTime: nextStartTime,
      reminderMinutes: nextReminderMinutes,
      timeZone,
    });

    const oldInvitees = await db
      .select({ userId: userEventInvitees.userId })
      .from(userEventInvitees)
      .where(eq(userEventInvitees.eventId, eventId));
    const oldInviteeIds = oldInvitees.map((i) => i.userId);
    const oldSet = new Set(oldInviteeIds);

    let addedInviteeIds: string[] = [];
    let removedInviteeIds: string[] = [];
    let finalInviteeIds = oldInviteeIds;

    if (input.inviteeIds !== undefined) {
      finalInviteeIds = Array.from(
        new Set(input.inviteeIds.filter((id) => id && id !== actorId)),
      );
      if (finalInviteeIds.length > 0) {
        await assertActiveAssigneesInWorkspace(finalInviteeIds, workspaceId);
      }
      const nextSet = new Set(finalInviteeIds);
      addedInviteeIds = finalInviteeIds.filter((id) => !oldSet.has(id));
      removedInviteeIds = oldInviteeIds.filter((id) => !nextSet.has(id));
    }

    // Reset reminder_sent_at when date/time or reminder offset changes
    const shouldResetReminder = dateOrTimeChanged || reminderChanged;

    await db.transaction(async (tx) => {
      await tx
        .update(userEvents)
        .set({
          title: nextTitle,
          description: nextDescription,
          eventDate: nextEventDate,
          isAllDay: nextIsAllDay,
          startTime: nextStartTime,
          endTime: nextEndTime,
          reminderMinutes: nextReminderMinutes,
          eventStartUtc,
          reminderAtUtc,
          ...(shouldResetReminder ? { reminderSentAt: null } : {}),
        })
        .where(
          and(eq(userEvents.id, eventId), eq(userEvents.workspaceId, workspaceId)),
        );

      if (removedInviteeIds.length > 0) {
        await tx
          .delete(userEventInvitees)
          .where(
            and(
              eq(userEventInvitees.eventId, eventId),
              inArray(userEventInvitees.userId, removedInviteeIds),
            ),
          );
      }
      if (addedInviteeIds.length > 0) {
        await tx.insert(userEventInvitees).values(
          addedInviteeIds.map((userId) => ({
            id: uuidv4(),
            eventId,
            userId,
          })),
        );
      }
    });

    const whenLabel = formatEventWhen(
      nextEventDate,
      nextIsAllDay,
      nextStartTime,
      nextEndTime,
    );

    // 1. Newly added invitees -> immediate email + bell
    if (addedInviteeIds.length > 0) {
      void notificationService
        .dispatch({
          workspaceId,
          recipientIds: addedInviteeIds,
          actorId,
          type: "event.invited",
          title: `Event invite: ${nextTitle}`,
          body: `${whenLabel} (${timeZone})${nextDescription ? ` — ${formatEventDescriptionSnippet(nextDescription)}` : ""}`,
          entityType: "event",
          entityId: eventId,
          linkUrl: `/dashboard/calendar?eventId=${eventId}`,
          dedupeKeyPrefix: `event_invited:${eventId}:${Date.now()}`,
          ctaLabel: "View Event",
          skipEmail: false,
          linkifyBody: true,
        })
        .catch((err) =>
          console.error("Event re-invite notification failed:", err?.message || err),
        );
    }

    // 2. Existing invitees kept on the event:
    //    - date or time changed -> immediate email + bell
    //    - title or description only changed -> bell ONLY (skipEmail: true)
    const keptInviteeIds = finalInviteeIds.filter((id) => oldSet.has(id));
    if (keptInviteeIds.length > 0 && (dateOrTimeChanged || titleOrDescChanged)) {
      const sendEmail = dateOrTimeChanged;
      const bodyText = dateOrTimeChanged
        ? `Rescheduled to ${whenLabel} (${timeZone})`
        : `Event details updated · ${whenLabel} (${timeZone})`;
      void notificationService
        .dispatch({
          workspaceId,
          recipientIds: keptInviteeIds,
          actorId,
          type: "event.updated",
          title: dateOrTimeChanged
            ? `Event rescheduled: ${nextTitle}`
            : `Event updated: ${nextTitle}`,
          body: bodyText,
          entityType: "event",
          entityId: eventId,
          linkUrl: `/dashboard/calendar?eventId=${eventId}`,
          dedupeKeyPrefix: `event_updated:${eventId}:${Date.now()}`,
          ctaLabel: "View Event",
          skipEmail: !sendEmail,
        })
        .catch((err) =>
          console.error("Event update notification failed:", err?.message || err),
        );
    }

    const warning = await this.getHolidayOrWeekOffWarning(workspaceId, nextEventDate);
    const updated = await this.getEventById(eventId, workspaceId, actorId);

    return {
      success: true,
      data: updated,
      ...(warning ? { warning, warnings: [warning] } : {}),
    };
  }

  async moveEventDate(
    eventId: string,
    newEventDate: string,
    workspaceId: string,
    actorId: string,
    options?: { now?: Date },
  ) {
    return this.updateEvent(
      eventId,
      { eventDate: newEventDate },
      workspaceId,
      actorId,
      options,
    );
  }

  async deleteEvent(eventId: string, workspaceId: string, actorId: string) {
    await this.verifyActiveMember(workspaceId, actorId);

    const [existing] = await db
      .select()
      .from(userEvents)
      .where(
        and(eq(userEvents.id, eventId), eq(userEvents.workspaceId, workspaceId)),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
    }
    if (existing.createdById !== actorId) {
      throw new AppError(
        "Only the event creator can delete this event",
        403,
        "FORBIDDEN",
      );
    }

    const timeZone = await getWorkspaceTimezone(workspaceId);
    const invitees = await db
      .select({ userId: userEventInvitees.userId })
      .from(userEventInvitees)
      .where(eq(userEventInvitees.eventId, eventId));
    const inviteeIds = invitees.map((i) => i.userId).filter((id) => id !== actorId);

    await db
      .delete(userEvents)
      .where(
        and(eq(userEvents.id, eventId), eq(userEvents.workspaceId, workspaceId)),
      );

    // Notify invitees of cancellation (immediate email + bell)
    if (inviteeIds.length > 0) {
      const whenLabel = formatEventWhen(
        existing.eventDate,
        Boolean(existing.isAllDay),
        existing.startTime,
        existing.endTime,
      );
      void notificationService
        .dispatch({
          workspaceId,
          recipientIds: inviteeIds,
          actorId,
          type: "event.cancelled",
          title: `Event cancelled: ${existing.title}`,
          body: `Scheduled for ${whenLabel} (${timeZone})`,
          entityType: "event",
          entityId: eventId,
          linkUrl: `/dashboard/calendar`,
          dedupeKeyPrefix: `event_cancelled:${eventId}`,
          ctaLabel: "Open Calendar",
          skipEmail: false,
        })
        .catch((err) =>
          console.error("Event cancel notification failed:", err?.message || err),
        );
    }

    return { success: true };
  }

  /**
   * Cron worker (--job=event_reminders, every 5 minutes).
   * Fires reminders where reminder_at_utc <= now < event_start_utc.
   * If reminder time already passed on creation but the event hasn't started yet,
   * it sends once on the next cron run. Never sends duplicates or stale reminders.
   */
  async runEventReminders(options?: {
    now?: Date;
    skipLock?: boolean;
    workspaceId?: string;
  }) {
    const workerId = `ev-rem-${uuidv4().slice(0, 8)}`;
    if (!options?.skipLock) {
      const locked = await emailOutboxService.acquireCronLock(
        "event_reminders",
        workerId,
      );
      if (!locked) {
        return {
          locked: true,
          checked: 0,
          sent: 0,
          inAppCreated: 0,
          emailsQueued: 0,
        };
      }
    }

    let checked = 0;
    let sent = 0;
    let inAppCreated = 0;
    let emailsQueued = 0;

    try {
      const now = options?.now ?? new Date();
      const conditions: any[] = [
        isNull(userEvents.reminderSentAt),
        isNotNull(userEvents.reminderAtUtc),
        isNotNull(userEvents.eventStartUtc),
        lte(userEvents.reminderAtUtc, now),
        gt(userEvents.eventStartUtc, now),
      ];
      if (options?.workspaceId) {
        conditions.push(eq(userEvents.workspaceId, options.workspaceId));
      }

      const dueRows = await db
        .select()
        .from(userEvents)
        .where(and(...conditions))
        .limit(100);

      checked = dueRows.length;
      if (dueRows.length === 0) {
        return { locked: false, checked, sent, inAppCreated, emailsQueued };
      }

      // Cache workspace timezones
      const wsIds = Array.from(new Set(dueRows.map((r) => r.workspaceId)));
      const wsRows = await db
        .select({ id: workspaces.id, timezone: workspaces.timezone })
        .from(workspaces)
        .where(inArray(workspaces.id, wsIds));
      const tzMap = new Map(wsRows.map((w) => [w.id, w.timezone || "UTC"]));

      for (const ev of dueRows) {
        // Atomic claim prevents duplicate sends across overlapping cron runs
        const [claimRes]: any = await db
          .update(userEvents)
          .set({ reminderSentAt: now })
          .where(
            and(
              eq(userEvents.id, ev.id),
              isNull(userEvents.reminderSentAt),
            ),
          );
        if (!claimRes?.affectedRows) {
          continue;
        }

        const invRows = await db
          .select({ userId: userEventInvitees.userId })
          .from(userEventInvitees)
          .where(eq(userEventInvitees.eventId, ev.id));

        const recipientIds = Array.from(
          new Set([ev.createdById, ...invRows.map((i) => i.userId)]),
        );
        const tz = tzMap.get(ev.workspaceId) || "UTC";
        const whenLabel = formatEventWhen(
          ev.eventDate,
          Boolean(ev.isAllDay),
          ev.startTime,
          ev.endTime,
        );
        const reminderStamp = ev.reminderAtUtc
          ? ev.reminderAtUtc.toISOString()
          : ev.eventDate;

        try {
          const dispatchRes = await notificationService.dispatch({
            workspaceId: ev.workspaceId,
            recipientIds,
            actorId: null,
            type: "event.reminder",
            priority: "normal",
            title: `Reminder: ${ev.title}`,
            body: `${whenLabel} (${tz})${ev.description ? ` — ${formatEventDescriptionSnippet(ev.description)}` : ""}`,
            entityType: "event",
            entityId: ev.id,
            linkUrl: `/dashboard/calendar?eventId=${ev.id}`,
            dedupeKeyPrefix: `event_reminder:${ev.id}:${reminderStamp}`,
            ctaLabel: "View Event",
            skipEmail: false,
            linkifyBody: true,
          });
          inAppCreated += dispatchRes.inAppCreated;
          emailsQueued += dispatchRes.emailsQueued;
          sent += 1;
        } catch (err: any) {
          console.error(
            `Event reminder dispatch failed for ${ev.id}:`,
            err?.message || err,
          );
        }
      }

      return { locked: false, checked, sent, inAppCreated, emailsQueued };
    } finally {
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(
          "event_reminders",
          workerId,
          "ok",
          { checked, sent, inAppCreated, emailsQueued },
        );
      }
    }
  }
}

export const userEventService = new UserEventService();
