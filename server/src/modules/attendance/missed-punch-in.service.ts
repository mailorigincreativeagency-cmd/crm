import { v4 as uuidv4 } from "uuid";
import { and, desc, eq, gt, gte, inArray, lte, ne } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  attendance,
  attendanceLogs,
  attendanceSettings,
  leaves,
  users,
  workspaceHolidays,
  workspaceMembers,
  workspaces,
} from "../../db/schema";
import { emailOutboxService } from "../email/email-outbox.service";
import { notificationService } from "../notifications/notification.service";
import {
  DEFAULT_MISSED_PUNCH_IN_TIME,
  MISSED_PUNCH_IN_WINDOW_HOURS,
  isValidTimeHHmm,
  parseWeeklyOffDays,
} from "./attendance-settings.service";

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export interface LocalClockParts {
  dateIso: string; // YYYY-MM-DD
  hhmm: string; // HH:mm
  minutesOfDay: number; // 0..1439
  weekday: number; // 0=Sun..6=Sat
}

export function getLocalClockParts(
  timeZone: string,
  date: Date = new Date(),
): LocalClockParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const hour = Number(map.hour ?? 0) % 24;
  const minute = Number(map.minute ?? 0);
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");

  return {
    dateIso: `${map.year}-${map.month}-${map.day}`,
    hhmm: `${hh}:${mm}`,
    minutesOfDay: hour * 60 + minute,
    weekday: WEEKDAY_MAP[map.weekday || "Sun"] ?? 0,
  };
}

/**
 * Returns true strictly within [reminderTime, reminderTime + windowHours).
 * Handles cross-midnight wrap cleanly (e.g. 22:00..01:00).
 */
export function isWithinReminderWindow(
  minutesOfDay: number,
  reminderHHmm: string,
  windowHours: number = MISSED_PUNCH_IN_WINDOW_HOURS,
): boolean {
  const safeTime = isValidTimeHHmm(reminderHHmm)
    ? reminderHHmm
    : DEFAULT_MISSED_PUNCH_IN_TIME;
  const [rh, rm] = safeTime.split(":").map(Number);
  const targetMinutes = rh * 60 + rm;
  const elapsed = (minutesOfDay - targetMinutes + 1440) % 1440;
  return elapsed < windowHours * 60;
}

export interface MissedPunchInRunResult {
  locked: boolean;
  workspacesChecked: number;
  skippedDisabled: number;
  skippedWindow: number;
  skippedWeeklyOff: number;
  skippedHoliday: number;
  eligible: number;
  inAppCreated: number;
  emailsQueued: number;
  skippedDuplicates: number;
}

