import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import listPlugin from "@fullcalendar/list";
import interactionPlugin from "@fullcalendar/interaction";
import type {
  DayCellContentArg,
  EventClickArg,
  EventContentArg,
  EventInput,
} from "@fullcalendar/core";
import { RefreshCw, CalendarDays, PartyPopper, Users, CalendarOff } from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import HRCalendarLoader from "@/components/loaders/HRCalendarLoader";
import {
  PageHeader,
  SegmentedControl,
  SurfaceCard,
  ErrorState,
  type SegmentOption,
} from "@/components/dashboard/shared";
import { EventDetailDialog } from "./EventDetailDialog";

interface AttendanceEvent {
  id: string;
  title: string;
  start: string;
  allDay: boolean;
  backgroundColor: string;
  borderColor: string;
  extendedProps: {
    type: string;
    present: number;
    absent: number;
    onLeave: number;
    halfDay: number;
    total: number;
    attendancePercentage: number;
    category: string;
  };
}

interface LeaveEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  backgroundColor: string;
  borderColor: string;
  extendedProps: {
    type: string;
    employee: string;
    department: string;
    leaveType: string;
    reason: string;
    category: string;
  };
}

interface HolidayEvent {
  id: string;
  title: string;
  start: string;
  allDay: boolean;
  backgroundColor: string;
  borderColor: string;
  extendedProps: {
    type: string;
    category: string;
    holidayName?: string;
  };
}

interface HREvents {
  attendance: AttendanceEvent[];
  leaves: LeaveEvent[];
  holidays: HolidayEvent[];
  weeklyOffDays?: number[];
  timezone?: string;
}

type CategoryFilter = "all" | "attendance" | "leave" | "holiday";

