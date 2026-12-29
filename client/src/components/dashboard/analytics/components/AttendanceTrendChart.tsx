import React, { useEffect, useState, useCallback } from "react";
import { CalendarDays } from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import {
  SurfaceCard,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";
import { SemanticChartTooltip } from "./chartHelpers";

interface AttendanceTrendChartProps {
  dateRange: { from: Date; to: Date };
  refreshKey?: number;
}

const STATUS_COLORS: Record<string, string> = {
  present: "#10b981",
  absent: "#ef4444",
  late: "#f59e0b",
  halfDay: "#8b5cf6",
  onLeave: "#3b82f6",
};

const STATUS_LABELS: Record<string, string> = {
  present: "Present",
  absent: "Absent",
  late: "Late",
  halfDay: "Half Day",
  onLeave: "On Leave",
};

const AttendanceTrendChart: React.FC<AttendanceTrendChartProps> = ({
  dateRange,
  refreshKey,
}) => {
  const [data, setData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
        `/analytics/attendance-trend?${params.toString()}`,
      );
      if (response.data?.success) {
        const apiData = response.data.data || [];
        const filtered = apiData.filter(
          (d: any) =>
            (d.present || 0) +
              (d.absent || 0) +
              (d.late || 0) +
              (d.halfDay || 0) +
              (d.onLeave || 0) >
            0,
        );
        setData(
          [...filtered].sort(
            (a: any, b: any) =>
              new Date(a.date).getTime() - new Date(b.date).getTime(),
          ),
        );
      } else {
        setError("Failed to load attendance trend.");
        setData([]);
      }
    } catch (err) {
      console.error("Failed to fetch attendance trend:", err);
      setError("Could not load attendance trend.");
      setData([]);
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, refreshKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const todayStr = format(new Date(), "yyyy-MM-dd");
  const todayData = data.find((d) => d.date === todayStr);
  const totalToday = todayData
    ? (todayData.present || 0) +
      (todayData.absent || 0) +
      (todayData.late || 0) +
      (todayData.halfDay || 0) +
      (todayData.onLeave || 0)
    : 0;
  const presentPercent =
    totalToday > 0 ? Math.round(((todayData.present || 0) / totalToday) * 100) : 0;

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground sm:text-base">
            Attendance Trend
          </h3>
          <p className="text-xs text-muted-foreground">
            Daily attendance breakdown over selected period
          </p>
        </div>
        {todayData && (
          <Badge
            variant="secondary"
            className={
              presentPercent >= 80
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
            }
          >
            Today: {presentPercent}% present
          </Badge>
        )}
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
        ) : data.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No attendance records"
            description="No attendance activity found in the selected period."
            className="py-10 sm:py-12"
          />
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={data}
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
                  tickFormatter={(v) =>
                    format(new Date(v + "T00:00:00"), "dd MMM")
                  }
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  content={
                    <SemanticChartTooltip
                      showTotal
                      totalSuffix=" people"
                      labelFormatter={(v) =>
                        format(new Date(v + "T00:00:00"), "MMM dd, yyyy")
                      }
                      nameFormatter={(n) => STATUS_LABELS[n] || n}
                    />
                  }
                />
                <Legend
                  verticalAlign="top"
                  height={32}
                  iconType="circle"
                  iconSize={8}
                  formatter={(v) => (
                    <span className="text-xs text-muted-foreground">
                      {STATUS_LABELS[v] || v}
                    </span>
                  )}
                />
                {Object.entries(STATUS_COLORS).map(([key, color]) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={color}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name={key}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </SurfaceCard>
  );
};

export default React.memo(AttendanceTrendChart);
