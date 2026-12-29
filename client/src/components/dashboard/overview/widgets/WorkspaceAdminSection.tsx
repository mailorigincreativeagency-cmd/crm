import { Link } from "react-router-dom";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Building2,
  ChevronRight,
  ClipboardCheck,
  Plane,
  Receipt,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import type {
  DashboardSummaryResponse,
  HrChartsData,
  HrKpiData,
  PendingApprovalsResponse,
} from "@/services/dashboard.service";
import { LiveActivity } from "../components/LiveActivity";
import {
  WidgetEmpty,
  WidgetError,
  WidgetSkeleton,
  usePrefersReducedMotion,
} from "./WidgetStates";

interface WorkspaceAdminSectionProps {
  showHrSection: boolean;
  showApprovalsSection: boolean;
  showActivitySection: boolean;
  hrKpi: HrKpiData | null;
  hrCharts: HrChartsData | null;
  hrLoading: boolean;
  hrError: string | null;
  onRetryHr: () => void;
  wsSummary: DashboardSummaryResponse | null;
  wsSummaryLoading: boolean;
  wsSummaryError: string | null;
  onRetryWsSummary: () => void;
  approvals: PendingApprovalsResponse | null;
  approvalsLoading: boolean;
  approvalsError: string | null;
  onRetryApprovals: () => void;
}

