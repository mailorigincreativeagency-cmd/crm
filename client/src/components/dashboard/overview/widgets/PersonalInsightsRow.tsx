import { Link } from "react-router-dom";
import {
  CalendarDays,
  ChevronRight,
  Megaphone,
  Plane,
  Sun,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type {
  LeaveBalanceItem,
  MonthlyAttendanceItem,
  UpcomingHighlightsResponse,
} from "@/services/dashboard.service";
import { WidgetEmpty, WidgetError, WidgetSkeleton } from "./WidgetStates";

interface PersonalInsightsRowProps {
  attendance: MonthlyAttendanceItem[];
  attLoading: boolean;
  attError: string | null;
  onRetryAtt: () => void;
  timezone: string;
  leaveBalance: LeaveBalanceItem[];
  leaveLoading: boolean;
  leaveError: string | null;
  onRetryLeave: () => void;
  highlights: UpcomingHighlightsResponse | null;
  highlightsLoading: boolean;
  highlightsError: string | null;
  onRetryHighlights: () => void;
}

const ATT_COLOR: Record<string, { bg: string; label: string }> = {
  PRESENT: { bg: "bg-emerald-500/80 text-white", label: "Present" },
  LATE: { bg: "bg-amber-500/85 text-white", label: "Late" },
  HALF_DAY: { bg: "bg-sky-500/80 text-white", label: "Half Day" },
  ON_LEAVE: { bg: "bg-violet-500/80 text-white", label: "On Leave" },
  ABSENT: { bg: "bg-rose-500/80 text-white", label: "Absent" },
  SYSTEM_CLOSED: { bg: "bg-slate-400/70 text-white", label: "System Closed" },
};

function getMonthGrid(timezone: string) {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  let todayDay = now.getDate();
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    year = Number(parts.find((p) => p.type === "year")?.value || year);
    month = Number(parts.find((p) => p.type === "month")?.value || month);
    todayDay = Number(parts.find((p) => p.type === "day")?.value || todayDay);
  } catch {
    // fallback to browser date
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return { year, month, todayDay, daysInMonth, firstWeekday, monthLabel };
}

export function PersonalInsightsRow({
  attendance,
  attLoading,
  attError,
  onRetryAtt,
  timezone,
  leaveBalance,
  leaveLoading,
  leaveError,
  onRetryLeave,
  highlights,
  highlightsLoading,
  highlightsError,
  onRetryHighlights,
}: PersonalInsightsRowProps) {
  const { year, month, todayDay, daysInMonth, firstWeekday, monthLabel } =
    getMonthGrid(timezone);

  const statusByDate = new Map<string, string>();
  let presentCount = 0;
  let lateCount = 0;
  for (const row of attendance) {
    statusByDate.set(row.date, row.status);
    if (row.status === "PRESENT") presentCount++;
    if (row.status === "LATE") lateCount++;
  }

  const holidayDateSet = new Set(
    (highlights?.holidays || []).map((h) => h.holidayDate),
  );
  const weekOffSet = new Set(highlights?.weeklyOffDays || []);

  const cells: { day: number; iso: string; status?: string; isWeekOff: boolean; isHoliday: boolean }[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const wd = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    cells.push({
      day: d,
      iso,
      status: statusByDate.get(iso),
      isWeekOff: weekOffSet.has(wd),
      isHoliday: holidayDateSet.has(iso),
    });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* My Attendance This Month */}
      <Card className="border-border/70 bg-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-emerald-500" />
                My Attendance
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">{monthLabel}</p>
            </div>
            <Badge variant="secondary" className="text-[11px] tabular-nums">
              {presentCount + lateCount} present
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {attLoading ? (
            <WidgetSkeleton rows={4} />
          ) : attError ? (
            <WidgetError message={attError} onRetry={onRetryAtt} />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-muted-foreground">
                {["S", "M", "T", "W", "T", "F", "S"].map((l, idx) => (
                  <div key={idx}>{l}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <div key={`blank-${i}`} className="h-7" />
                ))}
                {cells.map((cell) => {
                  const stInfo = cell.status ? ATT_COLOR[cell.status] : undefined;
                  const isToday = cell.day === todayDay;
                  const title = stInfo
                    ? `${cell.iso}: ${stInfo.label}`
                    : cell.isHoliday
                      ? `${cell.iso}: Holiday`
                      : cell.isWeekOff
                        ? `${cell.iso}: Week off`
                        : `${cell.iso}: No record`;
                  return (
                    <div
                      key={cell.iso}
                      title={title}
                      className={`h-7 rounded-md flex items-center justify-center text-[11px] font-medium tabular-nums transition-transform hover:scale-105 motion-reduce:hover:scale-100 ${
                        stInfo
                          ? stInfo.bg
                          : cell.isHoliday
                            ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                            : cell.isWeekOff
                              ? "bg-muted text-muted-foreground/70"
                              : "bg-muted/35 text-muted-foreground"
                      } ${isToday ? "ring-2 ring-indigo-500 ring-offset-1 ring-offset-card" : ""}`}
                    >
                      {cell.day}
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground pt-1">
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500" />Present</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-amber-500" />Late</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-violet-500" />Leave</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-rose-500" />Absent</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-muted border border-border" />Off</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Leave Balance */}
      <Card className="border-border/70 bg-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Plane className="h-4 w-4 text-amber-500" />
                Leave Balance
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">Current year</p>
            </div>
            <Link
              to="/dashboard/leaves"
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
            >
              Manage
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {leaveLoading ? (
            <WidgetSkeleton rows={3} />
          ) : leaveError ? (
            <WidgetError message={leaveError} onRetry={onRetryLeave} />
          ) : leaveBalance.length === 0 ? (
            <WidgetEmpty
              message="No leave types configured"
              hint="Your workspace admin can add leave types in Leave Management."
            />
          ) : (
            <div className="space-y-3 max-h-[250px] overflow-y-auto pr-1">
              {leaveBalance.map((lb) => {
                const pct =
                  lb.totalDays > 0
                    ? Math.min(100, Math.round((lb.remainingDays / lb.totalDays) * 100))
                    : 0;
                return (
                  <div key={lb.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-foreground truncate">{lb.name}</span>
                      <span className="tabular-nums shrink-0 text-muted-foreground">
                        <strong className="text-foreground">{lb.remainingDays}</strong> / {lb.totalDays} left
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500 motion-reduce:transition-none"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: lb.color || "#6366f1",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Upcoming Holidays, Week Offs & Announcements */}
      <Card className="border-border/70 bg-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-indigo-500" />
                Upcoming &amp; Updates
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Holidays, week offs &amp; announcements
              </p>
            </div>
            <Link
              to="/dashboard/notifications"
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
            >
              All
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {highlightsLoading ? (
            <WidgetSkeleton rows={4} />
          ) : highlightsError || !highlights ? (
            <WidgetError
              message={highlightsError || "Failed to load upcoming updates."}
              onRetry={onRetryHighlights}
            />
          ) : (
            <div className="space-y-3 max-h-[250px] overflow-y-auto pr-1">
              {/* Next holiday or week off */}
              {(highlights.holidays.length > 0 || highlights.upcomingWeekOffs.length > 0) && (
                <div className="space-y-1.5">
                  {highlights.holidays.slice(0, 2).map((h) => (
                    <Link
                      key={h.id}
                      to="/dashboard/calendar"
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/8 px-2.5 py-1.5 hover:bg-amber-500/14 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Sun className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="text-xs font-medium text-foreground truncate">
                          {h.name}
                        </span>
                      </div>
                      <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                        {h.daysAway === 0 ? "Today" : h.formattedDate}
                      </span>
                    </Link>
                  ))}
                  {highlights.upcomingWeekOffs.slice(0, 1).map((w) => (
                    <div
                      key={w.date}
                      className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-muted-foreground">Next week off</span>
                      <span className="font-medium text-foreground tabular-nums">
                        {w.isToday ? `Today (${w.weekday})` : `${w.weekday}, ${w.date}`}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Announcements */}
              {highlights.announcements.length > 0 ? (
                <div className="space-y-1.5">
                  {highlights.announcements.slice(0, 3).map((a) => (
                    <Link
                      key={a.id}
                      to={a.linkUrl}
                      className="block rounded-lg border border-border/70 px-2.5 py-2 hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        {a.isUnread && (
                          <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0" />
                        )}
                        <span className="text-xs font-medium text-foreground truncate">
                          {a.title}
                        </span>
                      </div>
                      {a.body && (
                        <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                          {a.body}
                        </p>
                      )}
                    </Link>
                  ))}
                </div>
              ) : highlights.holidays.length === 0 && highlights.upcomingWeekOffs.length === 0 ? (
                <WidgetEmpty
                  message="No upcoming highlights"
                  hint="New holidays and announcements will appear here."
                />
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  No recent announcements for you.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
