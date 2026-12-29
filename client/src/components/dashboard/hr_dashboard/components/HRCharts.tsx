import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Users, CalendarDays, CalendarOff } from "lucide-react";
import { format, differenceInDays } from "date-fns";
import apiClient from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LineChart,
  Line,
} from "recharts";
import {
  SurfaceCard,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";
import { SemanticChartTooltip } from "../../analytics/components/chartHelpers";

interface HRChartsProps {
  dateRange: { from: Date; to: Date };
  selectedDepartment: string;
  selectedMember?: string;
  refreshKey?: number;
}

interface LeaveTypeItem {
  type: string;
  count: number;
  color: string;
}

interface ChartData {
  departmentDistribution: { department: string; count: number }[];
  attendanceTrend: {
    date: string;
    present: number;
    absent: number;
    total: number;
    percentage: number;
  }[];
  leaveByType: LeaveTypeItem[];
  monthlyLeaveTrend: any[];
  todayLeaveCount: number;
  todayLeaveTypes: LeaveTypeItem[];
  leaveTypeNames: string[];
  leaveTypeColors: Record<string, string>;
}

const PIE_COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#6366f1",
  "#14b8a6",
];

const HRCharts: React.FC<HRChartsProps> = ({
  dateRange,
  selectedDepartment,
  selectedMember = "all",
  refreshKey,
}) => {
  const [chartData, setChartData] = useState<ChartData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const daysInRange = useMemo(
    () => differenceInDays(dateRange.to, dateRange.from) + 1,
    [dateRange],
  );

  const fetchCharts = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (selectedDepartment !== "all")
        params.append("department", selectedDepartment);
      if (selectedMember !== "all") params.append("memberId", selectedMember);
      if (dateRange.from)
        params.append("dateFrom", format(dateRange.from, "yyyy-MM-dd"));
      if (dateRange.to)
        params.append("dateTo", format(dateRange.to, "yyyy-MM-dd"));

      const response = await apiClient.get(
        `/hr-dashboard/charts?${params.toString()}`,
      );
      if (response.data?.success) {
        setChartData(response.data.data);
      } else {
        setError("Failed to load HR charts.");
      }
    } catch (err) {
      console.error("Failed to fetch HR charts:", err);
      setError("Could not load HR charts. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, selectedDepartment, selectedMember]);

  useEffect(() => {
    void fetchCharts();
  }, [fetchCharts, refreshKey]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <SurfaceCard key={i} padding="md">
            <Skeleton className="mb-3 h-4 w-32" />
            <Skeleton className="h-[240px] w-full rounded-lg" />
          </SurfaceCard>
        ))}
      </div>
    );
  }

  if (error || !chartData) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load HR charts"
          message={error || "No chart data available."}
          onRetry={() => void fetchCharts()}
        />
      </SurfaceCard>
    );
  }

  const deptDist = chartData.departmentDistribution || [];
  const totalDept = deptDist.reduce((s, d) => s + (d.count || 0), 0);
  const attTrend = chartData.attendanceTrend || [];
  const monthlyLeaves = chartData.monthlyLeaveTrend || [];
  const hasLeaveData = monthlyLeaves.some((m) => Number(m.total || 0) > 0);
  const leaveTypeKeys = chartData.leaveTypeNames || [];
  const leaveTypeColors = chartData.leaveTypeColors || {};
  const todayLeaveTotal =
    chartData.todayLeaveTypes?.reduce((sum, item) => sum + item.count, 0) || 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Department / Team Breakdown */}
      <SurfaceCard className="overflow-hidden">
        <div className="border-b border-border px-4 py-3.5">
          <h3 className="text-sm font-semibold text-foreground">
            Team Breakdown
          </h3>
          <p className="text-xs text-muted-foreground">
            Active employees by team
          </p>
        </div>
        <div className="p-4">
          {deptDist.length > 0 && totalDept > 0 ? (
            <div className="space-y-4">
              <div className="relative mx-auto h-[210px] w-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={deptDist.map((d, i) => ({
                        name: d.department,
                        value: d.count,
                        fill: PIE_COLORS[i % PIE_COLORS.length],
                      }))}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={84}
                      innerRadius={52}
                      paddingAngle={2}
                    >
                      {deptDist.map((_, index) => (
                        <Cell
                          key={index}
                          fill={PIE_COLORS[index % PIE_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={<SemanticChartTooltip valueSuffix=" people" />}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="text-center tabular-nums">
                    <div className="text-xl font-bold text-foreground">
                      {totalDept}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      Total
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5">
                {deptDist.map((d, i) => (
                  <div
                    key={d.department}
                    className="flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }}
                    />
                    <span className="truncate max-w-[120px]">
                      {d.department}
                    </span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {d.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState
              icon={Users}
              title="No team data"
              description="No active members found."
              className="py-10 sm:py-12"
            />
          )}
        </div>
      </SurfaceCard>

      {/* Attendance Trend */}
      <SurfaceCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Attendance Trend
            </h3>
            <p className="text-xs text-muted-foreground">
              {daysInRange} day{daysInRange === 1 ? "" : "s"} attendance rate
            </p>
          </div>
          <Badge variant="outline" className="text-[11px] tabular-nums">
            {format(dateRange.from, "dd/MM")} – {format(dateRange.to, "dd/MM")}
          </Badge>
        </div>
        <div className="p-4">
          {attTrend.length > 0 ? (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={[...attTrend].reverse()}
                  margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    unit="%"
                  />
                  <Tooltip
                    content={
                      <SemanticChartTooltip
                        valueSuffix="%"
                        nameFormatter={() => "Attendance"}
                      />
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="percentage"
                    stroke="#3b82f6"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: "#3b82f6" }}
                    activeDot={{ r: 5.5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No attendance trend"
              description="No attendance records for this range."
              className="py-10 sm:py-12"
            />
          )}
        </div>
      </SurfaceCard>

      {/* Monthly Leave Distribution */}
      <SurfaceCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Leave Distribution
            </h3>
            <p className="text-xs text-muted-foreground">
              Last 6 months by leave type
            </p>
          </div>
          {todayLeaveTotal > 0 && (
            <Badge
              variant="secondary"
              className="bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 text-[11px] tabular-nums"
            >
              {todayLeaveTotal} today
            </Badge>
          )}
        </div>
        <div className="p-4">
          {hasLeaveData ? (
            <div className="space-y-4">
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={monthlyLeaves}
                    margin={{ top: 6, right: 6, left: -20, bottom: 2 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--muted)", opacity: 0.45 }}
                      content={
                        <SemanticChartTooltip showTotal totalSuffix=" people" />
                      }
                    />
                    {leaveTypeKeys.map((typeName, idx) => (
                      <Bar
                        key={typeName}
                        dataKey={typeName}
                        stackId="a"
                        fill={
                          leaveTypeColors[typeName] ||
                          PIE_COLORS[idx % PIE_COLORS.length]
                        }
                        name={typeName}
                        maxBarSize={32}
                        radius={
                          idx === leaveTypeKeys.length - 1
                            ? [4, 4, 0, 0]
                            : [0, 0, 0, 0]
                        }
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap justify-center gap-x-3 gap-y-1.5">
                {leaveTypeKeys.map((typeName, idx) => (
                  <div
                    key={typeName}
                    className="flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{
                        backgroundColor:
                          leaveTypeColors[typeName] ||
                          PIE_COLORS[idx % PIE_COLORS.length],
                      }}
                    />
                    <span>{typeName}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState
              icon={CalendarOff}
              title="No leave data"
              description="No approved leaves recorded in the last 6 months."
              className="py-10 sm:py-12"
            />
          )}
        </div>
      </SurfaceCard>
    </div>
  );
};

export default React.memo(HRCharts);
