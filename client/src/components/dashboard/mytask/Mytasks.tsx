// components/dashboard/mytask/Mytasks.tsx
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CornerDownRight,
  Edit2,
  Eye,
  Info,
  ListChecks,
  Loader2,
  MoreVertical,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  FilterField,
  LoadingState,
  PageHeader,
  PriorityBadge,
  SearchInput,
  SegmentedControl,
  SurfaceCard,
  TASK_STATUS_STYLES,
  TableShell,
} from "../shared";
import { EventModal } from "../events/EventModal";
import {
  formatEventDateDDMMYYYY,
  formatEventTimeSummary,
  userEventsService,
  type UserEvent,
} from "@/services/user-events.service";
import { AddTaskModal } from "./AddTaskModal";
import { TaskDetailModal } from "../kanban/TaskDetailModal";
import { Fragment, useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import {
  formatPriorityLabel,
  formatStatusLabel,
  formatSubtaskProgressLabel,
  isCancelledStatus,
  isCompletedStatus,
  isDueDateOverdue,
  SUBTASK_STATUS_OPTIONS,
  SUBTASK_STATUS_SELECT_CLASSES,
  type SubtaskItem,
  type SubtaskProgress,
} from "@/utils/subtask";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";

interface DeletePreview {
  isSubtask: boolean;
  subtaskCount: number;
  parentCommentCount: number;
  subtaskCommentCount: number;
  totalCommentsLost: number;
  attachmentCount?: number;
  attachmentBytes?: number;
}

interface Task {
  id: string;
  title: string;
  description?: string;
  priority: string;
  status: string;
  teamName?: string;
  teamId?: string;
  assignees?: string[];
  assigneeIds?: string[];
  assigneeDetails?: { id: string; name: string; avatar: string | null }[];
  dueDate?: string;
  createdAt?: string;
  createdById?: string;
  creatorName?: string;
  selectTeam?: string;
  selectMember?: string[];
  initials?: string;
  isSubtask?: boolean;
  parentTaskId?: string | null;
  parentTitle?: string | null;
  parentDueDate?: string | null;
  isAfterParentDueDate?: boolean;
  canViewParent?: boolean;
  matchedByChildOnly?: boolean;
  matchedSubtaskCount?: number;
  subtaskProgress?: SubtaskProgress | null;
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  topLevelTotal: number;
  orphanSubtaskTotal: number;
  matchedSubtaskTotal: number;
  timezone?: string;
}

type SortField = "createdAt" | "dueDate" | "priority" | "status" | "title";
const PAGE_SIZE = 25;

const StatusColors: Record<string, string> = {
  ...TASK_STATUS_STYLES,
  Review:
    "border-slate-200 bg-slate-100/80 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300",
};

const statusMap: Record<string, string> = {
  TODO: "Todo",
  IN_PROGRESS: "In progress",
  DONE: "Done",
  ON_HOLD: "On Hold",
  CANCELLED: "Cancelled",
};
const priorityMap: Record<string, string> = {
  URGENT: "Urgent",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

export default function TaskTable() {
  const { user } = useAuthStore();
  const userId = user?.id;
  const userPermissions = user?.permissions || [];

  const isAdmin = userPermissions.includes("user_management");
  const isTeamManager = userPermissions.includes("team_management");
  const canManageAll = isAdmin;
  const canManageTeam = isAdmin || isTeamManager;

  const [taskList, setTaskList] = useState<Task[]>([]);
  const [userEvents, setUserEvents] = useState<UserEvent[]>([]);
  const [itemTypeFilter, setItemTypeFilter] = useState<"all" | "tasks" | "events">("all");
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [selectedUserEvent, setSelectedUserEvent] = useState<UserEvent | null>(null);
  const [workSchedule, setWorkSchedule] = useState<{
    timezone: string;
    weeklyOffDays: number[];
    holidays: { id: string; holidayDate: string; name: string }[];
  }>({ timezone: "UTC", weeklyOffDays: [0], holidays: [] });
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<string | null>(null);
  const [deletePreview, setDeletePreview] = useState<DeletePreview | null>(null);
  const [loadingDeletePreview, setLoadingDeletePreview] = useState(false);
  const [pendingDoneTask, setPendingDoneTask] = useState<{
    id: string;
    title: string;
    openCount: number;
  } | null>(null);
  const [expandedParents, setExpandedParents] = useState<
    Record<string, boolean>
  >({});
  const [subtaskCache, setSubtaskCache] = useState<
    Record<
      string,
      { loading: boolean; error: string | null; subtasks: SubtaskItem[] }
    >
  >({});
  const [updatingSubIds, setUpdatingSubIds] = useState<Record<string, boolean>>(
    {},
  );
  const expandedParentsRef = useRef<Record<string, boolean>>({});
  expandedParentsRef.current = expandedParents;
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);

  // ✅ Task Detail Modal state
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedTaskForDetail, setSelectedTaskForDetail] =
    useState<Task | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [detailInitialSection, setDetailInitialSection] = useState<
    "comments" | "history"
  >("comments");

  const clearTaskUrlParams = useCallback(() => {
    setSearchParams(
      (prev) => {
        if (!prev.has("taskId") && !prev.has("tab")) return prev;
        const next = new URLSearchParams(prev);
        next.delete("taskId");
        next.delete("tab");
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  // Deep-link: open TaskDetailModal whenever ?taskId=... is in URL.
  // Uses AbortController instead of a ref guard so React <StrictMode>'s
  // mount -> cleanup -> remount cycle cleanly aborts the first request and
  // lets the second request complete and open the modal.
  const deepLinkTaskId = searchParams.get("taskId");
  const deepLinkTab = searchParams.get("tab");

  useEffect(() => {
    if (!deepLinkTaskId) return;

    const controller = new AbortController();
    const targetSection: "comments" | "history" =
      deepLinkTab === "history" ? "history" : "comments";

    const openFromUrl = async () => {
      try {
        const res = await apiClient.get(`/tasks/${deepLinkTaskId}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const raw = res.data?.data;
        if (!raw) {
          toast.error("This task was deleted or could not be found.");
          clearTaskUrlParams();
          return;
        }
        const formatted: Task = {
          id: raw.id,
          title: raw.title,
          description: raw.description || "",
          priority: priorityMap[raw.priority] || raw.priority || "Medium",
          status: statusMap[raw.status] || raw.status || "Todo",
          teamName: raw.teamName || "No Team",
          teamId: raw.teamId || "",
          selectTeam: raw.teamName || "No Team",
          assignees: raw.assignees || [],
          selectMember: raw.assignees || [],
          assigneeIds: raw.assigneeIds || [],
          assigneeDetails: raw.assigneeDetails || [],
          dueDate: raw.dueDate || undefined,
          createdAt: raw.createdAt,
          createdById: raw.createdById || "",
          creatorName: raw.creatorName || "Unknown",
        };
        setDetailInitialSection(targetSection);
        setSelectedTaskForDetail(formatted);
        setIsDetailOpen(true);
      } catch (err: any) {
        if (
          controller.signal.aborted ||
          err?.code === "ERR_CANCELED" ||
          err?.name === "CanceledError"
        ) {
          return;
        }
        const status = err?.response?.status;
        if (status === 404) {
          toast.error("This task was deleted or could not be found.");
        } else if (status === 403) {
          toast.error("You no longer have access to this task.");
        } else {
          toast.error(
            err?.response?.data?.error || "Could not open this task.",
          );
        }
        setIsDetailOpen(false);
        setSelectedTaskForDetail(null);
        clearTaskUrlParams();
      }
    };

    void openFromUrl();
    return () => {
      controller.abort();
    };
  }, [deepLinkTaskId, deepLinkTab, clearTaskUrlParams]);

  const initialDueParam = (() => {
    const raw = (searchParams.get("due") || "").toLowerCase();
    return ["overdue", "today", "upcoming", "none"].includes(raw) ? raw : "all";
  })();

  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedTeam, setSelectedTeam] = useState<string>("All");
  const [selectedPriority, setSelectedPriority] = useState<string>("All");
  const [selectedStatus, setSelectedStatus] = useState<string>("All");
  const [selectedDue, setSelectedDue] = useState<string>(initialDueParam);
  const [sortBy, setSortBy] = useState<SortField>("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
    topLevelTotal: 0,
    orphanSubtaskTotal: 0,
    matchedSubtaskTotal: 0,
  });

  // Sync ?due=... deep-link changes (e.g., from Dashboard "View all overdue")
  const urlDueParam = (searchParams.get("due") || "").toLowerCase();
  useEffect(() => {
    if (["overdue", "today", "upcoming", "none"].includes(urlDueParam)) {
      setSelectedDue(urlDueParam);
      setPage(1);
    }
  }, [urlDueParam]);

  // Debounce server-side search and reset to page 1
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchTasks = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const params = new URLSearchParams();
      params.append("paginated", "1");
      params.append("page", String(page));
      params.append("pageSize", String(PAGE_SIZE));
      params.append("sortBy", sortBy);
      params.append("sortDir", sortDir);
      if (debouncedSearch) params.append("search", debouncedSearch);
      if (selectedTeam !== "All") params.append("teamId", selectedTeam);
      if (selectedPriority !== "All")
        params.append("priority", selectedPriority);
      if (selectedStatus !== "All") params.append("status", selectedStatus);
      if (selectedDue !== "all") params.append("due", selectedDue);

      const response = await apiClient.get(`/tasks?${params.toString()}`);
      if (response.data.success) {
        setTaskList(
          response.data.data.map((t: any) => ({
            ...t,
            status: statusMap[t.status] || t.status,
            priority: priorityMap[t.priority] || t.priority,
            selectTeam: t.teamName || "N/A",
            selectMember: t.assignees || [],
            initials:
              t.assignees
                ?.map((a: string) => a.charAt(0).toUpperCase())
                .join(", ") || "",
          })),
        );
        if (response.data.pagination) {
          setPagination(response.data.pagination);
        }
      } else {
        setFetchError("Could not load tasks. Please try again.");
      }
    } catch (error: any) {
      const msg =
        error?.response?.data?.error ||
        "Could not load tasks. Please try again.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, [
    page,
    sortBy,
    sortDir,
    debouncedSearch,
    selectedTeam,
    selectedPriority,
    selectedStatus,
    selectedDue,
  ]);

  const fetchTeams = useCallback(async () => {
    try {
      const r = await apiClient.get("/tasks/teams");
      if (r.data.success) setTeams(r.data.data);
    } catch {}
  }, []);

  const fetchUserEvents = useCallback(async () => {
    try {
      const list = await userEventsService.list(
        debouncedSearch ? { search: debouncedSearch } : undefined,
      );
      setUserEvents(list);
    } catch {
      // keep existing state on transient error
    }
  }, [debouncedSearch]);

  const fetchWorkSchedule = useCallback(async () => {
    try {
      const res = await apiClient.get("/calendar/work-schedule");
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setWorkSchedule({
          timezone: d.timezone || "UTC",
          weeklyOffDays: Array.isArray(d.weeklyOffDays) ? d.weeklyOffDays : [0],
          holidays: Array.isArray(d.holidays) ? d.holidays : [],
        });
      }
    } catch {}
  }, []);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    void fetchUserEvents();
  }, [fetchUserEvents]);

  useEffect(() => {
    void fetchTeams();
    void fetchWorkSchedule();
  }, [fetchTeams, fetchWorkSchedule]);

  const fetchParentSubtasks = useCallback(async (parentId: string) => {
    setSubtaskCache((prev) => ({
      ...prev,
      [parentId]: {
        loading: true,
        error: null,
        subtasks: prev[parentId]?.subtasks || [],
      },
    }));
    try {
      const res = await apiClient.get(`/tasks/${parentId}`);
      if (res.data?.success && res.data.data) {
        setSubtaskCache((prev) => ({
          ...prev,
          [parentId]: {
            loading: false,
            error: null,
            subtasks: Array.isArray(res.data.data.subtasks)
              ? res.data.data.subtasks
              : [],
          },
        }));
      } else {
        setSubtaskCache((prev) => ({
          ...prev,
          [parentId]: {
            loading: false,
            error: "Could not load sub-tasks.",
            subtasks: [],
          },
        }));
      }
    } catch (err: any) {
      const raw = err?.response?.data?.error;
      const message =
        typeof raw === "string"
          ? raw
          : raw?.message || "Could not load sub-tasks. Please try again.";
      setSubtaskCache((prev) => ({
        ...prev,
        [parentId]: { loading: false, error: message, subtasks: [] },
      }));
    }
  }, []);

  const toggleExpandParent = useCallback(
    (parentId: string) => {
      setExpandedParents((prev) => {
        const nextOpen = !prev[parentId];
        if (nextOpen) {
          void fetchParentSubtasks(parentId);
        }
        return { ...prev, [parentId]: nextOpen };
      });
    },
    [fetchParentSubtasks],
  );

  const handleExpandedSubtaskStatus = async (
    parentId: string,
    subId: string,
    newStatus: string,
  ) => {
    setUpdatingSubIds((prev) => ({ ...prev, [subId]: true }));
    try {
      const res = await apiClient.put(`/tasks/${subId}`, { status: newStatus });
      if (res.data?.warning) {
        toast.warning(res.data.warning);
      }
      await Promise.all([fetchTasks(), fetchParentSubtasks(parentId)]);
    } catch (err: any) {
      const raw = err?.response?.data?.error;
      toast.error(
        typeof raw === "string"
          ? raw
          : raw?.message || "Failed to update sub-task",
      );
    } finally {
      setUpdatingSubIds((prev) => {
        const next = { ...prev };
        delete next[subId];
        return next;
      });
    }
  };

  const handleTasksRefreshed = useCallback(() => {
    void fetchTasks();
    Object.entries(expandedParentsRef.current).forEach(([parentId, isOpen]) => {
      if (isOpen) {
        void fetchParentSubtasks(parentId);
      }
    });
  }, [fetchTasks, fetchParentSubtasks]);

  const executeStatusChange = async (id: string, newStatus: string) => {
    try {
      const res = await apiClient.put(`/tasks/${id}`, { status: newStatus });
      if (res.data?.warning) {
        toast.warning(res.data.warning);
      } else {
        toast.success("Status updated!");
      }
      fetchTasks();
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Failed");
    }
  };

  const handleStatusChange = async (id: string, newStatus: string) => {
    const targetTask = taskList.find((t) => t.id === id);
    if (
      newStatus === "Done" &&
      targetTask &&
      !targetTask.isSubtask &&
      targetTask.subtaskProgress &&
      targetTask.subtaskProgress.open > 0
    ) {
      setPendingDoneTask({
        id,
        title: targetTask.title,
        openCount: targetTask.subtaskProgress.open,
      });
      return;
    }
    await executeStatusChange(id, newStatus);
  };

  const openDeleteConfirm = async (id: string) => {
    setTaskToDelete(id);
    setDeletePreview(null);
    setLoadingDeletePreview(true);
    try {
      const res = await apiClient.get(`/tasks/${id}/delete-preview`);
      if (res.data?.success && res.data.data) {
        setDeletePreview(res.data.data);
      }
    } catch {
      // Keep fallback generic delete confirmation text
    } finally {
      setLoadingDeletePreview(false);
    }
  };

  const handleAddTask = async (newTask: any) => {
    const r = await apiClient.post("/tasks", {
      title: newTask.title,
      description: newTask.description,
      priority: newTask.priority,
      status: newTask.status,
      teamId: newTask.teamId || undefined,
      assigneeIds: newTask.assigneeIds || [],
      dueDate: newTask.dueDate,
    });
    if (r.data.success) {
      toast.success("Task created!");
      setIsModalOpen(false);
      fetchTasks();
    }
    return r;
  };

  const handleSaveEdit = async (updatedTask: any) => {
    const payload: any = {
      title: updatedTask.title,
      description: updatedTask.description,
      priority: updatedTask.priority,
      status: updatedTask.status,
      dueDate: updatedTask.dueDate,
    };
    if (canManageTeam) {
      payload.teamId = updatedTask.teamId || undefined;
      payload.assigneeIds = updatedTask.assigneeIds || [];
    }
    const r = await apiClient.put(`/tasks/${updatedTask.id}`, payload);
    if (r.data.success) {
      if (r.data?.warning) {
        toast.warning(r.data.warning);
      } else {
        toast.success("Task updated!");
      }
      setEditingTask(null);
      setIsModalOpen(false);
      fetchTasks();
    }
    return r;
  };

  const handleDelete = async (id: string) => {
    setIsSubmitting(true);
    try {
      await apiClient.delete(`/tasks/${id}`);
      toast.success("Task deleted!");
      setTaskToDelete(null);
      setDeletePreview(null);
      handleTasksRefreshed();
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  // ✅ Open task detail modal
  const handleTaskClick = (task: Task, e: React.MouseEvent) => {
    // Don't open detail if clicking on status dropdown or action buttons
    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest("[role='combobox']") ||
      target.closest("select")
    ) {
      return;
    }
    setSelectedTaskForDetail(task);
    setIsDetailOpen(true);
  };

  // ✅ Edit from detail modal
  const handleEditFromDetail = (task: any) => {
    setIsDetailOpen(false);
    setSelectedTaskForDetail(null);
    setEditingTask({
      ...task,
      selectTeam: task.teamId || task.teamName || "",
      selectMember: task.assignees || [],
    });
    setIsModalOpen(true);
  };

  const canEditTask = (task: Task) =>
    isAdmin ||
    (!task.isSubtask && isTeamManager) ||
    task.createdById === userId ||
    (task.assigneeIds || []).includes(userId || "");

  const canDeleteTask = (task: Task) => isAdmin || task.createdById === userId;

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);

  const handleSort = (field: SortField) => {
    setPage(1);
    if (sortBy === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir(field === "title" || field === "dueDate" ? "asc" : "desc");
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-blue-600 dark:text-blue-400" />
    ) : (
      <ArrowDown className="h-3 w-3 text-blue-600 dark:text-blue-400" />
    );
  };

  const clearAllFilters = () => {
    setSearchTerm("");
    setDebouncedSearch("");
    setSelectedTeam("All");
    setSelectedPriority("All");
    setSelectedStatus("All");
    setSelectedDue("all");
    setPage(1);
    if (searchParams.has("due")) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("due");
          return next;
        },
        { replace: true },
      );
    }
  };

  const activeFiltersCount =
    (searchTerm ? 1 : 0) +
    (selectedTeam !== "All" ? 1 : 0) +
    (selectedPriority !== "All" ? 1 : 0) +
    (selectedStatus !== "All" ? 1 : 0) +
    (selectedDue !== "all" ? 1 : 0);

  // Server already groups sub-tasks under visible parents (zero duplicates),
  // keep client safety guard too.
  const taskListIds = new Set(taskList.map((t) => t.id));
  const rawDisplayTasks = taskList.filter(
    (t) => !(t.isSubtask && t.parentTaskId && taskListIds.has(t.parentTaskId)),
  );
  const displayTaskList =
    itemTypeFilter === "events" ? [] : rawDisplayTasks;

  // Hide events when filtering by task Status, Priority, Team, or Due (Requirement #6)
  const isTaskOnlyFilterActive =
    selectedStatus !== "All" ||
    selectedPriority !== "All" ||
    selectedTeam !== "All" ||
    selectedDue !== "all";
  const displayEvents =
    itemTypeFilter === "tasks" || isTaskOnlyFilterActive || page > 1
      ? []
      : userEvents;
  const totalServerTaskCount = pagination.total;
  const totalDisplayCount =
    itemTypeFilter === "events"
      ? userEvents.length
      : itemTypeFilter === "tasks"
        ? totalServerTaskCount
        : totalServerTaskCount + (isTaskOnlyFilterActive ? 0 : userEvents.length);
  const pageStart =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const pageEnd = Math.min(
    pagination.total,
    (pagination.page - 1) * pagination.pageSize + displayTaskList.length,
  );

  return (
    <TooltipProvider>
      <div className="mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
        {/* Page Header */}
        <PageHeader
          title="My Tasks"
          badge={totalDisplayCount}
          badgeTone="emerald"
          description="Track your tasks, sub-tasks, and scheduled events in one place."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSelectedUserEvent(null);
                  setEventModalOpen(true);
                }}
                className="min-h-[44px] flex-1 cursor-pointer gap-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950/40 sm:min-h-[36px] sm:flex-none"
              >
                <CalendarClock className="h-4 w-4" />
                <span>New Event</span>
              </Button>
              <Button
                onClick={() => {
                  setEditingTask(null);
                  setIsModalOpen(true);
                }}
                className="min-h-[44px] flex-1 cursor-pointer gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 sm:min-h-[36px] sm:flex-none"
                disabled={isSubmitting}
              >
                <Plus className="h-4 w-4" />
                <span>New Task</span>
              </Button>
            </>
          }
        />

        <EventModal
          open={eventModalOpen}
          onOpenChange={(open) => {
            setEventModalOpen(open);
            if (!open) setSelectedUserEvent(null);
          }}
          event={selectedUserEvent}
          holidays={workSchedule.holidays}
          weeklyOffDays={workSchedule.weeklyOffDays}
          workspaceTimezone={workSchedule.timezone}
          onSaved={() => void fetchUserEvents()}
        />
        <AddTaskModal
          onAddTask={handleAddTask}
          onEditTask={handleSaveEdit}
          editingTask={editingTask}
          onCloseEdit={() => setEditingTask(null)}
          open={isModalOpen}
          onOpenChange={setIsModalOpen}
          teams={teams}
        />

        {/* Item Type Segmented Switcher */}
        <SegmentedControl
          ariaLabel="Filter item type"
          value={itemTypeFilter}
          onChange={setItemTypeFilter}
          options={[
            {
              key: "all",
              label: "All",
              count:
                totalServerTaskCount +
                (isTaskOnlyFilterActive ? 0 : userEvents.length),
            },
            {
              key: "tasks",
              label: "Tasks",
              count: totalServerTaskCount,
            },
            {
              key: "events",
              label: "Events",
              count: userEvents.length,
            },
          ]}
        />

        {/* Filters */}
        <FilterBar onClear={clearAllFilters} activeCount={activeFiltersCount}>
          <FilterField
            label="Search"
            className="basis-full sm:flex-1 sm:min-w-[220px]"
          >
            <SearchInput
              placeholder="Search by task or event title..."
              ariaLabel="Search tasks and events"
              value={searchTerm}
              onChange={setSearchTerm}
            />
          </FilterField>

          <FilterField label="Team" className="sm:w-[155px]">
            <Select
              value={selectedTeam}
              onValueChange={(v) => {
                setSelectedTeam(v);
                setPage(1);
              }}
            >
              <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All Teams</SelectItem>
                {teams.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>

          <FilterField label="Priority" className="sm:w-[135px]">
            <Select
              value={selectedPriority}
              onValueChange={(v) => {
                setSelectedPriority(v);
                setPage(1);
              }}
            >
              <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["All", "Urgent", "High", "Medium", "Low"].map((p) => (
                  <SelectItem key={p} value={p}>
                    {p === "All" ? "All Priorities" : p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>

          <FilterField label="Status" className="sm:w-[145px]">
            <Select
              value={selectedStatus}
              onValueChange={(v) => {
                setSelectedStatus(v);
                setPage(1);
              }}
            >
              <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[
                  "All",
                  "Todo",
                  "In progress",
                  "Done",
                  "On Hold",
                  "Cancelled",
                ].map((s) => (
                  <SelectItem key={s} value={s}>
                    {s === "All" ? "All Statuses" : s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>

          <FilterField label="Due" className="sm:w-[145px]">
            <Select
              value={selectedDue}
              onValueChange={(v) => {
                setSelectedDue(v);
                setPage(1);
                if (v === "all" && searchParams.has("due")) {
                  setSearchParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      next.delete("due");
                      return next;
                    },
                    { replace: true },
                  );
                }
              }}
            >
              <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All dates</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
                <SelectItem value="today">Due today</SelectItem>
                <SelectItem value="upcoming">Upcoming</SelectItem>
                <SelectItem value="none">No due date</SelectItem>
              </SelectContent>
            </Select>
          </FilterField>
        </FilterBar>

        {/* Main Data Surface */}
        <SurfaceCard className="overflow-hidden">
          {isLoading ? (
            <>
              <div className="lg:hidden">
                <LoadingState variant="cards" rows={4} />
              </div>
              <div className="hidden lg:block">
                <LoadingState variant="list" rows={6} />
              </div>
            </>
          ) : fetchError && itemTypeFilter !== "events" ? (
            <ErrorState
              title="Could not load tasks"
              message={fetchError}
              onRetry={() => void fetchTasks()}
            />
          ) : displayTaskList.length === 0 && displayEvents.length === 0 ? (
            <EmptyState
              icon={itemTypeFilter === "events" ? CalendarClock : ListChecks}
              title={
                itemTypeFilter === "events"
                  ? "No events found"
                  : activeFiltersCount > 0
                    ? "No matching tasks"
                    : "No tasks yet"
              }
              description={
                itemTypeFilter === "events"
                  ? "Create an event or adjust your search to see scheduled items."
                  : activeFiltersCount > 0
                    ? "Try clearing or adjusting your filters to see more tasks."
                    : "Create your first task to start tracking work."
              }
              action={
                activeFiltersCount > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={clearAllFilters}
                    className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                  >
                    Clear filters
                  </Button>
                ) : itemTypeFilter === "events" ? (
                  <Button
                    type="button"
                    onClick={() => {
                      setSelectedUserEvent(null);
                      setEventModalOpen(true);
                    }}
                    className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
                  >
                    <CalendarClock className="h-4 w-4" />
                    New Event
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => {
                      setEditingTask(null);
                      setIsModalOpen(true);
                    }}
                    className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
                  >
                    <Plus className="h-4 w-4" />
                    New Task
                  </Button>
                )
              }
            />
          ) : (
            <>
              {/* Phone / Tablet Portrait View: Card Layout (< lg) */}
              <div className="divide-y divide-border lg:hidden">
                {displayEvents.map((ev) => (
                  <div
                    key={`m-event-${ev.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedUserEvent(ev);
                      setEventModalOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedUserEvent(ev);
                        setEventModalOpen(true);
                      }
                    }}
                    className="cursor-pointer border-l-4 border-l-indigo-500 bg-indigo-50/35 p-3.5 transition-colors hover:bg-indigo-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-indigo-950/15 dark:hover:bg-indigo-950/30 motion-reduce:transition-none"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CalendarClock className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                          <span className="break-words text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                            {ev.title}
                          </span>
                          <Badge className="h-4 border-none bg-indigo-600 px-1.5 py-0 text-[9px] font-bold uppercase tracking-wide text-white hover:bg-indigo-600">
                            Event
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-indigo-700/85 dark:text-indigo-300/85">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 shrink-0" />
                            {formatEventTimeSummary(ev)}
                          </span>
                          <span>· {formatEventDateDDMMYYYY(ev.eventDate)}</span>
                        </div>
                        {!ev.isCreator && (
                          <p className="text-[11px] text-muted-foreground">
                            Invited by {ev.creatorName}
                          </p>
                        )}
                      </div>
                      <Badge
                        variant="outline"
                        className="shrink-0 border-indigo-200 bg-indigo-50 text-[10px] font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                      >
                        {ev.isAllDay ? "All day" : ev.startTime}
                      </Badge>
                    </div>
                  </div>
                ))}

                {displayTaskList.map((task) => {
                  const hasSubtasks =
                    !task.isSubtask &&
                    Boolean(
                      task.subtaskProgress && task.subtaskProgress.total > 0,
                    );
                  const isExpanded = Boolean(expandedParents[task.id]);
                  const cachedSubs = subtaskCache[task.id];
                  const taskOverdue = isDueDateOverdue(
                    task.dueDate,
                    task.status,
                  );

                  return (
                    <div key={`m-task-${task.id}`} className="bg-card">
                      <div
                        className="cursor-pointer space-y-3 p-3.5 transition-colors hover:bg-muted/30 motion-reduce:transition-none"
                        onClick={(e) => handleTaskClick(task, e)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-start gap-1.5">
                              {task.isSubtask && (
                                <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              )}
                              <h3
                                className={cn(
                                  "break-words text-sm font-semibold leading-snug text-foreground",
                                  task.status === "Cancelled" &&
                                    "text-muted-foreground line-through",
                                )}
                              >
                                {task.title}
                              </h3>
                            </div>

                            {task.isSubtask && task.parentTitle && (
                              <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                                <CornerDownRight className="h-3 w-3 shrink-0" />
                                {task.canViewParent && task.parentTaskId ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedTaskForDetail({
                                        ...task,
                                        id: task.parentTaskId!,
                                        title: task.parentTitle!,
                                      });
                                      setIsDetailOpen(true);
                                    }}
                                    className="cursor-pointer truncate text-left font-medium text-primary hover:underline"
                                  >
                                    {task.parentTitle}
                                  </button>
                                ) : (
                                  <span className="truncate">
                                    Sub-task of: {task.parentTitle}
                                  </span>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5">
                              <PriorityBadge priority={task.priority} />
                              {task.selectTeam && task.selectTeam !== "N/A" && (
                                <Badge
                                  variant="outline"
                                  className="rounded-full text-[10px] font-medium uppercase tracking-tight text-muted-foreground"
                                >
                                  {task.selectTeam}
                                </Badge>
                              )}
                              {task.dueDate && (
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1 text-xs tabular-nums",
                                    taskOverdue
                                      ? "font-semibold text-rose-600 dark:text-rose-400"
                                      : "text-muted-foreground",
                                  )}
                                >
                                  <Calendar className="h-3 w-3 shrink-0" />
                                  {task.dueDate}
                                </span>
                              )}
                              {task.isSubtask && task.isAfterParentDueDate && (
                                <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  After parent
                                </span>
                              )}
                              {task.matchedByChildOnly && (
                                <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                                  {task.matchedSubtaskCount === 1
                                    ? "1 sub-task matched"
                                    : `${task.matchedSubtaskCount || "Sub-task"} sub-tasks matched`}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Always-visible mobile action menu */}
                          <div onClick={(e) => e.stopPropagation()}>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Actions for ${task.title}`}
                                  className="h-11 w-11 shrink-0 cursor-pointer text-muted-foreground"
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44">
                                <DropdownMenuItem
                                  className="min-h-[44px] cursor-pointer"
                                  onClick={() => {
                                    setSelectedTaskForDetail(task);
                                    setIsDetailOpen(true);
                                  }}
                                >
                                  <Eye className="mr-2 h-4 w-4" />
                                  Open details
                                </DropdownMenuItem>
                                {canEditTask(task) && (
                                  <DropdownMenuItem
                                    className="min-h-[44px] cursor-pointer"
                                    onClick={() => {
                                      setEditingTask(task);
                                      setIsModalOpen(true);
                                    }}
                                  >
                                    <Edit2 className="mr-2 h-4 w-4" />
                                    Edit task
                                  </DropdownMenuItem>
                                )}
                                {canDeleteTask(task) && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="min-h-[44px] cursor-pointer text-rose-600 focus:text-rose-600 dark:text-rose-400"
                                      onClick={() =>
                                        void openDeleteConfirm(task.id)
                                      }
                                    >
                                      <Trash2 className="mr-2 h-4 w-4" />
                                      Delete task
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        {/* Status, Assignees, Sub-task Toggle */}
                        <div
                          className="flex flex-wrap items-center justify-between gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Select
                            value={task.status}
                            onValueChange={(v) =>
                              handleStatusChange(task.id, v)
                            }
                          >
                            <SelectTrigger
                              className={cn(
                                "min-h-[44px] w-[142px] cursor-pointer text-xs font-medium",
                                StatusColors[task.status],
                              )}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {[
                                "Todo",
                                "In progress",
                                "Done",
                                "On Hold",
                                "Cancelled",
                              ].map((s) => (
                                <SelectItem
                                  key={s}
                                  value={s}
                                  className="min-h-[40px] cursor-pointer text-xs"
                                >
                                  {s}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <div className="flex items-center gap-2">
                            {hasSubtasks && task.subtaskProgress && (
                              <button
                                type="button"
                                onClick={() => toggleExpandParent(task.id)}
                                aria-expanded={isExpanded}
                                className={cn(
                                  "inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-medium tabular-nums transition-colors motion-reduce:transition-none",
                                  task.subtaskProgress.activeTotal === 0
                                    ? "border-border bg-muted text-muted-foreground"
                                    : task.subtaskProgress.open === 0
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                      : "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300",
                                )}
                              >
                                <ListChecks className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {formatSubtaskProgressLabel(
                                    task.subtaskProgress,
                                  )}
                                </span>
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                                )}
                              </button>
                            )}

                            <div className="flex -space-x-1.5">
                              {task.assigneeDetails &&
                              task.assigneeDetails.length > 0 ? (
                                <>
                                  {task.assigneeDetails
                                    .slice(0, 3)
                                    .map((member) => (
                                      <UserAvatar
                                        key={member.id}
                                        name={member.name}
                                        avatar={member.avatar}
                                        size="sm"
                                        className="h-7 w-7 border-2 border-card"
                                        fallbackClassName="bg-primary text-primary-foreground font-semibold"
                                      />
                                    ))}
                                  {task.assigneeDetails.length > 3 && (
                                    <div className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-medium text-muted-foreground">
                                      +{task.assigneeDetails.length - 3}
                                    </div>
                                  )}
                                </>
                              ) : (
                                (task.selectMember || [])
                                  .slice(0, 3)
                                  .map((m, i) => (
                                    <div
                                      key={`${m}-${i}`}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-primary text-[10px] font-semibold text-primary-foreground"
                                    >
                                      {getInitials(m)}
                                    </div>
                                  ))
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Expanded sub-task cards on mobile */}
                      {isExpanded && hasSubtasks && (
                        <div className="space-y-2 border-t border-border bg-muted/20 p-3 pl-5">
                          {cachedSubs?.loading ? (
                            <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                              <span>Loading sub-tasks...</span>
                            </div>
                          ) : cachedSubs?.error ? (
                            <div className="flex flex-wrap items-center gap-2 py-1 text-xs text-rose-600 dark:text-rose-400">
                              <AlertCircle className="h-4 w-4 shrink-0" />
                              <span>{cachedSubs.error}</span>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="min-h-[44px] cursor-pointer gap-1"
                                onClick={() =>
                                  void fetchParentSubtasks(task.id)
                                }
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Retry
                              </Button>
                            </div>
                          ) : !cachedSubs ||
                            cachedSubs.subtasks.length === 0 ? (
                            <p className="py-1 text-xs text-muted-foreground">
                              No visible sub-tasks.
                            </p>
                          ) : (
                            cachedSubs.subtasks.map((sub) => {
                              const subStatus = formatStatusLabel(sub.status);
                              const subPriority = formatPriorityLabel(
                                sub.priority,
                              );
                              const subDone = isCompletedStatus(sub.status);
                              const subCancelled = isCancelledStatus(
                                sub.status,
                              );
                              const subMuted = subDone || subCancelled;
                              const subOverdue = isDueDateOverdue(
                                sub.dueDate,
                                sub.status,
                              );
                              const subSaving = Boolean(
                                updatingSubIds[sub.id],
                              );
                              const canEditSub =
                                isAdmin ||
                                task.createdById === userId ||
                                (task.assigneeIds || []).includes(
                                  userId || "",
                                ) ||
                                sub.createdById === userId ||
                                (sub.assigneeIds || []).includes(userId || "");
                              const canDeleteSub =
                                isAdmin ||
                                sub.createdById === userId ||
                                task.createdById === userId;

                              return (
                                <div
                                  key={`m-sub-${sub.id}`}
                                  onClick={() => {
                                    setSelectedTaskForDetail({
                                      id: sub.id,
                                      title: sub.title,
                                      status: subStatus,
                                      priority: subPriority,
                                      teamId: task.teamId,
                                      teamName: task.teamName,
                                      assignees: sub.assignees,
                                      assigneeIds: sub.assigneeIds,
                                      assigneeDetails: sub.assigneeDetails,
                                      dueDate: sub.dueDate || undefined,
                                      createdById: sub.createdById,
                                      isSubtask: true,
                                      parentTaskId: task.id,
                                      parentTitle: task.title,
                                      canViewParent: true,
                                    });
                                    setIsDetailOpen(true);
                                  }}
                                  className={cn(
                                    "cursor-pointer space-y-2 rounded-lg border border-border bg-card p-3",
                                    subMuted && "opacity-75",
                                  )}
                                >
                                  <div className="flex items-start gap-2.5">
                                    <div
                                      className="pt-0.5"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      {subSaving ? (
                                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground motion-reduce:animate-none" />
                                      ) : (
                                        <Checkbox
                                          checked={subDone}
                                          disabled={
                                            !canEditSub ||
                                            subSaving ||
                                            subCancelled
                                          }
                                          onCheckedChange={(checked) => {
                                            void handleExpandedSubtaskStatus(
                                              task.id,
                                              sub.id,
                                              checked ? "Done" : "Todo",
                                            );
                                          }}
                                          aria-label={`Mark "${sub.title}" as ${subDone ? "Todo" : "Done"}`}
                                          className="h-5 w-5 cursor-pointer"
                                        />
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1 space-y-1">
                                      <p
                                        className={cn(
                                          "break-words text-sm font-medium",
                                          subMuted &&
                                            "text-muted-foreground line-through",
                                        )}
                                      >
                                        {sub.title}
                                      </p>
                                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                        <PriorityBadge priority={subPriority} />
                                        {sub.dueDate && (
                                          <span
                                            className={cn(
                                              "tabular-nums",
                                              subOverdue
                                                ? "font-semibold text-rose-600 dark:text-rose-400"
                                                : "text-muted-foreground",
                                            )}
                                          >
                                            {sub.dueDate}
                                          </span>
                                        )}
                                        {sub.isAfterParentDueDate && (
                                          <span className="rounded bg-amber-100 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                            After parent
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    {canDeleteSub && (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Delete sub-task ${sub.title}`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void openDeleteConfirm(sub.id);
                                        }}
                                        className="h-11 w-11 shrink-0 cursor-pointer text-muted-foreground hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    )}
                                  </div>

                                  <div
                                    className="flex items-center justify-between gap-2 pl-7"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {canEditSub ? (
                                      <Select
                                        value={subStatus}
                                        disabled={subSaving}
                                        onValueChange={(v) =>
                                          void handleExpandedSubtaskStatus(
                                            task.id,
                                            sub.id,
                                            v,
                                          )
                                        }
                                      >
                                        <SelectTrigger
                                          className={cn(
                                            "min-h-[40px] w-[128px] cursor-pointer text-xs font-medium",
                                            SUBTASK_STATUS_SELECT_CLASSES[
                                              subStatus
                                            ],
                                          )}
                                        >
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {SUBTASK_STATUS_OPTIONS.map((s) => (
                                            <SelectItem
                                              key={s}
                                              value={s}
                                              className="min-h-[38px] cursor-pointer text-xs"
                                            >
                                              {s}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    ) : (
                                      <Badge
                                        variant="outline"
                                        className={cn(
                                          "text-[11px] font-medium",
                                          SUBTASK_STATUS_SELECT_CLASSES[
                                            subStatus
                                          ],
                                        )}
                                      >
                                        {subStatus}
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop / Tablet Landscape View: Table Layout (lg+) */}
              <div className="hidden lg:block">
                <TableShell>
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow>
                        <TableHead className="w-10"></TableHead>
                        <TableHead className="text-left text-[11px] font-semibold uppercase tracking-wide">
                          <button
                            type="button"
                            onClick={() => handleSort("title")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                          >
                            Task {renderSortIcon("title")}
                          </button>
                        </TableHead>
                        <TableHead className="text-center text-[11px] font-semibold uppercase tracking-wide">
                          Team
                        </TableHead>
                        <TableHead className="text-center text-[11px] font-semibold uppercase tracking-wide">
                          <button
                            type="button"
                            onClick={() => handleSort("priority")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                          >
                            Priority {renderSortIcon("priority")}
                          </button>
                        </TableHead>
                        <TableHead className="text-center text-[11px] font-semibold uppercase tracking-wide">
                          <button
                            type="button"
                            onClick={() => handleSort("status")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                          >
                            Status {renderSortIcon("status")}
                          </button>
                        </TableHead>
                        <TableHead className="text-center text-[11px] font-semibold uppercase tracking-wide">
                          Assignees
                        </TableHead>
                        <TableHead className="text-center text-[11px] font-semibold uppercase tracking-wide">
                          <button
                            type="button"
                            onClick={() => handleSort("dueDate")}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                          >
                            Due Date {renderSortIcon("dueDate")}
                          </button>
                        </TableHead>
                        <TableHead className="w-24 text-center text-[11px] font-semibold uppercase tracking-wide">
                          Actions
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {displayEvents.map((ev) => (
                        <TableRow
                          key={`event-${ev.id}`}
                          className="cursor-pointer border-l-2 border-l-indigo-500 bg-indigo-50/35 transition-colors hover:bg-indigo-50/70 dark:bg-indigo-950/15 dark:hover:bg-indigo-950/30 motion-reduce:transition-none"
                          onClick={() => {
                            setSelectedUserEvent(ev);
                            setEventModalOpen(true);
                          }}
                        >
                          <TableCell className="px-2 text-center">
                            <CalendarClock className="mx-auto h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                          </TableCell>
                          <TableCell className="max-w-64 text-left">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate font-semibold text-indigo-950 dark:text-indigo-100">
                                  {ev.title}
                                </span>
                                <Badge className="h-4 border-none bg-indigo-600 px-1.5 py-0 text-[9px] font-bold uppercase tracking-wide text-white hover:bg-indigo-600">
                                  Event
                                </Badge>
                              </div>
                              <div className="flex items-center gap-1 text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                                <Clock className="h-3 w-3 shrink-0" />
                                <span>{formatEventTimeSummary(ev)}</span>
                                {!ev.isCreator && (
                                  <span className="text-muted-foreground">
                                    · by {ev.creatorName}
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-center">
                            <span className="text-[11px] text-muted-foreground">
                              —
                            </span>
                          </TableCell>
                          <TableCell className="text-center">
                            <span className="text-[11px] text-muted-foreground">
                              —
                            </span>
                          </TableCell>
                          <TableCell className="text-center">
                            <Badge
                              variant="outline"
                              className="border-indigo-200 bg-indigo-50 text-[10px] font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                            >
                              {ev.isAllDay ? "All day" : ev.startTime}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex justify-center -space-x-2 overflow-hidden">
                              {ev.invitees.length > 0 ? (
                                <>
                                  {ev.invitees.slice(0, 3).map((inv) => (
                                    <Tooltip key={inv.id}>
                                      <TooltipTrigger asChild>
                                        <span className="inline-flex">
                                          <UserAvatar
                                            name={inv.name}
                                            avatar={inv.avatar}
                                            size="sm"
                                            className="h-7 w-7 border-2 border-card ring-1 ring-indigo-200 dark:ring-indigo-800"
                                          />
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        <p className="text-xs">{inv.name}</p>
                                      </TooltipContent>
                                    </Tooltip>
                                  ))}
                                  {ev.invitees.length > 3 && (
                                    <div className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-indigo-100 text-[10px] font-medium text-indigo-700 dark:bg-indigo-900 dark:text-indigo-200">
                                      +{ev.invitees.length - 3}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span className="text-[11px] text-muted-foreground">
                                  Only you
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-center text-sm font-medium tracking-tight text-indigo-700 tabular-nums dark:text-indigo-300">
                            {formatEventDateDDMMYYYY(ev.eventDate)}
                          </TableCell>
                          <TableCell className="text-center">
                            <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                              {ev.isCreator ? "Edit" : "View"}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}

                      {displayTaskList.map((task) => {
                        const hasSubtasks =
                          !task.isSubtask &&
                          Boolean(
                            task.subtaskProgress &&
                              task.subtaskProgress.total > 0,
                          );
                        const isExpanded = Boolean(expandedParents[task.id]);
                        const cachedSubs = subtaskCache[task.id];
                        const taskOverdue = isDueDateOverdue(
                          task.dueDate,
                          task.status,
                        );

                        return (
                          <Fragment key={task.id}>
                            <TableRow
                              className="cursor-pointer transition-colors hover:bg-muted/40 motion-reduce:transition-none"
                              onClick={(e) => handleTaskClick(task, e)}
                            >
                              <TableCell className="px-2 text-center">
                                <div className="flex items-center justify-center gap-0.5">
                                  {hasSubtasks ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleExpandParent(task.id);
                                      }}
                                      aria-expanded={isExpanded}
                                      aria-label={
                                        isExpanded
                                          ? `Collapse sub-tasks for ${task.title}`
                                          : `Expand sub-tasks for ${task.title}`
                                      }
                                      className="cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground motion-reduce:transition-none"
                                    >
                                      {isExpanded ? (
                                        <ChevronDown className="h-4 w-4" />
                                      ) : (
                                        <ChevronRight className="h-4 w-4" />
                                      )}
                                    </button>
                                  ) : task.description ? (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Info className="h-4 w-4 cursor-help text-muted-foreground/70 transition-colors hover:text-primary" />
                                      </TooltipTrigger>
                                      <TooltipContent side="right">
                                        <p className="max-w-50 text-xs">
                                          {task.description}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : null}
                                </div>
                              </TableCell>
                              <TableCell className="max-w-64 text-left">
                                <div className="space-y-1">
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <p
                                        className={cn(
                                          "flex cursor-pointer items-center gap-1 truncate font-medium text-foreground transition-colors hover:text-primary",
                                          task.status === "Cancelled" &&
                                            "text-muted-foreground line-through",
                                        )}
                                      >
                                        {task.isSubtask && (
                                          <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                        )}
                                        <span className="truncate">
                                          {task.title}
                                        </span>
                                      </p>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <p className="text-xs font-medium">
                                        {task.title}
                                      </p>
                                    </TooltipContent>
                                  </Tooltip>

                                  {task.isSubtask && task.parentTitle && (
                                    <div className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
                                      <CornerDownRight className="h-3 w-3 shrink-0" />
                                      {task.canViewParent &&
                                      task.parentTaskId ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedTaskForDetail({
                                              ...task,
                                              id: task.parentTaskId!,
                                              title: task.parentTitle!,
                                            });
                                            setIsDetailOpen(true);
                                          }}
                                          className="cursor-pointer truncate text-left text-primary hover:underline"
                                        >
                                          {task.parentTitle}
                                        </button>
                                      ) : (
                                        <span className="truncate">
                                          Sub-task of: {task.parentTitle}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {hasSubtasks && task.subtaskProgress && (
                                    <div className="flex flex-wrap items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          toggleExpandParent(task.id);
                                        }}
                                        className={cn(
                                          "inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium tabular-nums transition-colors motion-reduce:transition-none",
                                          task.subtaskProgress.activeTotal === 0
                                            ? "bg-muted text-muted-foreground hover:bg-muted/80"
                                            : task.subtaskProgress.open === 0
                                              ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                                              : "bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300",
                                        )}
                                      >
                                        <ListChecks className="h-3 w-3 shrink-0" />
                                        {formatSubtaskProgressLabel(
                                          task.subtaskProgress,
                                        )}
                                        {task.subtaskProgress.cancelled > 0 && (
                                          <span className="opacity-75">
                                            · {task.subtaskProgress.cancelled}{" "}
                                            cancelled
                                          </span>
                                        )}
                                      </button>
                                      {task.matchedByChildOnly && (
                                        <span className="inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                                          {task.matchedSubtaskCount === 1
                                            ? "1 sub-task matched"
                                            : `${task.matchedSubtaskCount || "Sub-task"} sub-tasks matched`}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-center">
                                <Badge
                                  variant="outline"
                                  className="rounded-full text-[10px] font-medium uppercase tracking-tight text-muted-foreground"
                                >
                                  {task.selectTeam || "N/A"}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-center">
                                <PriorityBadge priority={task.priority} />
                              </TableCell>
                              <TableCell
                                className="text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Select
                                  value={task.status}
                                  onValueChange={(v) =>
                                    handleStatusChange(task.id, v)
                                  }
                                >
                                  <SelectTrigger
                                    className={cn(
                                      "mx-auto h-7 w-[114px] cursor-pointer text-[11px] font-medium",
                                      StatusColors[task.status],
                                    )}
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {[
                                      "Todo",
                                      "In progress",
                                      "Done",
                                      "On Hold",
                                      "Cancelled",
                                    ].map((s) => (
                                      <SelectItem
                                        key={s}
                                        value={s}
                                        className="cursor-pointer text-xs"
                                      >
                                        {s}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </TableCell>
                              <TableCell>
                                <div className="flex justify-center -space-x-2 overflow-hidden">
                                  {task.assigneeDetails &&
                                  task.assigneeDetails.length > 0 ? (
                                    <>
                                      {task.assigneeDetails
                                        .slice(0, 3)
                                        .map((member) => (
                                          <Tooltip key={member.id}>
                                            <TooltipTrigger asChild>
                                              <span className="inline-flex">
                                                <UserAvatar
                                                  name={member.name}
                                                  avatar={member.avatar}
                                                  size="sm"
                                                  className="h-7 w-7 cursor-default border-2 border-card ring-1 ring-border"
                                                  fallbackClassName="bg-primary text-primary-foreground font-semibold"
                                                />
                                              </span>
                                            </TooltipTrigger>
                                            <TooltipContent>
                                              <p className="text-xs">
                                                {member.name}
                                              </p>
                                            </TooltipContent>
                                          </Tooltip>
                                        ))}
                                      {task.assigneeDetails.length > 3 && (
                                        <div className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-medium text-muted-foreground ring-1 ring-border">
                                          +{task.assigneeDetails.length - 3}
                                        </div>
                                      )}
                                    </>
                                  ) : (
                                    <>
                                      {(task.selectMember || [])
                                        .slice(0, 3)
                                        .map((m, i) => (
                                          <Tooltip key={`${m}-${i}`}>
                                            <TooltipTrigger asChild>
                                              <div className="inline-flex h-7 w-7 cursor-default items-center justify-center rounded-full border-2 border-card bg-primary text-[10px] font-semibold text-primary-foreground ring-1 ring-border">
                                                {getInitials(m)}
                                              </div>
                                            </TooltipTrigger>
                                            <TooltipContent>
                                              <p className="text-xs">{m}</p>
                                            </TooltipContent>
                                          </Tooltip>
                                        ))}
                                      {(task.selectMember || []).length > 3 && (
                                        <div className="inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-medium text-muted-foreground ring-1 ring-border">
                                          +
                                          {(task.selectMember || []).length - 3}
                                        </div>
                                      )}
                                    </>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell
                                className={cn(
                                  "text-center text-sm tracking-tight tabular-nums",
                                  taskOverdue
                                    ? "font-medium text-rose-600 dark:text-rose-400"
                                    : "text-muted-foreground",
                                )}
                              >
                                <div className="flex flex-col items-center gap-0.5">
                                  <span>{task.dueDate || "—"}</span>
                                  {task.isSubtask &&
                                    task.isAfterParentDueDate && (
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                            After parent
                                          </span>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p className="text-xs">
                                            This is after the parent task&apos;s
                                            due date ({task.parentDueDate}).
                                          </p>
                                        </TooltipContent>
                                      </Tooltip>
                                    )}
                                </div>
                              </TableCell>
                              <TableCell
                                className="text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex items-center justify-center gap-1">
                                  {canEditTask(task) && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <button
                                          type="button"
                                          aria-label={`Edit ${task.title}`}
                                          onClick={() => {
                                            setEditingTask(task);
                                            setIsModalOpen(true);
                                          }}
                                          className="cursor-pointer rounded-md p-2 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary motion-reduce:transition-none"
                                        >
                                          <Edit2 className="h-4 w-4" />
                                        </button>
                                      </TooltipTrigger>
                                      <TooltipContent>Edit Task</TooltipContent>
                                    </Tooltip>
                                  )}
                                  {canDeleteTask(task) && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <button
                                          type="button"
                                          aria-label={`Delete ${task.title}`}
                                          onClick={() =>
                                            void openDeleteConfirm(task.id)
                                          }
                                          className="cursor-pointer rounded-md p-2 text-muted-foreground transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 motion-reduce:transition-none"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        Delete Task
                                      </TooltipContent>
                                    </Tooltip>
                                  )}
                                  {!canEditTask(task) &&
                                    !canDeleteTask(task) && (
                                      <span className="text-[11px] text-muted-foreground">
                                        View
                                      </span>
                                    )}
                                </div>
                              </TableCell>
                            </TableRow>

                            {/* Expanded Sub-task Rows */}
                            {isExpanded &&
                              hasSubtasks &&
                              (cachedSubs?.loading ? (
                                <TableRow className="bg-muted/25 hover:bg-muted/25">
                                  <TableCell colSpan={8} className="py-3 pl-10">
                                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                      <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                                      <span>Loading sub-tasks...</span>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ) : cachedSubs?.error ? (
                                <TableRow className="bg-rose-50/40 hover:bg-rose-50/40 dark:bg-rose-950/20 dark:hover:bg-rose-950/20">
                                  <TableCell colSpan={8} className="py-3 pl-10">
                                    <div className="flex flex-wrap items-center gap-2 text-xs text-rose-600 dark:text-rose-400">
                                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                      <span>{cachedSubs.error}</span>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className="h-7 cursor-pointer gap-1 px-2 text-[11px]"
                                        onClick={() =>
                                          void fetchParentSubtasks(task.id)
                                        }
                                      >
                                        <RefreshCw className="h-3 w-3" />
                                        Retry
                                      </Button>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ) : !cachedSubs ||
                                cachedSubs.subtasks.length === 0 ? (
                                <TableRow className="bg-muted/25 hover:bg-muted/25">
                                  <TableCell
                                    colSpan={8}
                                    className="py-3 pl-10 text-xs text-muted-foreground"
                                  >
                                    No visible sub-tasks.
                                  </TableCell>
                                </TableRow>
                              ) : (
                                cachedSubs.subtasks.map((sub) => {
                                  const subStatus = formatStatusLabel(
                                    sub.status,
                                  );
                                  const subPriority = formatPriorityLabel(
                                    sub.priority,
                                  );
                                  const subDone = isCompletedStatus(sub.status);
                                  const subCancelled = isCancelledStatus(
                                    sub.status,
                                  );
                                  const subMuted = subDone || subCancelled;
                                  const subOverdue = isDueDateOverdue(
                                    sub.dueDate,
                                    sub.status,
                                  );
                                  const subSaving = Boolean(
                                    updatingSubIds[sub.id],
                                  );
                                  const canEditSub =
                                    isAdmin ||
                                    task.createdById === userId ||
                                    (task.assigneeIds || []).includes(
                                      userId || "",
                                    ) ||
                                    sub.createdById === userId ||
                                    (sub.assigneeIds || []).includes(
                                      userId || "",
                                    );
                                  const canDeleteSub =
                                    isAdmin ||
                                    sub.createdById === userId ||
                                    task.createdById === userId;
                                  const primaryAssignee =
                                    sub.assigneeDetails?.[0] || null;
                                  const extraCount = Math.max(
                                    (sub.assigneeDetails?.length || 0) - 1,
                                    0,
                                  );

                                  return (
                                    <TableRow
                                      key={sub.id}
                                      className={cn(
                                        "cursor-pointer border-l-2 border-l-primary/40 transition-colors motion-reduce:transition-none",
                                        subMuted
                                          ? "bg-muted/35 hover:bg-muted/45 dark:bg-muted/25"
                                          : "bg-muted/15 hover:bg-muted/30 dark:bg-muted/10",
                                      )}
                                      onClick={() => {
                                        setSelectedTaskForDetail({
                                          id: sub.id,
                                          title: sub.title,
                                          status: subStatus,
                                          priority: subPriority,
                                          teamId: task.teamId,
                                          teamName: task.teamName,
                                          assignees: sub.assignees,
                                          assigneeIds: sub.assigneeIds,
                                          assigneeDetails: sub.assigneeDetails,
                                          dueDate: sub.dueDate || undefined,
                                          createdById: sub.createdById,
                                          isSubtask: true,
                                          parentTaskId: task.id,
                                          parentTitle: task.title,
                                          canViewParent: true,
                                        });
                                        setIsDetailOpen(true);
                                      }}
                                    >
                                      <TableCell
                                        className="px-2 text-center"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <div className="flex items-center justify-center pl-2">
                                          {subSaving ? (
                                            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground motion-reduce:animate-none" />
                                          ) : (
                                            <Checkbox
                                              checked={subDone}
                                              disabled={
                                                !canEditSub ||
                                                subSaving ||
                                                subCancelled
                                              }
                                              onCheckedChange={(checked) => {
                                                void handleExpandedSubtaskStatus(
                                                  task.id,
                                                  sub.id,
                                                  checked ? "Done" : "Todo",
                                                );
                                              }}
                                              aria-label={`Mark "${sub.title}" as ${subDone ? "Todo" : "Done"}`}
                                              className="cursor-pointer"
                                            />
                                          )}
                                        </div>
                                      </TableCell>
                                      <TableCell className="max-w-64 text-left">
                                        <div className="flex items-center gap-1.5 pl-2">
                                          <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
                                          <span
                                            className={cn(
                                              "truncate text-sm font-medium",
                                              subMuted &&
                                                "text-muted-foreground line-through",
                                            )}
                                            title={sub.title}
                                          >
                                            {sub.title}
                                          </span>
                                        </div>
                                      </TableCell>
                                      <TableCell className="text-center">
                                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground/70">
                                          Sub-task
                                        </span>
                                      </TableCell>
                                      <TableCell className="text-center">
                                        <PriorityBadge
                                          priority={subPriority}
                                          className={cn(
                                            subMuted && "opacity-70",
                                          )}
                                        />
                                      </TableCell>
                                      <TableCell
                                        className="text-center"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {canEditSub ? (
                                          <Select
                                            value={subStatus}
                                            disabled={subSaving}
                                            onValueChange={(v) =>
                                              void handleExpandedSubtaskStatus(
                                                task.id,
                                                sub.id,
                                                v,
                                              )
                                            }
                                          >
                                            <SelectTrigger
                                              className={cn(
                                                "mx-auto h-7 w-[114px] cursor-pointer text-[11px] font-medium",
                                                SUBTASK_STATUS_SELECT_CLASSES[
                                                  subStatus
                                                ],
                                              )}
                                            >
                                              <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {SUBTASK_STATUS_OPTIONS.map(
                                                (s) => (
                                                  <SelectItem
                                                    key={s}
                                                    value={s}
                                                    className="cursor-pointer text-xs"
                                                  >
                                                    {s}
                                                  </SelectItem>
                                                ),
                                              )}
                                            </SelectContent>
                                          </Select>
                                        ) : (
                                          <Badge
                                            variant="outline"
                                            className={cn(
                                              "text-[10px] font-medium",
                                              SUBTASK_STATUS_SELECT_CLASSES[
                                                subStatus
                                              ],
                                            )}
                                          >
                                            {subStatus}
                                          </Badge>
                                        )}
                                      </TableCell>
                                      <TableCell>
                                        <div
                                          className={cn(
                                            "flex items-center justify-center gap-1.5",
                                            subMuted && "opacity-70",
                                          )}
                                        >
                                          {primaryAssignee ? (
                                            <span
                                              className="inline-flex max-w-[140px] items-center gap-1.5 text-xs"
                                              title={(
                                                sub.assigneeDetails || []
                                              )
                                                .map((a) => a.name)
                                                .join(", ")}
                                            >
                                              <UserAvatar
                                                name={primaryAssignee.name}
                                                avatar={primaryAssignee.avatar}
                                                size="xs"
                                              />
                                              <span className="truncate font-medium">
                                                {primaryAssignee.name}
                                              </span>
                                              {extraCount > 0 && (
                                                <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">
                                                  +{extraCount}
                                                </span>
                                              )}
                                            </span>
                                          ) : (
                                            <span className="text-xs text-muted-foreground">
                                              Unassigned
                                            </span>
                                          )}
                                        </div>
                                      </TableCell>
                                      <TableCell
                                        className={cn(
                                          "text-center text-xs tracking-tight tabular-nums",
                                          subOverdue
                                            ? "font-semibold text-rose-600 dark:text-rose-400"
                                            : "text-muted-foreground",
                                          subMuted && "opacity-70",
                                        )}
                                      >
                                        <div className="flex flex-col items-center gap-0.5">
                                          <span>{sub.dueDate || "—"}</span>
                                          {sub.isAfterParentDueDate && (
                                            <Tooltip>
                                              <TooltipTrigger asChild>
                                                <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                                  After parent
                                                </span>
                                              </TooltipTrigger>
                                              <TooltipContent>
                                                <p className="text-xs">
                                                  This is after the parent
                                                  task&apos;s due date (
                                                  {task.dueDate}).
                                                </p>
                                              </TooltipContent>
                                            </Tooltip>
                                          )}
                                        </div>
                                      </TableCell>
                                      <TableCell
                                        className="text-center"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        {canDeleteSub && (
                                          <Tooltip>
                                            <TooltipTrigger asChild>
                                              <button
                                                type="button"
                                                aria-label={`Delete sub-task ${sub.title}`}
                                                onClick={() =>
                                                  void openDeleteConfirm(sub.id)
                                                }
                                                className="cursor-pointer rounded-md p-2 text-muted-foreground transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 motion-reduce:transition-none"
                                              >
                                                <Trash2 className="h-3.5 w-3.5" />
                                              </button>
                                            </TooltipTrigger>
                                            <TooltipContent>
                                              Delete Sub-task
                                            </TooltipContent>
                                          </Tooltip>
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  );
                                })
                              ))}
                          </Fragment>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableShell>
              </div>
            </>
          )}

          {itemTypeFilter !== "events" && pagination.total > 0 && (
            <div className="flex flex-col gap-3 border-t border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <div className="tabular-nums">
                Showing{" "}
                <span className="font-medium text-foreground">
                  {pageStart}–{pageEnd}
                </span>{" "}
                of{" "}
                <span className="font-medium text-foreground">
                  {pagination.total}
                </span>{" "}
                task{pagination.total === 1 ? "" : "s"}
                {pagination.matchedSubtaskTotal > 0 && (
                  <span>
                    {" "}
                    (incl. {pagination.matchedSubtaskTotal} grouped sub-task
                    {pagination.matchedSubtaskTotal === 1 ? "" : "s"})
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px] shrink-0 cursor-pointer px-3 text-xs sm:min-h-[34px] sm:px-2.5"
                  disabled={!pagination.hasPrevPage || isLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="mr-0.5 h-3.5 w-3.5" />
                  Prev
                </Button>
                <span className="shrink-0 whitespace-nowrap px-1 font-medium text-foreground tabular-nums">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px] shrink-0 cursor-pointer px-3 text-xs sm:min-h-[34px] sm:px-2.5"
                  disabled={!pagination.hasNextPage || isLoading}
                  onClick={() =>
                    setPage((p) => Math.min(pagination.totalPages, p + 1))
                  }
                >
                  Next
                  <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* ✅ Task Detail Modal */}
      <TaskDetailModal
        task={
          selectedTaskForDetail
            ? {
                id: selectedTaskForDetail.id,
                title: selectedTaskForDetail.title,
                description: selectedTaskForDetail.description || "",
                status: selectedTaskForDetail.status,
                priority: selectedTaskForDetail.priority,
                teamName:
                  selectedTaskForDetail.selectTeam ||
                  selectedTaskForDetail.teamName ||
                  "N/A",
                teamId: selectedTaskForDetail.teamId || "",
                assignees:
                  selectedTaskForDetail.selectMember ||
                  selectedTaskForDetail.assignees ||
                  [],
                assigneeId: selectedTaskForDetail.assigneeIds?.[0] || "",
                dueDate: selectedTaskForDetail.dueDate || "Not set",
                creatorName: selectedTaskForDetail.creatorName || "Unknown",
                createdById: selectedTaskForDetail.createdById || "",
                createdAt:
                  selectedTaskForDetail.createdAt || new Date().toISOString(),
              }
            : null
        }
        open={isDetailOpen}
        initialSection={detailInitialSection}
        onClose={() => {
          setIsDetailOpen(false);
          setSelectedTaskForDetail(null);
          clearTaskUrlParams();
        }}
        onEdit={handleEditFromDetail}
        onTaskChanged={handleTasksRefreshed}
      />

      {/* Warn-on-complete confirmation (non-blocking) */}
      <AlertDialog
        open={!!pendingDoneTask}
        onOpenChange={(open) => {
          if (!open) setPendingDoneTask(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Open sub-tasks remaining</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDoneTask ? (
                <>
                  &ldquo;{pendingDoneTask.title}&rdquo; still has{" "}
                  <strong>
                    {pendingDoneTask.openCount} open sub-task
                    {pendingDoneTask.openCount === 1 ? "" : "s"}
                  </strong>
                  . Are you sure you want to mark it as Done anyway?
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-[44px] cursor-pointer sm:min-h-[36px]">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-[44px] cursor-pointer bg-amber-600 text-white hover:bg-amber-700 sm:min-h-[36px]"
              onClick={() => {
                if (!pendingDoneTask) return;
                const { id } = pendingDoneTask;
                setPendingDoneTask(null);
                void executeStatusChange(id, "Done");
              }}
            >
              Mark Done Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation with sub-task & comment loss preview */}
      <AlertDialog
        open={!!taskToDelete}
        onOpenChange={(open) => {
          if (!open) {
            setTaskToDelete(null);
            setDeletePreview(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deletePreview && deletePreview.subtaskCount > 0
                ? "Delete parent task and sub-tasks?"
                : "Delete Task?"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {loadingDeletePreview ? (
                  <div className="flex items-center gap-2 py-1">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Checking sub-tasks and comments...</span>
                  </div>
                ) : deletePreview ? (
                  <>
                    {deletePreview.subtaskCount > 0 && (
                      <p className="font-medium text-rose-600 dark:text-rose-400">
                        This will permanently delete{" "}
                        {deletePreview.subtaskCount} sub-task
                        {deletePreview.subtaskCount === 1 ? "" : "s"} and{" "}
                        {deletePreview.totalCommentsLost} comment
                        {deletePreview.totalCommentsLost === 1 ? "" : "s"} (
                        {deletePreview.parentCommentCount} on this task,{" "}
                        {deletePreview.subtaskCommentCount} on sub-tasks).
                      </p>
                    )}
                    {deletePreview.subtaskCount === 0 &&
                      deletePreview.totalCommentsLost > 0 && (
                        <p>
                          This will permanently delete{" "}
                          <strong>{deletePreview.totalCommentsLost}</strong>{" "}
                          comment
                          {deletePreview.totalCommentsLost === 1 ? "" : "s"}.
                        </p>
                      )}
                    {(deletePreview.attachmentCount ?? 0) > 0 && (
                      <p className="font-medium text-rose-600 dark:text-rose-400">
                        This will also permanently delete{" "}
                        {deletePreview.attachmentCount} attachment
                        {deletePreview.attachmentCount === 1 ? "" : "s"}.
                      </p>
                    )}
                    <p>This action cannot be undone.</p>
                  </>
                ) : (
                  <p>This action cannot be undone.</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              disabled={isSubmitting}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => taskToDelete && handleDelete(taskToDelete)}
              className="min-h-[44px] cursor-pointer bg-red-600 text-white hover:bg-red-700 sm:min-h-[36px]"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              ) : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  );
}
