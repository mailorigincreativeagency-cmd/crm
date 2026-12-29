import React, { useEffect, useState, useCallback } from "react";
import { TrendingUp, TrendingDown, Users } from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Progress } from "@/components/ui/progress";
import {
  SurfaceCard,
  TableShell,
  LoadingState,
  EmptyState,
  ErrorState,
} from "@/components/dashboard/shared";

interface TeamPerformanceProps {
  dateRange: { from: Date; to: Date };
  selectedMember: string;
  selectedTeam: string;
  selectedStatus: string;
  selectedPriority: string;
  refreshKey?: number;
}

const TeamPerformance: React.FC<TeamPerformanceProps> = ({
  dateRange,
  selectedMember,
  selectedTeam,
  refreshKey,
}) => {
  const [teamData, setTeamData] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTeam = useCallback(async () => {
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

      const response = await apiClient.get(
        `/analytics/team?${params.toString()}`,
      );
      if (response.data?.success) {
        setTeamData(response.data.data || []);
      } else {
        setError("Failed to load team performance.");
      }
    } catch (err) {
      console.error("Failed to fetch team:", err);
      setError("Could not load team performance. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [dateRange, selectedMember, selectedTeam]);

  useEffect(() => {
    void fetchTeam();
  }, [fetchTeam, refreshKey]);

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="border-b border-border px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground sm:text-base">
              <Users className="h-4 w-4 text-primary" />
              Team Performance
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Individual productivity and workload (includes assigned sub-tasks)
            </p>
          </div>
          <Badge variant="outline" className="text-[11px] tabular-nums">
            {teamData.length} member{teamData.length === 1 ? "" : "s"}
          </Badge>
        </div>
      </div>

      {isLoading ? (
        <LoadingState variant="list" rows={6} />
      ) : error ? (
        <ErrorState
          title="Could not load team performance"
          message={error}
          onRetry={() => void fetchTeam()}
        />
      ) : teamData.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No team members matched"
          description="Try widening your date range or clearing the team/member filter."
        />
      ) : (
        <>
          {/* Mobile / Tablet Card View (< lg) */}
          <div className="divide-y divide-border lg:hidden">
            {teamData.map((member) => {
              const workloadColor =
                member.workload > 100
                  ? "text-rose-600 dark:text-rose-400"
                  : member.workload > 85
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400";
              return (
                <div key={member.id} className="space-y-3 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar
                        name={member.name}
                        avatar={member.avatar}
                        initials={member.initials}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-foreground">
                          {member.name}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {member.team || "No Team"}
                        </div>
                      </div>
                    </div>
                    <span className={`text-sm font-bold tabular-nums ${workloadColor}`}>
                      {member.workload}% load
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Completion</span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {member.tasksCompleted}/{member.tasksAssigned} ({member.completionRate}%)
                      </span>
                    </div>
                    <Progress value={member.completionRate} className="h-2" />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-muted/40 px-2 py-1.5">
                      <div className="text-[10px] text-muted-foreground">
                        On-Time
                      </div>
                      <div
                        className={`text-xs font-semibold tabular-nums ${
                          member.onTimeRate >= 85
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {member.onTimeRate}%
                      </div>
                    </div>
                    <div className="rounded-lg bg-muted/40 px-2 py-1.5">
                      <div className="text-[10px] text-muted-foreground">
                        Overdue
                      </div>
                      <div
                        className={`text-xs font-semibold tabular-nums ${
                          member.overdueCount > 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {member.overdueCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-muted/40 px-2 py-1.5">
                      <div className="text-[10px] text-muted-foreground">
                        Avg Time
                      </div>
                      <div className="text-xs font-semibold text-foreground tabular-nums">
                        {member.avgCompletionTime}d
                      </div>
                    </div>
                  </div>
                  {member.subtasksAssigned > 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      Includes {member.subtasksAssigned} sub-task
                      {member.subtasksAssigned === 1 ? "" : "s"}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table (lg+) */}
          <TableShell className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>Team Member</TableHead>
                  <TableHead>
                    Assigned
                    <span className="block text-[10px] font-normal text-muted-foreground">
                      incl. sub-tasks
                    </span>
                  </TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead>Completion Rate</TableHead>
                  <TableHead>On-Time %</TableHead>
                  <TableHead>Overdue</TableHead>
                  <TableHead>Avg Time</TableHead>
                  <TableHead>Workload</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {teamData.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          name={member.name}
                          avatar={member.avatar}
                          initials={member.initials}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground">
                            {member.name}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {member.team || "No Team"}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      <div className="font-medium text-foreground">
                        {member.tasksAssigned}
                      </div>
                      {member.subtasksAssigned > 0 && (
                        <div className="text-[11px] text-muted-foreground">
                          incl. {member.subtasksAssigned} sub-task
                          {member.subtasksAssigned === 1 ? "" : "s"}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {member.tasksCompleted}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="w-10 text-xs font-semibold text-foreground tabular-nums">
                          {member.completionRate}%
                        </span>
                        <Progress
                          value={member.completionRate}
                          className="h-2 w-20"
                        />
                      </div>
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                          member.onTimeRate >= 85
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {member.onTimeRate}%
                        {member.onTimeRate >= 85 ? (
                          <TrendingUp className="h-3.5 w-3.5" />
                        ) : (
                          <TrendingDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </TableCell>
                    <TableCell>
                      {member.overdueCount > 0 ? (
                        <Badge variant="destructive" className="tabular-nums">
                          {member.overdueCount}
                        </Badge>
                      ) : (
                        <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          None
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-foreground tabular-nums">
                      {member.avgCompletionTime} days
                    </TableCell>
                    <TableCell>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          member.workload > 100
                            ? "text-rose-600 dark:text-rose-400"
                            : member.workload > 85
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {member.workload}%
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableShell>

          <div className="border-t border-border bg-muted/20 px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">
            Workload over 100% indicates potential overload based on active assigned items.
          </div>
        </>
      )}
    </SurfaceCard>
  );
};

export default React.memo(TeamPerformance);
