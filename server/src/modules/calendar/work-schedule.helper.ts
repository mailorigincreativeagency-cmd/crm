import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { attendanceSettings, workspaceHolidays } from "../../db/schema";
import { getWorkspaceTimezone } from "../../utils/workspace";
import {
  DEFAULT_MISSED_PUNCH_IN_TIME,
  isValidIsoDate,
  parseWeeklyOffDays,
} from "../attendance/attendance-settings.service";

export interface WorkspaceHolidayRecord {
  id: string;
  holidayDate: string;
  name: string;
}

export interface WorkspaceScheduleData {
  timezone: string;
  weeklyOffDays: number[];
  missedPunchInEnabled: boolean;
  missedPunchInTime: string;
  holidays: WorkspaceHolidayRecord[];
}

/**
 * Single source of truth for workspace holidays and weekly off days,
 * shared by both User Calendar (/api/calendar/work-schedule) and
 * HR Calendar (/api/hr-calendar/events).
 */
export async function getWorkspaceScheduleData(
  workspaceId: string,
  range?: { start?: string; end?: string; year?: number },
): Promise<WorkspaceScheduleData> {
  const [timezone, settingsRows] = await Promise.all([
    getWorkspaceTimezone(workspaceId),
    db
      .select({
        missedPunchInEnabled: attendanceSettings.missedPunchInEnabled,
        missedPunchInTime: attendanceSettings.missedPunchInTime,
        weeklyOffDays: attendanceSettings.weeklyOffDays,
      })
      .from(attendanceSettings)
      .where(eq(attendanceSettings.workspaceId, workspaceId))
      .limit(1),
  ]);

  const settings = settingsRows[0];

  const holidayConditions = [eq(workspaceHolidays.workspaceId, workspaceId)];
  if (range?.start && isValidIsoDate(range.start)) {
    holidayConditions.push(gte(workspaceHolidays.holidayDate, range.start));
  }
  if (range?.end && isValidIsoDate(range.end)) {
    holidayConditions.push(lte(workspaceHolidays.holidayDate, range.end));
  }
  if (
    !range?.start &&
    !range?.end &&
    range?.year &&
    Number.isInteger(range.year) &&
    range.year >= 1970 &&
    range.year <= 2100
  ) {
    holidayConditions.push(
      gte(workspaceHolidays.holidayDate, `${range.year}-01-01`),
    );
    holidayConditions.push(
      lte(workspaceHolidays.holidayDate, `${range.year}-12-31`),
    );
  }

  const holidays = await db
    .select({
      id: workspaceHolidays.id,
      holidayDate: workspaceHolidays.holidayDate,
      name: workspaceHolidays.name,
    })
    .from(workspaceHolidays)
    .where(and(...holidayConditions))
    .orderBy(asc(workspaceHolidays.holidayDate));

  return {
    timezone: timezone || "UTC",
    weeklyOffDays: parseWeeklyOffDays(settings?.weeklyOffDays),
    missedPunchInEnabled: Boolean(settings?.missedPunchInEnabled),
    missedPunchInTime:
      settings?.missedPunchInTime || DEFAULT_MISSED_PUNCH_IN_TIME,
    holidays,
  };
}
