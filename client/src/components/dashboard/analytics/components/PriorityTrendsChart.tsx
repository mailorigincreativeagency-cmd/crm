import React, { useEffect, useState, useCallback } from "react";
import { BarChart3 } from "lucide-react";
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
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";
import { SemanticChartTooltip } from "./chartHelpers";

const PRIORITY_COLORS: Record<string, string> = {
  Low: "#22c55e",
  Medium: "#f59e0b",
  High: "#f97316",
  Urgent: "#ef4444",
};

const ALL_PRIORITIES = ["Urgent", "High", "Medium", "Low"];

interface PriorityTrendsChartProps {
  dateRange: { from: Date; to: Date };
  refreshKey?: number;
}

const PriorityTrendsChart: React.FC<PriorityTrendsChartProps> = ({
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
        `/analytics/priority-trends?${params.toString()}`,
      );
      if (response.data?.success) {
        setData(response.data.data || []);
      } else {
        setError("Failed to load priority trends.");
        setData([]);
      }
    } catch (err) {
      console.error("Failed to fetch priority trends:", err);
      setError("Could not load priority trends.");
      setData([]);
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, refreshKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const chartData = data.map((team: any) => {
    const entry: Record<string, string | number> = {
      name: team.team || team.name || "Unknown",
    };
    ALL_PRIORITIES.forEach((p) => {
      entry[p] = 0;
    });
    (team.priorities || []).forEach((p: any) => {
      if (p?.name && ALL_PRIORITIES.includes(p.name)) {
        entry[p.name] = p.value || 0;
      }
    });
    return entry;
  });

  const hasData = chartData.some((team) =>
    ALL_PRIORITIES.some((p) => Number(team[p]) > 0),
  );

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground sm:text-base">
            Priority Mix by Team
          </h3>
          <p className="text-xs text-muted-foreground">
            Task priority distribution across teams
          </p>
        </div>
        <Badge variant="outline" className="text-[11px]">
          Team-wise
        </Badge>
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
        ) : !hasData ? (
          <EmptyState
            icon={BarChart3}
            title="No priority data"
            description="No task priority data found for the selected period."
            className="py-10 sm:py-12"
          />
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, left: -16, bottom: 20 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border)"
                  vertical={false}
                />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  angle={chartData.length > 4 ? -30 : 0}
                  textAnchor={chartData.length > 4 ? "end" : "middle"}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.45 }}
                  content={
                    <SemanticChartTooltip showTotal totalSuffix=" tasks" />
                  }
                />
                <Legend
                  verticalAlign="top"
                  height={32}
                  iconType="circle"
                  iconSize={8}
                  formatter={(v) => (
                    <span className="text-xs text-muted-foreground">{v}</span>
                  )}
                />
                {ALL_PRIORITIES.map((priority) => (
                  <Bar
                    key={priority}
                    dataKey={priority}
                    stackId="a"
                    fill={PRIORITY_COLORS[priority]}
                    radius={priority === "Low" ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                    maxBarSize={44}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </SurfaceCard>
  );
};

export default React.memo(PriorityTrendsChart);
