import React, { useEffect, useState, useCallback } from "react";
import { BarChart3 } from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import {
  SurfaceCard,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";
import { SemanticChartTooltip } from "./chartHelpers";

interface TeamCompletionRateChartProps {
  dateRange: { from: Date; to: Date };
  refreshKey?: number;
}

const TeamCompletionRateChart: React.FC<TeamCompletionRateChartProps> = ({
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
        `/analytics/team-completion-rate?${params.toString()}`,
      );
      if (response.data?.success) setData(response.data.data || []);
      else setError("Failed to load completion rates.");
    } catch (err) {
      console.error("Failed to fetch completion rate:", err);
      setError("Could not load completion rates.");
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, refreshKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="border-b border-border px-4 py-3.5 sm:px-5">
        <h3 className="text-sm font-semibold text-foreground sm:text-base">
          Team Completion Rate
        </h3>
        <p className="text-xs text-muted-foreground">
          Share of completed tasks by team
        </p>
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
            title="No completion data"
            description="No team tasks matched the selected period."
            className="py-10 sm:py-12"
          />
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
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
                  angle={data.length > 4 ? -30 : 0}
                  textAnchor={data.length > 4 ? "end" : "middle"}
                />
                <YAxis
                  domain={[0, 100]}
                  unit="%"
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.45 }}
                  content={<SemanticChartTooltip valueSuffix="%" />}
                />
                <Bar
                  dataKey="completionRate"
                  name="Completion"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={44}
                >
                  {data.map((_, i) => (
                    <Cell
                      key={i}
                      fill={i % 2 === 0 ? "#10b981" : "#3b82f6"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </SurfaceCard>
  );
};

export default React.memo(TeamCompletionRateChart);
