import React, { useEffect, useState, useCallback } from "react";
import { CalendarOff } from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import {
  SurfaceCard,
  SegmentedControl,
  EmptyState,
  ErrorState,
  type SegmentOption,
} from "@/components/dashboard/shared";
import { SemanticChartTooltip } from "./chartHelpers";

interface LeaveTrendsChartProps {
  dateRange: { from: Date; to: Date };
  refreshKey?: number;
}

const FALLBACK_COLORS = [
  "#3b82f6",
  "#ef4444",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
];

type ViewMode = "team" | "monthly";

const VIEW_OPTIONS: SegmentOption<ViewMode>[] = [
  { key: "team", label: "By Team" },
  { key: "monthly", label: "By Month" },
];

const LeaveTrendsChart: React.FC<LeaveTrendsChartProps> = ({
  dateRange,
  refreshKey,
}) => {
  const [chartData, setChartData] = useState<any[]>([]);
  const [monthlyData, setMonthlyData] = useState<any[]>([]);
  const [leaveTypeKeys, setLeaveTypeKeys] = useState<string[]>([]);
  const [leaveTypeLabels, setLeaveTypeLabels] = useState<
    Record<string, string>
  >({});
  const [leaveTypeColors, setLeaveTypeColors] = useState<
    Record<string, string>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("team");

  const fetchData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (dateRange.from)
        params.append("dateFrom", format(dateRange.from, "yyyy-MM-dd"));
      if (dateRange.to)
        params.append("dateTo", format(dateRange.to, "yyyy-MM-dd"));
      const response = await apiClient.get(
        `/analytics/leave-trends?${params.toString()}`,
      );
      if (response.data?.success) {
        const resData = response.data.data;
        if (resData?.data) {
          setChartData(resData.data || []);
          setMonthlyData(resData.monthlyData || []);
          setLeaveTypeKeys(resData.leaveTypeKeys || []);
          setLeaveTypeLabels(resData.leaveTypeLabels || {});
          setLeaveTypeColors(resData.leaveTypeColors || {});
        } else {
          setChartData(Array.isArray(resData) ? resData : []);
          setMonthlyData([]);
          setLeaveTypeKeys([]);
          setLeaveTypeLabels({});
          setLeaveTypeColors({});
        }
      } else {
        setError("Failed to load leave trends.");
      }
    } catch (err) {
      console.error("Failed to fetch leave trends:", err);
      setError("Could not load leave trends.");
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, refreshKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const activeData = viewMode === "team" ? chartData : monthlyData;
  const xAxisKey = viewMode === "team" ? "team" : "month";
  const totalLeaves = activeData.reduce((s, d) => s + (Number(d.total) || 0), 0);

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground sm:text-base">
            Leave Trends
          </h3>
          <p className="text-xs text-muted-foreground">
            {viewMode === "team"
              ? "Approved leave distribution by team"
              : "Monthly leave distribution by type"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-[11px] tabular-nums">
            {totalLeaves} total
          </Badge>
          <SegmentedControl
            options={VIEW_OPTIONS}
            value={viewMode}
            onChange={setViewMode}
            ariaLabel="Leave trends view"
          />
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {isLoading ? (
          <Skeleton className="h-[260px] w-full rounded-lg" />
        ) : error ? (
          <ErrorState
            message={error}
            onRetry={() => void fetchData()}
            className="py-8 sm:py-10"
          />
        ) : activeData.length === 0 ? (
          <EmptyState
            icon={CalendarOff}
            title="No leave records"
            description="No leave data found for the selected view."
            className="py-10 sm:py-12"
          />
        ) : (
          <div className="space-y-4">
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={activeData}
                  margin={{ top: 8, right: 8, left: -16, bottom: 20 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey={xAxisKey}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                    angle={viewMode === "team" && activeData.length > 4 ? -30 : 0}
                    textAnchor={
                      viewMode === "team" && activeData.length > 4
                        ? "end"
                        : "middle"
                    }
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
                      <SemanticChartTooltip
                        showTotal
                        nameFormatter={(k) => leaveTypeLabels[k] || k}
                      />
                    }
                  />
                  <Legend
                    iconType="circle"
                    iconSize={8}
                    formatter={(v: string) => (
                      <span className="text-xs text-muted-foreground">
                        {leaveTypeLabels[v] || v}
                      </span>
                    )}
                  />
                  {leaveTypeKeys.map((key, index) => (
                    <Bar
                      key={key}
                      dataKey={key}
                      stackId="a"
                      fill={
                        leaveTypeColors[key] ||
                        FALLBACK_COLORS[index % FALLBACK_COLORS.length]
                      }
                      name={key}
                      radius={
                        index === leaveTypeKeys.length - 1
                          ? [4, 4, 0, 0]
                          : [0, 0, 0, 0]
                      }
                      maxBarSize={44}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>

            {leaveTypeKeys.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {leaveTypeKeys.map((key, index) => {
                  const total = activeData.reduce(
                    (s, d) => s + (Number(d[key]) || 0),
                    0,
                  );
                  const color =
                    leaveTypeColors[key] ||
                    FALLBACK_COLORS[index % FALLBACK_COLORS.length];
                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-center"
                    >
                      <div className="truncate text-[11px] text-muted-foreground">
                        {leaveTypeLabels[key] || key}
                      </div>
                      <div
                        className="mt-0.5 text-lg font-bold tabular-nums"
                        style={{ color }}
                      >
                        {total}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </SurfaceCard>
  );
};

export default React.memo(LeaveTrendsChart);
