import React, { useEffect, useState, useCallback } from "react";
import { format } from "date-fns";
import { BarChart3, PieChart as PieChartIcon, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import apiClient from "@/api/client";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
  Area,
  AreaChart,
} from "recharts";
import {
  SurfaceCard,
  LoadingState,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";
import { SemanticChartTooltip } from "./chartHelpers";
import TeamWorkloadChart from "./TeamWorkloadChart";
import TeamCompletionRateChart from "./TeamCompletionRateChart";
import PriorityTrendsChart from "./PriorityTrendsChart";
import AttendanceTrendChart from "./AttendanceTrendChart";
import EmployeeDistributionChart from "./EmployeeDistributionChart";
import LeaveTrendsChart from "./LeaveTrendsChart";

const STATUS_COLORS: Record<string, string> = {
  Done: "#10b981",
  "In progress": "#3b82f6",
  Todo: "#f59e0b",
  "On Hold": "#6366f1",
  Cancelled: "#ef4444",
};

const PRIORITY_COLORS: Record<string, string> = {
  Low: "#22c55e",
  Medium: "#f59e0b",
  High: "#f97316",
  Urgent: "#ef4444",
};

interface OverviewChartsProps {
  dateRange: { from: Date; to: Date };
  selectedMember: string;
  selectedTeam: string;
  selectedStatus: string;
  selectedPriority: string;
  refreshKey?: number;
}

const OverviewCharts: React.FC<OverviewChartsProps> = ({
  dateRange,
  selectedMember,
  selectedTeam,
  selectedStatus,
  selectedPriority,
  refreshKey,
}) => {
  const [chartData, setChartData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCharts = useCallback(async () => {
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
        `/analytics/charts?${params.toString()}`,
      );
      if (response.data?.success) {
        setChartData(response.data.data);
      } else {
        setError("Failed to load overview charts.");
      }
    } catch (err) {
      console.error("Failed to fetch charts:", err);
      setError("Could not load overview charts. Please try again.");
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
    void fetchCharts();
  }, [fetchCharts, refreshKey]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SurfaceCard>
          <LoadingState variant="cards" rows={2} />
        </SurfaceCard>
      </div>
    );
  }

  if (error || !chartData) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load overview charts"
          message={error || "No chart data available for this selection."}
          onRetry={() => void fetchCharts()}
        />
      </SurfaceCard>
    );
  }

  const statusDist: Array<{ name: string; value: number }> =
    chartData.statusDistribution || [];
  const totalStatus = statusDist.reduce((sum, s) => sum + (s.value || 0), 0);
  const trendData: Array<{ name: string; created: number; completed: number }> =
    chartData.trendData || [];
  const hasTrendActivity = trendData.some(
    (d) => (d.created || 0) > 0 || (d.completed || 0) > 0,
  );
  const priorityData: Array<{ name: string; tasks: number }> =
    chartData.priorityBreakdown || [];
  const hasPriorityData = priorityData.some((p) => (p.tasks || 0) > 0);

  return (
    <div className="space-y-6">
      {/* Status Breakdown Strip */}
      {totalStatus > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {statusDist.map((item) => {
            const value = item.value || 0;
            const pct =
              totalStatus > 0 ? ((value / totalStatus) * 100).toFixed(1) : "0";
            const color = STATUS_COLORS[item.name] || "#64748b";
            return (
              <SurfaceCard key={item.name} padding="md" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-xs font-medium text-muted-foreground">
                      {item.name}
                    </span>
                  </div>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                    style={{
                      backgroundColor: `${color}20`,
                      color,
                    }}
                  >
                    {pct}%
                  </span>
                </div>
                <p className="text-2xl font-bold text-foreground tabular-nums">
                  {value.toLocaleString()}
                </p>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full transition-all duration-500 motion-reduce:transition-none"
                    style={{ width: `${pct}%`, backgroundColor: color }}
                  />
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      ) : (
        <SurfaceCard>
          <EmptyState
            icon={BarChart3}
            title="No tasks in this period"
            description="Adjust your date range or filters to inspect status and priority trends."
          />
        </SurfaceCard>
      )}

      {/* Task Creation vs Completion Trend */}
      <SurfaceCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              Task Creation vs. Completion
            </h2>
            <p className="text-xs text-muted-foreground">
              Daily trend in workspace timezone (tap or hover points for details)
            </p>
          </div>
          <Badge variant="outline" className="text-[11px] tabular-nums">
            {trendData.length} day{trendData.length === 1 ? "" : "s"}
          </Badge>
        </div>
        <div className="p-4 sm:p-5">
          {trendData.length > 0 && hasTrendActivity ? (
            <div className="h-[260px] w-full sm:h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={trendData}
                  margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="anCreated" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#64748b" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#64748b" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="anCompleted" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="name"
                    fontSize={11}
                    tick={{ fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    fontSize={11}
                    allowDecimals={false}
                    tick={{ fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<SemanticChartTooltip />} />
                  <Legend
                    verticalAlign="top"
                    height={32}
                    iconType="circle"
                    iconSize={8}
                    formatter={(value) => (
                      <span className="text-xs text-muted-foreground">
                        {value}
                      </span>
                    )}
                  />
                  <Area
                    type="monotone"
                    dataKey="created"
                    stroke="#64748b"
                    strokeWidth={2}
                    fill="url(#anCreated)"
                    name="Created"
                    dot={{ r: 3, fill: "#64748b" }}
                    activeDot={{ r: 5 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    stroke="#10b981"
                    strokeWidth={2}
                    fill="url(#anCompleted)"
                    name="Completed"
                    dot={{ r: 3, fill: "#10b981" }}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={TrendingUp}
              title="No trend activity"
              description="No tasks were created or completed in the selected window."
              className="py-10 sm:py-12"
            />
          )}
        </div>
      </SurfaceCard>

      {/* Status Donut & Priority Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SurfaceCard className="overflow-hidden">
          <div className="border-b border-border px-4 py-3.5 sm:px-5">
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              Status Distribution
            </h2>
            <p className="text-xs text-muted-foreground">
              Share of tasks by current status
            </p>
          </div>
          <div className="p-4 sm:p-5">
            {totalStatus > 0 ? (
              <div className="flex flex-col items-center gap-6 sm:flex-row">
                <div className="relative h-52 w-52 shrink-0 sm:h-56 sm:w-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusDist.map((item) => ({
                          ...item,
                          fill: STATUS_COLORS[item.name] || "#64748b",
                        }))}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={92}
                        dataKey="value"
                        paddingAngle={2}
                      >
                        {statusDist.map((entry, idx) => (
                          <Cell
                            key={`${entry.name}-${idx}`}
                            fill={STATUS_COLORS[entry.name] || "#64748b"}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        content={<SemanticChartTooltip valueSuffix=" tasks" />}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="text-center tabular-nums">
                      <div className="text-2xl font-bold text-foreground">
                        {totalStatus}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Total Tasks
                      </div>
                    </div>
                  </div>
                </div>
                <div className="w-full flex-1 space-y-3">
                  {statusDist.map((item) => {
                    const value = item.value || 0;
                    const pct =
                      totalStatus > 0
                        ? ((value / totalStatus) * 100).toFixed(1)
                        : "0.0";
                    const color = STATUS_COLORS[item.name] || "#64748b";
                    return (
                      <div key={item.name} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-2 font-medium text-foreground">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            {item.name}
                          </span>
                          <span className="text-muted-foreground tabular-nums">
                            <strong className="text-foreground">{value}</strong>{" "}
                            ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, backgroundColor: color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <EmptyState
                icon={PieChartIcon}
                title="No status breakdown"
                description="Create tasks to see status share."
                className="py-10 sm:py-12"
              />
            )}
          </div>
        </SurfaceCard>

        <SurfaceCard className="overflow-hidden">
          <div className="border-b border-border px-4 py-3.5 sm:px-5">
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              Priority Breakdown
            </h2>
            <p className="text-xs text-muted-foreground">
              Tasks created by priority level
            </p>
          </div>
          <div className="p-4 sm:p-5">
            {hasPriorityData ? (
              <div className="space-y-4">
                <div className="h-[220px] w-full sm:h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={priorityData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        fontSize={11}
                        tick={{ fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                        allowDecimals={false}
                      />
                      <YAxis
                        dataKey="name"
                        type="category"
                        width={60}
                        fontSize={12}
                        tick={{ fill: "var(--muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: "var(--muted)", opacity: 0.45 }}
                        content={<SemanticChartTooltip valueSuffix=" tasks" />}
                      />
                      <Bar dataKey="tasks" radius={[0, 6, 6, 0]} barSize={26}>
                        {priorityData.map((entry, idx) => (
                          <Cell
                            key={`${entry.name}-${idx}`}
                            fill={PRIORITY_COLORS[entry.name] || "#64748b"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {priorityData.map((item) => (
                    <div
                      key={item.name}
                      className="rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-center"
                    >
                      <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor:
                              PRIORITY_COLORS[item.name] || "#64748b",
                          }}
                        />
                        {item.name}
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-foreground tabular-nums">
                        {item.tasks}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState
                icon={BarChart3}
                title="No priority data"
                description="No tasks matched the selected filters."
                className="py-10 sm:py-12"
              />
            )}
          </div>
        </SurfaceCard>
      </div>

      {/* Team & Workforce Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <TeamWorkloadChart dateRange={dateRange} refreshKey={refreshKey} />
        <TeamCompletionRateChart
          dateRange={dateRange}
          refreshKey={refreshKey}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PriorityTrendsChart dateRange={dateRange} refreshKey={refreshKey} />
        <AttendanceTrendChart dateRange={dateRange} refreshKey={refreshKey} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <EmployeeDistributionChart refreshKey={refreshKey} />
        <LeaveTrendsChart dateRange={dateRange} refreshKey={refreshKey} />
      </div>
    </div>
  );
};

export default React.memo(OverviewCharts);
