import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { AlertTriangle, CheckCircle2, Clock, ListTodo } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { DashboardSummaryResponse, SparklinePoint } from "@/services/dashboard.service";
import {
  WidgetError,
  WidgetSkeleton,
  usePrefersReducedMotion,
} from "./WidgetStates";

interface KpiSparklineGridProps {
  data: DashboardSummaryResponse | null;
  overdueCountFromMyDay: number | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onClickOverdue?: () => void;
}

interface KpiDef {
  key: string;
  label: string;
  value: string | number;
  sub: string;
  color: string;
  icon: typeof ListTodo;
  iconBg: string;
  series: SparklinePoint[];
  rangeTag?: string;
  title?: string;
  onClick?: () => void;
}

export function KpiSparklineGrid({
  data,
  overdueCountFromMyDay,
  isLoading,
  error,
  onRetry,
  onClickOverdue,
}: KpiSparklineGridProps) {
  const reducedMotion = usePrefersReducedMotion();

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="border-border/70">
            <CardContent className="p-4">
              <WidgetSkeleton rows={2} />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-border/70">
        <CardContent className="p-4">
          <WidgetError message={error || "Failed to load KPIs."} onRetry={onRetry} />
        </CardContent>
      </Card>
    );
  }

  const overdueVal =
    overdueCountFromMyDay !== null ? overdueCountFromMyDay : data.kpis.visibleOverdueTotal;

  const delta = data.kpis.completedDeltaPct;
  const completedSub =
    delta === null
      ? `In last ${data.range}`
      : delta >= 0
        ? `+${delta}% vs prev ${data.range}`
        : `${delta}% vs prev ${data.range}`;

  const kpis: KpiDef[] = [
    {
      key: "open",
      label: "My Open Tasks",
      value: data.kpis.openTasks,
      sub:
        data.kpis.assignedSubtasksOpen > 0
          ? `${data.kpis.dueToday} due today · +${data.kpis.assignedSubtasksOpen} sub-task${data.kpis.assignedSubtasksOpen === 1 ? "" : "s"}`
          : `${data.kpis.dueToday} due today`,
      color: "#6366f1",
      icon: ListTodo,
      iconBg: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
      series: data.kpis.openSparkline,
    },
    {
      key: "overdue",
      label: "Overdue (visible)",
      value: overdueVal,
      sub: overdueVal === 0 ? "All caught up!" : "Click to jump to My Day",
      color: "#f43f5e",
      icon: AlertTriangle,
      iconBg: "bg-rose-500/12 text-rose-600 dark:text-rose-400",
      series: data.kpis.dueTodaySparkline,
      onClick: onClickOverdue,
    },
    {
      key: "completed",
      label: "Completed",
      value: data.kpis.completedInRange,
      sub: completedSub,
      color: "#10b981",
      icon: CheckCircle2,
      iconBg: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
      series: data.kpis.completedSparkline,
      rangeTag: data.range,
      title: data.meta?.completedTrendBasis,
    },
    {
      key: "hours",
      label: "Hours Logged",
      value: `${data.kpis.hoursLogged}h`,
      sub: `My attendance (${data.range})`,
      color: "#06b6d4",
      icon: Clock,
      iconBg: "bg-cyan-500/12 text-cyan-600 dark:text-cyan-400",
      series: data.kpis.hoursSparkline,
      rangeTag: data.range,
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {kpis.map((kpi) => {
        const Icon = kpi.icon;
        const gradId = `spark-${kpi.key}`;
        return (
          <Card
            key={kpi.key}
            title={kpi.title}
            onClick={kpi.onClick}
            role={kpi.onClick ? "button" : undefined}
            tabIndex={kpi.onClick ? 0 : undefined}
            onKeyDown={
              kpi.onClick
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      kpi.onClick?.();
                    }
                  }
                : undefined
            }
            className={`border-border/70 bg-card transition-shadow hover:shadow-md ${
              kpi.onClick ? "cursor-pointer hover:border-rose-500/40" : ""
            }`}
          >
            <CardContent className="p-4 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground truncate">
                      {kpi.label}
                    </span>
                    {kpi.rangeTag && (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                        {kpi.rangeTag}
                      </span>
                    )}
                  </div>
                  <div className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                    {kpi.value}
                  </div>
                </div>
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${kpi.iconBg}`}>
                  <Icon className="h-4.5 w-4.5" />
                </div>
              </div>

              <div className="flex items-end justify-between gap-2 pt-1">
                <p className="text-[11px] leading-tight text-muted-foreground min-w-0 line-clamp-2">
                  {kpi.sub}
                </p>
                {kpi.series.length > 1 && (
                  <div className="h-10 w-20 sm:w-24 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={kpi.series} margin={{ top: 2, right: 2, left: 2, bottom: 2 }}>
                        <defs>
                          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={kpi.color} stopOpacity={0.35} />
                            <stop offset="95%" stopColor={kpi.color} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <Tooltip
                          cursor={{ stroke: kpi.color, strokeWidth: 1, strokeOpacity: 0.4 }}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const pt = payload[0].payload as SparklinePoint;
                            return (
                              <div className="rounded-md border border-border bg-card px-2 py-1 text-[11px] shadow-md">
                                <span className="font-medium text-foreground">{pt.label}: </span>
                                <span className="tabular-nums text-muted-foreground">{pt.value}</span>
                              </div>
                            );
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="value"
                          stroke={kpi.color}
                          strokeWidth={2}
                          fill={`url(#${gradId})`}
                          isAnimationActive={!reducedMotion}
                          animationDuration={550}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
