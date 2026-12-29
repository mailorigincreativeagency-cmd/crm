import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { DashboardSummaryResponse } from "@/services/dashboard.service";
import {
  WidgetEmpty,
  WidgetError,
  WidgetSkeleton,
  usePrefersReducedMotion,
} from "./WidgetStates";

const STATUS_COLOR: Record<string, string> = {
  TODO: "#06b6d4",
  IN_PROGRESS: "#6366f1",
  REVIEW: "#8b5cf6",
  ON_HOLD: "#f59e0b",
  DONE: "#10b981",
  CANCELLED: "#94a3b8",
};

interface TaskChartsRowProps {
  data: DashboardSummaryResponse | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

export function TaskChartsRow({
  data,
  isLoading,
  error,
  onRetry,
}: TaskChartsRowProps) {
  const reducedMotion = usePrefersReducedMotion();

  const donutData = (data?.statusDistribution || []).filter((s) => s.count > 0);
  const donutTotal = donutData.reduce((acc, s) => acc + s.count, 0);
  const trendData = data?.completedTrend || [];
  const hasTrendActivity = trendData.some((pt) => pt.count > 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Task Status Donut */}
      <Card className="border-border/70 bg-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold">Task Status Breakdown</CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                My top-level tasks · excludes events
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <WidgetSkeleton rows={4} />
          ) : error || !data ? (
            <WidgetError message={error || "Failed to load status chart."} onRetry={onRetry} />
          ) : donutTotal === 0 ? (
            <WidgetEmpty
              message="No tasks yet"
              hint="Create or get assigned a task to see status distribution."
            />
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <div className="relative h-52 w-full sm:w-52 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="count"
                      nameKey="label"
                      innerRadius="62%"
                      outerRadius="86%"
                      paddingAngle={2}
                      strokeWidth={0}
                      isAnimationActive={!reducedMotion}
                      animationDuration={650}
                    >
                      {donutData.map((entry) => (
                        <Cell
                          key={entry.key}
                          fill={STATUS_COLOR[entry.key] || "#6366f1"}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const entry = payload[0].payload;
                        const pct = Math.round((entry.count / donutTotal) * 100);
                        return (
                          <div className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-md">
                            <p className="font-semibold text-foreground">{entry.label}</p>
                            <p className="text-muted-foreground tabular-nums">
                              {entry.count} task{entry.count === 1 ? "" : "s"} ({pct}%)
                            </p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold tabular-nums text-foreground">
                    {donutTotal}
                  </span>
                  <span className="text-[11px] text-muted-foreground">Total</span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2">
                {data.statusDistribution.map((s) => {
                  const pct = donutTotal > 0 ? Math.round((s.count / donutTotal) * 100) : 0;
                  return (
                    <div key={s.key} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: STATUS_COLOR[s.key] || "#6366f1" }}
                        />
                        <span className="text-foreground truncate">{s.label}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="font-semibold text-foreground">{s.count}</span>
                        <span className="text-muted-foreground w-8 text-right">{pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Completed Tasks Trend */}
      <Card className="border-border/70 bg-card">
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                Completed Tasks Trend
                {data && (
                  <Badge
                    variant="secondary"
                    className="text-[10px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                  >
                    {data.range}
                  </Badge>
                )}
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {data?.meta?.completedTrendBasis ||
                  "Completion date from activity history (falls back to last-updated if no history)"}
              </p>
            </div>
            {data && (
              <span className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {data.kpis.completedInRange}
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <WidgetSkeleton rows={4} />
          ) : error || !data ? (
            <WidgetError message={error || "Failed to load completed trend."} onRetry={onRetry} />
          ) : !hasTrendActivity ? (
            <WidgetEmpty
              message={`No completions in the last ${data.range}`}
              hint="Try switching the date range filter to 90d or completing a task."
            />
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="completedTrendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "currentColor" }}
                    className="text-muted-foreground"
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                    minTickGap={24}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "currentColor" }}
                    className="text-muted-foreground"
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-md">
                          <p className="font-semibold text-foreground">{pt.label}</p>
                          <p className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {pt.count} completed
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    fill="url(#completedTrendGrad)"
                    isAnimationActive={!reducedMotion}
                    animationDuration={650}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
