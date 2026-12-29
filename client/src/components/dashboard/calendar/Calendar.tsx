// components/dashboard/calendar/Calendar.tsx
import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import TaskFlowCalendar from "./TaskFlowCalender";
import { AddTaskModal } from "../mytask/AddTaskModal";
import { TaskDetailModal } from "../kanban/TaskDetailModal";
import { EventModal } from "../events/EventModal";
import {
  userEventsService,
  type UserEvent,
} from "@/services/user-events.service";
import { toast } from "sonner";
import apiClient from "@/api/client";
import CalendarLoader from "@/components/loaders/CalendarLoader";
import { ErrorState, SurfaceCard } from "../shared";

interface CalendarTask {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  teamId: string;
  teamName: string;
  assignees: string[];
  assigneeIds: string[];
  assigneeDetails?: { id: string; name: string; avatar: string | null }[];
  dueDate: string;
  createdById: string;
  creatorName: string;
  initials: string;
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

interface LeaveEvent {
  id: string;
  title: string;
  dueDate: string;
  type: string;
  leaveType: string;
  userName: string;
  initials: string;
}

export interface WorkspaceHolidayItem {
  id: string;
  holidayDate: string; // YYYY-MM-DD
  name: string;
}

interface WorkScheduleInfo {
  timezone: string;
  weeklyOffDays: number[];
  missedPunchInEnabled: boolean;
  missedPunchInTime: string;
  holidays: WorkspaceHolidayItem[];
}

function getTodayIsoInTimezone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
}

