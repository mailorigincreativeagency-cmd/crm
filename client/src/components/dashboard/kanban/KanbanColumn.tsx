// components/dashboard/kanban/KanbanColumn.tsx
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { TaskCard } from "./TaskCard";
import { ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { KanbanTask } from "@/services/kanban.service";
import {
  TASK_STATUS_ACCENT_BORDERS,
  TASK_STATUS_DOT_COLORS,
} from "../shared";

interface KanbanColumnProps {
  team: string;
  status: string;
  tasks: KanbanTask[];
  totalCount?: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  colorClass: string;
  onTaskClick: (task: KanbanTask) => void;
  isCollapsedByDefault?: boolean;
}

export function KanbanColumn({
  team,
  status,
  tasks,
  totalCount,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  onTaskClick,
  isCollapsedByDefault = false,
}: KanbanColumnProps) {
  const [isCollapsed, setIsCollapsed] = useState(isCollapsedByDefault);

  const droppableId = `${team}::${status}`;
  const displayTotal = totalCount ?? tasks.length;

  const { setNodeRef, isOver } = useDroppable({
    id: droppableId,
    data: {
      type: "column",
      team,
      status,
    },
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border border-t-2 bg-muted/30 transition-colors motion-reduce:transition-none",
        TASK_STATUS_ACCENT_BORDERS[status] || "border-t-border",
        isCollapsed ? "h-fit" : "max-h-[460px] sm:h-[520px] sm:max-h-[520px]",
        isOver
          ? "border-primary bg-primary/5 ring-2 ring-primary/25"
          : "border-border",
      )}
    >
      {/* Fixed Accessible Header */}
      <button
        type="button"
        onClick={() => setIsCollapsed(!isCollapsed)}
        aria-expanded={!isCollapsed}
        className="flex min-h-[48px] shrink-0 cursor-pointer select-none items-center justify-between gap-2 border-b border-border bg-card px-3.5 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none sm:min-h-[44px]"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              TASK_STATUS_DOT_COLORS[status] || "bg-muted-foreground",
            )}
          />
          <span className="truncate text-sm font-semibold text-foreground">
            {status}
          </span>
          <span
            className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums"
            title={
              hasMore
                ? `Showing ${tasks.length} of ${displayTotal}`
                : `${displayTotal} tasks`
            }
          >
            {displayTotal}
          </span>
        </div>
        <span className="shrink-0 text-muted-foreground">
          {isCollapsed ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronUp className="h-4 w-4" />
          )}
        </span>
      </button>

      {/* Scrollable Task List */}
      {!isCollapsed && (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5 sm:p-3">
          <SortableContext
            items={tasks.map((t) => t.id)}
            strategy={verticalListSortingStrategy}
          >
            {tasks.length === 0 ? (
              <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground sm:h-28 sm:text-sm">
                Drop tasks here
              </div>
            ) : (
              <>
                {tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    team={team}
                    onClick={onTaskClick}
                  />
                ))}
                {hasMore && onLoadMore && (
                  <div className="pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isLoadingMore}
                      onClick={(e) => {
                        e.stopPropagation();
                        onLoadMore();
                      }}
                      className="min-h-[44px] w-full cursor-pointer text-xs sm:h-8 sm:min-h-0"
                    >
                      {isLoadingMore ? (
                        <>
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                          Loading...
                        </>
                      ) : (
                        `Load more (${Math.max(0, displayTotal - tasks.length)} left)`
                      )}
                    </Button>
                  </div>
                )}
              </>
            )}
          </SortableContext>
        </div>
      )}
    </div>
  );
}
