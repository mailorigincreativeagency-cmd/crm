"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Calendar,
  Users,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import {
  dashboardService,
  type OverdueTaskItem,
} from "@/services/dashboard.service";
import { TaskDetailModal } from "../../kanban/TaskDetailModal";

type Priority = "Low" | "Medium" | "High" | "Urgent";

const priorityStyles: Record<Priority, string> = {
  Low: "bg-green-50 text-green-700 border-green-200 dark:bg-green-950/50 dark:text-green-300 dark:border-green-800",
  Medium:
    "bg-yellow-50 text-yellow-700 border-yellow-200 dark:bg-yellow-950/50 dark:text-yellow-300 dark:border-yellow-800",
  High: "bg-red-50 text-red-600 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800",
  Urgent:
    "bg-red-100 text-red-700 border-red-400 font-bold dark:bg-red-950/70 dark:text-red-300 dark:border-red-700",
};

const INITIAL_VISIBLE_COUNT = 5;

function formatDaysOverdue(days: number): string {
  return days === 1 ? "1 day overdue" : `${days} days overdue`;
}

export default function OverDueList() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<OverdueTaskItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  const [openingTaskId, setOpeningTaskId] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<any | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const fetchOverdueTasks = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const data = await dashboardService.getOverdueTasks();
      setTasks(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error("Failed to fetch overdue tasks:", err);
      const raw = err?.response?.data?.error;
      const msg =
        typeof raw === "string"
          ? raw
          : raw?.message || "Failed to load overdue tasks. Please try again.";
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverdueTasks();
  }, [fetchOverdueTasks]);

  const subtaskCount = useMemo(
    () => tasks.filter((t) => t.isSubtask).length,
    [tasks],
  );

  const displayedTasks = isExpanded
    ? tasks
    : tasks.slice(0, INITIAL_VISIBLE_COUNT);

  const handleOpenTask = async (item: OverdueTaskItem) => {
    if (openingTaskId) return;
    setOpeningTaskId(item.id);
    try {
      const res = await apiClient.get(`/tasks/${item.id}`);
      const fullTask = res.data?.data;
      if (!res.data?.success || !fullTask) {
        throw new Error("Task could not be loaded.");
      }
      setSelectedTask({
        id: fullTask.id,
        title: fullTask.title,
        description: fullTask.description || "",
        status: fullTask.status,
        priority: fullTask.priority,
        teamName: fullTask.teamName || item.teamName || "No Team",
        teamId: fullTask.teamId || "",
        assignees: fullTask.assignees || item.assignees || [],
        assigneeId: fullTask.assigneeIds?.[0] || null,
        assigneeDetails: fullTask.assigneeDetails || item.assigneeDetails || [],
        dueDate: fullTask.dueDate || item.dueDate || null,
        creatorName: fullTask.creatorName || "Unknown",
        createdById: fullTask.createdById || "",
        createdAt: fullTask.createdAt || new Date().toISOString(),
      });
      setDetailOpen(true);
    } catch (err: any) {
      const raw = err?.response?.data?.error;
      const msg =
        typeof raw === "string"
          ? raw
          : raw?.message || "Could not open this task.";
      toast.error(msg);
      // Refresh in case the task was deleted or permissions changed
      void fetchOverdueTasks();
    } finally {
      setOpeningTaskId(null);
    }
  };

  const subtitle = useMemo(() => {
    if (isLoading) return "Checking due dates...";
    if (error) return "Unable to load overdue items";
    if (tasks.length === 0) return "No overdue tasks";
    const parts = ["Oldest first"];
    if (subtaskCount > 0) {
      parts.push(
        `incl. ${subtaskCount} sub-task${subtaskCount === 1 ? "" : "s"}`,
      );
    }
    return parts.join(" · ");
  }, [isLoading, error, tasks.length, subtaskCount]);

  return (
    <>
      <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-white text-neutral-800 dark:bg-card dark:text-foreground">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-red-50/40 p-4 dark:bg-red-950/30">
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <div className="min-w-0">
              <h3 className="font-bold leading-none text-slate-900 dark:text-foreground">
                Overdue Tasks
              </h3>
              <p className="mt-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                {subtitle}
              </p>
            </div>
          </div>
          {!isLoading && !error && (
            <Badge
              variant={tasks.length > 0 ? "destructive" : "secondary"}
              className="shrink-0 rounded-full px-2.5 py-0.5 text-xs"
            >
              {tasks.length} Overdue
            </Badge>
          )}
        </div>

        {/* Body */}
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
            <AlertCircle className="h-7 w-7 text-red-500 dark:text-red-400" />
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="cursor-pointer gap-1.5"
              onClick={() => void fetchOverdueTasks()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1 px-4 py-12 text-center">
            <p className="text-sm font-medium text-foreground">
              No overdue tasks 🎉
            </p>
            <p className="text-xs text-muted-foreground">
              You&apos;re all caught up!
            </p>
          </div>
        ) : (
          <div
            className={
              isExpanded
                ? "flex max-h-[460px] flex-col divide-y overflow-y-auto"
                : "flex flex-col divide-y"
            }
          >
            {displayedTasks.map((task) => {
              const isOpening = openingTaskId === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => void handleOpenTask(task)}
                  disabled={Boolean(openingTaskId)}
                  className="group w-full min-w-0 cursor-pointer p-3.5 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-wait dark:hover:bg-muted/60 dark:focus-visible:bg-muted/60 sm:p-4"
                >
                  {/* Title + Overdue badge */}
                  <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {task.isSubtask && (
                          <Badge
                            variant="outline"
                            className="inline-flex shrink-0 items-center gap-1 border-indigo-200 bg-indigo-50 px-1.5 py-0 text-[10px] font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                          >
                            <CornerDownRight className="h-2.5 w-2.5" />
                            Sub-task
                          </Badge>
                        )}
                        <h4 className="min-w-0 break-words text-sm font-semibold leading-snug text-slate-800 group-hover:text-blue-600 dark:text-foreground dark:group-hover:text-blue-400">
                          {task.title}
                        </h4>
                        {isOpening && (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
                        )}
                      </div>
                      {task.isSubtask &&
                        task.canViewParent &&
                        task.parentTitle && (
                          <p className="truncate text-[11px] text-muted-foreground">
                            Parent: {task.parentTitle}
                          </p>
                        )}
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300">
                        <Calendar className="h-3 w-3 shrink-0" />
                        {task.dueDate}
                      </span>
                      <span className="text-[11px] font-bold text-red-600 dark:text-red-400">
                        {formatDaysOverdue(task.daysOverdue)}
                      </span>
                    </div>
                  </div>

                  {/* Team + Priority */}
                  <div className="mb-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3 shrink-0" />
                      <span className="truncate max-w-[160px]">
                        {task.teamName}
                      </span>
                    </span>
                    <span aria-hidden="true">•</span>
                    <Badge
                      variant="outline"
                      className={`py-0 text-[10px] uppercase ${priorityStyles[task.priority as Priority] || ""}`}
                    >
                      {task.priority}
                    </Badge>
                  </div>

                  {/* Assignees */}
                  {task.assigneeDetails && task.assigneeDetails.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {task.assigneeDetails.map((member) => (
                        <span
                          key={member.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 py-0.5 pl-0.5 pr-2 text-[11px] font-medium text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                        >
                          <UserAvatar
                            name={member.name}
                            avatar={member.avatar}
                            size="xs"
                          />
                          <span className="max-w-[140px] truncate">
                            {member.name}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[11px] italic text-muted-foreground">
                      Unassigned
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Footer expand/collapse + full count indicator */}
        {!isLoading && !error && tasks.length > INITIAL_VISIBLE_COUNT && (
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-center gap-1 border-t bg-slate-50/60 p-3 text-xs font-semibold text-blue-600 transition-colors hover:bg-slate-100 dark:bg-muted/40 dark:text-blue-400 dark:hover:bg-muted"
          >
            {isExpanded ? (
              <>
                Show Top {INITIAL_VISIBLE_COUNT} (showing all {tasks.length}){" "}
                <ChevronUp className="h-4 w-4" />
              </>
            ) : (
              <>
                View All {tasks.length} Overdue (
                {tasks.length - INITIAL_VISIBLE_COUNT} more){" "}
                <ChevronDown className="h-4 w-4" />
              </>
            )}
          </button>
        )}
      </div>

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
          void fetchOverdueTasks();
        }}
      />
    </>
  );
}
