import React, { useEffect, useState, useCallback } from "react";
import {
  TrendingUp,
  TrendingDown,
  Clock,
  AlertTriangle,
  CheckCircle,
  Target,
  ListTodo,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import { Skeleton } from "@/components/ui/skeleton";
import { SurfaceCard, ErrorState } from "@/components/dashboard/shared";

interface KPICardsProps {
  dateRange: { from: Date; to: Date };
  selectedMember: string;
  selectedTeam: string;
  selectedStatus: string;
  selectedPriority: string;
  refreshKey?: number;
}

interface KPIData {
  totalTasks: number;
  completed: number;
  overdue: number;
  inProgress: number;
  onTimeCompletion: number;
  avgCompletionTime: number;
  previousTotalTasks: number;
  previousCompleted: number;
  previousOverdue: number;
  previousOnTime: number;
  previousAvgTime: number;
  tasksCreatedChange: number;
  tasksCompletedChange: number;
  overdueChange: number;
}

function DeltaPill({
  label,
  tone,
  direction,
}: {
  label: string;
  tone: "positive" | "negative" | "neutral";
  direction: "up" | "down" | "flat";
}) {
  const Icon = direction === "down" ? ArrowDownRight : ArrowUpRight;
  const colorClass =
    tone === "positive"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
      : tone === "negative"
        ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
        : "bg-muted text-muted-foreground";

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${colorClass}`}
    >
      {direction !== "flat" && <Icon className="h-3 w-3 shrink-0" />}
      {label}
    </span>
  );
}

const KPICards: React.FC<KPICardsProps> = ({
  dateRange,
  selectedMember,
  selectedTeam,
  selectedStatus,
  selectedPriority,
  refreshKey,
}) => {
  const [kpiData, setKpiData] = useState<KPIData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchKPI = useCallback(async () => {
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
        `/analytics/kpi?${params.toString()}`,
      );

      if (response.data?.success) {
        const d = response.data.data || {};
        setKpiData({
          totalTasks: Math.max(0, Number(d.totalTasks || 0)),
          completed: Math.max(0, Number(d.completed || 0)),
          overdue: Math.max(0, Number(d.overdue || 0)),
          inProgress: Math.max(0, Number(d.inProgress || 0)),
          // Use the real backend on-time completion metric (not plain completion %)
          onTimeCompletion: Math.max(
            0,
            Math.min(100, Number(d.onTimeCompletion || 0)),
          ),
          avgCompletionTime: Math.max(0, Number(d.avgCompletionTime || 0)),
          previousTotalTasks: Math.max(0, Number(d.previousTotalTasks || 0)),
          previousCompleted: Math.max(0, Number(d.previousCompleted || 0)),
          previousOverdue: Math.max(0, Number(d.previousOverdue || 0)),
          previousOnTime: Math.max(
            0,
            Math.min(100, Number(d.previousOnTime || 0)),
          ),
          previousAvgTime: Math.max(0, Number(d.previousAvgTime || 0)),
          tasksCreatedChange: Number(d.tasksCreatedChange || 0),
          tasksCompletedChange: Number(d.tasksCompletedChange || 0),
          overdueChange: Number(d.overdueChange || 0),
        });
      } else {
        setError("Failed to load KPI metrics.");
      }
    } catch (err) {
      console.error("Failed to fetch KPI:", err);
      setError("Could not load KPI metrics. Please try again.");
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
    void fetchKPI();
  }, [fetchKPI, refreshKey]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <SurfaceCard key={i} padding="md" className="space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-8 w-8 rounded-lg" />
            </div>
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-3 w-32" />
          </SurfaceCard>
        ))}
      </div>
    );
  }

  if (error || !kpiData) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load analytics summary"
          message={error || "No data returned from server."}
          onRetry={() => void fetchKPI()}
        />
      </SurfaceCard>
    );
  }

  const data = kpiData;
  const onTimeDelta = data.onTimeCompletion - data.previousOnTime;
  const avgTimeDelta = Number(
    (data.avgCompletionTime - data.previousAvgTime).toFixed(1),
  );
  const completionPct =
    data.totalTasks > 0
      ? Math.round((data.completed / data.totalTasks) * 100)
      : 0;

  const cards: Array<{
    key: string;
    title: string;
    value: string;
    subValue?: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    iconClass: string;
    iconBg: string;
    borderClass?: string;
    delta?: {
      label: string;
      tone: "positive" | "negative" | "neutral";
      direction: "up" | "down" | "flat";
    } | null;
    progressPct?: number;
  }> = [
    {
      key: "total",
      title: "Total Tasks",
      value: data.totalTasks.toLocaleString(),
      description: `Prev period: ${data.previousTotalTasks.toLocaleString()}`,
      icon: ListTodo,
      iconClass: "text-blue-600 dark:text-blue-400",
      iconBg: "bg-blue-500/10",
      delta:
        data.tasksCreatedChange !== 0
          ? {
              label: `${data.tasksCreatedChange > 0 ? "+" : ""}${data.tasksCreatedChange}%`,
              tone: "neutral",
              direction: data.tasksCreatedChange > 0 ? "up" : "down",
            }
          : null,
    },
    {
      key: "completed",
      title: "Completed",
      value: data.completed.toLocaleString(),
      subValue:
        data.totalTasks > 0 ? `/ ${data.totalTasks.toLocaleString()}` : undefined,
      description:
        data.totalTasks > 0
          ? `${completionPct}% done · Prev: ${data.previousCompleted}`
          : "No tasks in period",
      icon: CheckCircle,
      iconClass: "text-emerald-600 dark:text-emerald-400",
      iconBg: "bg-emerald-500/10",
      delta:
        data.tasksCompletedChange !== 0
          ? {
              label: `${data.tasksCompletedChange > 0 ? "+" : ""}${data.tasksCompletedChange}%`,
              tone: data.tasksCompletedChange > 0 ? "positive" : "negative",
              direction: data.tasksCompletedChange > 0 ? "up" : "down",
            }
          : null,
      progressPct: data.totalTasks > 0 ? completionPct : undefined,
    },
    {
      key: "overdue",
      title: "Overdue",
      value: data.overdue.toLocaleString(),
      description: `Prev period: ${data.previousOverdue.toLocaleString()}`,
      icon: AlertTriangle,
      iconClass:
        data.overdue > 0
          ? "text-rose-600 dark:text-rose-400"
          : "text-muted-foreground",
      iconBg: data.overdue > 0 ? "bg-rose-500/10" : "bg-muted",
      borderClass:
        data.overdue > 0 ? "border-rose-300/70 dark:border-rose-800/70" : undefined,
      delta:
        data.overdueChange !== 0
          ? {
              label: `${data.overdueChange > 0 ? "+" : ""}${data.overdueChange}%`,
              tone: data.overdueChange > 0 ? "negative" : "positive",
              direction: data.overdueChange > 0 ? "up" : "down",
            }
          : null,
    },
    {
      key: "onTime",
      title: "On-Time Rate",
      value: `${data.onTimeCompletion}%`,
      description: `Prev period: ${data.previousOnTime}%`,
      icon: onTimeDelta >= 0 ? TrendingUp : TrendingDown,
      iconClass:
        onTimeDelta >= 0
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-amber-600 dark:text-amber-400",
      iconBg: onTimeDelta >= 0 ? "bg-emerald-500/10" : "bg-amber-500/10",
      delta:
        data.previousTotalTasks > 0 && onTimeDelta !== 0
          ? {
              label: `${onTimeDelta > 0 ? "+" : ""}${onTimeDelta} pts`,
              tone: onTimeDelta > 0 ? "positive" : "negative",
              direction: onTimeDelta > 0 ? "up" : "down",
            }
          : null,
    },
    {
      key: "avgTime",
      title: "Avg. Completion",
      value: `${data.avgCompletionTime}d`,
      description: `Prev period: ${data.previousAvgTime}d`,
      icon: Clock,
      iconClass: "text-violet-600 dark:text-violet-400",
      iconBg: "bg-violet-500/10",
      delta:
        data.previousCompleted > 0 && avgTimeDelta !== 0
          ? {
              label: `${avgTimeDelta > 0 ? "+" : ""}${avgTimeDelta}d`,
              tone: avgTimeDelta < 0 ? "positive" : "negative",
              direction: avgTimeDelta > 0 ? "up" : "down",
            }
          : null,
    },
    {
      key: "inProgress",
      title: "In Progress",
      value: data.inProgress.toLocaleString(),
      description:
        data.inProgress === 0 ? "No active tasks" : "Currently being worked on",
      icon: Target,
      iconClass: "text-amber-600 dark:text-amber-400",
      iconBg: "bg-amber-500/10",
      delta: null,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <SurfaceCard
            key={card.key}
            padding="md"
            className={`flex flex-col justify-between gap-2.5 transition-shadow hover:shadow-md motion-reduce:transition-none ${card.borderClass || ""}`}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {card.title}
              </span>
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${card.iconBg}`}
              >
                <Icon className={`h-4 w-4 ${card.iconClass}`} />
              </div>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1 tabular-nums">
                <span className="text-2xl font-bold tracking-tight text-foreground">
                  {card.value}
                </span>
                {card.subValue && (
                  <span className="text-xs font-medium text-muted-foreground">
                    {card.subValue}
                  </span>
                )}
              </div>
              {card.delta && <DeltaPill {...card.delta} />}
            </div>

            <div className="space-y-1.5">
              {card.progressPct !== undefined && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-500 motion-reduce:transition-none"
                    style={{ width: `${card.progressPct}%` }}
                  />
                </div>
              )}
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {card.description}
              </p>
            </div>
          </SurfaceCard>
        );
      })}
    </div>
  );
};

export default React.memo(KPICards);
