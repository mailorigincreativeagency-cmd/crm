import {
  AlertTriangle,
  CornerDownRight,
  Plane,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import type {
  TeamRiskTaskItem,
  TeamStatusResponse,
} from "@/services/dashboard.service";
import { TeamWorkload } from "../components/TeamWorkload";
import { WidgetEmpty, WidgetError, WidgetSkeleton } from "./WidgetStates";

interface TeamSectionProps {
  data: TeamStatusResponse | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenTask: (taskId: string) => void;
}

const RISK_BADGE: Record<
  TeamRiskTaskItem["riskReason"],
  { label: string; className: string }
> = {
  overdue: {
    label: "Overdue",
    className: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
  },
  due_24h: {
    label: "Due ≤24h",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  high_priority_soon: {
    label: "High/Urgent ≤3d",
    className: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
};

export function TeamSection({
  data,
  isLoading,
  error,
  onRetry,
  onOpenTask,
}: TeamSectionProps) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Users className="h-5 w-5 text-indigo-500" />
            My Team
            {data?.teamName && (
              <Badge variant="secondary" className="text-xs font-medium">
                {data.teamName}
              </Badge>
            )}
          </h2>
          <p className="text-xs text-muted-foreground">
            Scoped strictly to the team you manage (never the whole workspace).
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="border-border/70">
              <CardContent className="p-4">
                <WidgetSkeleton rows={4} />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : error || !data ? (
        <Card className="border-border/70">
          <CardContent className="p-4">
            <WidgetError message={error || "Could not load team status."} onRetry={onRetry} />
          </CardContent>
        </Card>
      ) : !data.hasTeam ? (
        <Card className="border-border/70">
          <CardContent className="p-4">
            <WidgetEmpty
              message="No team assigned"
              hint="Assign your account to a team in User Management to see team workload, attendance, and tasks at risk."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Row 1: Team Progress + Presence Today + Tasks at Risk */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Team Progress */}
            <Card className="border-border/70 bg-card">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold">Team Progress</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Top-level tasks in {data.teamName}
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-end justify-between">
                  <div>
                    <div className="text-3xl font-bold tabular-nums text-foreground">
                      {data.progress.completionRate}%
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {data.progress.done} of {data.progress.activeTotal} active done
                    </p>
                  </div>
                  <div className="text-right text-xs text-muted-foreground tabular-nums">
                    <div>{data.memberCount} member{data.memberCount === 1 ? "" : "s"}</div>
                    <div className="text-emerald-600 dark:text-emerald-400 font-medium">
                      {data.punchedInCount} punched in
                    </div>
                  </div>
                </div>

                {/* Stacked progress bar */}
                <div className="h-3 w-full rounded-full bg-muted overflow-hidden flex">
                  {data.progress.activeTotal > 0 && (
                    <>
                      <div
                        className="h-full bg-emerald-500 transition-all duration-500 motion-reduce:transition-none"
                        style={{
                          width: `${(data.progress.done / data.progress.activeTotal) * 100}%`,
                        }}
                        title={`Done: ${data.progress.done}`}
                      />
                      <div
                        className="h-full bg-indigo-500 transition-all duration-500 motion-reduce:transition-none"
                        style={{
                          width: `${(data.progress.inProgress / data.progress.activeTotal) * 100}%`,
                        }}
                        title={`In Progress: ${data.progress.inProgress}`}
                      />
                      <div
                        className="h-full bg-violet-500 transition-all duration-500 motion-reduce:transition-none"
                        style={{
                          width: `${(data.progress.review / data.progress.activeTotal) * 100}%`,
                        }}
                        title={`In Review: ${data.progress.review}`}
                      />
                      <div
                        className="h-full bg-amber-500 transition-all duration-500 motion-reduce:transition-none"
                        style={{
                          width: `${(data.progress.onHold / data.progress.activeTotal) * 100}%`,
                        }}
                        title={`On Hold: ${data.progress.onHold}`}
                      />
                    </>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-muted/50 px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-muted-foreground">Todo</span>
                    <span className="font-semibold tabular-nums">{data.progress.todo}</span>
                  </div>
                  <div className="rounded-lg bg-muted/50 px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-muted-foreground">In Progress</span>
                    <span className="font-semibold tabular-nums">{data.progress.inProgress}</span>
                  </div>
                  <div className="rounded-lg bg-muted/50 px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-muted-foreground">On Hold</span>
                    <span className="font-semibold tabular-nums">{data.progress.onHold}</span>
                  </div>
                  <div className="rounded-lg bg-muted/50 px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-muted-foreground">Done</span>
                    <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {data.progress.done}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* On Leave & Not Punched In Today */}
            <Card className="border-border/70 bg-card">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-cyan-500" />
                  Team Presence Today
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  {data.isHoliday
                    ? `Holiday: ${data.holidayName}`
                    : data.isWeeklyOff
                      ? "Weekly off day today"
                      : `${data.punchedInCount} of ${data.memberCount} punched in`}
                </p>
              </CardHeader>
              <CardContent className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
                {data.onLeave.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
                      <Plane className="h-3 w-3" />
                      On Leave ({data.onLeave.length})
                    </div>
                    {data.onLeave.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-violet-500/8 border border-violet-500/20 px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <UserAvatar name={m.name} avatar={m.avatar} size="xs" />
                          <span className="text-xs font-medium text-foreground truncate">{m.name}</span>
                        </div>
                        <span className="text-[10px] text-muted-foreground shrink-0">{m.reason}</span>
                      </div>
                    ))}
                  </div>
                )}

                {data.notPunchedIn.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      <UserX className="h-3 w-3" />
                      Not Punched In ({data.notPunchedIn.length})
                    </div>
                    {data.notPunchedIn.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5"
                      >
                        <UserAvatar name={m.name} avatar={m.avatar} size="xs" />
                        <span className="text-xs font-medium text-foreground truncate">{m.name}</span>
                      </div>
                    ))}
                  </div>
                ) : data.onLeave.length === 0 ? (
                  <WidgetEmpty
                    message="Everyone is punched in"
                    hint="All active team members have checked in today."
                  />
                ) : null}
              </CardContent>
            </Card>

            {/* Tasks at Risk */}
            <Card className="border-border/70 bg-card">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-rose-500" />
                      Tasks at Risk
                    </CardTitle>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Overdue, due ≤24h, or High/Urgent ≤3d
                    </p>
                  </div>
                  <Badge variant="outline" className="tabular-nums text-[11px]">
                    {data.tasksAtRisk.length}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="max-h-[260px] overflow-y-auto pr-1">
                {data.tasksAtRisk.length === 0 ? (
                  <WidgetEmpty
                    message="No tasks at risk"
                    hint="Your team has no overdue or urgent upcoming tasks."
                  />
                ) : (
                  <div className="space-y-2">
                    {data.tasksAtRisk.map((t) => {
                      const badge = RISK_BADGE[t.riskReason];
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onOpenTask(t.id)}
                          className="w-full text-left rounded-lg border border-border/70 px-2.5 py-2 hover:bg-muted/60 transition-colors cursor-pointer space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${badge.className}`}>
                              {badge.label}
                            </Badge>
                            {t.isSubtask && (
                              <Badge variant="outline" className="text-[10px] px-1 py-0 gap-0.5">
                                <CornerDownRight className="h-2.5 w-2.5" />
                                Sub
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs font-medium text-foreground truncate">{t.title}</p>
                          <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                            <span>Due {t.dueDate} · {t.priority}</span>
                            {t.assignees.length > 0 && (
                              <span className="truncate max-w-[110px]">{t.assignees[0]}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Row 2: Team Workload (strictly actor's team only) */}
          <TeamWorkload myTeamOnly />
        </div>
      )}
    </section>
  );
}
