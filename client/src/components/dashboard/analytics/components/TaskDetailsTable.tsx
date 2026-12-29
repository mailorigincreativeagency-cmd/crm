import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  Download,
  Clock,
  AlertCircle,
  CheckCircle2,
  Building2,
  Calendar,
  Timer,
  Users,
  ClipboardList,
} from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  SurfaceCard,
  TableShell,
  SearchInput,
  LoadingState,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";
import { csvCell } from "./chartHelpers";

const STATUS_BADGE_CLASS: Record<string, string> = {
  Done: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  "In progress":
    "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  Todo: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  "On Hold":
    "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  Cancelled: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
};

const PRIORITY_BADGE_CLASS: Record<string, string> = {
  Low: "border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300",
  Medium:
    "border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300",
  High: "border-orange-300 text-orange-700 dark:border-orange-800 dark:text-orange-300",
  Urgent:
    "border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300",
};

interface TaskDetailsTableProps {
  dateRange: { from: Date; to: Date };
  selectedMember: string;
  selectedTeam: string;
  selectedStatus: string;
  selectedPriority: string;
  refreshKey?: number;
}

const TaskDetailsTable: React.FC<TaskDetailsTableProps> = ({
  dateRange,
  selectedMember,
  selectedTeam,
  selectedStatus,
  selectedPriority,
  refreshKey,
}) => {
  const [tasks, setTasks] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const fetchTasks = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (dateRange.from)
        params.append("dateFrom", format(dateRange.from, "yyyy-MM-dd"));
      if (dateRange.to)
        params.append("dateTo", format(dateRange.to, "yyyy-MM-dd"));
      if (selectedMember !== "all") params.append("memberId", selectedMember);
      if (selectedTeam !== "all") params.append("teamId", selectedTeam);
      if (selectedStatus !== "all") params.append("status", selectedStatus);
      if (selectedPriority !== "all")
        params.append("priority", selectedPriority);

      const response = await apiClient.get(
        `/analytics/tasks?${params.toString()}`,
      );

      if (response.data?.success) {
        const apiData = response.data.data || [];
        const taskMap = new Map<string, any>();

        apiData.forEach((task: any) => {
          const taskId = task.id || task.taskId;
          if (taskMap.has(taskId)) {
            const existing = taskMap.get(taskId);
            if (Array.isArray(task.assignees)) {
              task.assignees.forEach((a: string) => {
                if (!existing.assignees.includes(a)) existing.assignees.push(a);
              });
            } else if (
              task.assignee &&
              !existing.assignees.includes(task.assignee)
            ) {
              existing.assignees.push(task.assignee);
            }
            if (Array.isArray(task.assigneeInitialsList)) {
              task.assigneeInitialsList.forEach((init: string) => {
                if (!existing.assigneeInitialsList.includes(init)) {
                  existing.assigneeInitialsList.push(init);
                }
              });
            } else if (
              task.assigneeInitials &&
              !existing.assigneeInitialsList.includes(task.assigneeInitials)
            ) {
              existing.assigneeInitialsList.push(task.assigneeInitials);
            }
          } else {
            const assignees = Array.isArray(task.assignees)
              ? task.assignees
              : task.assignee
                ? [task.assignee]
                : [];
            const assigneeInitialsList = Array.isArray(
              task.assigneeInitialsList,
            )
              ? task.assigneeInitialsList
              : task.assigneeInitials
                ? [task.assigneeInitials]
                : [];
            taskMap.set(taskId, {
              ...task,
              assignees,
              assigneeInitialsList,
              assignee: assignees[0] || "Unassigned",
              assigneeInitials: assigneeInitialsList[0] || "?",
            });
          }
        });

        setTasks(Array.from(taskMap.values()));
      } else {
        setError("Failed to load task details.");
      }
    } catch (err) {
      console.error("Failed to fetch tasks:", err);
      setError("Could not load task details. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [
    dateRange,
    selectedMember,
    selectedTeam,
    selectedStatus,
    selectedPriority,
  ]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks, refreshKey]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((t) => {
      const assigneesStr = Array.isArray(t.assignees)
        ? t.assignees.join(" ").toLowerCase()
        : "";
      return (
        String(t.title || "").toLowerCase().includes(q) ||
        String(t.team || "").toLowerCase().includes(q) ||
        assigneesStr.includes(q)
      );
    });
  }, [tasks, search]);

  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === "Done").length;
  const overdueTasks = tasks.filter((t) => Number(t.daysOverdue) > 0).length;
  const averageTimeTaken =
    tasks.length > 0
      ? Math.round(
          tasks.reduce((sum, t) => sum + (Number(t.timeTaken) || 0), 0) /
            tasks.length,
        )
      : 0;

  const handleExportCsv = () => {
    if (filteredTasks.length === 0) {
      toast.info("No tasks to export.");
      return;
    }
    const headers = [
      "Title",
      "Assignees",
      "Team",
      "Status",
      "Priority",
      "Due Date",
      "Completed Date",
      "Days Overdue",
      "Time Taken (days)",
    ];
    const lines = [
      headers.map(csvCell).join(","),
      ...filteredTasks.map((t) =>
        [
          t.title,
          (t.assignees || []).join("; "),
          t.team || "",
          t.status || "",
          t.priority || "",
          t.dueDate || "",
          t.completedDate || "",
          t.daysOverdue || 0,
          t.timeTaken || 0,
        ]
          .map(csvCell)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `analytics-tasks-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredTasks.length} tasks to CSV`);
  };

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="space-y-4 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              Task Details
            </h2>
            <p className="text-xs text-muted-foreground">
              Detailed task rows for the selected filters
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search title, team, or assignee..."
              ariaLabel="Search analytics tasks"
              className="sm:w-64"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={filteredTasks.length === 0}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="flex items-center gap-2.5 rounded-lg bg-blue-500/10 px-3 py-2.5">
            <Building2 className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <div className="min-w-0">
              <p className="text-[11px] text-blue-700 dark:text-blue-300">
                Total
              </p>
              <p className="text-base font-bold text-foreground tabular-nums">
                {totalTasks}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-lg bg-emerald-500/10 px-3 py-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                Completed
              </p>
              <p className="text-base font-bold text-foreground tabular-nums">
                {completedTasks}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-lg bg-rose-500/10 px-3 py-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="min-w-0">
              <p className="text-[11px] text-rose-700 dark:text-rose-300">
                Overdue
              </p>
              <p className="text-base font-bold text-foreground tabular-nums">
                {overdueTasks}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-lg bg-violet-500/10 px-3 py-2.5">
            <Timer className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
            <div className="min-w-0">
              <p className="text-[11px] text-violet-700 dark:text-violet-300">
                Avg. Time
              </p>
              <p className="text-base font-bold text-foreground tabular-nums">
                {averageTimeTaken}d
              </p>
            </div>
          </div>
        </div>
      </div>

      {isLoading ? (
        <LoadingState variant="list" rows={6} />
      ) : error ? (
        <ErrorState
          title="Could not load task details"
          message={error}
          onRetry={() => void fetchTasks()}
        />
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={search ? "No matching tasks" : "No tasks in this period"}
          description={
            search
              ? "Try a different search keyword."
              : "Adjust your date range or filters to see task rows."
          }
        />
      ) : (
        <>
          {/* Mobile / Tablet Card View (< lg) */}
          <div className="divide-y divide-border lg:hidden">
            {filteredTasks.map((task, idx) => {
              const assignees: string[] = Array.isArray(task.assignees)
                ? task.assignees
                : [];
              return (
                <div
                  key={task.id || task.taskId || idx}
                  className="space-y-2.5 p-4"
                >
                  <p className="break-words text-sm font-semibold text-foreground">
                    {task.title}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant="secondary"
                      className={`text-[11px] ${STATUS_BADGE_CLASS[task.status] || ""}`}
                    >
                      {task.status}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={`text-[11px] ${PRIORITY_BADGE_CLASS[task.priority] || ""}`}
                    >
                      {task.priority}
                    </Badge>
                    {task.team && (
                      <Badge variant="outline" className="text-[11px]">
                        {task.team}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">
                      {assignees.length > 0
                        ? assignees.join(", ")
                        : "Unassigned"}
                    </span>
                    <span className="tabular-nums">
                      Due: {task.dueDate || "—"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                    {Number(task.daysOverdue) > 0 ? (
                      <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5" />
                        {task.daysOverdue} days overdue
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        On time
                      </span>
                    )}
                    <span className="text-muted-foreground">
                      {Number(task.timeTaken) > 0
                        ? `${task.timeTaken} days taken`
                        : "—"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table (lg+) */}
          <TableShell className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>Task Title</TableHead>
                  <TableHead>
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" /> Assignee(s)
                    </span>
                  </TableHead>
                  <TableHead>Team</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" /> Due
                    </span>
                  </TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead>Overdue</TableHead>
                  <TableHead>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" /> Time
                    </span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredTasks.map((task, idx) => {
                  const assignees: string[] = Array.isArray(task.assignees)
                    ? task.assignees
                    : [];
                  return (
                    <TableRow key={task.id || task.taskId || idx}>
                      <TableCell className="max-w-[260px]">
                        <div
                          className="truncate font-medium text-foreground"
                          title={task.title}
                        >
                          {task.title}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate text-xs text-muted-foreground">
                        {assignees.length > 0
                          ? assignees.join(", ")
                          : "Unassigned"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {task.team || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="secondary"
                          className={`text-[11px] whitespace-nowrap ${STATUS_BADGE_CLASS[task.status] || ""}`}
                        >
                          {task.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={`text-[11px] ${PRIORITY_BADGE_CLASS[task.priority] || ""}`}
                        >
                          {task.priority}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {task.dueDate || "—"}
                      </TableCell>
                      <TableCell className="text-xs text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                        {task.completedDate || "—"}
                      </TableCell>
                      <TableCell className="text-xs tabular-nums whitespace-nowrap">
                        {Number(task.daysOverdue) > 0 ? (
                          <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                            <AlertCircle className="h-3.5 w-3.5" />
                            {task.daysOverdue}d
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            On time
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {Number(task.timeTaken) > 0 ? `${task.timeTaken}d` : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableShell>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:px-5">
            <span>
              Showing{" "}
              <strong className="text-foreground tabular-nums">
                {filteredTasks.length}
              </strong>{" "}
              of{" "}
              <strong className="text-foreground tabular-nums">
                {tasks.length}
              </strong>{" "}
              unique tasks
            </span>
          </div>
        </>
      )}
    </SurfaceCard>
  );
};

export default React.memo(TaskDetailsTable);
