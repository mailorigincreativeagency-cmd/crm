// components/dashboard/kanban/TaskCard.tsx
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Calendar } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";
import { isDueDateOverdue } from "@/utils/subtask";
import type { KanbanTask } from "@/services/kanban.service";
import { PriorityBadge, SubtaskProgressPill } from "../shared";

interface TaskCardProps {
  task: KanbanTask;
  team?: string;
  onClick: (task: KanbanTask) => void;
  isOverlay?: boolean;
}

export function TaskCard({
  task,
  team,
  onClick,
  isOverlay = false,
}: TaskCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    data: {
      type: "task",
      task,
      team: team || task.teamName,
      status: task.status,
    },
    disabled: isOverlay,
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const isOverdue = isDueDateOverdue(task.dueDate, task.status);

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);

  return (
    <div
      ref={isOverlay ? undefined : setNodeRef}
      style={isOverlay ? undefined : style}
      {...(isOverlay ? {} : attributes)}
      {...(isOverlay ? {} : listeners)}
      onClick={() => !isOverlay && onClick(task)}
      className={cn(
        "select-none rounded-xl border border-border bg-card p-3.5 shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
        isOverlay
          ? "rotate-[1.5deg] cursor-grabbing shadow-xl ring-2 ring-primary/50"
          : isDragging
            ? "border-dashed border-primary opacity-35"
            : "cursor-grab touch-pan-y hover:border-primary/40 hover:shadow-md active:cursor-grabbing",
      )}
    >
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <PriorityBadge priority={task.priority} />

        {task.status === "Cancelled" && (
          <span className="text-[11px] font-medium text-rose-500 line-through">
            Cancelled
          </span>
        )}
      </div>

      <h3
        className={cn(
          "mb-1.5 line-clamp-2 break-words text-sm font-semibold leading-snug text-foreground",
          task.status === "Cancelled" && "text-muted-foreground line-through",
        )}
      >
        {task.title}
      </h3>

      {task.description &&
        task.description.trim() !== "" &&
        task.description.trim().toLowerCase() !== "null" && (
          <p className="mb-2.5 line-clamp-2 break-words text-xs leading-relaxed text-muted-foreground">
            {task.description}
          </p>
        )}

      {task.subtaskProgress && task.subtaskProgress.total > 0 && (
        <div className="mb-2.5">
          <SubtaskProgressPill progress={task.subtaskProgress} compact />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
        <div
          className={cn(
            "flex shrink-0 items-center gap-1.5 whitespace-nowrap tabular-nums",
            isOverdue
              ? "font-semibold text-rose-600 dark:text-rose-400"
              : "text-muted-foreground",
          )}
        >
          <Calendar className="h-3.5 w-3.5 shrink-0" />
          <span>{task.dueDate || "No date"}</span>
        </div>

        <div className="flex shrink-0 -space-x-1.5">
          {task.assigneeDetails && task.assigneeDetails.length > 0 ? (
            <>
              {task.assigneeDetails.slice(0, 3).map((member) => (
                <UserAvatar
                  key={member.id}
                  name={member.name}
                  avatar={member.avatar}
                  size="sm"
                  className="border-2 border-card ring-1 ring-border"
                  fallbackClassName="bg-primary text-primary-foreground font-semibold"
                />
              ))}
              {task.assigneeDetails.length > 3 && (
                <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-medium text-muted-foreground">
                  +{task.assigneeDetails.length - 3}
                </div>
              )}
            </>
          ) : (
            <>
              {task.assignees.slice(0, 3).map((member, i) => (
                <div
                  key={`${member}-${i}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-primary text-[10px] font-semibold text-primary-foreground ring-1 ring-border"
                  title={member}
                >
                  {getInitials(member)}
                </div>
              ))}
              {task.assignees.length > 3 && (
                <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-medium text-muted-foreground">
                  +{task.assignees.length - 3}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