const WEEKDAY_CLASSES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const HRCalendar: React.FC = () => {
  const calendarRef = useRef<FullCalendar>(null);
  const lastFetchedMonthRef = useRef<string | null>(null);
  const lastMonthParamsRef = useRef<{ month: number; year: number } | null>(
    null,
  );

  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>("all");
  const [events, setEvents] = useState<EventInput[]>([]);
  const [weeklyOffDays, setWeeklyOffDays] = useState<number[]>([0]);
  const [timezone, setTimezone] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef(false);

  const weeklyOffSet = useMemo(() => new Set(weeklyOffDays), [weeklyOffDays]);

  const [eventDialog, setEventDialog] = useState<{
    type: "attendance" | "leave" | "holiday";
    title: string;
    date: string;
    present?: number;
    absent?: number;
    onLeave?: number;
    halfDay?: number;
    total?: number;
    attendancePercentage?: number;
    employee?: string;
    department?: string;
    leaveType?: string;
    reason?: string;
    startDate?: string;
    endDate?: string;
  } | null>(null);

  const fetchHREvents = useCallback(async (month?: number, year?: number) => {
    try {
      setError(null);
      if (!hasLoadedOnceRef.current) setIsLoading(true);
      const response = await apiClient.get("/hr-calendar/events", {
        params: month && year ? { month, year } : undefined,
      });
      if (response.data?.success) {
        const {
          attendance,
          leaves,
          holidays,
          weeklyOffDays: wsWeeklyOffDays,
          timezone: wsTimezone,
        } = response.data.data as HREvents;

        if (Array.isArray(wsWeeklyOffDays)) setWeeklyOffDays(wsWeeklyOffDays);
        if (wsTimezone) setTimezone(wsTimezone);

        const allEvents: EventInput[] = [
          ...(attendance || []).map((event) => ({
            id: event.id,
            title: event.title,
            start: event.start,
            allDay: event.allDay,
            backgroundColor: event.backgroundColor,
            borderColor: event.borderColor,
            extendedProps: {
              type: "attendance",
              present: event.extendedProps.present,
              absent: event.extendedProps.absent,
              onLeave: event.extendedProps.onLeave,
              halfDay: event.extendedProps.halfDay,
              total: event.extendedProps.total,
              attendancePercentage: event.extendedProps.attendancePercentage,
              category: "attendance",
            },
          })),
          ...(leaves || []).map((event) => ({
            id: event.id,
            title: event.title,
            start: event.start,
            end: event.end,
            backgroundColor: event.backgroundColor,
            borderColor: event.borderColor,
            extendedProps: {
              type: "leave",
              employee: event.extendedProps.employee,
              department: event.extendedProps.department,
              leaveType: event.extendedProps.leaveType,
              reason: event.extendedProps.reason,
              category: "leave",
            },
          })),
          ...(holidays || []).map((event) => ({
            id: event.id,
            title: event.title,
            start: event.start,
            allDay: event.allDay,
            backgroundColor: event.backgroundColor,
            borderColor: event.borderColor,
            textColor: "#111827",
            extendedProps: {
              type: "holiday",
              category: "holiday",
              holidayName: event.extendedProps?.holidayName,
            },
          })),
        ];

        setEvents(allEvents);
      } else {
        setError("Failed to load HR calendar events.");
      }
    } catch (err) {
      console.error("Failed to fetch HR events:", err);
      setError("Could not load HR calendar events. Please try again.");
      toast.error("Failed to load HR calendar events");
    } finally {
      hasLoadedOnceRef.current = true;
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const now = new Date();
    const m = now.getMonth() + 1;
    const y = now.getFullYear();
    lastFetchedMonthRef.current = `${y}-${m}`;
    lastMonthParamsRef.current = { month: m, year: y };
    void fetchHREvents(m, y);
  }, [fetchHREvents]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    const params = lastMonthParamsRef.current;
    await fetchHREvents(params?.month, params?.year);
    setTimeout(() => setIsRefreshing(false), 450);
  };

  // Weekly off shading + responsive FullCalendar toolbar tweaks
  const hrCalendarCSS = useMemo(() => {
    const weekOffRules = weeklyOffDays
      .filter((d) => d >= 0 && d <= 6)
      .map((d) => {
        const cls = WEEKDAY_CLASSES[d];
        return `
.hr-calendar .fc-daygrid-day.fc-day-${cls} { background-color: #f1f5f9; }
.dark .hr-calendar .fc-daygrid-day.fc-day-${cls} { background-color: rgba(148, 163, 184, 0.10); }`;
      })
      .join("\n");

    return `${weekOffRules}
.hr-calendar .fc-toolbar { flex-wrap: wrap; gap: 0.5rem; }
.hr-calendar .fc-toolbar-chunk { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem; }
.hr-calendar .fc-toolbar-title { font-size: 1.125rem; font-weight: 600; }
.hr-calendar .fc-button { min-height: 36px; font-size: 0.75rem; padding: 0.35rem 0.65rem; border-radius: 0.5rem; }
@media (max-width: 639px) {
  .hr-calendar .fc-toolbar-title { font-size: 1rem; width: 100%; }
  .hr-calendar .fc-button { min-height: 44px; padding: 0.4rem 0.6rem; }
  .hr-calendar .fc-view-harness { min-width: 640px; }
}`;
  }, [weeklyOffDays]);

  useEffect(() => {
    let styleEl = document.getElementById(
      "hr-calendar-weekoff-styles",
    ) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "hr-calendar-weekoff-styles";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = hrCalendarCSS;
    return () => {
      document.getElementById("hr-calendar-weekoff-styles")?.remove();
    };
  }, [hrCalendarCSS]);

  const handleDatesSet = useCallback(
    (arg: any) => {
      const m = arg.view.currentStart.getMonth() + 1;
      const y = arg.view.currentStart.getFullYear();
      const monthKey = `${y}-${m}`;
      if (monthKey !== lastFetchedMonthRef.current) {
        lastFetchedMonthRef.current = monthKey;
        lastMonthParamsRef.current = { month: m, year: y };
        void fetchHREvents(m, y);
      }
    },
    [fetchHREvents],
  );

  const renderDayCellContent = (arg: DayCellContentArg) => {
    const isWeekOff = weeklyOffSet.has(arg.date.getDay());
    return (
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
        {isWeekOff ? (
          <span className="inline-flex items-center rounded bg-slate-200/90 px-1 py-0 text-[9px] font-medium leading-tight whitespace-nowrap text-slate-700 dark:bg-slate-700/70 dark:text-slate-200">
            Week off
          </span>
        ) : null}
        <span className="ml-auto">{arg.dayNumberText}</span>
      </div>
    );
  };

  const renderEventContent = (eventInfo: EventContentArg) => {
    const props = eventInfo.event.extendedProps as any;

    if (props?.type === "attendance") {
      const percentage = props.attendancePercentage || 0;
      const colorClass =
        percentage >= 80
          ? "text-green-200"
          : percentage >= 60
            ? "text-amber-200"
            : "text-red-200";

      return (
        <div
          className="overflow-hidden px-1.5 py-1 text-[9.5px] leading-tight font-medium whitespace-normal"
          title={`Present: ${props.present}, Absent: ${props.absent}, On Leave: ${props.onLeave}, Half Day: ${props.halfDay}, Total: ${props.total}`}
        >
          <div className="mb-0.5 flex min-w-0 items-center justify-between gap-1 font-semibold">
            <span className="truncate">{eventInfo.event.title}</span>
            <span className={`shrink-0 text-[9px] ${colorClass}`}>
              {percentage}%
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-1.5 gap-y-0.5">
            <div className="flex min-w-0 items-center justify-between gap-0.5">
              <span className="truncate">Present</span>
              <span className="shrink-0 font-semibold">{props.present}</span>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-0.5">
              <span className="truncate">Absent</span>
              <span className="shrink-0 font-semibold text-red-200">
                {props.absent}
              </span>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-0.5">
              <span className="truncate">Leave</span>
              <span className="shrink-0 font-semibold text-blue-200">
                {props.onLeave}
              </span>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-0.5">
              <span className="truncate">Half</span>
              <span className="shrink-0 font-semibold text-amber-200">
                {props.halfDay}
              </span>
            </div>
          </div>
          <div className="mt-0.5 truncate text-[9px] opacity-90">
            Total: {props.total}
          </div>
        </div>
      );
    }

    if (props?.type === "leave") {
      return (
        <div className="overflow-hidden p-1 text-xs font-medium">
          <div className="truncate">{eventInfo.event.title}</div>
          <div className="truncate text-[10px] opacity-80">
            {props.department}
          </div>
        </div>
      );
    }

    if (props?.type === "holiday") {
      return (
        <div className="overflow-hidden p-1 text-xs font-medium">
          <div className="truncate">🎉 {eventInfo.event.title}</div>
        </div>
      );
    }

    return (
      <div className="overflow-hidden p-1 text-xs font-medium">
        {eventInfo.event.title}
      </div>
    );
  };

  const handleEventClick = (clickInfo: EventClickArg) => {
    const event = clickInfo.event;
    const props = event.extendedProps as any;

    if (props?.type === "attendance") {
      setEventDialog({
        type: "attendance",
        title: event.title,
        date:
          event.start?.toLocaleDateString("en-GB", {
            weekday: "long",
            day: "2-digit",
            month: "long",
            year: "numeric",
          }) || "",
        present: props.present,
        absent: props.absent,
        onLeave: props.onLeave,
        halfDay: props.halfDay,
        total: props.total,
        attendancePercentage: props.attendancePercentage,
      });
    } else if (props?.type === "leave") {
      setEventDialog({
        type: "leave",
        title: event.title,
        date: `${event.start?.toLocaleDateString()} - ${event.end?.toLocaleDateString() || event.start?.toLocaleDateString()}`,
        employee: props.employee,
        department: props.department,
        leaveType: props.leaveType,
        reason: props.reason,
        startDate: event.start?.toLocaleDateString("en-GB"),
        endDate: event.end?.toLocaleDateString("en-GB"),
      });
    } else if (props?.type === "holiday") {
      setEventDialog({
        type: "holiday",
        title: event.title,
        date:
          event.start?.toLocaleDateString("en-GB", {
            weekday: "long",
            day: "2-digit",
            month: "long",
            year: "numeric",
          }) || "",
      });
    }
  };

  const counts = useMemo(() => {
    let attendance = 0;
    let leave = 0;
    let holiday = 0;
    for (const ev of events) {
      const cat = (ev.extendedProps as any)?.category;
      if (cat === "attendance") attendance++;
      else if (cat === "leave") leave++;
      else if (cat === "holiday") holiday++;
    }
    return { all: events.length, attendance, leave, holiday };
  }, [events]);

  const filterOptions: SegmentOption<CategoryFilter>[] = useMemo(
    () => [
      { key: "all", label: "All", count: counts.all },
      { key: "attendance", label: "Attendance", count: counts.attendance },
      { key: "leave", label: "Leaves", count: counts.leave },
      { key: "holiday", label: "Holidays", count: counts.holiday },
    ],
    [counts],
  );

  const filteredEvents = useMemo(
    () =>
      selectedCategory === "all"
        ? events
        : events.filter(
            (ev) => (ev.extendedProps as any)?.category === selectedCategory,
          ),
    [events, selectedCategory],
  );

  const weekOffLabels = useMemo(
    () =>
      weeklyOffDays
        .filter((d) => d >= 0 && d <= 6)
        .map((d) => WEEKDAY_NAMES[d]),
    [weeklyOffDays],
  );

  if (isLoading) {
    return <HRCalendarLoader />;
  }

  return (
    <div className="min-w-0 flex-1 space-y-5 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title="HR Calendar"
        description={`Attendance summaries, approved leaves, holidays, and weekly offs${
          timezone ? ` · ${timezone}` : ""
        }`}
        badge={
          weekOffLabels.length > 0
            ? `Off: ${weekOffLabels.join(", ")}`
            : undefined
        }
        badgeTone="neutral"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => calendarRef.current?.getApi().today()}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              Today
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={isRefreshing}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
              />
              <span>Refresh</span>
            </Button>
          </>
        }
      />

      {/* Filter Bar */}
      <SurfaceCard
        padding="sm"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:p-4"
      >
        <SegmentedControl
          options={filterOptions}
          value={selectedCategory}
          onChange={setSelectedCategory}
          ariaLabel="HR Calendar event categories"
          className="flex-wrap overflow-visible"
        />
        <p className="text-xs text-muted-foreground">
          Tap any event to inspect full day details.
        </p>
      </SurfaceCard>

      {error ? (
        <SurfaceCard>
          <ErrorState
            title="Could not load HR calendar"
            message={error}
            onRetry={() => void handleRefresh()}
          />
        </SurfaceCard>
      ) : (
        <SurfaceCard className="overflow-hidden p-2 sm:p-4">
          <div className="hr-calendar overflow-x-auto">
            <FullCalendar
              ref={calendarRef}
              plugins={[
                dayGridPlugin,
                timeGridPlugin,
                listPlugin,
                interactionPlugin,
              ]}
              initialView="dayGridMonth"
              headerToolbar={{
                left: "prev,next today",
                center: "title",
                right: "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
              }}
              events={filteredEvents}
              eventContent={renderEventContent}
              eventClick={handleEventClick}
              datesSet={handleDatesSet}
              dayCellContent={renderDayCellContent}
              editable={false}
              selectable={true}
              selectMirror={true}
              dayMaxEvents={3}
              weekends={true}
              height="auto"
              eventTimeFormat={{
                hour: "numeric",
                minute: "2-digit",
                meridiem: "short",
              }}
            />
          </div>
        </SurfaceCard>
      )}

      {/* Clean Real Legend */}
      <SurfaceCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Legend &amp; Day Shading
          </h2>
          <Badge variant="outline" className="text-[11px]">
            Shared with User Calendar
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Attendance Tiers */}
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Attendance Summary
            </div>
            <div className="space-y-2 text-xs text-muted-foreground">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded bg-emerald-500" />
                  Good attendance
                </span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  80–100%
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded bg-amber-500" />
                  Moderate attendance
                </span>
                <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                  60–79%
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded bg-rose-500" />
                  Low attendance
                </span>
                <span className="font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  &lt;60%
                </span>
              </div>
            </div>
          </div>

          {/* Leaves */}
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <CalendarOff className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Approved Leaves
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Approved requests appear automatically from Leave Management using
              each leave type&apos;s configured color. Click any leave block to
              see employee, team, duration, and reason.
            </p>
          </div>

          {/* Holidays & Week Offs */}
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <PartyPopper className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              Holidays &amp; Week Offs
            </div>
            <div className="space-y-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded bg-yellow-400" />
                <span>Company holiday (from Attendance settings)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded border border-border bg-slate-200 dark:bg-slate-700" />
                <span>
                  Shaded &ldquo;Week off&rdquo; day
                  {weekOffLabels.length > 0
                    ? ` (${weekOffLabels.join(", ")})`
                    : ""}
                </span>
              </div>
              <div className="flex items-center gap-2 pt-0.5 text-[11px]">
                <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                <span>Same source used on User Calendar</span>
              </div>
            </div>
          </div>
        </div>
      </SurfaceCard>

      <EventDetailDialog
        open={!!eventDialog}
        onClose={() => setEventDialog(null)}
        eventData={eventDialog}
      />
    </div>
  );
};

export default HRCalendar;
