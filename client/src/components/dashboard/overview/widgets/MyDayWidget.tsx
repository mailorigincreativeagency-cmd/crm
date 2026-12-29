import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  CornerDownRight,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import type {
  MyDayEventItem,
  MyDayResponse,
  OverdueTaskItem,
} from "@/services/dashboard.service";
import { WidgetEmpty, WidgetError, WidgetSkeleton } from "./WidgetStates";

interface MyDayWidgetProps {
  data: MyDayResponse | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenTask: (taskId: string) => void;
  onOpenEvent: (eventId: string) => void;
  activeTabOverride?: "all" | "overdue" | "today" | "events" | null;
  onTabChange?: (tab: "all" | "overdue" | "today" | "events") => void;
}

const PRIORITY_STYLE: Record<string, string> = {
  Urgent: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
  High: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  Medium: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
  Low: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
};

function TaskRow({
  item,
  isOverdue,
  onClick,
}: {
  item: OverdueTaskItem;
  isOverdue: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left flex items-start justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
        isOverdue
          ? "border-rose-500/25 bg-rose-500/5 hover:bg-rose-500/10"
          : "border-border/70 bg-background/60 hover:bg-muted/60"
      }`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {item.isSubtask && (
            <Badge
              variant="outline"
              className="gap-1 text-[10px] px-1.5 py-0 border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
            >
              <CornerDownRight className="h-2.5 w-2.5" />
              Sub-task
            </Badge>
          )}
          <span className="text-sm font-medium text-foreground break-words">
            {item.title}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
          {isOverdue ? (
            <span className="font-semibold text-rose-600 dark:text-rose-400">
              {item.daysOverdue === 1 ? "1 day overdue" : `${item.daysOverdue} days overdue`}
              {" · "}
              {item.dueDate}
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" />
              Due today ({item.dueDate})
            </span>
          )}
          {item.canViewParent && item.parentTitle && (
            <span className="truncate max-w-[200px]">
              Parent: {item.parentTitle}
            </span>
          )}
          <Badge
            variant="outline"
            className={`text-[10px] px-1.5 py-0 ${PRIORITY_STYLE[item.priority] || ""}`}
          >
            {item.priority}
          </Badge>
        </div>
      </div>

      {item.assigneeDetails.length > 0 && (
        <div className="flex -space-x-1.5 shrink-0 pt-0.5">
          {item.assigneeDetails.slice(0, 3).map((a) => (
            <UserAvatar
              key={a.id}
              name={a.name}
              avatar={a.avatar}
              size="xs"
              className="ring-2 ring-card"
            />
          ))}
          {item.assigneeDetails.length > 3 && (
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-[10px] font-semibold ring-2 ring-card">
              +{item.assigneeDetails.length - 3}
            </span>
          )}
        </div>
      )}
    </button>
  );
}

function EventRow({
  event,
  onClick,
}: {
  event: MyDayEventItem;
  onClick: () => void;
}) {
  const timeLabel = event.isAllDay
    ? "All day"
    : event.startTime && event.endTime
      ? `${event.startTime}–${event.endTime}`
      : event.startTime || "Scheduled";

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left flex items-start justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/8 hover:bg-violet-500/14 px-3 py-2.5 transition-colors cursor-pointer"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant="outline"
            className="gap-1 text-[10px] px-1.5 py-0 border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300"
          >
            <CalendarClock className="h-2.5 w-2.5" />
            Event
          </Badge>
          <span className="text-sm font-medium text-foreground break-words">
            {event.title}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <span>{timeLabel}</span>
          {event.inviteeCount > 0 && (
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3" />
              {event.inviteeCount} invitee{event.inviteeCount === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

export function MyDayWidget({
  data,
  isLoading,
  error,
  onRetry,
  onOpenTask,
  onOpenEvent,
  activeTabOverride,
  onTabChange,
}: MyDayWidgetProps) {
  const [localTab, setLocalTab] = useState<"all" | "overdue" | "today" | "events">("all");
  const tab = activeTabOverride ?? localTab;
  const setTab = (next: "all" | "overdue" | "today" | "events") => {
    setLocalTab(next);
    onTabChange?.(next);
  };

  return (
    <Card id="dashboard-my-day" className="border-border/70 bg-card flex flex-col">
      <CardHeader className="pb-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <CheckCircle2 className="h-4.5 w-4.5 text-indigo-500" />
              My Day
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Overdue first · tasks, sub-tasks &amp; events (not affected by range)
            </p>
          </div>
          {data && (
            <Badge
              variant="outline"
              className="text-[11px] font-medium tabular-nums"
            >
              {data.timezone}
            </Badge>
          )}
        </div>

        {data && (
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="My Day filter">
            {[
              { id: "all", label: "All", count: data.counts.overdue + data.counts.dueToday + data.counts.events },
              { id: "overdue", label: "Overdue", count: data.counts.overdue, alert: data.counts.overdue > 0 },
              { id: "today", label: "Due Today", count: data.counts.dueToday },
              { id: "events", label: "Events", count: data.counts.events },
            ].map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id as any)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                  tab === t.id
                    ? "bg-foreground text-background border-foreground"
                    : t.alert
                      ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/15"
                      : "bg-muted/60 text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {t.label}
                <span className="tabular-nums text-[10px] opacity-85">{t.count}</span>
              </button>
            ))}
          </div>
        )}
      </CardHeader>

      <CardContent className="flex-1 min-h-0">
        {isLoading ? (
          <WidgetSkeleton rows={4} />
        ) : error || !data ? (
          <WidgetError message={error || "Could not load My Day."} onRetry={onRetry} />
        ) : (
          <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
            {/* Overdue grouped at top (Decision #4) */}
            {(tab === "all" || tab === "overdue") && data.overdue.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Overdue ({data.counts.overdue})
                    {data.counts.subtasksInOverdue > 0 && (
                      <span className="font-normal normal-case text-muted-foreground">
                        · {data.counts.subtasksInOverdue} sub-task{data.counts.subtasksInOverdue === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                  {data.hasMoreOverdue && (
                    <Link
                      to="/dashboard/tasks?due=overdue"
                      className="inline-flex items-center gap-1 font-medium normal-case text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      View all {data.counts.overdue}
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>
                <div className="space-y-2">
                  {data.overdue.map((item) => (
                    <TaskRow
                      key={item.id}
                      item={item}
                      isOverdue
                      onClick={() => onOpenTask(item.id)}
                    />
                  ))}
                  {data.hasMoreOverdue && (
                    <Link
                      to="/dashboard/tasks?due=overdue"
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    >
                      View all {data.counts.overdue} overdue tasks
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            )}

            {/* Events today */}
            {(tab === "all" || tab === "events") && data.events.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Today&apos;s Events ({data.events.length})
                </div>
                <div className="space-y-2">
                  {data.events.map((ev) => (
                    <EventRow
                      key={ev.id}
                      event={ev}
                      onClick={() => onOpenEvent(ev.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Due Today */}
            {(tab === "all" || tab === "today") && data.dueToday.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" />
                  Due Today ({data.dueToday.length})
                  {data.counts.subtasksInDueToday > 0 && (
                    <span className="font-normal normal-case">
                      · {data.counts.subtasksInDueToday} sub-task{data.counts.subtasksInDueToday === 1 ? "" : "s"}
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {data.dueToday.map((item) => (
                    <TaskRow
                      key={item.id}
                      item={item}
                      isOverdue={false}
                      onClick={() => onOpenTask(item.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Empty state per active tab */}
            {tab === "all" &&
              data.overdue.length === 0 &&
              data.dueToday.length === 0 &&
              data.events.length === 0 && (
                <WidgetEmpty
                  message="Your day is clear"
                  hint="No overdue tasks, due-today items, or events scheduled today."
                />
              )}
            {tab === "overdue" && data.overdue.length === 0 && (
              <WidgetEmpty
                message="No overdue tasks"
                hint="Everything visible to you is on track."
              />
            )}
            {tab === "today" && data.dueToday.length === 0 && (
              <WidgetEmpty
                message="Nothing due today"
                hint="You have no open tasks due today."
              />
            )}
            {tab === "events" && data.events.length === 0 && (
              <WidgetEmpty
                message="No events today"
                hint="Create a private event from Quick Actions above."
              />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
