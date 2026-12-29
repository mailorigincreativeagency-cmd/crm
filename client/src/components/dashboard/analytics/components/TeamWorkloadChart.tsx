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

interface TeamWorkloadChartProps {
  dateRange: { from: Date; to: Date };
  refreshKey?: number;
}

const TeamWorkloadChart: React.FC<TeamWorkloadChartProps> = ({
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
        `/analytics/team-workload?${params.toString()}`,
      );
      if (response.data?.success) setData(response.data.data || []);
      else setError("Failed to load team workload.");
    } catch (err) {
      console.error("Failed to fetch team workload:", err);
      setError("Could not load team workload.");
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, refreshKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground sm:text-base">
            Team Workload
          </h3>
          <p className="text-xs text-muted-foreground">
            Top-level task distribution across teams
          </p>
        </div>
        <Badge variant="outline" className="text-[11px]">
          All Teams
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
        ) : data.length === 0 ? (
          <EmptyState
            icon={BarChart3}
            title="No team workload data"
            description="No team tasks matched the selected period."
            className="py-10 sm:py-12"
          />
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                layout="vertical"
                margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border)"
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  fontSize={11}
                  allowDecimals={false}
                  tick={{ fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  dataKey="name"
                  type="category"
                  width={84}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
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
                  iconType="circle"
                  iconSize={8}
                  formatter={(v) => (
                    <span className="text-xs text-muted-foreground">{v}</span>
                  )}
                />
                <Bar
                  dataKey="completedTasks"
                  name="Completed"
                  stackId="a"
                  fill="#10b981"
                />
                <Bar
                  dataKey="activeTasks"
                  name="Active"
                  stackId="a"
                  fill="#3b82f6"
                />
                <Bar
                  dataKey="overdueTasks"
                  name="Overdue"
                  stackId="a"
                  fill="#ef4444"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </SurfaceCard>
  );
};

export default React.memo(TeamWorkloadChart);
