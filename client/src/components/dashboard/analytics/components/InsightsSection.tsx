import React, { useEffect, useState, useCallback } from "react";
import {
  AlertTriangle,
  Clock,
  TrendingUp,
  Users,
  Target,
  Award,
  Lightbulb,
} from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import { Badge } from "@/components/ui/badge";
import {
  SurfaceCard,
  LoadingState,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";

interface Insight {
  id: string;
  type: "positive" | "warning" | "critical" | "info";
  title: string;
  description: string;
  impact: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface InsightsSectionProps {
  dateRange: { from: Date; to: Date };
  selectedMember: string;
  selectedTeam: string;
  selectedStatus: string;
  selectedPriority: string;
  refreshKey?: number;
}

const TONE_STYLES: Record<
  Insight["type"],
  { iconWrap: string; badgeClass: string; badgeLabel: string }
> = {
  positive: {
    iconWrap:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    badgeClass:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
    badgeLabel: "Positive",
  },
  warning: {
    iconWrap:
      "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
    badgeClass:
      "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    badgeLabel: "Watch",
  },
  critical: {
    iconWrap:
      "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
    badgeClass:
      "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
    badgeLabel: "Attention",
  },
  info: {
    iconWrap:
      "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300",
    badgeClass:
      "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
    badgeLabel: "Balance",
  },
};

export default function InsightsSection({
  dateRange,
  selectedMember,
  selectedTeam,
  selectedStatus,
  selectedPriority,
  refreshKey,
}: InsightsSectionProps) {
  const [insights, setInsights] = useState<Insight[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRealInsights = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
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
      const qs = params.toString();

      const [kpiRes, teamRes, chartsRes] = await Promise.all([
        apiClient.get(`/analytics/kpi?${qs}`),
        apiClient.get(`/analytics/team?${qs}`),
        apiClient.get(`/analytics/charts?${qs}`),
      ]);

      const kpi = kpiRes.data?.data || {};
      const members: any[] = teamRes.data?.success
        ? teamRes.data.data || []
        : [];
      const charts = chartsRes.data?.data || {};

      const next: Insight[] = [];
      const totalTasks = Number(kpi.totalTasks || 0);

      if (totalTasks > 0) {
        const onTime = Number(kpi.onTimeCompletion || 0);
        const prevOnTime = Number(kpi.previousOnTime || 0);
        const delta = onTime - prevOnTime;
        next.push({
          id: "on-time",
          type: onTime >= 80 ? "positive" : onTime >= 50 ? "warning" : "critical",
          title:
            onTime >= 80
              ? "Strong On-Time Delivery"
              : "On-Time Delivery Needs Focus",
          description: `${onTime}% of tasks in the selected period met their deadline (or have no due date).${
            Number(kpi.previousTotalTasks || 0) > 0
              ? ` Previous period was ${prevOnTime}% (${delta >= 0 ? "+" : ""}${delta} pts).`
              : ""
          }`,
          impact: `${kpi.completed || 0} of ${totalTasks} tasks completed`,
          icon: Award,
        });

        const overdue = Number(kpi.overdue || 0);
        if (overdue > 0) {
          next.push({
            id: "overdue",
            type: overdue >= 5 ? "critical" : "warning",
            title: `${overdue} Overdue Task${overdue === 1 ? "" : "s"} in Period`,
            description: `${overdue} open task${overdue === 1 ? " is" : "s are"} currently past due date. Reviewing blockers or reassigning due dates can help clear the backlog.`,
            impact: `Previous period had ${kpi.previousOverdue || 0} overdue`,
            icon: AlertTriangle,
          });
        } else {
          next.push({
            id: "no-overdue",
            type: "positive",
            title: "Zero Overdue Tasks",
            description:
              "No open tasks created in the selected date range are currently past their due date.",
            impact: "Schedule is healthy",
            icon: Target,
          });
        }

        const avgTime = Number(kpi.avgCompletionTime || 0);
        if (Number(kpi.completed || 0) > 0) {
          next.push({
            id: "cycle-time",
            type: "info",
            title: `Average Cycle Time: ${avgTime} Days`,
            description: `Completed tasks took an average of ${avgTime} days from creation to Done.${
              Number(kpi.previousCompleted || 0) > 0
                ? ` Previous period averaged ${Number(kpi.previousAvgTime || 0)} days.`
                : ""
            }`,
            impact: "Creation to Done duration",
            icon: Clock,
          });
        }
      }

      // Real member-based insights
      const activeMembers = members.filter(
        (m) => Number(m.tasksAssigned || 0) > 0,
      );
      if (activeMembers.length > 0) {
        const highestOverdue = [...activeMembers]
          .filter((m) => Number(m.overdueCount || 0) > 0)
          .sort((a, b) => Number(b.overdueCount) - Number(a.overdueCount))[0];

        if (highestOverdue) {
          next.push({
            id: "member-overdue",
            type: "critical",
            title: `Most Overdue: ${highestOverdue.name}`,
            description: `${highestOverdue.name} has ${highestOverdue.overdueCount} overdue assigned task${
              highestOverdue.overdueCount === 1 ? "" : "s"
            } (incl. sub-tasks) with a ${highestOverdue.completionRate}% completion rate.`,
            impact: "Consider checking blockers or load",
            icon: AlertTriangle,
          });
        }

        const topPerformer = [...activeMembers]
          .filter((m) => Number(m.tasksCompleted || 0) > 0)
          .sort((a, b) => {
            if (b.completionRate !== a.completionRate)
              return b.completionRate - a.completionRate;
            return b.tasksCompleted - a.tasksCompleted;
          })[0];

        if (topPerformer) {
          next.push({
            id: "top-performer",
            type: "positive",
            title: `Top Completion: ${topPerformer.name}`,
            description: `${topPerformer.name} completed ${topPerformer.tasksCompleted} of ${topPerformer.tasksAssigned} assigned tasks (${topPerformer.completionRate}%) in this period.`,
            impact:
              topPerformer.overdueCount === 0
                ? "Zero overdue tasks"
                : `${topPerformer.overdueCount} overdue`,
            icon: TrendingUp,
          });
        }

        const overloaded = activeMembers.filter(
          (m) => Number(m.workload || 0) > 100,
        );
        if (overloaded.length > 0) {
          const names = overloaded
            .slice(0, 3)
            .map((m) => m.name)
            .join(", ");
          next.push({
            id: "workload-balance",
            type: "info",
            title: `${overloaded.length} Member${overloaded.length === 1 ? "" : "s"} Over 100% Load`,
            description: `${names}${overloaded.length > 3 ? ` +${overloaded.length - 3} more` : ""} currently exceed the baseline active workload threshold.`,
            impact: "Consider rebalancing open tasks",
            icon: Users,
          });
        }
      }

      // Priority mix insight
      const priorities: Array<{ name: string; tasks: number }> =
        charts.priorityBreakdown || [];
      const urgentCount = Number(
        priorities.find((p) => p.name === "Urgent")?.tasks || 0,
      );
      const highCount = Number(
        priorities.find((p) => p.name === "High")?.tasks || 0,
      );
      if (urgentCount + highCount > 0 && totalTasks > 0) {
        const share = Math.round(((urgentCount + highCount) / totalTasks) * 100);
        next.push({
          id: "priority-mix",
          type: share >= 50 ? "warning" : "info",
          title: `${share}% High or Urgent Priority`,
          description: `${urgentCount} Urgent and ${highCount} High priority tasks out of ${totalTasks} created in this period.`,
          impact: "Priority distribution snapshot",
          icon: Target,
        });
      }

      setInsights(next);
    } catch (err) {
      console.error("Failed to compute insights:", err);
      setError("Could not load real-time insights. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [
    dateRange,
    selectedMember,
    selectedTeam,
    selectedStatus,
    selectedPriority,
  ]);

  useEffect(() => {
    void loadRealInsights();
  }, [loadRealInsights, refreshKey]);

  if (loading) {
    return (
      <SurfaceCard>
        <LoadingState variant="cards" rows={4} />
      </SurfaceCard>
    );
  }

  if (error) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load insights"
          message={error}
          onRetry={() => void loadRealInsights()}
        />
      </SurfaceCard>
    );
  }

  if (insights.length === 0) {
    return (
      <SurfaceCard>
        <EmptyState
          icon={Lightbulb}
          title="No insights for this period yet"
          description="Insights are computed strictly from real tasks and team activity. Adjust your date range or add tasks to generate insights."
        />
      </SurfaceCard>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Generated directly from your filtered real task and team metrics.
      </p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {insights.map((item) => {
          const Icon = item.icon;
          const style = TONE_STYLES[item.type];
          return (
            <SurfaceCard
              key={item.id}
              padding="md"
              className="flex flex-col justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.iconWrap}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">
                      {item.title}
                    </h3>
                    <Badge
                      variant="secondary"
                      className={`text-[10px] font-semibold ${style.badgeClass}`}
                    >
                      {style.badgeLabel}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              </div>
              <div className="border-t border-border pt-2.5 text-[11px] font-medium text-foreground/80">
                {item.impact}
              </div>
            </SurfaceCard>
          );
        })}
      </div>
    </div>
  );
}