function isoDateToDDMMYY(isoDate: string): string {
  const clean = String(isoDate || "").split("T")[0];
  const parts = clean.split("-");
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y.slice(-2)}`;
}

function isoDateToDDMMYYYY(isoDate: string): string {
  const clean = String(isoDate || "").split("T")[0];
  const parts = clean.split("-");
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
}

function getDefaultCalendarRange(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), -7);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 7);
  const toIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { start: toIso(start), end: toIso(end) };
}

export default function Calendar() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tasks, setTasks] = useState<CalendarTask[]>([]);
  const [userEvents, setUserEvents] = useState<UserEvent[]>([]);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [selectedUserEvent, setSelectedUserEvent] = useState<UserEvent | null>(
    null,
  );
  const [leaveEvents, setLeaveEvents] = useState<LeaveEvent[]>([]);
  const [attendanceDays, setAttendanceDays] = useState<AttendanceDay[]>([]);
  const [canSeeLeaveCards, setCanSeeLeaveCards] = useState(false);
  const [workSchedule, setWorkSchedule] = useState<WorkScheduleInfo>({
    timezone: "UTC",
    weeklyOffDays: [0],
    missedPunchInEnabled: false,
    missedPunchInTime: "11:30",
    holidays: [],
  });
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const activeRangeRef = useRef<{ start: string; end: string }>(
    getDefaultCalendarRange(),
  );
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [initialDueDate, setInitialDueDate] = useState<string | undefined>(
    undefined,
  );
  const [editingTask, setEditingTask] = useState<any>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [viewingTask, setViewingTask] = useState<CalendarTask | null>(null);

  // Fetch read-only work schedule (holidays, weekly offs, reminder status, timezone)
  const fetchWorkSchedule = useCallback(
    async (range?: { start: string; end: string }) => {
      try {
        const r = range || activeRangeRef.current;
        const response = await apiClient.get("/calendar/work-schedule", {
          params: { start: r.start, end: r.end },
        });
        if (response.data?.success && response.data.data) {
          const d = response.data.data;
          setWorkSchedule({
            timezone: d.timezone || "UTC",
            weeklyOffDays: Array.isArray(d.weeklyOffDays)
              ? d.weeklyOffDays
              : [0],
            missedPunchInEnabled: Boolean(d.missedPunchInEnabled),
            missedPunchInTime: d.missedPunchInTime || "11:30",
            holidays: Array.isArray(d.holidays) ? d.holidays : [],
          });
        }
      } catch (error) {
        console.error("Failed to fetch work schedule:", error);
      }
    },
    [],
  );

  // Fetch attendance for a month (safe string split, zero UTC off-by-one shift)
  const fetchAttendanceForMonth = useCallback(
    async (month: number, year: number) => {
      try {
        const response = await apiClient.get(
          `/attendance/calendar-monthly?month=${month}&year=${year}`,
        );

        if (
          response.data.success &&
          response.data.data &&
          response.data.data.length > 0
        ) {
          const newDays: AttendanceDay[] = response.data.data.map(
            (record: any) => ({
              date: isoDateToDDMMYYYY(record.date),
              status: record.status,
            }),
          );

          setAttendanceDays((prev: AttendanceDay[]) => {
            const merged = [...prev];
            newDays.forEach((newDay: AttendanceDay) => {
              const existingIndex = merged.findIndex(
                (d: AttendanceDay) => d.date === newDay.date,
              );
              if (existingIndex >= 0) {
                merged[existingIndex] = newDay;
              } else {
                merged.push(newDay);
              }
            });
            return merged;
          });
        }
      } catch (error) {
        console.error("Failed to fetch attendance for month:", error);
      }
    },
    [],
  );

  // Handle month change
  const handleMonthChange = useCallback(
    (month: number, year: number) => {
      fetchAttendanceForMonth(month, year);
    },
    [fetchAttendanceForMonth],
  );

  // Fetch calendar events strictly for the visible date range (±7 day buffer)
  const fetchAllEvents = useCallback(
    async (range?: { start: string; end: string }) => {
      const r = range || activeRangeRef.current;
      try {
        setFetchError(null);
        const response = await apiClient.get("/calendar/events", {
          params: { start: r.start, end: r.end },
        });
        if (response.data.success) {
          const {
            tasks,
            leaves,
            attendance,
            canSeeLeaveCards: showCards,
          } = response.data.data;
          setTasks(tasks || []);
          setLeaveEvents(leaves || []);
          setCanSeeLeaveCards(showCards || false);

          if (attendance && Array.isArray(attendance) && attendance.length > 0) {
            const days: AttendanceDay[] = attendance.map((record: any) => ({
              date: isoDateToDDMMYYYY(record.date),
              status: record.status,
            }));
            setAttendanceDays((prev: AttendanceDay[]) => {
              const merged = [...prev];
              days.forEach((newDay: AttendanceDay) => {
                const existingIndex = merged.findIndex(
                  (d: AttendanceDay) => d.date === newDay.date,
                );
                if (existingIndex >= 0) {
                  merged[existingIndex] = newDay;
                } else {
                  merged.push(newDay);
                }
              });
              return merged;
            });
          }
        }
      } catch (error) {
        console.error("Failed to fetch calendar events:", error);
        try {
          const tasksResponse = await apiClient.get("/calendar/tasks", {
            params: { start: r.start, end: r.end },
          });
          if (tasksResponse.data.success) {
            setTasks(tasksResponse.data.data || []);
          } else {
            setFetchError("Could not load calendar items. Please try again.");
          }
        } catch {
          setFetchError("Could not load calendar items. Please try again.");
          toast.error("Failed to load calendar");
        }
      } finally {
        setIsInitialLoading(false);
      }
    },
    [],
  );

  // Refetch when user navigates months/views WITHOUT unmounting FullCalendar
  const handleRangeChange = useCallback(
    (startIso: string, endIso: string) => {
      const prev = activeRangeRef.current;
      if (prev.start === startIso && prev.end === endIso) return;
      activeRangeRef.current = { start: startIso, end: endIso };
      void fetchAllEvents({ start: startIso, end: endIso });
      void fetchWorkSchedule({ start: startIso, end: endIso });
    },
    [fetchAllEvents, fetchWorkSchedule],
  );

  // Fetch teams
  const fetchTeams = useCallback(async () => {
    try {
      const response = await apiClient.get("/teams");
      if (response.data.success) {
        setTeams(response.data.data || []);
      }
    } catch (error) {
      console.error("Failed to fetch teams:", error);
    }
  }, []);

  const fetchUserEvents = useCallback(async () => {
    try {
      const list = await userEventsService.list();
      setUserEvents(list);
    } catch (error) {
      console.error("Failed to fetch user events:", error);
    }
  }, []);

  // Deep link: /dashboard/calendar?eventId=<id>
  const deepLinkEventId = searchParams.get("eventId");
  useEffect(() => {
    if (!deepLinkEventId) return;
    let cancelled = false;
    userEventsService
      .getById(deepLinkEventId)
      .then((ev) => {
        if (cancelled) return;
        setSelectedUserEvent(ev);
        setEventModalOpen(true);
      })
      .catch((err: any) => {
        if (cancelled) return;
        const st = err?.response?.status;
        if (st === 404) toast.error("This event was deleted or not found.");
        else if (st === 403) toast.error("You don't have access to this event.");
        else toast.error("Could not open this event.");
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete("eventId");
            return next;
          },
          { replace: true },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [deepLinkEventId, setSearchParams]);

  useEffect(() => {
    fetchAllEvents();
    fetchUserEvents();
    fetchWorkSchedule();
    fetchTeams();
    const now = new Date();
    fetchAttendanceForMonth(now.getMonth() + 1, now.getFullYear());
  }, [
    fetchAllEvents,
    fetchUserEvents,
    fetchWorkSchedule,
    fetchTeams,
    fetchAttendanceForMonth,
  ]);

  const handleUserEventDrop = async (
    eventId: string,
    newDateIso: string,
    revert: () => void,
  ) => {
    try {
      const res = await userEventsService.move(eventId, newDateIso);
      if (res.warning) {
        toast.warning(res.warning);
      } else {
        toast.success("Event date updated");
      }
      await fetchUserEvents();
    } catch (err: any) {
      revert();
      const raw = err?.response?.data?.error;
      toast.error(
        typeof raw === "string"
          ? raw
          : raw?.message || "Failed to move event",
      );
    }
  };

  const handleTaskDrop = async (taskId: string, newDueDate: string) => {
    try {
      const res = await apiClient.patch("/calendar/tasks/move", {
        taskId,
        newDueDate,
      });
      const formattedDate = isoDateToDDMMYY(newDueDate);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId ? { ...t, dueDate: formattedDate } : t,
        ),
      );
      if (res.data?.data?.warning) {
        toast.warning(res.data.data.warning);
      } else {
        toast.success("Task due date updated");
      }
      // Refresh calendar items so isAfterParentDueDate badges update immediately
      await fetchAllEvents();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to update due date");
    }
  };

  const handleTaskClick = (taskId: string) => {
    const taskToView = tasks.find((t) => t.id === taskId);
    if (taskToView) {
      setViewingTask(taskToView as any);
      setDetailOpen(true);
    }
  };

  const handleDateClick = (dateStr: string) => {
    const clickedIso = String(dateStr || "").split("T")[0];
    const todayIso = getTodayIsoInTimezone(workSchedule.timezone);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clickedIso) && clickedIso < todayIso) {
      toast.warning("You cannot create tasks on past dates.");
      return;
    }
    setInitialDueDate(isoDateToDDMMYY(clickedIso));
    setEditingTask(null);
    setModalOpen(true);
  };

  const handleAddTask = async (newTask: any): Promise<any> => {
    try {
      const response = await apiClient.post("/tasks", {
        title: newTask.title,
        description: newTask.description || "",
        priority: newTask.priority || "Medium",
        status: newTask.status || "Todo",
        teamId: newTask.teamId || newTask.selectTeam || null,
        assigneeIds: newTask.assigneeIds || newTask.selectMember || [],
        dueDate: newTask.dueDate || initialDueDate || null,
      });
      if (response.data.success) {
        toast.success("Task created!");
        setModalOpen(false);
        await fetchAllEvents();
        return { success: true };
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to create task");
      throw error;
    }
  };

  const handleEditTask = async (updatedTask: any): Promise<any> => {
    try {
      const response = await apiClient.put(`/tasks/${updatedTask.id}`, {
        title: updatedTask.title,
        description: updatedTask.description,
        priority: updatedTask.priority,
        status: updatedTask.status,
        teamId: updatedTask.teamId || updatedTask.selectTeam,
        assigneeIds: updatedTask.assigneeIds || updatedTask.selectMember || [],
        dueDate: updatedTask.dueDate,
      });
      if (response.data.success) {
        if (response.data?.warning) {
          toast.warning(response.data.warning);
        } else {
          toast.success("Task updated!");
        }
        setEditingTask(null);
        setModalOpen(false);
        await fetchAllEvents();
        return { success: true };
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to update task");
      throw error;
    }
  };

  const handleCreateModalClose = (open: boolean) => {
    setModalOpen(open);
    if (!open) {
      setEditingTask(null);
      setInitialDueDate(undefined);
    }
  };

  const handleDetailClose = () => {
    setDetailOpen(false);
    setViewingTask(null);
  };

  const handleEditFromDetail = (task: any) => {
    setEditingTask({
      ...task,
      selectTeam: task.teamId || task.teamName || "",
      selectMember: task.assignees || [],
    });
    setDetailOpen(false);
    setModalOpen(true);
  };

  if (isInitialLoading) {
    return <CalendarLoader />;
  }

  if (fetchError && tasks.length === 0 && userEvents.length === 0) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load calendar"
          message={fetchError}
          onRetry={() => {
            setIsInitialLoading(true);
            void fetchAllEvents();
            void fetchUserEvents();
            void fetchWorkSchedule();
          }}
        />
      </SurfaceCard>
    );
  }

  return (
    <>
      <TaskFlowCalendar
        tasks={tasks}
        userEvents={userEvents}
        leaveEvents={leaveEvents}
        attendanceDays={attendanceDays}
        holidays={workSchedule.holidays}
        weeklyOffDays={workSchedule.weeklyOffDays}
        missedPunchInEnabled={workSchedule.missedPunchInEnabled}
        missedPunchInTime={workSchedule.missedPunchInTime}
        workspaceTimezone={workSchedule.timezone}
        canSeeLeaveCards={canSeeLeaveCards}
        onTaskDrop={handleTaskDrop}
        onTaskClick={handleTaskClick}
        onUserEventClick={(ev) => {
          setSelectedUserEvent(ev);
          setEventModalOpen(true);
        }}
        onUserEventDrop={handleUserEventDrop}
        onNewEventClick={() => {
          setSelectedUserEvent(null);
          setEventModalOpen(true);
        }}
        onDateClick={handleDateClick}
        onMonthChange={handleMonthChange}
        onRangeChange={handleRangeChange}
      />
      <EventModal
        open={eventModalOpen}
        onOpenChange={(open) => {
          setEventModalOpen(open);
          if (!open) {
            setSelectedUserEvent(null);
            if (searchParams.has("eventId")) {
              setSearchParams(
                (prev) => {
                  const next = new URLSearchParams(prev);
                  next.delete("eventId");
                  return next;
                },
                { replace: true },
              );
            }
          }
        }}
        event={selectedUserEvent}
        holidays={workSchedule.holidays}
        weeklyOffDays={workSchedule.weeklyOffDays}
        workspaceTimezone={workSchedule.timezone}
        onSaved={() => void fetchUserEvents()}
      />
      <AddTaskModal
        open={modalOpen}
        onOpenChange={handleCreateModalClose}
        initialDueDate={initialDueDate}
        onAddTask={handleAddTask}
        onEditTask={handleEditTask}
        editingTask={editingTask}
        onCloseEdit={() => {
          setEditingTask(null);
          setModalOpen(false);
        }}
        teams={teams}
      />
      <TaskDetailModal
        task={viewingTask as any}
        open={detailOpen}
        onClose={handleDetailClose}
        onEdit={handleEditFromDetail}
        onTaskChanged={fetchAllEvents}
      />
    </>
  );
}
