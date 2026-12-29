import { and, asc, eq, gte, lte } from "drizzle-orm";
import { attendanceSettings, workspaceHolidays } from "../../db/schema";
import { db } from "../../db/drizzle";
import { v4 as uuidv4 } from "uuid";
import { AppError } from "../../utils/AppError";
import { ActivityService } from "../activity/activity.service";
import { getWorkspaceTimezone } from "../../utils/workspace";

const activityService = new ActivityService();

export const DEFAULT_MISSED_PUNCH_IN_ENABLED = false;
export const DEFAULT_MISSED_PUNCH_IN_TIME = "11:30";
export const DEFAULT_WEEKLY_OFF_DAYS = "0"; // Sunday off
export const MISSED_PUNCH_IN_WINDOW_HOURS = 3;

export interface UpdateAttendanceSettingsInput {
  minimumPresentMinutes?: number;
  minimumHalfDayMinutes?: number;
}

export interface UpdateReminderSettingsInput {
  missedPunchInEnabled?: boolean;
  missedPunchInTime?: string;
  weeklyOffDays?: number[];
}

export function isValidTimeHHmm(raw: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw);
}

export function isValidIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseWeeklyOffDays(raw?: string | null): number[] {
  if (raw === null || raw === undefined) return [0];
  const trimmed = String(raw).trim();
  if (trimmed === "") return [];
  const seen = new Set<number>();
  for (const part of trimmed.split(",")) {
    const t = part.trim();
    if (!/^[0-6]$/.test(t)) continue;
    seen.add(Number(t));
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export function serializeWeeklyOffDays(days: unknown): string {
  if (!Array.isArray(days)) {
    throw new AppError(
      "weeklyOffDays must be an array of weekday numbers (0=Sunday .. 6=Saturday).",
      400,
      "INVALID_WEEKLY_OFF_DAYS",
    );
  }
  const seen = new Set<number>();
  for (const item of days) {
    const num = Number(item);
    if (!Number.isInteger(num) || num < 0 || num > 6) {
      throw new AppError(
        "Each weekly off day must be an integer between 0 (Sunday) and 6 (Saturday).",
        400,
        "INVALID_WEEKLY_OFF_DAYS",
      );
    }
    seen.add(num);
  }
  return Array.from(seen)
    .sort((a, b) => a - b)
    .join(",");
}

function isDuplicateKeyError(err: any): boolean {
  return (
    err?.code === "ER_DUP_ENTRY" ||
    err?.cause?.code === "ER_DUP_ENTRY" ||
    err?.errno === 1062 ||
    err?.cause?.errno === 1062
  );
}

export class AttendanceSettingsService {
  /**
   * Get attendance settings for a workspace.
   * Creates a default row if none exists yet.
   */
  async getSettings(workspaceId: string) {
    const [settings] = await db
      .select({
        id: attendanceSettings.id,
        workspaceId: attendanceSettings.workspaceId,
        minimumPresentMinutes: attendanceSettings.minimumPresentMinutes,
        minimumHalfDayMinutes: attendanceSettings.minimumHalfDayMinutes,
        missedPunchInEnabled: attendanceSettings.missedPunchInEnabled,
        missedPunchInTime: attendanceSettings.missedPunchInTime,
        weeklyOffDays: attendanceSettings.weeklyOffDays,
        createdAt: attendanceSettings.createdAt,
        updatedAt: attendanceSettings.updatedAt,
      })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.workspaceId, workspaceId))
      .limit(1);

    if (settings) {
      return settings;
    }

    const id = uuidv4();
    await db.insert(attendanceSettings).values({
      id,
      workspaceId,
      minimumPresentMinutes: 480,
      minimumHalfDayMinutes: 240,
      missedPunchInEnabled: DEFAULT_MISSED_PUNCH_IN_ENABLED,
      missedPunchInTime: DEFAULT_MISSED_PUNCH_IN_TIME,
      weeklyOffDays: DEFAULT_WEEKLY_OFF_DAYS,
    });

    const [createdSettings] = await db
      .select({
        id: attendanceSettings.id,
        workspaceId: attendanceSettings.workspaceId,
        minimumPresentMinutes: attendanceSettings.minimumPresentMinutes,
        minimumHalfDayMinutes: attendanceSettings.minimumHalfDayMinutes,
        missedPunchInEnabled: attendanceSettings.missedPunchInEnabled,
        missedPunchInTime: attendanceSettings.missedPunchInTime,
        weeklyOffDays: attendanceSettings.weeklyOffDays,
        createdAt: attendanceSettings.createdAt,
        updatedAt: attendanceSettings.updatedAt,
      })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.id, id))
      .limit(1);

    if (!createdSettings) {
      throw new AppError(
        "Failed to create attendance settings.",
        500,
        "ATTENDANCE_SETTINGS_CREATE_FAILED",
      );
    }

    return createdSettings;
  }

  /**
   * Update attendance threshold settings for a workspace.
   */
  async updatedSettings(
    workspaceId: string,
    input: UpdateAttendanceSettingsInput,
    updatedById: string,
    ipAddress?: string,
  ) {
    const currentSettings = await this.getSettings(workspaceId);

    const minimumPresentMinutes =
      input.minimumPresentMinutes ?? currentSettings.minimumPresentMinutes;

    const minimumHalfDayMinutes =
      input.minimumHalfDayMinutes ?? currentSettings.minimumHalfDayMinutes;

    this.validateMinutes("minimumPresentMinutes", minimumPresentMinutes);
    this.validateMinutes("minimumHalfDayMinutes", minimumHalfDayMinutes);

    if (minimumPresentMinutes <= minimumHalfDayMinutes) {
      throw new AppError(
        "Minimum Present minutes must be greater than Minimum Half Day minutes.",
        400,
        "INVALID_ATTENDANCE_THRESHOLD",
      );
    }

    await db
      .update(attendanceSettings)
      .set({
        minimumPresentMinutes,
        minimumHalfDayMinutes,
      })
      .where(eq(attendanceSettings.workspaceId, workspaceId));

    const updatedSettings = await this.getSettings(workspaceId);

    await activityService.logActivity({
      userId: updatedById,
      workspaceId,
      action: "Update",
      actionTitle: "updated attendance settings",
      entityType: "attendance_settings",
      entityId: updatedSettings.id,
      details: {
        previous: {
          minimumPresentMinutes: currentSettings.minimumPresentMinutes,
          minimumHalfDayMinutes: currentSettings.minimumHalfDayMinutes,
        },
        updated: {
          minimumPresentMinutes: updatedSettings.minimumPresentMinutes,
          minimumHalfDayMinutes: updatedSettings.minimumHalfDayMinutes,
        },
      },
      ipAddress,
    });

    return updatedSettings;
  }

  /**
   * Get missed punch-in reminder settings + workspace timezone (Admin & HR only).
   */
  async getReminderSettings(workspaceId: string) {
    const [settings, timezone] = await Promise.all([
      this.getSettings(workspaceId),
      getWorkspaceTimezone(workspaceId),
    ]);

    return {
      missedPunchInEnabled: Boolean(settings.missedPunchInEnabled),
      missedPunchInTime:
        settings.missedPunchInTime || DEFAULT_MISSED_PUNCH_IN_TIME,
      weeklyOffDays: parseWeeklyOffDays(settings.weeklyOffDays),
      timezone: timezone || "UTC",
      windowHours: MISSED_PUNCH_IN_WINDOW_HOURS,
    };
  }

  /**
   * Update missed punch-in reminder settings & weekly offs (Admin & HR only).
   */
  async updateReminderSettings(
    workspaceId: string,
    input: UpdateReminderSettingsInput,
    updatedById: string,
    ipAddress?: string,
  ) {
    const currentSettings = await this.getSettings(workspaceId);

    const nextEnabled =
      input.missedPunchInEnabled !== undefined
        ? Boolean(input.missedPunchInEnabled)
        : Boolean(currentSettings.missedPunchInEnabled);

    let nextTime =
      currentSettings.missedPunchInTime || DEFAULT_MISSED_PUNCH_IN_TIME;
    if (input.missedPunchInTime !== undefined) {
      const trimmed = String(input.missedPunchInTime).trim();
      if (!isValidTimeHHmm(trimmed)) {
        throw new AppError(
          "Reminder time must be in 24-hour HH:mm format (e.g. 11:30).",
          400,
          "INVALID_REMINDER_TIME",
        );
      }
      nextTime = trimmed;
    }

    let nextWeeklyOff =
      currentSettings.weeklyOffDays ?? DEFAULT_WEEKLY_OFF_DAYS;
    if (input.weeklyOffDays !== undefined) {
      nextWeeklyOff = serializeWeeklyOffDays(input.weeklyOffDays);
    }

    await db
      .update(attendanceSettings)
      .set({
        missedPunchInEnabled: nextEnabled,
        missedPunchInTime: nextTime,
        weeklyOffDays: nextWeeklyOff,
      })
      .where(eq(attendanceSettings.workspaceId, workspaceId));

    await activityService.logActivity({
      userId: updatedById,
      workspaceId,
      action: "Update",
      actionTitle: "updated missed punch-in reminder settings",
      entityType: "attendance_settings",
      entityId: currentSettings.id,
      details: {
        previous: {
          missedPunchInEnabled: Boolean(currentSettings.missedPunchInEnabled),
          missedPunchInTime: currentSettings.missedPunchInTime,
          weeklyOffDays: parseWeeklyOffDays(currentSettings.weeklyOffDays),
        },
        updated: {
          missedPunchInEnabled: nextEnabled,
          missedPunchInTime: nextTime,
          weeklyOffDays: parseWeeklyOffDays(nextWeeklyOff),
        },
      },
      ipAddress,
    });

    return this.getReminderSettings(workspaceId);
  }

  /**
   * List workspace holidays ordered by date. Optionally filter by year (YYYY).
   */
  async listHolidays(workspaceId: string, year?: number) {
    const conditions = [eq(workspaceHolidays.workspaceId, workspaceId)];
    if (year && Number.isInteger(year) && year >= 1970 && year <= 2100) {
      conditions.push(gte(workspaceHolidays.holidayDate, `${year}-01-01`));
      conditions.push(lte(workspaceHolidays.holidayDate, `${year}-12-31`));
    }

    return db
      .select({
        id: workspaceHolidays.id,
        holidayDate: workspaceHolidays.holidayDate,
        name: workspaceHolidays.name,
        createdAt: workspaceHolidays.createdAt,
      })
      .from(workspaceHolidays)
      .where(and(...conditions))
      .orderBy(asc(workspaceHolidays.holidayDate));
  }

  /**
   * Add a holiday for a workspace (Admin & HR only).
   */
  async createHoliday(
    workspaceId: string,
    input: { holidayDate?: string; name?: string },
    createdById: string,
    ipAddress?: string,
  ) {
    const holidayDate = String(input.holidayDate || "").trim();
    if (!isValidIsoDate(holidayDate)) {
      throw new AppError(
        "Holiday date must be a valid date in YYYY-MM-DD format.",
        400,
        "INVALID_HOLIDAY_DATE",
      );
    }

    const name = String(input.name || "").trim();
    if (!name || name.length > 150) {
      throw new AppError(
        "Holiday name is required and must be 150 characters or fewer.",
        400,
        "INVALID_HOLIDAY_NAME",
      );
    }

    const id = uuidv4();
    try {
      await db.insert(workspaceHolidays).values({
        id,
        workspaceId,
        holidayDate,
        name,
        createdById,
      });
    } catch (err: any) {
      if (isDuplicateKeyError(err)) {
        throw new AppError(
          `A holiday already exists for ${holidayDate}.`,
          409,
          "DUPLICATE_HOLIDAY",
        );
      }
      throw err;
    }

    await activityService.logActivity({
      userId: createdById,
      workspaceId,
      action: "Create",
      actionTitle: `added holiday "${name}" on ${holidayDate}`,
      entityType: "workspace_holiday",
      entityId: id,
      details: { holidayDate, name },
      ipAddress,
    });

    const [created] = await db
      .select({
        id: workspaceHolidays.id,
        holidayDate: workspaceHolidays.holidayDate,
        name: workspaceHolidays.name,
        createdAt: workspaceHolidays.createdAt,
      })
      .from(workspaceHolidays)
      .where(
        and(
          eq(workspaceHolidays.id, id),
          eq(workspaceHolidays.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    return created;
  }

  /**
   * Delete a workspace holiday strictly scoped to workspaceId (Admin & HR only).
   */
  async deleteHoliday(
    workspaceId: string,
    holidayId: string,
    deletedById: string,
    ipAddress?: string,
  ) {
    const [existing] = await db
      .select({
        id: workspaceHolidays.id,
        holidayDate: workspaceHolidays.holidayDate,
        name: workspaceHolidays.name,
      })
      .from(workspaceHolidays)
      .where(
        and(
          eq(workspaceHolidays.id, holidayId),
          eq(workspaceHolidays.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("Holiday not found.", 404, "NOT_FOUND");
    }

    await db
      .delete(workspaceHolidays)
      .where(
        and(
          eq(workspaceHolidays.id, holidayId),
          eq(workspaceHolidays.workspaceId, workspaceId),
        ),
      );

    await activityService.logActivity({
      userId: deletedById,
      workspaceId,
      action: "Delete",
      actionTitle: `removed holiday "${existing.name}" on ${existing.holidayDate}`,
      entityType: "workspace_holiday",
      entityId: existing.id,
      details: { holidayDate: existing.holidayDate, name: existing.name },
      ipAddress,
    });

    return { success: true, id: existing.id };
  }

  /**
   * Validate a working-minute setting.
   */
  private validateMinutes(fieldName: string, value: number) {
    if (!Number.isInteger(value)) {
      throw new AppError(
        `${fieldName} must be a whole number of minutes.`,
        400,
        "INVALID_ATTENDANCE_SETTING",
      );
    }

    if (value <= 0 || value > 1440) {
      throw new AppError(
        `${fieldName} must be between 1 and 1440 minutes`,
        400,
        "INVALID_ATTENDANCE_SETTING",
      );
    }
  }
}
