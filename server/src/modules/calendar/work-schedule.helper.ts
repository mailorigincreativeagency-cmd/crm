import { getWorkspaceTimezone } from "../../utils/workspace";
import {
  DEFAULT_WEEKLY_OFF_DAYS,
  parseWeeklyOffDays,
} from "../../utils/dateSchedule";

export interface WorkspaceHolidayRecord {
  id: string;
  holidayDate: string;
  name: string;
}

export interface WorkspaceScheduleData {
  timezone: string;
  weeklyOffDays: number[];
  holidays: WorkspaceHolidayRecord[];
}

/**
 * Lightweight work schedule helper (timezone + default weekly off days).
 * HR attendance settings and workspace holidays were removed in Origin CRM.
 */
export async function getWorkspaceScheduleData(
  workspaceId: string,
  _range?: { start?: string; end?: string; year?: number },
): Promise<WorkspaceScheduleData> {
  const timezone = await getWorkspaceTimezone(workspaceId);

  return {
    timezone: timezone || "UTC",
    weeklyOffDays: parseWeeklyOffDays(DEFAULT_WEEKLY_OFF_DAYS),
    holidays: [],
  };
}
