import React, { useEffect, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Users,
  UserCheck,
  UserMinus,
  CheckCircle,
  XCircle,
  Clock,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  CalendarDays,
  Receipt,
  CalendarOff,
  ChevronRight,
} from "lucide-react";
import { format } from "date-fns";
import apiClient from "@/api/client";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { SurfaceCard, ErrorState } from "@/components/dashboard/shared";

interface HRKPICardsProps {
  dateRange: { from: Date; to: Date };
  selectedDepartment: string;
  selectedMember?: string;
  refreshKey?: number;
  onTimezoneLoaded?: (tz: string) => void;
}

interface HolidayItem {
  id: string;
  holidayDate: string;
  name: string;
}

interface HRKPIResponse {
  totalEmployees: number;
  activeEmployees: number;
  onLeave: number;
  presentToday: number;
  lateToday: number;
  halfDayToday: number;
  absentToday: number;
  notMarkedToday: number;
  newHiresThisMonth: number;
  timezone?: string;
  weeklyOffDays?: number[];
  upcomingHolidays?: HolidayItem[];
  pendingApprovals?: {
    leaves: number;
    reimbursements: number;
  };
  previousPeriod?: {
    startDate: string;
    endDate: string;
    present: number;
    late: number;
    absent: number;
    onLeave: number;
    newHires: number;
  };
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatHolidayDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}

function DeltaChip({
  diff,
  tone,
}: {
  diff: number;
  tone: "good-up" | "good-down" | "neutral";
}) {
  if (diff === 0) return null;
  const positive = diff > 0;
  const isGood =
    tone === "neutral"
      ? null
      : tone === "good-up"
        ? positive
        : !positive;
  const Icon = positive ? ArrowUpRight : ArrowDownRight;
  const cls =
    isGood === null
      ? "bg-muted text-muted-foreground"
      : isGood
        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
        : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300";

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${cls}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      {positive ? `+${diff}` : diff}
    </span>
  );
}

