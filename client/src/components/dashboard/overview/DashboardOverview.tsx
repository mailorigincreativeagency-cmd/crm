// components/dashboard/overview/DashboardOverview.tsx
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import {
  dashboardService,
  type DashboardRange,
  type DashboardSummaryResponse,
  type HrChartsData,
  type HrKpiData,
  type LeaveBalanceItem,
  type MonthlyAttendanceItem,
  type MyDayResponse,
  type PendingApprovalsResponse,
  type TeamStatusResponse,
  type UpcomingHighlightsResponse,
} from "@/services/dashboard.service";
import { useNavigate } from "react-router-dom";
import { AddTaskModal } from "../mytask/AddTaskModal";
import type { UserEvent } from "@/services/user-events.service";

const TaskDetailModal = lazy(() =>
  import("../kanban/TaskDetailModal").then((m) => ({
    default: m.TaskDetailModal,
  })),
);
const EventModal = lazy(() =>
  import("../events/EventModal").then((m) => ({ default: m.EventModal })),
);
import { DashboardHero } from "./widgets/DashboardHero";
import { KpiSparklineGrid } from "./widgets/KpiSparklineGrid";
import { MyDayWidget } from "./widgets/MyDayWidget";
import { TaskChartsRow } from "./widgets/TaskChartsRow";
import { PersonalInsightsRow } from "./widgets/PersonalInsightsRow";
import { TeamSection } from "./widgets/TeamSection";
import { WorkspaceAdminSection } from "./widgets/WorkspaceAdminSection";
import { ApplyLeaveQuickDialog } from "./widgets/ApplyLeaveQuickDialog";
import { extractApiError } from "./widgets/WidgetStates";

function getYearMonthInTz(timeZone: string): { month: number; year: number; todayIso: string } {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const y = Number(parts.find((p) => p.type === "year")?.value || now.getFullYear());
    const m = Number(parts.find((p) => p.type === "month")?.value || now.getMonth() + 1);
    const d = String(parts.find((p) => p.type === "day")?.value || now.getDate()).padStart(2, "0");
    return {
      year: y,
      month: m,
      todayIso: `${y}-${String(m).padStart(2, "0")}-${d}`,
    };
  } catch {
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const d = String(now.getDate()).padStart(2, "0");
    return { year: y, month: m, todayIso: `${y}-${String(m).padStart(2, "0")}-${d}` };
  }
}

