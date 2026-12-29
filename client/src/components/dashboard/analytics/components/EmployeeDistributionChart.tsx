import React, { useEffect, useState, useCallback } from "react";
import { Users } from "lucide-react";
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
  Cell,
  PieChart,
  Pie,
} from "recharts";
import {
  SurfaceCard,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";
import { SemanticChartTooltip } from "./chartHelpers";

const EMPLOYMENT_COLORS: Record<string, string> = {
  fullTime: "#3b82f6",
  contract: "#f59e0b",
  remote: "#8b5cf6",
};

interface EmployeeDistributionChartProps {
  refreshKey?: number;
}

const EmployeeDistributionChart: React.FC<EmployeeDistributionChartProps> = ({
  refreshKey,
}) => {
  const [data, setData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await apiClient.get("/analytics/employee-distribution");
      if (response.data?.success) setData(response.data.data || []);
      else setError("Failed to load employee distribution.");
    } catch (err) {
      console.error("Failed to fetch employee distribution:", err);
      setError("Could not load employee distribution.");
    } finally {
      setIsLoading(false);
    }
  }, [refreshKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const totals = {
    fullTime: data.reduce((s, d) => s + (d.fullTime || 0), 0),
    contract: data.reduce((s, d) => s + (d.contract || 0), 0),
    remote: data.reduce((s, d) => s + (d.remote || 0), 0),
  };
  const pieData = [
    {
      name: "Full-time",
      value: totals.fullTime,
      fill: EMPLOYMENT_COLORS.fullTime,
    },
    {
      name: "Contract",
      value: totals.contract,
      fill: EMPLOYMENT_COLORS.contract,
    },
    { name: "Remote", value: totals.remote, fill: EMPLOYMENT_COLORS.remote },
  ].filter((d) => d.value > 0);
  const grandTotal = totals.fullTime + totals.contract + totals.remote;

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground sm:text-base">
            Employee Distribution
          </h3>
          <p className="text-xs text-muted-foreground">
            By team and employment type
          </p>
        </div>
        <Badge variant="outline" className="text-[11px] tabular-nums">
          {data.length} team{data.length === 1 ? "" : "s"}
        </Badge>
      </div>
      <div className="p-4 sm:p-5">
        {isLoading ? (
          <Skeleton className="h-[300px] w-full rounded-lg" />
        ) : error ? (
          <ErrorState
            message={error}
            onRetry={() => void fetchData()}
            className="py-8 sm:py-10"
          />
        ) : data.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No employee data"
            description="No active employees found in this workspace."
            className="py-10 sm:py-12"
          />
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="relative h-44 w-44 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={74}
                      dataKey="value"
                      paddingAngle={2}
                    >
                      {pieData.map((entry, i) => (
                        <Cell key={i} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<SemanticChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="text-center tabular-nums">
                    <div className="text-xl font-bold text-foreground">
                      {grandTotal}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      People
                    </div>
                  </div>
                </div>
              </div>
              <div className="w-full flex-1 space-y-2.5">
                {pieData.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: item.fill }}
                      />
                      {item.name}
                    </span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {item.value} (
                      {grandTotal > 0
                        ? Math.round((item.value / grandTotal) * 100)
                        : 0}
                      %)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data}
                  margin={{ top: 4, right: 8, left: -16, bottom: 12 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="department"
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                    angle={data.length > 4 ? -30 : 0}
                    textAnchor={data.length > 4 ? "end" : "middle"}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.45 }}
                    content={<SemanticChartTooltip showTotal />}
                  />
                  <Legend
                    iconType="circle"
                    iconSize={8}
                    formatter={(v) => (
                      <span className="text-xs text-muted-foreground">{v}</span>
                    )}
                  />
                  <Bar
                    dataKey="fullTime"
                    name="Full-time"
                    stackId="a"
                    fill={EMPLOYMENT_COLORS.fullTime}
                  />
                  <Bar
                    dataKey="contract"
                    name="Contract"
                    stackId="a"
                    fill={EMPLOYMENT_COLORS.contract}
                  />
                  <Bar
                    dataKey="remote"
                    name="Remote"
                    stackId="a"
                    fill={EMPLOYMENT_COLORS.remote}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>
    </SurfaceCard>
  );
};

export default React.memo(EmployeeDistributionChart);