export class MissedPunchInService {
  /**
   * Cron job: send at most one missed punch-in reminder (bell + email per user
   * preferences) on each working day between `missed_punch_in_time` and 3 hours
   * after it in each workspace's timezone.
   *
   * Skips:
   * - workspaces with reminders disabled (default)
   * - weekly off days configured on attendance_settings
   * - dates in workspace_holidays
   * - inactive users
   * - users with APPROVED leave covering today
   * - users with any attendance row for today (punched in or HR-marked)
   * - users with an active open IN punch within the last 14 hours (night shifts)
   */
  async runMissedPunchInReminders(options?: {
    now?: Date;
    ignoreWindow?: boolean;
    skipLock?: boolean;
    workspaceId?: string;
  }): Promise<MissedPunchInRunResult> {
    const jobName = "missed_punch_in_reminders";
    const workerId = `missed-in-${uuidv4().slice(0, 8)}`;

    const empty: MissedPunchInRunResult = {
      locked: false,
      workspacesChecked: 0,
      skippedDisabled: 0,
      skippedWindow: 0,
      skippedWeeklyOff: 0,
      skippedHoliday: 0,
      eligible: 0,
      inAppCreated: 0,
      emailsQueued: 0,
      skippedDuplicates: 0,
    };

    if (!options?.skipLock) {
      const locked = await emailOutboxService.acquireCronLock(
        jobName,
        workerId,
      );
      if (!locked) {
        return { ...empty, locked: true };
      }
    }

    try {
      const now = options?.now ?? new Date();
      const fourteenHoursAgo = new Date(now.getTime() - 14 * 60 * 60 * 1000);

      const wsRows = options?.workspaceId
        ? await db
            .select({
              id: workspaces.id,
              name: workspaces.name,
              timezone: workspaces.timezone,
            })
            .from(workspaces)
            .where(eq(workspaces.id, options.workspaceId))
        : await db
            .select({
              id: workspaces.id,
              name: workspaces.name,
              timezone: workspaces.timezone,
            })
            .from(workspaces);

      const summary: MissedPunchInRunResult = { ...empty };

      for (const ws of wsRows) {
        summary.workspacesChecked += 1;

        const [settings] = await db
          .select({
            missedPunchInEnabled: attendanceSettings.missedPunchInEnabled,
            missedPunchInTime: attendanceSettings.missedPunchInTime,
            weeklyOffDays: attendanceSettings.weeklyOffDays,
          })
          .from(attendanceSettings)
          .where(eq(attendanceSettings.workspaceId, ws.id))
          .limit(1);

        if (!settings || !settings.missedPunchInEnabled) {
          summary.skippedDisabled += 1;
          continue;
        }

        const tz = ws.timezone || "UTC";
        const clock = getLocalClockParts(tz, now);
        const reminderTime = isValidTimeHHmm(settings.missedPunchInTime)
          ? settings.missedPunchInTime
          : DEFAULT_MISSED_PUNCH_IN_TIME;

        if (
          !options?.ignoreWindow &&
          !isWithinReminderWindow(
            clock.minutesOfDay,
            reminderTime,
            MISSED_PUNCH_IN_WINDOW_HOURS,
          )
        ) {
          summary.skippedWindow += 1;
          continue;
        }

        const weeklyOffs = parseWeeklyOffDays(settings.weeklyOffDays);
        if (weeklyOffs.includes(clock.weekday)) {
          summary.skippedWeeklyOff += 1;
          continue;
        }

        const [holiday] = await db
          .select({ id: workspaceHolidays.id })
          .from(workspaceHolidays)
          .where(
            and(
              eq(workspaceHolidays.workspaceId, ws.id),
              eq(workspaceHolidays.holidayDate, clock.dateIso),
            ),
          )
          .limit(1);

        if (holiday) {
          summary.skippedHoliday += 1;
          continue;
        }

        // Active members of this workspace
        const activeMembers = await db
          .select({ userId: users.id })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(
            and(
              eq(workspaceMembers.workspaceId, ws.id),
              eq(users.isActive, "Active"),
            ),
          );

        if (activeMembers.length === 0) continue;

        const memberIds = Array.from(new Set(activeMembers.map((m) => m.userId)));
        const skipIds = new Set<string>();

        // 1. Users who already have any attendance row for today (punched in or HR-marked)
        const todayRows = await db
          .select({ userId: attendance.userId })
          .from(attendance)
          .where(
            and(
              eq(attendance.workspaceId, ws.id),
              eq(attendance.date, clock.dateIso),
              inArray(attendance.userId, memberIds),
            ),
          );
        for (const r of todayRows) skipIds.add(r.userId);

        // 2. Users with approved leave covering today
        const leaveRows = await db
          .select({ userId: leaves.userId })
          .from(leaves)
          .where(
            and(
              eq(leaves.workspaceId, ws.id),
              eq(leaves.status, "APPROVED"),
              lte(leaves.startDate, clock.dateIso),
              gte(leaves.endDate, clock.dateIso),
              inArray(leaves.userId, memberIds),
            ),
          );
        for (const r of leaveRows) skipIds.add(r.userId);

        // 3. Users currently clocked IN on a rolling 14-hour (night-shift) session
        const remainingForShiftCheck = memberIds.filter((id) => !skipIds.has(id));
        if (remainingForShiftCheck.length > 0) {
          const recentLogs = await db
            .select({
              userId: attendance.userId,
              type: attendanceLogs.type,
              timestamp: attendanceLogs.timestamp,
              logId: attendanceLogs.id,
            })
            .from(attendance)
            .innerJoin(
              attendanceLogs,
              eq(attendance.id, attendanceLogs.attendanceId),
            )
            .where(
              and(
                eq(attendance.workspaceId, ws.id),
                ne(attendance.status, "SYSTEM_CLOSED"),
                gt(attendanceLogs.timestamp, fourteenHoursAgo),
                lte(attendanceLogs.timestamp, now),
                inArray(attendance.userId, remainingForShiftCheck),
              ),
            )
            .orderBy(desc(attendanceLogs.timestamp), desc(attendanceLogs.id));

          const latestTypeByUser = new Map<string, string>();
          for (const row of recentLogs) {
            if (!latestTypeByUser.has(row.userId)) {
              latestTypeByUser.set(row.userId, row.type);
            }
          }
          for (const [uid, lastType] of latestTypeByUser.entries()) {
            if (lastType === "IN") skipIds.add(uid);
          }
        }

        const recipientIds = memberIds.filter((id) => !skipIds.has(id));
        if (recipientIds.length === 0) continue;

        summary.eligible += recipientIds.length;

        const dispatchRes = await notificationService.dispatch({
          workspaceId: ws.id,
          recipientIds,
          type: "attendance.missed_punch_in",
          priority: "normal",
          title: `Missed punch-in reminder (${clock.dateIso})`,
          body: `You have not punched in yet for ${clock.dateIso} (reminder time: ${reminderTime} ${tz}). Please punch in from your dashboard.`,
          entityType: "attendance",
          linkUrl: "/dashboard",
          ctaLabel: "Open Dashboard",
          dedupeKeyPrefix: `missed_punch_in:${ws.id}:${clock.dateIso}`,
        });

        summary.inAppCreated += dispatchRes.inAppCreated;
        summary.emailsQueued += dispatchRes.emailsQueued;
        summary.skippedDuplicates += dispatchRes.skippedDuplicates;
      }

      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(jobName, workerId, "ok", summary);
      }
      return summary;
    } catch (err: any) {
      if (!options?.skipLock) {
        await emailOutboxService.releaseCronLock(jobName, workerId, "error", {
          error: String(err?.message || err).slice(0, 200),
        });
      }
      throw err;
    }
  }
}

export const missedPunchInService = new MissedPunchInService();
