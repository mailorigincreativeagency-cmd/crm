import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import {
  dashboardService,
  type DashboardRange,
  type DashboardSummaryResponse,
  type MyDayResponse,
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
import { TeamSection } from "./widgets/TeamSection";
import { LiveActivity } from "./components/LiveActivity";
import { extractApiError } from "./widgets/WidgetStates";

export default function DashboardOverview() {
  const navigate = useNavigate();
  const { user, hasPermission, hasAnyPermission } = useAuthStore();

  const showTeamSection = hasPermission("team_management");
  const showActivitySection = hasAnyPermission(["activity_logs", "user_management"]);
  const canCreateTask = hasAnyPermission([
    "my_tasks",
    "kanban_board",
    "team_management",
    "user_management",
  ]);

  const [range, setRange] = useState<DashboardRange>("30d");
  const [myDayTab, setMyDayTab] = useState<"all" | "overdue" | "today" | "events">("all");

  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [myDay, setMyDay] = useState<MyDayResponse | null>(null);
  const [myDayLoading, setMyDayLoading] = useState(true);
  const [myDayError, setMyDayError] = useState<string | null>(null);

  const [highlights, setHighlights] = useState<UpcomingHighlightsResponse | null>(null);

  const [teamStatus, setTeamStatus] = useState<TeamStatusResponse | null>(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<UserEvent | null>(null);

  const [selectedTask, setSelectedTask] = useState<any | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const timezone =
    myDay?.timezone || highlights?.timezone || summary?.timezone || "UTC";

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

  const fetchHighlights = useCallback(async () => {
    try {
      const data = await dashboardService.getUpcomingHighlights();
      setHighlights(data);
    } catch {
      // non-critical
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

  useEffect(() => {
    void fetchMyDay();
    void fetchHighlights();
    void fetchTeamStatus();
  }, [fetchMyDay, fetchHighlights, fetchTeamStatus]);

  useEffect(() => {
    void fetchSummary(range);
  }, [range, fetchSummary]);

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
  }, [fetchMyDay, fetchSummary, fetchTeamStatus, range]);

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
      <DashboardHero
        userName={user?.name || "there"}
        roleName={user?.role || ""}
        workspaceName={user?.activeWorkspaceName || "Workspace"}
        timezone={timezone}
        range={range}
        onRangeChange={setRange}
        canCreateTask={canCreateTask}
        canCreateEvent
        onNewTask={() => setNewTaskOpen(true)}
        onNewEvent={() => {
          setSelectedEvent(null);
          setEventModalOpen(true);
        }}
      />

      <KpiSparklineGrid
        data={summary}
        overdueCountFromMyDay={myDay ? myDay.counts.overdue : null}
        isLoading={summaryLoading}
        error={summaryError}
        onRetry={() => void fetchSummary(range)}
        onClickOverdue={handleJumpToOverdue}
      />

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

      <TaskChartsRow
        data={summary}
        isLoading={summaryLoading}
        error={summaryError}
        onRetry={() => void fetchSummary(range)}
      />

      {showTeamSection && (
        <TeamSection
          data={teamStatus}
          isLoading={teamLoading}
          error={teamError}
          onRetry={() => void fetchTeamStatus()}
          onOpenTask={handleOpenTask}
        />
      )}

      {showActivitySection && <LiveActivity />}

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
            holidays={[]}
            weeklyOffDays={highlights?.weeklyOffDays || [0]}
            workspaceTimezone={timezone}
            onSaved={() => {
              void fetchMyDay();
            }}
          />
        </Suspense>
      )}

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