export function WorkspaceAdminSection({
  showHrSection,
  showApprovalsSection,
  showActivitySection,
  hrKpi,
  hrCharts,
  hrLoading,
  hrError,
  onRetryHr,
  wsSummary,
  wsSummaryLoading,
  wsSummaryError,
  onRetryWsSummary,
  approvals,
  approvalsLoading,
  approvalsError,
  onRetryApprovals,
}: WorkspaceAdminSectionProps) {
  const reducedMotion = usePrefersReducedMotion();

  if (!showHrSection && !showApprovalsSection && !showActivitySection) {
    return null;
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-500" />
          Workspace Operations
        </h2>
        <p className="text-xs text-muted-foreground">
          Each card is shown strictly by its own permission key.
        </p>
      </div>

      {/* HR Dashboard-gated Attendance Today & Workspace Trends (Decision #2: hr_dashboard ONLY) */}
      {showHrSection && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Attendance Today */}
          <Card className="border-border/70 bg-card">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-emerald-500" />
                    Attendance Today (Workspace)
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Requires <code className="text-[11px]">hr_dashboard</code>
                  </p>
                </div>
                <Link
                  to="/dashboard/hr-dashboard"
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
                >
                  HR View
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {hrLoading ? (
                <WidgetSkeleton rows={4} />
              ) : hrError || !hrKpi ? (
                <WidgetError message={hrError || "Could not load HR attendance."} onRetry={onRetryHr} />
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-2.5 text-center">
                      <div className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {hrKpi.presentToday}
                      </div>
                      <div className="text-[11px] text-muted-foreground">Present</div>
                    </div>
                    <div className="rounded-lg bg-violet-500/10 border border-violet-500/20 p-2.5 text-center">
                      <div className="text-xl font-bold tabular-nums text-violet-700 dark:text-violet-300">
                        {hrKpi.onLeave}
                      </div>
                      <div className="text-[11px] text-muted-foreground">On Leave</div>
                    </div>
                    <div className="rounded-lg bg-rose-500/10 border border-rose-500/20 p-2.5 text-center">
                      <div className="text-xl font-bold tabular-nums text-rose-700 dark:text-rose-300">
                        {hrKpi.absentToday}
                      </div>
                      <div className="text-[11px] text-muted-foreground">Absent</div>
                    </div>
                    <div className="rounded-lg bg-muted/60 border border-border p-2.5 text-center">
                      <div className="text-xl font-bold tabular-nums text-foreground">
                        {hrKpi.activeEmployees}
                      </div>
                      <div className="text-[11px] text-muted-foreground">Active Staff</div>
                    </div>
                  </div>

                  {hrCharts?.attendanceTrend && hrCharts.attendanceTrend.length > 0 ? (
                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={hrCharts.attendanceTrend}
                          margin={{ top: 6, right: 8, left: -24, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} vertical={false} />
                          <XAxis
                            dataKey="date"
                            tick={{ fontSize: 10, fill: "currentColor" }}
                            className="text-muted-foreground"
                            tickLine={false}
                            axisLine={false}
                            interval="preserveStartEnd"
                            minTickGap={20}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 10, fill: "currentColor" }}
                            className="text-muted-foreground"
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const d = payload[0].payload;
                              return (
                                <div className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-md">
                                  <p className="font-semibold text-foreground">{d.date}</p>
                                  <p className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                                    Present: {d.present} ({d.percentage}%)
                                  </p>
                                  <p className="text-rose-600 dark:text-rose-400 tabular-nums">
                                    Absent: {d.absent}
                                  </p>
                                </div>
                              );
                            }}
                          />
                          <Bar
                            dataKey="present"
                            fill="#10b981"
                            radius={[4, 4, 0, 0]}
                            isAnimationActive={!reducedMotion}
                            animationDuration={600}
                          />
                          <Bar
                            dataKey="absent"
                            fill="#f43f5e"
                            radius={[4, 4, 0, 0]}
                            isAnimationActive={!reducedMotion}
                            animationDuration={600}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <WidgetEmpty message="No attendance trend data yet" />
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Workspace Completion Trend (hr_dashboard ONLY) */}
          <Card className="border-border/70 bg-card">
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    Workspace Trends
                    {wsSummary && (
                      <Badge
                        variant="secondary"
                        className="text-[10px] font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                      >
                        {wsSummary.range}
                      </Badge>
                    )}
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Top-level tasks across workspace · requires <code className="text-[11px]">hr_dashboard</code>
                  </p>
                  <p className="text-[11px] text-muted-foreground/90 mt-0.5">
                    {wsSummary?.meta?.completedTrendBasis ||
                      "Completion date from activity history (falls back to last-updated if no history)"}
                  </p>
                </div>
                {wsSummary && (
                  <div className="text-right tabular-nums">
                    <div className="text-lg font-bold text-foreground">
                      {wsSummary.kpis.openTasks}
                    </div>
                    <div className="text-[10px] text-muted-foreground">open</div>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {wsSummaryLoading ? (
                <WidgetSkeleton rows={4} />
              ) : wsSummaryError || !wsSummary ? (
                <WidgetError
                  message={wsSummaryError || "Could not load workspace trends."}
                  onRetry={onRetryWsSummary}
                />
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-muted/50 p-2">
                      <div className="text-lg font-bold tabular-nums text-foreground">
                        {wsSummary.kpis.openTasks}
                      </div>
                      <div className="text-[10px] text-muted-foreground">Open</div>
                    </div>
                    <div className="rounded-lg bg-emerald-500/10 p-2">
                      <div className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {wsSummary.kpis.completedInRange}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        Done ({wsSummary.range})
                      </div>
                    </div>
                    <div className="rounded-lg bg-rose-500/10 p-2">
                      <div className="text-lg font-bold tabular-nums text-rose-700 dark:text-rose-300">
                        {wsSummary.kpis.overdue}
                      </div>
                      <div className="text-[10px] text-muted-foreground">Overdue</div>
                    </div>
                  </div>

                  {wsSummary.completedTrend.some((p) => p.count > 0) ? (
                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={wsSummary.completedTrend}
                          margin={{ top: 6, right: 8, left: -24, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="wsTrendGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} vertical={false} />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: "currentColor" }}
                            className="text-muted-foreground"
                            tickLine={false}
                            axisLine={false}
                            interval="preserveStartEnd"
                            minTickGap={22}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 10, fill: "currentColor" }}
                            className="text-muted-foreground"
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null;
                              const pt = payload[0].payload;
                              return (
                                <div className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-md">
                                  <p className="font-semibold text-foreground">{pt.label}</p>
                                  <p className="text-indigo-600 dark:text-indigo-400 tabular-nums">
                                    {pt.count} completed
                                  </p>
                                </div>
                              );
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="count"
                            stroke="#6366f1"
                            strokeWidth={2.5}
                            fill="url(#wsTrendGrad)"
                            isAnimationActive={!reducedMotion}
                            animationDuration={650}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <WidgetEmpty message={`No workspace completions in last ${wsSummary.range}`} />
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Row 2: Pending Approvals + Recent Activity (independently gated) */}
      {(showApprovalsSection || showActivitySection) && (
        <div
          className={`grid grid-cols-1 ${
            showApprovalsSection && showActivitySection ? "lg:grid-cols-2" : ""
          } gap-4`}
        >
          {showApprovalsSection && (
            <Card className="border-border/70 bg-card">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-amber-500" />
                  Pending Approvals
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  Shown only for approval categories you can manage
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                {approvalsLoading ? (
                  <WidgetSkeleton rows={3} />
                ) : approvalsError || !approvals ? (
                  <WidgetError
                    message={approvalsError || "Could not load approvals."}
                    onRetry={onRetryApprovals}
                  />
                ) : (
                  <>
                    {approvals.leaves !== null && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Plane className="h-3.5 w-3.5 text-violet-500" />
                            Leave Requests
                            <Badge variant="secondary" className="text-[10px] tabular-nums">
                              {approvals.leaves.pendingCount}
                            </Badge>
                          </div>
                          <Link
                            to="/dashboard/leave-management"
                            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            Review
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                        {approvals.leaves.items.length === 0 ? (
                          <p className="text-xs text-muted-foreground pl-5">
                            No pending leave requests.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {approvals.leaves.items.map((l) => (
                              <Link
                                key={l.id}
                                to="/dashboard/leave-management"
                                className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-2.5 py-2 hover:bg-muted/60 transition-colors"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <UserAvatar
                                    name={l.employeeName}
                                    avatar={l.employeeAvatar}
                                    size="xs"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium text-foreground truncate">
                                      {l.employeeName}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground truncate">
                                      {l.leaveType} · {l.startDate} to {l.endDate}
                                    </p>
                                  </div>
                                </div>
                                <Badge variant="outline" className="text-[10px] shrink-0">
                                  Pending
                                </Badge>
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {approvals.reimbursements !== null && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <Receipt className="h-3.5 w-3.5 text-emerald-500" />
                            Reimbursements
                            <Badge variant="secondary" className="text-[10px] tabular-nums">
                              {approvals.reimbursements.totalActionable}
                            </Badge>
                          </div>
                          <Link
                            to="/dashboard/reimbursment-management"
                            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            Review
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                        {approvals.reimbursements.items.length === 0 ? (
                          <p className="text-xs text-muted-foreground pl-5">
                            No reimbursement claims awaiting action.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {approvals.reimbursements.items.map((r) => (
                              <Link
                                key={r.id}
                                to="/dashboard/reimbursment-management"
                                className="flex items-center justify-between gap-2 rounded-lg border border-border/70 px-2.5 py-2 hover:bg-muted/60 transition-colors"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <UserAvatar
                                    name={r.employeeName}
                                    avatar={r.employeeAvatar}
                                    size="xs"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium text-foreground truncate">
                                      {r.title}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground truncate">
                                      {r.employeeName} · {r.currency} {r.amount.toLocaleString()}
                                    </p>
                                  </div>
                                </div>
                                <Badge variant="outline" className="text-[10px] shrink-0">
                                  {r.status === "APPROVED" ? "Pay" : "Pending"}
                                </Badge>
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {showActivitySection && <LiveActivity />}
        </div>
      )}
    </section>
  );
}
