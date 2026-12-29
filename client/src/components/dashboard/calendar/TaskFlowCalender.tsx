// Check for unused Attendance/Leave/HR imports in TaskFlowCalender later
import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { useTheme } from "next-themes";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import {
  AlertTriangle,
  BellOff,
  BellRing,
  CalendarClock,
  CornerDownRight,
  Globe,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatEventTimeSummary,
  type UserEvent,
} from "@/services/user-events.service";

import type {
  DayCellContentArg,
  EventClickArg,
  EventDropArg,
  EventContentArg,
  EventInput,
} from "@fullcalendar/core";
import type { DateClickArg } from "@fullcalendar/interaction";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Badge } from "@/components/ui/badge";
import { EventDetailDialog } from "./EventDetailDialog";
import { PageHeader, SurfaceCard } from "../shared";

function formatHolidayDisplayDate(isoDate: string): string {
  const parts = String(isoDate || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [y, m, d] = parts;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

interface CalendarTask {
  id: string;
  title: string;
  dueDate: string;
  status: string;
  priority: string;
  initials?: string;
  assignees?: string[];
  assigneeDetails?: { id: string; name: string; avatar: string | null }[];
  isSubtask?: boolean;
  parentTaskId?: string | null;
  parentTitle?: string | null;
  parentDueDate?: string | null;
  isAfterParentDueDate?: boolean;
  canViewParent?: boolean;
}
interface AttendanceDay {
  date: string;
  status: string;
}
interface HolidayItem {
  id: string;
  holidayDate: string;
  name: string;
}
interface TaskFlowCalendarProps {
  tasks: CalendarTask[];
  userEvents?: UserEvent[];
  leaveEvents?: any[];
  attendanceDays: AttendanceDay[];
  holidays?: HolidayItem[];
  weeklyOffDays?: number[];
  missedPunchInEnabled?: boolean;
  missedPunchInTime?: string;
  workspaceTimezone?: string;
  canSeeLeaveCards?: boolean;
  onTaskDrop: (taskId: string, newDueDate: string) => void;
  onTaskClick: (taskId: string) => void;
  onUserEventClick?: (event: UserEvent) => void;
  onUserEventDrop?: (
    eventId: string,
    newDateIso: string,
    revert: () => void,
  ) => void;
  onNewEventClick?: () => void;
  onDateClick: (date: string) => void;
  onMonthChange: (month: number, year: number) => void;
  onRangeChange?: (startIso: string, endIso: string) => void;
}

const WEEKDAY_CLASSES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const toFullCalendarDate = (ddmmyy: string) => {
  if (!ddmmyy) return "";
  const [d, m, y] = ddmmyy.split("/").map(Number);
  return `${y < 100 ? 2000 + y : y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

const statusColors: Record<string, string> = {
  Todo: "#6b7280",
  "In progress": "#3b82f6",
  Done: "#22c55e",
  Cancelled: "#ef4444",
  "On Hold": "#eab308",
};
const priorityColors: Record<string, string> = {
  Low: "#16a34a",
  Medium: "#ca8a04",
  High: "#ef4444",
  Urgent: "#991b1b",
};
const attendanceColors: Record<string, { light: string; dark: string }> = {
  PRESENT: { light: "#bbf7d0", dark: "rgba(22, 163, 74, 0.28)" },
  LATE: { light: "#fef08a", dark: "rgba(202, 138, 4, 0.28)" },
  ABSENT: { light: "#fecaca", dark: "rgba(220, 38, 38, 0.28)" },
  HALF_DAY: { light: "#fdba74", dark: "rgba(234, 88, 12, 0.28)" },
  ON_LEAVE: { light: "#d8b4fe", dark: "rgba(147, 51, 234, 0.28)" },
};
const leaveColors: Record<string, string> = {
  CASUAL: "#f97316",
  SICK: "#ef4444",
  EARNED: "#8b5cf6",
  UNPAID: "#6b7280",
};

export default function TaskFlowCalendar({
  tasks,
  userEvents = [],
  leaveEvents = [],
  attendanceDays,
  holidays = [],
  weeklyOffDays = [0],
  missedPunchInEnabled = false,
  missedPunchInTime = "11:30",
  workspaceTimezone = "UTC",
  canSeeLeaveCards = false,
  onTaskDrop,
  onTaskClick,
  onUserEventClick,
  onUserEventDrop,
  onNewEventClick,
  onDateClick,
  onMonthChange,
  onRangeChange,
}: TaskFlowCalendarProps) {
  const { resolvedTheme } = useTheme();
  const calendarRef = useRef<any>(null);
  const lastMonthRef = useRef<string>("");
  const lastRangeRef = useRef<string>("");
  const [holidayDialog, setHolidayDialog] = useState<{
    type: "holiday";
    title: string;
    date: string;
    holidayName: string;
  } | null>(null);

  const weeklyOffSet = useMemo(
    () => new Set(weeklyOffDays),
    [weeklyOffDays],
  );

  // Build layered day-cell CSS (weekly off -> holiday -> attendance wins)
  // plus mobile-friendly FullCalendar toolbar rules
  const calendarCSS = useMemo(() => {
    const weeklyOffRules = weeklyOffDays
      .filter((d) => d >= 0 && d <= 6)
      .map((d) => {
        const cls = WEEKDAY_CLASSES[d];
        return `
.taskflow-calendar .fc-daygrid-day.fc-day-${cls} { background-color: #f1f5f9; }
.dark .taskflow-calendar .fc-daygrid-day.fc-day-${cls} { background-color: rgba(148, 163, 184, 0.10); }`;
      })
      .join("\n");

    const attendanceRules = (attendanceDays || [])
      .map((day) => {
        const parts = day.date.split("/").map(Number);
        if (parts.length !== 3 || parts.some(Number.isNaN)) return "";
        const [d, m, y] = parts;
        const fcDate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const color = attendanceColors[day.status];
        return color
          ? `.taskflow-calendar .fc-daygrid-day[data-date="${fcDate}"] { background-color: ${color.light} !important; }\n.dark .taskflow-calendar .fc-daygrid-day[data-date="${fcDate}"] { background-color: ${color.dark} !important; }`
          : "";
      })
      .filter(Boolean)
      .join("\n");

    const responsiveRules = `
.taskflow-calendar .fc {
  --fc-border-color: hsl(var(--border));
  --fc-page-bg-color: transparent;
  --fc-neutral-bg-color: hsl(var(--muted) / 0.45);
  --fc-today-bg-color: rgba(16, 185, 129, 0.08);
}
.dark .taskflow-calendar .fc {
  --fc-today-bg-color: rgba(16, 185, 129, 0.14);
}
.taskflow-calendar .fc-theme-standard td,
.taskflow-calendar .fc-theme-standard th,
.taskflow-calendar .fc-scrollgrid {
  border-color: var(--color-border, #e2e8f0);
}
.dark .taskflow-calendar .fc-theme-standard td,
.dark .taskflow-calendar .fc-theme-standard th,
.dark .taskflow-calendar .fc-scrollgrid {
  border-color: rgba(255, 255, 255, 0.1);
}
.taskflow-calendar .fc-col-header-cell {
  background-color: rgba(148, 163, 184, 0.08);
  padding: 6px 0;
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.taskflow-calendar .fc-daygrid-day-top {
  flex-direction: row;
  justify-content: space-between;
  align-items: flex-start;
  width: 100%;
  padding: 3px 4px 0;
  gap: 2px;
}
.taskflow-calendar .fc-daygrid-day-number {
  width: 100%;
  padding: 0;
  font-size: 0.75rem;
  font-weight: 500;
}
.taskflow-calendar .fc-toolbar {
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1rem !important;
}
.taskflow-calendar .fc-toolbar-title {
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: -0.015em;
}
.taskflow-calendar .fc-button {
  min-height: 36px;
  border-radius: 0.5rem;
  font-size: 0.8125rem;
  font-weight: 500;
  box-shadow: none !important;
}
.taskflow-calendar .fc-button-primary {
  background-color: #059669;
  border-color: #059669;
  color: #fff;
}
.taskflow-calendar .fc-button-primary:hover {
  background-color: #047857;
  border-color: #047857;
}
.taskflow-calendar .fc-button-primary:not(:disabled).fc-button-active,
.taskflow-calendar .fc-button-primary:not(:disabled):active {
  background-color: #065f46;
  border-color: #065f46;
}
.taskflow-calendar .fc-button-group {
  gap: 2px;
}
.taskflow-calendar .fc-button-group > .fc-button {
  border-radius: 0.5rem !important;
}
.taskflow-calendar .fc-daygrid-event {
  border-radius: 0.375rem;
  margin-top: 2px;
}
@media (max-width: 640px) {
  .taskflow-calendar .fc-toolbar {
    flex-direction: column;
    align-items: stretch;
  }
  .taskflow-calendar .fc-toolbar-chunk {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  .taskflow-calendar .fc-toolbar-title {
    font-size: 1rem;
    text-align: center;
  }
  .taskflow-calendar .fc-button {
    min-height: 44px;
    padding: 0.375rem 0.625rem;
    font-size: 0.75rem;
  }
  .taskflow-calendar .fc-col-header-cell-cushion {
    font-size: 0.6875rem;
    padding: 2px 1px;
  }
  .taskflow-calendar .fc-daygrid-day-frame {
    min-height: 4.5rem;
  }
  .taskflow-calendar .fc-daygrid-day-number {
    font-size: 0.6875rem;
  }
  .taskflow-calendar .fc-weekoff-badge {
    font-size: 7px;
    padding: 0 2px;
    line-height: 1.25;
  }
}
`;

    return `${weeklyOffRules}\n${attendanceRules}\n${responsiveRules}`;
  }, [attendanceDays, weeklyOffDays]);

  useEffect(() => {
    let styleEl = document.getElementById(
      "attendance-calendar-styles",
    ) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "attendance-calendar-styles";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = calendarCSS;
    return () => {
      const existing = document.getElementById("attendance-calendar-styles");
      if (existing) existing.remove();
    };
  }, [calendarCSS]);

  const handleDatesSet = useCallback(
    (arg: any) => {
      const monthKey = `${arg.view.currentStart.getMonth()}-${arg.view.currentStart.getFullYear()}`;
      if (monthKey !== lastMonthRef.current) {
        lastMonthRef.current = monthKey;
        const m = arg.view.currentStart.getMonth() + 1;
        const y = arg.view.currentStart.getFullYear();
        onMonthChange(m, y);
      }
      if (onRangeChange && arg.start && arg.end) {
        // Add ±7 day buffer so edge dates in week/month views stay populated
        const bufStart = new Date(arg.start.getTime() - 7 * 86_400_000);
        const bufEnd = new Date(arg.end.getTime() + 7 * 86_400_000);
        const toIso = (d: Date) =>
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const startIso = toIso(bufStart);
        const endIso = toIso(bufEnd);
        const rangeKey = `${startIso}:${endIso}`;
        if (rangeKey !== lastRangeRef.current) {
          lastRangeRef.current = rangeKey;
          onRangeChange(startIso, endIso);
        }
      }
    },
    [onMonthChange, onRangeChange],
  );

  const taskEvents: EventInput[] = useMemo(
    () =>
      tasks.map((t) => ({
        id: t.id,
        title: t.title,
        start: toFullCalendarDate(t.dueDate),
        allDay: true,
        backgroundColor: statusColors[t.status] || "#6b7280",
        borderColor: priorityColors[t.priority] || "#fcd34d",
        textColor: "#fff",
        classNames: t.isSubtask ? ["task-event", "subtask-event"] : ["task-event"],
        extendedProps: {
          type: "task",
          initials: t.initials || "",
          assigneeDetails: t.assigneeDetails || [],
          isSubtask: Boolean(t.isSubtask),
          parentTitle: t.parentTitle || null,
          parentDueDate: t.parentDueDate || null,
          isAfterParentDueDate: Boolean(t.isAfterParentDueDate),
        },
      })),
    [tasks],
  );

  const leaveEventsList: EventInput[] = useMemo(
    () =>
      canSeeLeaveCards
        ? leaveEvents.map((l) => ({
            id: l.id,
            title: `🏖️ ${l.title}`,
            start: toFullCalendarDate(l.dueDate),
            allDay: true,
            backgroundColor: leaveColors[l.leaveType] || "#f97316",
            borderColor: "transparent",
            textColor: "#fff",
            editable: false,
            startEditable: false,
            durationEditable: false,
            classNames: ["leave-event"],
            extendedProps: { type: "leave" },
          }))
        : [],
    [canSeeLeaveCards, leaveEvents],
  );

  const holidayEventsList: EventInput[] = useMemo(
    () =>
      holidays.map((h) => ({
        id: `holiday-${h.id}`,
        title: `${h.name} - Company Holiday`,
        start: h.holidayDate,
        allDay: true,
        backgroundColor: "#eab308",
        borderColor: "#eab308",
        textColor: "#111827",
        editable: false,
        startEditable: false,
        durationEditable: false,
        display: "block",
        extendedProps: {
          type: "holiday",
          holidayDate: h.holidayDate,
          holidayName: h.name,
        },
      })),
    [holidays],
  );

  const userEventInputs: EventInput[] = useMemo(
    () =>
      userEvents.map((ev) => ({
        id: `user-event-${ev.id}`,
        title: ev.title,
        start: ev.eventDate,
        allDay: true,
        backgroundColor: "#4f46e5",
        borderColor: "#3730a3",
        textColor: "#fff",
        editable: ev.isCreator,
        startEditable: ev.isCreator,
        durationEditable: false,
        classNames: ["user-event-card"],
        extendedProps: {
          type: "user_event",
          userEvent: ev,
        },
      })),
    [userEvents],
  );

  const renderEventContent = (eventInfo: EventContentArg) => {
    const eventType = eventInfo.event.extendedProps.type;

    if (eventType === "user_event") {
      const ev = eventInfo.event.extendedProps.userEvent as UserEvent;
      const when = formatEventTimeSummary(ev);
      return (
        <div
          className="px-1.5 py-0.5 text-xs overflow-hidden"
          title={`Event: ${ev.title} (${when})${ev.description ? ` — ${ev.description}` : ""}`}
        >
          <div className="flex items-center gap-1 min-w-0">
            <CalendarClock className="h-3 w-3 shrink-0 opacity-90" />
            <span className="truncate font-semibold">{ev.title}</span>
          </div>
          <div className="flex items-center justify-between gap-1 text-[10px] text-indigo-100 mt-0.5">
            <span className="truncate">Event · {when}</span>
            {ev.invitees && ev.invitees.length > 0 && (
              <div className="flex -space-x-1 shrink-0">
                {ev.invitees.slice(0, 2).map((inv) => (
                  <UserAvatar
                    key={inv.id}
                    name={inv.name}
                    avatar={inv.avatar}
                    size="xs"
                    className="h-4 w-4 border border-white/80"
                    fallbackClassName="bg-indigo-300/40 text-white text-[8px]"
                  />
                ))}
                {ev.invitees.length > 2 && (
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-white/80 bg-indigo-900/70 text-[8px]">
                    +{ev.invitees.length - 2}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (eventType === "holiday") {
      return (
        <div
          className="p-1 text-xs overflow-hidden font-medium"
          title={`${eventInfo.event.title} (${eventInfo.event.extendedProps.holidayDate})`}
        >
          <div className="truncate">🎉 {eventInfo.event.title}</div>
        </div>
      );
    }

    const initials = eventInfo.event.extendedProps.initials || "";
    const isSubtask = Boolean(eventInfo.event.extendedProps.isSubtask);
    const parentTitle = eventInfo.event.extendedProps.parentTitle as
      | string
      | null;
    const parentDueDate = eventInfo.event.extendedProps.parentDueDate as
      | string
      | null;
    const isAfterParentDueDate = Boolean(
      eventInfo.event.extendedProps.isAfterParentDueDate,
    );
    const assigneeDetails: { id: string; name: string; avatar: string | null }[] =
      eventInfo.event.extendedProps.assigneeDetails || [];
    const baseTooltip =
      isSubtask && parentTitle
        ? `${eventInfo.event.title} (Sub-task of: ${parentTitle})`
        : isSubtask
          ? `${eventInfo.event.title} (Sub-task)`
          : eventInfo.event.title;
    const tooltipText =
      isAfterParentDueDate && parentDueDate
        ? `${baseTooltip} — This is after the parent task's due date (${parentDueDate}).`
        : baseTooltip;
    return (
      <div className="px-1 py-0.5 text-xs overflow-hidden" title={tooltipText}>
        <div className="font-medium truncate flex items-center gap-0.5">
          {isSubtask && (
            <CornerDownRight className="h-3 w-3 shrink-0 opacity-85" />
          )}
          <span className="truncate">{eventInfo.event.title}</span>
          {isAfterParentDueDate && (
            <AlertTriangle className="h-3 w-3 shrink-0 text-amber-300 ml-0.5" />
          )}
        </div>
        {isSubtask && parentTitle && (
          <div className="text-[9px] text-white/75 truncate">
            of {parentTitle}
          </div>
        )}
        {assigneeDetails.length > 0 ? (
          <div className="mt-0.5 flex -space-x-1 overflow-hidden">
            {assigneeDetails.slice(0, 3).map((member) => (
              <UserAvatar
                key={member.id}
                name={member.name}
                avatar={member.avatar}
                size="xs"
                className="border border-white/80"
                fallbackClassName="bg-white/25 text-white dark:bg-white/25 dark:text-white"
              />
            ))}
            {assigneeDetails.length > 3 && (
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/80 bg-black/30 text-[9px] text-white">
                +{assigneeDetails.length - 3}
              </span>
            )}
          </div>
        ) : (
          initials && (
            <div className="text-[10px] text-white/80 mt-0.5">{initials}</div>
          )
        )}
      </div>
    );
  };

  const renderDayCellContent = (arg: DayCellContentArg) => {
    const isWeekOff = weeklyOffSet.has(arg.date.getDay());
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 w-full min-w-0">
        {isWeekOff ? (
          <span className="fc-weekoff-badge inline-flex items-center rounded px-1 py-0 text-[9px] font-medium bg-slate-200/90 text-slate-600 dark:bg-slate-700/70 dark:text-slate-300 leading-tight whitespace-nowrap">
            Week off
          </span>
        ) : (
          <span />
        )}
        <span className="tabular-nums">{arg.dayNumberText}</span>
      </div>
    );
  };

  return (
    <div className="taskflow-calendar mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
      <PageHeader
        title="Calendar"
        badge={workspaceTimezone}
        badgeTone="neutral"
        description="Tasks, sub-tasks, private events, holidays, and weekly offs."
        actions={
          <>
            <Badge
              variant="outline"
              className={
                missedPunchInEnabled
                  ? "min-h-[44px] w-fit gap-1.5 px-3 text-xs font-medium bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 sm:min-h-[36px]"
                  : "min-h-[44px] w-fit gap-1.5 px-3 text-xs font-medium bg-muted text-muted-foreground border-border sm:min-h-[36px]"
              }
            >
              {missedPunchInEnabled ? (
                <>
                  <BellRing className="size-3.5 shrink-0" />
                  <span>Punch-in reminders: On ({missedPunchInTime})</span>
                </>
              ) : (
                <>
                  <BellOff className="size-3.5 shrink-0" />
                  <span>Punch-in reminders: Off</span>
                </>
              )}
            </Badge>
            {onNewEventClick && (
              <Button
                type="button"
                size="sm"
                className="min-h-[44px] w-full cursor-pointer gap-1.5 bg-indigo-600 px-3.5 text-xs text-white hover:bg-indigo-700 sm:min-h-[36px] sm:w-auto"
                onClick={onNewEventClick}
              >
                <Plus className="h-4 w-4" />
                <span>New Event</span>
              </Button>
            )}
          </>
        }
      />

      {/* Compact Legend Bar */}
      <SurfaceCard className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-2.5 text-xs text-muted-foreground sm:px-4">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-3 rounded border"
            style={{ backgroundColor: "#4f46e5", borderColor: "#3730a3" }}
          />
          Event
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-3 rounded border"
            style={{ backgroundColor: "#eab308", borderColor: "#eab308" }}
          />
          Holiday
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded border border-slate-300 bg-slate-200/90 dark:border-slate-600 dark:bg-slate-700/60" />
          Week off
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] sm:ml-auto">
          <Globe className="size-3 shrink-0" />
          {workspaceTimezone}
        </span>
      </SurfaceCard>

      <SurfaceCard className="overflow-hidden p-2.5 sm:p-4">
        <div className="min-w-0 overflow-x-auto">
          <FullCalendar
        ref={calendarRef}
        plugins={[dayGridPlugin, interactionPlugin]}
        initialView="dayGridMonth"
        headerToolbar={{
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,dayGridWeek,dayGridDay",
        }}
        events={[
          ...holidayEventsList,
          ...userEventInputs,
          ...taskEvents,
          ...leaveEventsList,
        ]}
        editable
        droppable
        selectable
        eventClick={(info: EventClickArg) => {
          const eventType = info.event.extendedProps.type;
          if (eventType === "user_event") {
            const ev = info.event.extendedProps.userEvent as UserEvent;
            onUserEventClick?.(ev);
          } else if (eventType === "task") {
            onTaskClick(info.event.id);
          } else if (eventType === "holiday") {
            const holidayName = String(
              info.event.extendedProps.holidayName || info.event.title,
            );
            const holidayDate = String(
              info.event.extendedProps.holidayDate || "",
            );
            setHolidayDialog({
              type: "holiday",
              title: `${holidayName} - Company Holiday`,
              date: formatHolidayDisplayDate(holidayDate),
              holidayName,
            });
          }
        }}
        eventDrop={(info: EventDropArg) => {
          const eventType = info.event.extendedProps.type;
          if (eventType === "user_event") {
            const ev = info.event.extendedProps.userEvent as UserEvent;
            if (!ev.isCreator || !info.event.start || !onUserEventDrop) {
              info.revert();
              return;
            }
            onUserEventDrop(
              ev.id,
              info.event.startStr.split("T")[0],
              info.revert,
            );
            return;
          }
          if (eventType !== "task") {
            info.revert();
            return;
          }
          if (info.event.start)
            onTaskDrop(info.event.id, info.event.startStr.split("T")[0]);
        }}
        dateClick={(info: DateClickArg) => onDateClick(info.dateStr)}
        datesSet={handleDatesSet}
        eventContent={renderEventContent}
        dayCellContent={renderDayCellContent}
        height="auto"
        contentHeight="auto"
        aspectRatio={1.8}
        dayMaxEvents={3}
        moreLinkClick="popover"
        eventDisplay="block"
      />
        </div>
      </SurfaceCard>

      <SurfaceCard className="p-4 sm:p-6">
        <h3 className="mb-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Calendar Guide
        </h3>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Task Status
            </h4>
            <div className="space-y-2">
              {Object.entries(statusColors).map(([s, c]) => (
                <div key={s} className="flex items-center gap-3">
                  <div
                    className="h-4 w-4 shrink-0 rounded border border-border shadow-xs"
                    style={{ backgroundColor: c }}
                  />
                  <span className="text-sm text-foreground/85">{s}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Priority Border
            </h4>
            <div className="space-y-2">
              {Object.entries(priorityColors).map(([p, c]) => (
                <div key={p} className="flex items-center gap-3">
                  <div
                    className="h-4 w-1 shrink-0 rounded-full"
                    style={{ backgroundColor: c }}
                  />
                  <span className="text-sm text-foreground/85">{p}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Days &amp; Attendance
            </h4>
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <div
                  className="h-4 w-4 shrink-0 rounded border"
                  style={{ backgroundColor: "#4f46e5", borderColor: "#3730a3" }}
                />
                <span className="text-sm text-foreground/85">
                  Event (private)
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div
                  className="h-4 w-4 shrink-0 rounded border"
                  style={{ backgroundColor: "#eab308", borderColor: "#eab308" }}
                />
                <span className="text-sm text-foreground/85">Holiday</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="h-4 w-4 shrink-0 rounded border border-slate-300 bg-slate-200/90 dark:border-slate-600 dark:bg-slate-700/60" />
                <span className="text-sm text-foreground/85">Week off</span>
              </div>
              {Object.entries(attendanceColors).map(([s, c]) => (
                <div key={s} className="flex items-center gap-3">
                  <div
                    className="h-4 w-4 shrink-0 rounded border border-border"
                    style={{
                      backgroundColor:
                        resolvedTheme === "dark" ? c.dark : c.light,
                    }}
                  />
                  <span className="text-sm text-foreground/85">
                    {s.replace("_", " ")}
                  </span>
                </div>
              ))}
              <div className="flex items-center gap-3">
                <div className="h-4 w-4 shrink-0 rounded border border-border bg-card" />
                <span className="text-sm text-foreground/85">Not Marked</span>
              </div>
            </div>
          </div>
          <div>
            <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Quick Tips
            </h4>
            <div className="space-y-1.5 text-xs leading-5 text-muted-foreground">
              <p>
                <strong className="text-foreground">Click</strong> task → View details
              </p>
              <p>
                <strong className="text-foreground">Drag</strong> task → Change due date
              </p>
              <p>
                <strong className="text-foreground">Click</strong> date → Create task (even on holidays / week offs)
              </p>
              <p>
                <strong className="text-foreground">Click</strong> holiday → View holiday name
              </p>
              <p className="flex items-center gap-1">
                <CornerDownRight className="h-3 w-3 shrink-0" />
                <span>Sub-task icon indicates a sub-task with a due date</span>
              </p>
            </div>
          </div>
        </div>
      </SurfaceCard>

      <EventDetailDialog
        open={Boolean(holidayDialog)}
        onClose={() => setHolidayDialog(null)}
        eventData={holidayDialog}
      />
    </div>
  );
}