function shiftIso(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export default function DashboardOverview() {
  const navigate = useNavigate();
  const { user, hasPermission, hasAnyPermission } = useAuthStore();

  // Strictly permission-gated (never by role name!)
  const showTeamSection = hasPermission("team_management");
  const showHrSection = hasPermission("hr_dashboard");
  const showApprovalsSection = hasAnyPermission([
    "leave_management",
    "reimbursements.approve",
    "reimbursements.reject",
    "reimbursements.pay",
  ]);
  const showActivitySection = hasAnyPermission(["activity_logs", "user_management"]);
  const canCreateTask = hasAnyPermission([
    "my_tasks",
    "kanban_board",
    "team_management",
    "user_management",
  ]);

  const [range, setRange] = useState<DashboardRange>("30d");
  const [myDayTab, setMyDayTab] = useState<"all" | "overdue" | "today" | "events">("all");

  // Independent widget states (loading / data / error)
  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [myDay, setMyDay] = useState<MyDayResponse | null>(null);
  const [myDayLoading, setMyDayLoading] = useState(true);
  const [myDayError, setMyDayError] = useState<string | null>(null);

  const [attendance, setAttendance] = useState<MonthlyAttendanceItem[]>([]);
  const [attLoading, setAttLoading] = useState(true);
  const [attError, setAttError] = useState<string | null>(null);

  const [leaveBalance, setLeaveBalance] = useState<LeaveBalanceItem[]>([]);
  const [leaveLoading, setLeaveLoading] = useState(true);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  const [highlights, setHighlights] = useState<UpcomingHighlightsResponse | null>(null);
  const [highlightsLoading, setHighlightsLoading] = useState(true);
  const [highlightsError, setHighlightsError] = useState<string | null>(null);

  const [teamStatus, setTeamStatus] = useState<TeamStatusResponse | null>(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  const [hrKpi, setHrKpi] = useState<HrKpiData | null>(null);
  const [hrCharts, setHrCharts] = useState<HrChartsData | null>(null);
  const [hrLoading, setHrLoading] = useState(false);
  const [hrError, setHrError] = useState<string | null>(null);

  const [wsSummary, setWsSummary] = useState<DashboardSummaryResponse | null>(null);
  const [wsSummaryLoading, setWsSummaryLoading] = useState(false);
  const [wsSummaryError, setWsSummaryError] = useState<string | null>(null);

  const [approvals, setApprovals] = useState<PendingApprovalsResponse | null>(null);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [approvalsError, setApprovalsError] = useState<string | null>(null);

  // Modals
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<UserEvent | null>(null);
  const [applyLeaveOpen, setApplyLeaveOpen] = useState(false);

  const [selectedTask, setSelectedTask] = useState<any | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const resolvedTimezone =
    myDay?.timezone || highlights?.timezone || summary?.timezone || null;

  const timezoneSourcesSettled =
    !myDayLoading && !highlightsLoading && !summaryLoading;
  const timezoneResolutionFailed = timezoneSourcesSettled && !resolvedTimezone;
  const timezoneFailureMessage =
    myDayError ||
    summaryError ||
    highlightsError ||
    "Could not load workspace timezone. Please click Retry.";

  const timezone = resolvedTimezone || "UTC";

  // ── Fetchers ──────────────────────────────────────────────────────────────
  const fetchSummary = useCallback(async (activeRange: DashboardRange) => {
    try {
      setSummaryLoading(true);
      setSummaryError(null);
      const data = await dashboardService.getSummary(activeRange, "self");
      setSummary(data);
    } catch (err) {
      setSummaryError(extractApiError(err, "Failed to load task summary."));
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const fetchMyDay = useCallback(async () => {
    try {
      setMyDayLoading(true);
      setMyDayError(null);
      const data = await dashboardService.getMyDay();
      setMyDay(data);
    } catch (err) {
      setMyDayError(extractApiError(err, "Failed to load My Day."));
    } finally {
      setMyDayLoading(false);
    }
  }, []);

  const fetchAttendance = useCallback(async (tz: string) => {
    try {
      setAttLoading(true);
      setAttError(null);
      const { month, year } = getYearMonthInTz(tz);
      const data = await dashboardService.getMonthlyAttendance(month, year);
      setAttendance(Array.isArray(data) ? data : []);
    } catch (err) {
      setAttError(extractApiError(err, "Failed to load monthly attendance."));
    } finally {
      setAttLoading(false);
    }
  }, []);

  const fetchLeaveBalance = useCallback(async () => {
    try {
      setLeaveLoading(true);
      setLeaveError(null);
      const data = await dashboardService.getLeaveBalance();
      setLeaveBalance(Array.isArray(data) ? data : []);
    } catch (err) {
      setLeaveError(extractApiError(err, "Failed to load leave balance."));
    } finally {
      setLeaveLoading(false);
    }
  }, []);

  const fetchHighlights = useCallback(async () => {
    try {
      setHighlightsLoading(true);
      setHighlightsError(null);
      const data = await dashboardService.getUpcomingHighlights();
      setHighlights(data);
    } catch (err) {
      setHighlightsError(extractApiError(err, "Failed to load upcoming updates."));
    } finally {
      setHighlightsLoading(false);
    }
  }, []);

  const fetchTeamStatus = useCallback(async () => {
    if (!showTeamSection) return;
    try {
      setTeamLoading(true);
      setTeamError(null);
      const data = await dashboardService.getTeamStatus();
      setTeamStatus(data);
    } catch (err) {
      setTeamError(extractApiError(err, "Failed to load team status."));
    } finally {
      setTeamLoading(false);
    }
  }, [showTeamSection]);

  const fetchHrData = useCallback(
    async (activeRange: DashboardRange, tz: string) => {
      if (!showHrSection) return;
      try {
        setHrLoading(true);
        setHrError(null);
        const { todayIso } = getYearMonthInTz(tz);
        const days = activeRange === "7d" ? 7 : activeRange === "90d" ? 90 : 30;
        const fromIso = shiftIso(todayIso, -(days - 1));
        const [kpi, charts] = await Promise.all([
          dashboardService.getHrKpi(todayIso, todayIso),
          dashboardService.getHrCharts(fromIso, todayIso),
        ]);
        setHrKpi(kpi);
        setHrCharts(charts);
      } catch (err) {
        setHrError(extractApiError(err, "Failed to load HR attendance data."));
      } finally {
        setHrLoading(false);
      }
    },
    [showHrSection],
  );

  const fetchWsSummary = useCallback(
    async (activeRange: DashboardRange) => {
      if (!showHrSection) return;
      try {
        setWsSummaryLoading(true);
        setWsSummaryError(null);
        const data = await dashboardService.getSummary(activeRange, "workspace");
        setWsSummary(data);
      } catch (err) {
        setWsSummaryError(extractApiError(err, "Failed to load workspace trends."));
      } finally {
        setWsSummaryLoading(false);
      }
    },
    [showHrSection],
  );

  const fetchApprovals = useCallback(async () => {
    if (!showApprovalsSection) return;
    try {
      setApprovalsLoading(true);
      setApprovalsError(null);
      const data = await dashboardService.getPendingApprovals();
      setApprovals(data);
    } catch (err) {
      setApprovalsError(extractApiError(err, "Failed to load pending approvals."));
    } finally {
      setApprovalsLoading(false);
    }
  }, [showApprovalsSection]);

  // Initial load for non-range-dependent widgets (each runs ONCE on mount)
  useEffect(() => {
    void fetchMyDay();
    void fetchLeaveBalance();
    void fetchHighlights();
    void fetchTeamStatus();
    void fetchApprovals();
  }, [fetchMyDay, fetchLeaveBalance, fetchHighlights, fetchTeamStatus, fetchApprovals]);

  // Range-dependent summary widgets (do NOT depend on timezone -> no duplicate refetch)
  useEffect(() => {
    void fetchSummary(range);
    void fetchWsSummary(range);
  }, [range, fetchSummary, fetchWsSummary]);

  // Timezone-dependent widgets wait until workspace timezone is known.
  // If ALL timezone-providing requests fail or hit 429, do NOT fire extra requests;
  // instead stop loading immediately and show an error with Retry.
  useEffect(() => {
    if (resolvedTimezone) {
      void fetchAttendance(resolvedTimezone);
      return;
    }
    if (timezoneResolutionFailed) {
      setAttLoading(false);
      setAttError(timezoneFailureMessage);
    }
  }, [
    fetchAttendance,
    resolvedTimezone,
    timezoneResolutionFailed,
    timezoneFailureMessage,
  ]);

  useEffect(() => {
    if (!showHrSection) return;
    if (resolvedTimezone) {
      void fetchHrData(range, resolvedTimezone);
      return;
    }
    if (timezoneResolutionFailed) {
      setHrLoading(false);
      setHrError(timezoneFailureMessage);
    }
  }, [
    showHrSection,
    range,
    resolvedTimezone,
    timezoneResolutionFailed,
    timezoneFailureMessage,
    fetchHrData,
  ]);

  // Fetch teams lazily when New Task modal opens
  useEffect(() => {
    if (!newTaskOpen || teams.length > 0) return;
    apiClient
      .get("/teams")
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data.data)) {
          setTeams(
            res.data.data.map((t: any) => ({ id: t.id, name: t.name })),
          );
        }
      })
      .catch(() => {
        // leave empty
      });
  }, [newTaskOpen, teams.length]);

  const refreshTaskWidgets = useCallback(() => {
    void fetchMyDay();
    void fetchSummary(range);
    void fetchTeamStatus();
    void fetchWsSummary(range);
  }, [fetchMyDay, fetchSummary, fetchTeamStatus, fetchWsSummary, range]);

  const handleOpenTask = useCallback(async (taskId: string) => {
    try {
      const res = await apiClient.get(`/tasks/${taskId}`);
      if (res.data?.success && res.data.data) {
        setSelectedTask(res.data.data);
        setDetailOpen(true);
      }
    } catch (err) {
      toast.error(extractApiError(err, "Unable to open task."));
    }
  }, []);

  const handleOpenEvent = useCallback(async (eventId: string) => {
    try {
      const res = await apiClient.get(`/events/${eventId}`);
      if (res.data?.success && res.data.data) {
        setSelectedEvent(res.data.data);
        setEventModalOpen(true);
      }
    } catch (err) {
      toast.error(extractApiError(err, "Unable to open event."));
    }
  }, []);

  const handleCreateTask = useCallback(
    async (taskPayload: any) => {
      const res = await apiClient.post("/tasks", taskPayload);
      if (res.data?.success) {
        toast.success("Task created.");
        refreshTaskWidgets();
      }
      return res.data;
    },
    [refreshTaskWidgets],
  );

  const handleJumpToOverdue = useCallback(() => {
    setMyDayTab("overdue");
    const el = document.getElementById("dashboard-my-day");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  return (
    <div className="flex flex-col gap-6 pb-6 min-w-0">
      {/* Greeting + Punch Card + Quick Actions + Range Filter */}
      <DashboardHero
        userName={user?.name || "there"}
        roleName={user?.role || ""}
        workspaceName={user?.activeWorkspaceName || "Workspace"}
        timezone={timezone}
        range={range}
        onRangeChange={setRange}
        canCreateTask={canCreateTask}
        canCreateEvent
        showWorkspaceTrendNote={showHrSection}
        onNewTask={() => setNewTaskOpen(true)}
        onNewEvent={() => {
          setSelectedEvent(null);
          setEventModalOpen(true);
        }}
        onApplyLeave={() => setApplyLeaveOpen(true)}
        onPunchChanged={() => {
          void fetchAttendance(timezone);
          void fetchTeamStatus();
          if (showHrSection) void fetchHrData(range, timezone);
        }}
      />

      {/* 4 KPI Tiles with Sparklines */}
      <KpiSparklineGrid
        data={summary}
        overdueCountFromMyDay={myDay ? myDay.counts.overdue : null}
        isLoading={summaryLoading}
        error={summaryError}
        onRetry={() => void fetchSummary(range)}
        onClickOverdue={handleJumpToOverdue}
      />

      {/* My Day (overdue grouped top, sub-tasks & events labelled) */}
      <MyDayWidget
        data={myDay}
        isLoading={myDayLoading}
        error={myDayError}
        onRetry={() => void fetchMyDay()}
        onOpenTask={handleOpenTask}
        onOpenEvent={handleOpenEvent}
        activeTabOverride={myDayTab}
        onTabChange={setMyDayTab}
      />

      {/* Status Donut + Completed Tasks Trend */}
      <TaskChartsRow
        data={summary}
        isLoading={summaryLoading}
        error={summaryError}
        onRetry={() => void fetchSummary(range)}
      />

      {/* My Attendance This Month + Leave Balance + Upcoming Holidays / Week Offs / Announcements */}
      <PersonalInsightsRow
        attendance={attendance}
        attLoading={attLoading}
        attError={attError}
        onRetryAtt={() => {
          if (resolvedTimezone) {
            void fetchAttendance(resolvedTimezone);
          } else {
            void fetchMyDay();
          }
        }}
        timezone={timezone}
        leaveBalance={leaveBalance}
        leaveLoading={leaveLoading}
        leaveError={leaveError}
        onRetryLeave={() => void fetchLeaveBalance()}
        highlights={highlights}
        highlightsLoading={highlightsLoading}
        highlightsError={highlightsError}
        onRetryHighlights={() => void fetchHighlights()}
      />

      {/* Team Section (permission: team_management, scoped strictly to actor's own team) */}
      {showTeamSection && (
        <TeamSection
          data={teamStatus}
          isLoading={teamLoading}
          error={teamError}
          onRetry={() => void fetchTeamStatus()}
          onOpenTask={handleOpenTask}
        />
      )}

      {/* Workspace Operations (hr_dashboard / approvals / activity independently gated) */}
      <WorkspaceAdminSection
        showHrSection={showHrSection}
        showApprovalsSection={showApprovalsSection}
        showActivitySection={showActivitySection}
        hrKpi={hrKpi}
        hrCharts={hrCharts}
        hrLoading={hrLoading}
        hrError={hrError}
        onRetryHr={() => {
          if (resolvedTimezone) {
            void fetchHrData(range, resolvedTimezone);
          } else {
            void fetchMyDay();
          }
        }}
        wsSummary={wsSummary}
        wsSummaryLoading={wsSummaryLoading}
        wsSummaryError={wsSummaryError}
        onRetryWsSummary={() => void fetchWsSummary(range)}
        approvals={approvals}
        approvalsLoading={approvalsLoading}
        approvalsError={approvalsError}
        onRetryApprovals={() => void fetchApprovals()}
      />

      {/* Quick Action Modals */}
      <AddTaskModal
        open={newTaskOpen}
        onOpenChange={setNewTaskOpen}
        onAddTask={handleCreateTask}
        teams={teams}
      />

      {eventModalOpen && (
        <Suspense fallback={null}>
          <EventModal
            open={eventModalOpen}
            onOpenChange={(next) => {
              setEventModalOpen(next);
              if (!next) setSelectedEvent(null);
            }}
            event={selectedEvent}
            holidays={highlights?.holidays || []}
            weeklyOffDays={highlights?.weeklyOffDays || [0]}
            workspaceTimezone={timezone}
            onSaved={() => {
              void fetchMyDay();
            }}
          />
        </Suspense>
      )}

      <ApplyLeaveQuickDialog
        open={applyLeaveOpen}
        onOpenChange={setApplyLeaveOpen}
        leaveTypes={leaveBalance}
        onSubmitted={() => {
          void fetchLeaveBalance();
          void fetchTeamStatus();
          void fetchApprovals();
        }}
      />

      {detailOpen && (
        <Suspense fallback={null}>
          <TaskDetailModal
            task={selectedTask}
            open={detailOpen}
            onClose={() => {
              setDetailOpen(false);
              setSelectedTask(null);
            }}
            onEdit={(taskToEdit) => {
              setDetailOpen(false);
              setSelectedTask(null);
              navigate(`/dashboard/tasks?taskId=${taskToEdit.id}`);
            }}
            onTaskChanged={() => {
              refreshTaskWidgets();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