const HRKPICards: React.FC<HRKPICardsProps> = ({
  dateRange,
  selectedDepartment,
  selectedMember = "all",
  refreshKey,
  onTimezoneLoaded,
}) => {
  const [kpiData, setKpiData] = useState<HRKPIResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchKPI = useCallback(async () => {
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
        `/hr-dashboard/kpi?${params.toString()}`,
      );
      if (response.data?.success) {
        const data: HRKPIResponse = response.data.data;
        setKpiData(data);
        if (data.timezone && onTimezoneLoaded) onTimezoneLoaded(data.timezone);
      } else {
        setError("Failed to load HR KPI metrics.");
      }
    } catch (err) {
      console.error("Failed to fetch HR KPI data:", err);
      setError("Could not load HR metrics. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [selectedDepartment, selectedMember, dateRange, onTimezoneLoaded]);

  useEffect(() => {
    void fetchKPI();
  }, [fetchKPI, refreshKey]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SurfaceCard key={i} padding="md" className="space-y-3">
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="h-8 w-8 rounded-lg" />
              </div>
              <Skeleton className="h-7 w-14" />
              <Skeleton className="h-3 w-28" />
            </SurfaceCard>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !kpiData) {
    return (
      <SurfaceCard>
        <ErrorState
          title="Could not load HR overview"
          message={error || "No data returned from server."}
          onRetry={() => void fetchKPI()}
        />
      </SurfaceCard>
    );
  }

  const prev = kpiData.previousPeriod;
  const activePct =
    kpiData.totalEmployees > 0
      ? Math.round((kpiData.activeEmployees / kpiData.totalEmployees) * 100)
      : 0;
  const presentPct =
    kpiData.totalEmployees > 0
      ? Math.round((kpiData.presentToday / kpiData.totalEmployees) * 100)
      : 0;

  const isSingleDay =
    format(dateRange.from, "yyyy-MM-dd") === format(dateRange.to, "yyyy-MM-dd");
  const periodLabel = isSingleDay ? "vs previous day" : "vs previous period";

  const cards = [
    {
      key: "present",
      title: "Present",
      value: kpiData.presentToday,
      icon: CheckCircle,
      iconClass: "text-emerald-600 dark:text-emerald-400",
      iconBg: "bg-emerald-500/10",
      diff: prev ? kpiData.presentToday - prev.present : 0,
      tone: "good-up" as const,
      subtitle: `${presentPct}% of workforce · incl. ${kpiData.lateToday || 0} late`,
    },
    {
      key: "late",
      title: "Late",
      value: kpiData.lateToday || 0,
      icon: Clock,
      iconClass: "text-amber-600 dark:text-amber-400",
      iconBg: "bg-amber-500/10",
      diff: prev ? (kpiData.lateToday || 0) - prev.late : 0,
      tone: "good-down" as const,
      subtitle: prev ? `${periodLabel} (${prev.late})` : "Marked late",
    },
    {
      key: "absent",
      title: "Absent",
      value: kpiData.absentToday,
      icon: XCircle,
      iconClass: "text-rose-600 dark:text-rose-400",
      iconBg: "bg-rose-500/10",
      diff: prev ? kpiData.absentToday - prev.absent : 0,
      tone: "good-down" as const,
      subtitle: prev ? `${periodLabel} (${prev.absent})` : "Marked absent",
    },
    {
      key: "onLeave",
      title: "On Leave",
      value: kpiData.onLeave,
      icon: UserMinus,
      iconClass: "text-blue-600 dark:text-blue-400",
      iconBg: "bg-blue-500/10",
      diff: prev ? kpiData.onLeave - prev.onLeave : 0,
      tone: "neutral" as const,
      subtitle: prev ? `${periodLabel} (${prev.onLeave})` : "Approved leave",
    },
    {
      key: "workforce",
      title: "Active Workforce",
      value: kpiData.activeEmployees,
      icon: Users,
      iconClass: "text-indigo-600 dark:text-indigo-400",
      iconBg: "bg-indigo-500/10",
      diff: 0,
      tone: "neutral" as const,
      subtitle: `${activePct}% active · ${kpiData.notMarkedToday || 0} not marked`,
    },
    {
      key: "newHires",
      title: "New Hires",
      value: kpiData.newHiresThisMonth,
      icon: TrendingUp,
      iconClass: "text-violet-600 dark:text-violet-400",
      iconBg: "bg-violet-500/10",
      diff: prev ? kpiData.newHiresThisMonth - prev.newHires : 0,
      tone: "neutral" as const,
      subtitle: prev ? `${periodLabel} (${prev.newHires})` : "Joined in period",
    },
  ];

  const pendingLeaves = kpiData.pendingApprovals?.leaves || 0;
  const pendingReimbursements = kpiData.pendingApprovals?.reimbursements || 0;
  const holidays = kpiData.upcomingHolidays || [];
  const weekOffLabels = (kpiData.weeklyOffDays || [])
    .filter((d) => d >= 0 && d <= 6)
    .map((d) => WEEKDAY_NAMES[d]);

  return (
    <div className="space-y-4">
      {/* Headline KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <SurfaceCard
              key={c.key}
              padding="md"
              className="flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {c.title}
                </span>
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${c.iconBg}`}
                >
                  <Icon className={`h-4 w-4 ${c.iconClass}`} />
                </div>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {c.value.toLocaleString()}
                </span>
                <DeltaChip diff={c.diff} tone={c.tone} />
              </div>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {c.subtitle}
              </p>
            </SurfaceCard>
          );
        })}
      </div>

      {/* Actionable Row: Pending Approvals + Upcoming Holidays */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SurfaceCard padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Pending Approvals
              </h2>
              <p className="text-xs text-muted-foreground">
                Workspace requests awaiting review
              </p>
            </div>
            <Badge
              variant="secondary"
              className={`tabular-nums ${
                pendingLeaves + pendingReimbursements > 0
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  : ""
              }`}
            >
              {pendingLeaves + pendingReimbursements} open
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
            <Link
              to="/dashboard/leave-management"
              className="flex min-h-[56px] items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                  <UserCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-muted-foreground">
                    Leave Requests
                  </p>
                  <p className="text-lg font-bold leading-tight text-foreground tabular-nums">
                    {pendingLeaves}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>

            <Link
              to="/dashboard/reimbursment-management"
              className="flex min-h-[56px] items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Receipt className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-muted-foreground">
                    Reimbursements
                  </p>
                  <p className="text-lg font-bold leading-tight text-foreground tabular-nums">
                    {pendingReimbursements}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          </div>
        </SurfaceCard>

        <SurfaceCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Upcoming Holidays
              </h2>
              <p className="text-xs text-muted-foreground">
                {weekOffLabels.length > 0
                  ? `Weekly off: ${weekOffLabels.join(", ")}`
                  : "No weekly off days configured"}
              </p>
            </div>
            <Link
              to="/dashboard/hr-calendar"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:underline sm:min-h-[32px]"
            >
              Open HR Calendar
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {holidays.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-border bg-muted/20 px-3.5 py-3 text-xs text-muted-foreground">
              <CalendarOff className="h-4 w-4 shrink-0" />
              <span>No upcoming workspace holidays scheduled yet.</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              {holidays.map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate font-medium text-foreground">
                      {h.name}
                    </span>
                  </div>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {formatHolidayDate(h.holidayDate)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
};

export default React.memo(HRKPICards);
