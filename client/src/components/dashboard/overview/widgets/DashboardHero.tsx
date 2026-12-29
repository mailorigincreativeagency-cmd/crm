import { CalendarPlus, Info, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { DashboardRange } from "@/services/dashboard.service";

interface DashboardHeroProps {
  userName: string;
  roleName: string;
  workspaceName: string;
  timezone: string;
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
  canCreateTask: boolean;
  canCreateEvent: boolean;
  onNewTask: () => void;
  onNewEvent: () => void;
}

function getGreeting(timeZone: string): string {
  try {
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      timeZone: timeZone || "UTC",
      hour: "2-digit",
      hour12: false,
    }).format(new Date());
    const hour = parseInt(hourStr, 10);
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  } catch {
    return "Welcome back";
  }
}

function formatDateInTz(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "UTC",
      weekday: "long",
      month: "long",
      day: "numeric",
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString();
  }
}

const RANGE_OPTIONS: { value: DashboardRange; label: string }[] = [
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
];

export function DashboardHero({
  userName,
  roleName,
  workspaceName,
  timezone,
  range,
  onRangeChange,
  canCreateTask,
  canCreateEvent,
  onNewTask,
  onNewEvent,
}: DashboardHeroProps) {
  const firstName = (userName || "there").trim().split(/\s+/)[0];

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-br from-indigo-600/10 via-card to-emerald-500/10 dark:from-indigo-500/15 dark:via-card dark:to-emerald-500/10 p-4 sm:p-5 lg:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{formatDateInTz(timezone)}</span>
              <span>·</span>
              <span className="font-medium text-foreground/80">
                {workspaceName}
              </span>
              {roleName && (
                <Badge
                  variant="secondary"
                  className="text-[11px] font-medium px-2 py-0"
                >
                  {roleName}
                </Badge>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
              {getGreeting(timezone)}, {firstName}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Your tasks, events, and updates in{" "}
              <span className="font-medium text-foreground/80">{timezone}</span>.
            </p>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-border/60 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {canCreateTask && (
              <Button
                size="sm"
                onClick={onNewTask}
                className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                New Task
              </Button>
            )}
            {canCreateEvent && (
              <Button
                size="sm"
                variant="outline"
                onClick={onNewEvent}
                className="gap-1.5"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                New Event
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground font-medium">
              Range:
            </span>
            <div
              className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5"
              role="tablist"
              aria-label="Date range filter"
            >
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  role="tab"
                  aria-selected={range === opt.value}
                  onClick={() => onRangeChange(opt.value)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    range === opt.value
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-start sm:items-center gap-2 text-[11px] sm:text-xs text-muted-foreground px-1">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 sm:mt-0 text-indigo-500" />
        <span>
          Date range (<strong className="text-foreground">{range}</strong>) updates:{" "}
          <strong className="text-foreground">Completed KPI</strong> and{" "}
          <strong className="text-foreground">Completed Tasks Trend</strong>. My
          Day, Overdue, and Team Status always reflect current status.
        </span>
      </div>
    </div>
  );
}
