// components/dashboard/kanban/KanbanBoard.tsx
import { useState, useEffect, useCallback } from "react";
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  rectIntersection,
  PointerSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragStartEvent,
  type DragEndEvent,
  MouseSensor,
  TouchSensor,
} from "@dnd-kit/core";
import { AddTaskModal } from "../mytask/AddTaskModal";
import { KanbanColumn } from "./KanbanColumn";
import { TaskCard } from "./TaskCard";
import { StatusColors } from "../overview/components/ActiveTaskQueue";
import { TaskDetailModal } from "./TaskDetailModal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  ChevronDown,
  ChevronRight,
  Columns3,
  Loader2,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  FilterField,
  LoadingState,
  PageHeader,
  SearchInput,
  SurfaceCard,
} from "../shared";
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
import {
  kanbanService,
  type KanbanBoard,
  type KanbanBoardMeta,
  type KanbanTask,
} from "@/services/kanban.service";

const statuses = [
  "Todo",
  "In progress",
  "On Hold",
  "Done",
  "Cancelled",
] as const;

const PER_COLUMN_PAGE_SIZE = 25;

export default function KanbanBoard() {
  const [board, setBoard] = useState<KanbanBoard>({});
  const [boardMeta, setBoardMeta] = useState<KanbanBoardMeta>({
    perColumn: PER_COLUMN_PAGE_SIZE,
    columnTotals: {},
    hasMore: {},
    teamTotals: {},
    teamIds: {},
    loadedTeams: [],
    totalTasks: 0,
  });
  const [expandedTeams, setExpandedTeams] = useState<Record<string, boolean>>({});
  const [loadingTeams, setLoadingTeams] = useState<Record<string, boolean>>({});
  const [loadingMoreCols, setLoadingMoreCols] = useState<Record<string, boolean>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedPriority, setSelectedPriority] = useState("All");
  const [selectedTeam, setSelectedTeam] = useState("All Teams");
  const [teamsList, setTeamsList] = useState<{ id: string; name: string }[]>(
    [],
  );

  const [selectedTaskForDetail, setSelectedTaskForDetail] =
    useState<KanbanTask | null>(null);
  const [editingTask, setEditingTask] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // ✅ Active task for smooth DragOverlay
  const [activeTask, setActiveTask] = useState<KanbanTask | null>(null);
  // ✅ Warn-on-complete when dragging parent task with open sub-tasks to Done
  const [pendingDoneMove, setPendingDoneMove] = useState<{
    taskId: string;
    taskTitle: string;
    openCount: number;
    targetTeam?: string;
    newStatus: string;
  } | null>(null);

  // Debounce server-side search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Fetch teams list ONCE for filter & AddTaskModal dropdowns
  useEffect(() => {
    const fetchTeams = async () => {
      try {
        const response = await apiClient.get("/tasks/teams");
        if (response.data.success) {
          setTeamsList(response.data.data || []);
        }
      } catch (error) {
        console.error("Failed to fetch teams:", error);
      }
    };
    void fetchTeams();
  }, []);

  // ✅ Fetch paginated board data (lazyTeams=true loads only first visible team; rest load when expanded)
  const fetchBoard = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const selectedTeamObj =
        selectedTeam !== "All Teams"
          ? teamsList.find((t) => t.name === selectedTeam)
          : undefined;
      const teamIdParam =
        selectedTeam === "No Team"
          ? "__NO_TEAM__"
          : selectedTeamObj?.id ??
            (selectedTeam !== "All Teams"
              ? boardMeta.teamIds?.[selectedTeam] || undefined
              : undefined);

      const { board: data, meta } = await kanbanService.getBoardPaginated({
        search: debouncedSearch,
        priority: selectedPriority,
        teamId: teamIdParam,
        perColumn: PER_COLUMN_PAGE_SIZE,
        lazyTeams: selectedTeam === "All Teams",
        statuses,
      });
      setBoard(data);
      setBoardMeta(meta);
      // Mark ONLY the loaded team(s) as expanded; collapsed teams show exact totals and load on open
      const initialExpanded: Record<string, boolean> = {};
      for (const name of meta.loadedTeams || Object.keys(data)) {
        initialExpanded[name] = true;
      }
      setExpandedTeams(initialExpanded);
    } catch (error: any) {
      console.error("Failed to fetch kanban board:", error);
      const msg =
        error?.response?.data?.error ||
        "Could not load the Kanban board. Please try again.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, selectedPriority, selectedTeam, teamsList]);

  useEffect(() => {
    void fetchBoard();
  }, [fetchBoard]);

  // Expand/collapse a team card; if opening a team not yet loaded, fetch its 25-per-column slice
  const handleToggleTeam = useCallback(
    async (teamName: string) => {
      const currentlyOpen = Boolean(expandedTeams[teamName]);
      if (currentlyOpen) {
        setExpandedTeams((prev) => ({ ...prev, [teamName]: false }));
        return;
      }
      setExpandedTeams((prev) => ({ ...prev, [teamName]: true }));

      const alreadyLoaded =
        (boardMeta.loadedTeams || []).includes(teamName) ||
        Boolean(board[teamName]);
      if (alreadyLoaded || loadingTeams[teamName]) return;

      const rawId = boardMeta.teamIds?.[teamName];
      const fallbackId = teamsList.find((t) => t.name === teamName)?.id;
      const teamIdParam =
        teamName === "No Team" || rawId === null
          ? "__NO_TEAM__"
          : rawId || fallbackId;
      if (!teamIdParam) return;

      setLoadingTeams((prev) => ({ ...prev, [teamName]: true }));
      try {
        const res = await kanbanService.getBoardPaginated({
          search: debouncedSearch,
          priority: selectedPriority,
          teamId: teamIdParam,
          perColumn: PER_COLUMN_PAGE_SIZE,
          statuses,
        });
        setBoard((prev) => ({
          ...prev,
          [teamName]: res.board[teamName] || {},
        }));
        setBoardMeta((prev) => ({
          ...prev,
          columnTotals: {
            ...prev.columnTotals,
            [teamName]:
              res.meta.columnTotals[teamName] ||
              prev.columnTotals[teamName] ||
              {},
          },
          hasMore: {
            ...prev.hasMore,
            [teamName]:
              res.meta.hasMore[teamName] || prev.hasMore[teamName] || {},
          },
          teamTotals: {
            ...prev.teamTotals,
            ...(res.meta.teamTotals[teamName] !== undefined
              ? { [teamName]: res.meta.teamTotals[teamName] }
              : {}),
          },
          loadedTeams: Array.from(
            new Set([...(prev.loadedTeams || []), teamName]),
          ),
        }));
      } catch (err: any) {
        setExpandedTeams((prev) => ({ ...prev, [teamName]: false }));
        toast.error(err?.response?.data?.error || "Failed to load team board");
      } finally {
        setLoadingTeams((prev) => ({ ...prev, [teamName]: false }));
      }
    },
    [
      board,
      boardMeta.loadedTeams,
      boardMeta.teamIds,
      debouncedSearch,
      expandedTeams,
      loadingTeams,
      selectedPriority,
      teamsList,
    ],
  );

  // Load next 25 cards for a single column on demand
  const handleLoadMoreColumn = useCallback(
    async (teamName: string, status: string) => {
      const colKey = `${teamName}::${status}`;
      if (loadingMoreCols[colKey]) return;
      const currentTasks = board[teamName]?.[status] || [];
      const teamObj = teamsList.find((t) => t.name === teamName);
      setLoadingMoreCols((prev) => ({ ...prev, [colKey]: true }));
      try {
        const res = await kanbanService.getColumnTasks({
          team: teamName,
          teamId: teamName === "No Team" ? "__NO_TEAM__" : teamObj?.id,
          status,
          offset: currentTasks.length,
          limit: PER_COLUMN_PAGE_SIZE,
          search: debouncedSearch,
          priority: selectedPriority,
        });
        setBoard((prev) => {
          const next = structuredClone(prev);
          if (!next[teamName]) next[teamName] = {};
          const existing = next[teamName][status] || [];
          const existingIds = new Set(existing.map((t) => t.id));
          const uniqueNew = res.tasks.filter((t) => !existingIds.has(t.id));
          next[teamName][status] = [...existing, ...uniqueNew];
          return next;
        });
        setBoardMeta((prev) => ({
          ...prev,
          columnTotals: {
            ...prev.columnTotals,
            [teamName]: {
              ...(prev.columnTotals[teamName] || {}),
              [status]: res.total,
            },
          },
          hasMore: {
            ...prev.hasMore,
            [teamName]: {
              ...(prev.hasMore[teamName] || {}),
              [status]: res.hasMore,
            },
          },
        }));
      } catch (err: any) {
        toast.error(err?.response?.data?.error || "Failed to load more tasks");
      } finally {
        setLoadingMoreCols((prev) => ({ ...prev, [colKey]: false }));
      }
    },
    [board, debouncedSearch, loadingMoreCols, selectedPriority, teamsList],
  );

  // Team filter options stay stable even when filtering or lazy-loading teams
  const allKnownTeams = Array.from(
    new Set([
      ...Object.keys(boardMeta.teamTotals),
      ...Object.keys(board),
    ]),
  ).sort((a, b) => a.localeCompare(b));

  const filterTeamNames = Array.from(
    new Set([...teamsList.map((t) => t.name), ...allKnownTeams]),
  );

  // ✅ Filter teams based on selection
  const teams =
    selectedTeam === "All Teams"
      ? allKnownTeams
      : allKnownTeams.filter((t) => t === selectedTeam);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 200, // Press & hold 200ms to drag
        tolerance: 5, // Allow slight finger movement without canceling
      },
    }),
  );

  // ✅ Prefer pointerWithin for accurate column detection, fall back to rectIntersection
  const collisionDetection: CollisionDetection = (args) => {
    const pointerCollisions = pointerWithin(args);
    if (pointerCollisions.length > 0) return pointerCollisions;
    return rectIntersection(args);
  };

  const handleDragStart = (event: DragStartEvent) => {
    const task = event.active.data.current?.task as KanbanTask | undefined;
    if (task) setActiveTask(task);
  };

  const executeBoardMove = async (
    taskId: string,
    targetTeam: string | undefined,
    newStatus: string,
  ) => {
    let sourceTeamFound: string | null = null;
    let sourceStatusFound: string | null = null;
    let finalTeamFound: string | null = null;

    setBoard((prevBoard) => {
      const newBoard = structuredClone(prevBoard);
      for (const team of Object.keys(newBoard)) {
        for (const status of Object.keys(newBoard[team] || {})) {
          const taskIndex = newBoard[team][status]?.findIndex(
            (t: any) => t.id === taskId,
          );
          if (taskIndex !== undefined && taskIndex !== -1) {
            sourceTeamFound = team;
            sourceStatusFound = status;
            const [movedTask] = newBoard[team][status].splice(taskIndex, 1);
            const finalTeam = targetTeam || team;
            finalTeamFound = finalTeam;
            if (!newBoard[finalTeam]) newBoard[finalTeam] = {};
            if (!newBoard[finalTeam][newStatus]) {
              newBoard[finalTeam][newStatus] = [];
            }
            newBoard[finalTeam][newStatus].unshift({
              ...movedTask,
              status: newStatus,
            });
            return newBoard;
          }
        }
      }
      return newBoard;
    });

    if (sourceTeamFound && sourceStatusFound && finalTeamFound) {
      const sTeam = sourceTeamFound;
      const sStatus = sourceStatusFound;
      const dTeam = finalTeamFound;
      setBoardMeta((prev) => {
        const nextTotals = structuredClone(prev.columnTotals);
        const nextTeamTotals = { ...prev.teamTotals };
        if (nextTotals[sTeam]?.[sStatus] !== undefined) {
          nextTotals[sTeam][sStatus] = Math.max(0, nextTotals[sTeam][sStatus] - 1);
        }
        if (!nextTotals[dTeam]) nextTotals[dTeam] = {};
        nextTotals[dTeam][newStatus] = (nextTotals[dTeam][newStatus] || 0) + 1;
        if (sTeam !== dTeam) {
          nextTeamTotals[sTeam] = Math.max(0, (nextTeamTotals[sTeam] || 0) - 1);
          nextTeamTotals[dTeam] = (nextTeamTotals[dTeam] || 0) + 1;
        }
        return {
          ...prev,
          columnTotals: nextTotals,
          teamTotals: nextTeamTotals,
        };
      });
    }

    try {
      const res = await kanbanService.moveTask(taskId, newStatus);
      if (res?.warning) {
        toast.warning(res.warning);
      } else {
        toast.success(`Task moved to ${newStatus}`);
      }
    } catch (error: any) {
      console.error("Failed to move task:", error);
      toast.error(error?.response?.data?.error || "Failed to move task");
      fetchBoard();
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveTask(null);

    if (!over || active.id === over.id) return;

    const taskId = String(active.id);
    const overData = over.data.current;

    let targetTeam: string | undefined;
    let newStatus: string | undefined;

    if (overData?.type === "column") {
      targetTeam = overData.team;
      newStatus = overData.status;
    } else if (overData?.type === "task") {
      targetTeam = overData.team;
      newStatus = overData.status;
    } else {
      // Fallback if dropped on a raw droppableId ("Team::Status")
      const [teamPart, statusPart] = String(over.id).split("::");
      targetTeam = teamPart;
      newStatus = statusPart;
    }

    if (!newStatus || !statuses.includes(newStatus as any)) return;

    const sourceStatus = active.data.current?.status;
    const sourceTeam = active.data.current?.team;

    // Skip API call if dropped back in the same column
    if (sourceStatus === newStatus && sourceTeam === targetTeam) return;

    // Rule #5: Warn (never block) when moving a parent task to Done with open sub-tasks
    const draggedTask = active.data.current?.task as KanbanTask | undefined;
    if (
      newStatus === "Done" &&
      draggedTask?.subtaskProgress &&
      draggedTask.subtaskProgress.open > 0
    ) {
      setPendingDoneMove({
        taskId,
        taskTitle: draggedTask.title,
        openCount: draggedTask.subtaskProgress.open,
        targetTeam,
        newStatus,
      });
      return;
    }

    await executeBoardMove(taskId, targetTeam, newStatus);
  };

  // ✅ New Task
  const handleAddTask = async (newTask: any): Promise<any> => {
    try {
      const response = await apiClient.post("/tasks", {
        title: newTask.title,
        description: newTask.description || "",
        priority: newTask.priority || "Medium",
        status: newTask.status || "In progress",
        teamId: newTask.teamId || newTask.selectTeam || null,
        assigneeIds: newTask.assigneeIds || newTask.selectMember || [],
        dueDate: newTask.dueDate || null,
      });

      if (response.data.success) {
        toast.success("Task created successfully");
        setIsModalOpen(false);
        await fetchBoard();
        return { success: true };
      }
    } catch (error: any) {
      console.error("Failed to create task:", error);
      toast.error(error.response?.data?.error || "Failed to create task");
      throw error;
    }
  };

  // ✅ Edit Task
  const handleSaveEdit = async (updatedTask: any): Promise<any> => {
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
          toast.success("Task updated successfully");
        }
        setEditingTask(null);
        setIsModalOpen(false);
        await fetchBoard();
        return { success: true };
      }
    } catch (error: any) {
      console.error("Failed to update task:", error);
      toast.error(error.response?.data?.error || "Failed to update task");
      throw error;
    }
  };

  // ✅ Map assignee NAMES to IDs before passing to modal
  const handleEditFromDetail = (task: KanbanTask) => {
    setSelectedTaskForDetail(null);
    setEditingTask({
      ...task,
      selectTeam: task.teamId || task.teamName || "",
      // ✅ Pass names - AddTaskModal will map to IDs internally
      selectMember: task.assignees || [],
    });
    setIsModalOpen(true);
  };

  const handleCloseEdit = () => {
    setEditingTask(null);
    setIsModalOpen(false);
  };

  const activeFiltersCount =
    (searchTerm ? 1 : 0) +
    (selectedTeam !== "All Teams" ? 1 : 0) +
    (selectedPriority !== "All" ? 1 : 0);

  const clearBoardFilters = () => {
    setSelectedTeam("All Teams");
    setSelectedPriority("All");
    setSearchTerm("");
  };

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
      <PageHeader
        title="Kanban Board"
        badge={
          boardMeta.totalTasks > 0
            ? `${boardMeta.totalTasks} tasks`
            : undefined
        }
        badgeTone="emerald"
        description="Visual workflow grouped by team. Drag cards to update status."
        actions={
          <Button
            onClick={() => {
              setEditingTask(null);
              setIsModalOpen(true);
            }}
            className="min-h-[44px] w-full cursor-pointer gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 sm:min-h-[36px] sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            <span>New Task</span>
          </Button>
        }
      />

      <AddTaskModal
        onAddTask={handleAddTask}
        onEditTask={handleSaveEdit}
        editingTask={editingTask}
        onCloseEdit={handleCloseEdit}
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        teams={teamsList}
      />

      <FilterBar onClear={clearBoardFilters} activeCount={activeFiltersCount}>
        <FilterField
          label="Search"
          className="basis-full sm:flex-1 sm:min-w-[220px]"
        >
          <SearchInput
            placeholder="Search tasks by title..."
            ariaLabel="Search kanban tasks"
            value={searchTerm}
            onChange={setSearchTerm}
          />
        </FilterField>

        <FilterField label="Team" className="sm:w-[190px]">
          <Select value={selectedTeam} onValueChange={setSelectedTeam}>
            <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
              <SelectValue placeholder="All Teams" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All Teams">All Teams</SelectItem>
              {filterTeamNames.map((team) => (
                <SelectItem key={team} value={team}>
                  {team}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Priority" className="sm:w-[165px]">
          <Select value={selectedPriority} onValueChange={setSelectedPriority}>
            <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
              <SelectValue placeholder="All Priorities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Priorities</SelectItem>
              <SelectItem value="Urgent">Urgent</SelectItem>
              <SelectItem value="High">High</SelectItem>
              <SelectItem value="Medium">Medium</SelectItem>
              <SelectItem value="Low">Low</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>
      </FilterBar>

      {isLoading ? (
        <LoadingState variant="board" />
      ) : fetchError ? (
        <SurfaceCard>
          <ErrorState
            title="Could not load board"
            message={fetchError}
            onRetry={() => void fetchBoard()}
          />
        </SurfaceCard>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveTask(null)}
        >
          <div className="space-y-4">
            {teams.length === 0 ? (
              <SurfaceCard>
                <EmptyState
                  icon={Columns3}
                  title={
                    activeFiltersCount > 0
                      ? "No matching tasks"
                      : "No tasks on the board yet"
                  }
                  description={
                    activeFiltersCount > 0
                      ? "Try adjusting your search or filters to view more teams."
                      : "Create a task to start organizing work across columns."
                  }
                  action={
                    activeFiltersCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={clearBoardFilters}
                        className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                      >
                        Clear filters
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
              </SurfaceCard>
            ) : (
              teams.map((team) => {
                const isTeamExpanded = Boolean(expandedTeams[team]);
                const isTeamLoading = Boolean(loadingTeams[team]);
                const totalForTeam =
                  boardMeta.teamTotals[team] ??
                  Object.values(board[team] || {}).flat().length;
                const isTeamLoaded =
                  (boardMeta.loadedTeams || []).includes(team) ||
                  Boolean(board[team]);

                return (
                  <SurfaceCard key={team} className="overflow-hidden">
                    <button
                      type="button"
                      onClick={() => void handleToggleTeam(team)}
                      aria-expanded={isTeamExpanded}
                      className="flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {isTeamExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        )}
                        <span className="truncate text-base font-semibold text-foreground sm:text-lg">
                          {team}
                        </span>
                        <span className="shrink-0 rounded-full bg-background px-2.5 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border tabular-nums">
                          {totalForTeam} {totalForTeam === 1 ? "task" : "tasks"}
                        </span>
                      </div>
                      {!isTeamExpanded && !isTeamLoaded && (
                        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                          Expand to load
                        </span>
                      )}
                      {isTeamLoading && (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
                      )}
                    </button>

                    {isTeamExpanded &&
                      (isTeamLoading ? (
                        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                          Loading {team} tasks...
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:gap-4 sm:p-4 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                          {statuses.map((status) => {
                            const columnTasks = board[team]?.[status] || [];
                            const colTotal =
                              boardMeta.columnTotals[team]?.[status] ??
                              columnTasks.length;
                            const colHasMore =
                              boardMeta.hasMore[team]?.[status] ?? false;
                            const colKey = `${team}::${status}`;
                            return (
                              <KanbanColumn
                                key={`${team}-${status}`}
                                team={team}
                                status={status}
                                tasks={columnTasks}
                                totalCount={colTotal}
                                hasMore={colHasMore}
                                isLoadingMore={Boolean(loadingMoreCols[colKey])}
                                onLoadMore={() =>
                                  void handleLoadMoreColumn(team, status)
                                }
                                colorClass={
                                  StatusColors[
                                    status as keyof typeof StatusColors
                                  ]
                                }
                                onTaskClick={setSelectedTaskForDetail}
                              />
                            );
                          })}
                        </div>
                      ))}
                  </SurfaceCard>
                );
              })
            )}
          </div>

          <DragOverlay>
            {activeTask ? (
              <TaskCard task={activeTask} onClick={() => {}} isOverlay />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <TaskDetailModal
        task={selectedTaskForDetail}
        open={!!selectedTaskForDetail}
        onClose={() => setSelectedTaskForDetail(null)}
        onEdit={handleEditFromDetail}
        onTaskChanged={fetchBoard}
      />

      <AlertDialog
        open={!!pendingDoneMove}
        onOpenChange={(open) => {
          if (!open) setPendingDoneMove(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Open sub-tasks remaining</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDoneMove ? (
                <>
                  &ldquo;{pendingDoneMove.taskTitle}&rdquo; still has{" "}
                  <strong>
                    {pendingDoneMove.openCount} open sub-task
                    {pendingDoneMove.openCount === 1 ? "" : "s"}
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
                if (!pendingDoneMove) return;
                const move = pendingDoneMove;
                setPendingDoneMove(null);
                void executeBoardMove(
                  move.taskId,
                  move.targetTeam,
                  move.newStatus,
                );
              }}
            >
              Mark Done Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
