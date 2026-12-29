import { useCallback, useEffect, useState, useMemo } from "react";
import { format, subDays } from "date-fns";
import {
  Download,
  RefreshCw,
  CheckCircle,
  XCircle,
  Clock,
  UserMinus,
  ClockFading,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import {
  PageHeader,
  FilterBar,
  FilterField,
  SearchInput,
  SegmentedControl,
  SurfaceCard,
  ErrorState,
  type SegmentOption,
} from "@/components/dashboard/shared";
import {
  csvCell,
  parseLocalDateInput,
} from "../analytics/components/chartHelpers";

import AttendanceTable, {
  type AttendanceRecord,
} from "./components/AttendanceTable";
import AttendanceRemindersSettings from "./components/AttendanceRemindersSettings";

interface AttendanceStats {
  total: number;
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  onLeave: number;
  notMarked: number;
  presentPercentage: number;
  absentPercentage: number;
}

type AttendanceTab = "daily" | "reminders";
type QuickDate = "today" | "yesterday" | "custom";

const TAB_OPTIONS: SegmentOption<AttendanceTab>[] = [
  { key: "daily", label: "Daily Attendance" },
  { key: "reminders", label: "Reminders & Holidays" },
];

export default function Attendance() {
  const canManageReminders = useAuthStore(
    (state) => state.user?.permissions?.includes("hr_dashboard") ?? false,
  );
  const [activeTab, setActiveTab] = useState<AttendanceTab>("daily");
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const [quickDate, setQuickDate] = useState<QuickDate>("today");
  const [selectedDepartment, setSelectedDepartment] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [currentRecords, setCurrentRecords] = useState<AttendanceRecord[]>([]);

  const [stats, setStats] = useState<AttendanceStats>({
    total: 0,
    present: 0,
    absent: 0,
    late: 0,
    halfDay: 0,
    onLeave: 0,
    notMarked: 0,
    presentPercentage: 0,
    absentPercentage: 0,
  });
  const [isStatsLoading, setIsStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [monthlyAvg, setMonthlyAvg] = useState(0);

  useEffect(() => {
    const fetchTeams = async () => {
      try {
        const res = await apiClient.get("/teams");
        if (res.data?.success) setTeams(res.data.data || []);
      } catch (err) {
        console.error("Failed to fetch teams:", err);
      }
    };
    void fetchTeams();
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      setIsStatsLoading(true);
      setStatsError(null);
      const dateStr = format(selectedDate, "yyyy-MM-dd");
      const response = await apiClient.get(`/attendance/stats?date=${dateStr}`);
      if (response.data?.success) {
        setStats(response.data.data);
      } else {
        setStatsError("Failed to load attendance summary.");
      }
    } catch (error) {
      console.error("Failed to fetch attendance stats:", error);
      setStatsError("Could not load attendance summary.");
    } finally {
      setIsStatsLoading(false);
    }
  }, [selectedDate]);

  const fetchMonthlyAvg = useCallback(async () => {
    try {
      const month = selectedDate.getMonth() + 1;
      const year = selectedDate.getFullYear();
      const response = await apiClient.get(
        `/attendance/monthly?month=${month}&year=${year}`,
      );
      if (response.data?.success) {
        setMonthlyAvg(response.data.data.averageAttendance || 0);
      }
    } catch (error) {
      console.error("Failed to fetch monthly stats:", error);
    }
  }, [selectedDate]);

  useEffect(() => {
    void fetchStats();
    void fetchMonthlyAvg();
  }, [fetchStats, fetchMonthlyAvg]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([fetchStats(), fetchMonthlyAvg()]);
    setRefreshKey((prev) => prev + 1);
    setTimeout(() => setIsRefreshing(false), 500);
  };

  const handleQuickDate = (type: "today" | "yesterday") => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    setQuickDate(type);
    setSelectedDate(type === "yesterday" ? subDays(today, 1) : today);
  };

  const handleExportCsv = () => {
    const dateStr = format(selectedDate, "yyyy-MM-dd");
    const rows = currentRecords.filter((emp) => {
      const matchesDept =
        selectedDepartment === "all" ||
        (emp.team || "").toLowerCase() === selectedDepartment.toLowerCase();
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        emp.name.toLowerCase().includes(q) ||
        (emp.email || "").toLowerCase().includes(q) ||
        (emp.team || "").toLowerCase().includes(q);
      return matchesDept && matchesSearch;
    });

    if (rows.length === 0) {
      toast.info("No attendance records to export for this filter.");
      return;
    }

    const headers = [
      "Date",
      "Employee",
      "Email",
      "Team",
      "Role",
      "Check-in",
      "Check-out",
      "Work Minutes",
      "Status",
      "Notes",
    ];
    const lines = [
      headers.map(csvCell).join(","),
      ...rows.map((r) =>
        [
          dateStr,
          r.name,
          r.email,
          r.team || "",
          r.role || "",
          r.checkInTime || "",
          r.checkOutTime || "",
          r.totalMinutes ?? "",
          r.status || "NOT_MARKED",
          r.notes || "",
        ]
          .map(csvCell)
          .join(","),
      ),
    ];

    const blob = new Blob([lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-${dateStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} attendance rows to CSV`);
  };

  const activeFilterCount = useMemo(
    () =>
      (selectedDepartment !== "all" ? 1 : 0) +
      (searchQuery.trim() ? 1 : 0) +
      (quickDate !== "today" ? 1 : 0),
    [selectedDepartment, searchQuery, quickDate],
  );

  const clearFilters = () => {
    setSelectedDepartment("all");
    setSearchQuery("");
    handleQuickDate("today");
  };

  const absentPct =
    stats.total > 0 ? Math.round((stats.absent / stats.total) * 100) : 0;
  const lateCount = useMemo(() => {
    const dept = selectedDepartment.toLowerCase();
    return currentRecords.filter((r) => {
      const matchDept =
        dept === "all" || (r.team || "").toLowerCase() === dept;
      return matchDept && r.status === "LATE";
    }).length;
  }, [currentRecords, selectedDepartment]);

  const kpiCards = [
    {
      key: "present",
      label: "Present",
      value: stats.present,
      sub: `${stats.presentPercentage ?? 0}% of strength · incl. ${lateCount} late`,
      icon: CheckCircle,
      iconClass: "text-emerald-600 dark:text-emerald-400",
      iconBg: "bg-emerald-500/10",
    },
    {
      key: "absent",
      label: "Absent",
      value: stats.absent,
      sub: `${stats.absentPercentage ?? absentPct}% on selected day`,
      icon: XCircle,
      iconClass: "text-rose-600 dark:text-rose-400",
      iconBg: "bg-rose-500/10",
    },
    {
      key: "onLeave",
      label: "On Leave",
      value: stats.onLeave,
      sub: "Approved leaves",
      icon: UserMinus,
      iconClass: "text-blue-600 dark:text-blue-400",
      iconBg: "bg-blue-500/10",
    },
    {
      key: "monthlyAvg",
      label: "Month Avg",
      value: `${monthlyAvg}%`,
      sub: format(selectedDate, "MMMM yyyy"),
      icon: Clock,
      iconClass: "text-indigo-600 dark:text-indigo-400",
      iconBg: "bg-indigo-500/10",
    },
    {
      key: "halfDay",
      label: "Half Day",
      value: stats.halfDay,
      sub: `${stats.total > 0 ? Math.round((stats.halfDay / stats.total) * 100) : 0}% on selected day`,
      icon: ClockFading,
      iconClass: "text-amber-600 dark:text-amber-400",
      iconBg: "bg-amber-500/10",
    },
  ];

  return (
    <div className="min-w-0 flex-1 space-y-5 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title="Attendance Management"
        description={
          activeTab === "reminders"
            ? "Configure missed punch-in reminders, weekly offs, and workspace holidays"
            : `Mark and review daily attendance · ${format(selectedDate, "dd MMM yyyy")}`
        }
        badge={
          activeTab === "daily"
            ? `${stats.total} member${stats.total === 1 ? "" : "s"}`
            : undefined
        }
        badgeTone="neutral"
        actions={
          activeTab === "daily" ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleRefresh()}
                disabled={isRefreshing}
                className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isRefreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
                />
                <span>Refresh</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleExportCsv}
                disabled={currentRecords.length === 0}
                className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
              >
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </Button>
            </>
          ) : undefined
        }
      />

      {canManageReminders && (
        <SegmentedControl
          options={TAB_OPTIONS}
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="Attendance sections"
          className="flex-wrap overflow-visible"
        />
      )}

      {canManageReminders && activeTab === "reminders" ? (
        <AttendanceRemindersSettings />
      ) : (
        <>
          <FilterBar onClear={clearFilters} activeCount={activeFilterCount}>
            <FilterField label="Search" className="sm:flex-1 sm:min-w-[200px]">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search employee name, email, or team..."
                ariaLabel="Search employees"
              />
            </FilterField>

            <FilterField label="Date" className="sm:w-[160px]">
              <input
                type="date"
                aria-label="Attendance date"
                value={format(selectedDate, "yyyy-MM-dd")}
                onChange={(e) => {
                  const next = parseLocalDateInput(e.target.value, selectedDate);
                  setQuickDate("custom");
                  setSelectedDate(next);
                }}
                className="flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[38px]"
              />
            </FilterField>

            <div className="flex w-full gap-2 sm:w-auto">
              <Button
                type="button"
                variant={quickDate === "today" ? "default" : "outline"}
                size="sm"
                onClick={() => handleQuickDate("today")}
                className="min-h-[44px] flex-1 cursor-pointer sm:min-h-[38px] sm:flex-initial"
              >
                Today
              </Button>
              <Button
                type="button"
                variant={quickDate === "yesterday" ? "default" : "outline"}
                size="sm"
                onClick={() => handleQuickDate("yesterday")}
                className="min-h-[44px] flex-1 cursor-pointer sm:min-h-[38px] sm:flex-initial"
              >
                Yesterday
              </Button>
            </div>

            <FilterField label="Team" className="sm:w-[175px]">
              <Select
                value={selectedDepartment}
                onValueChange={setSelectedDepartment}
              >
                <SelectTrigger
                  aria-label="Filter by team"
                  className="min-h-[44px] w-full sm:min-h-[38px]"
                >
                  <SelectValue placeholder="All Teams" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Teams</SelectItem>
                  {teams.map((t) => (
                    <SelectItem key={t.id} value={t.name}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterField>
          </FilterBar>

          {/* Summary KPI Cards */}
          {statsError ? (
            <SurfaceCard>
              <ErrorState
                title="Could not load attendance summary"
                message={statsError}
                onRetry={() => void fetchStats()}
              />
            </SurfaceCard>
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {kpiCards.map((c) => {
                const Icon = c.icon;
                return (
                  <SurfaceCard
                    key={c.key}
                    padding="md"
                    className={`flex flex-col justify-between gap-2 ${
                      c.key === "halfDay" ? "col-span-2 lg:col-span-1" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        {c.label}
                      </span>
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${c.iconBg}`}
                      >
                        <Icon className={`h-4 w-4 ${c.iconClass}`} />
                      </div>
                    </div>
                    {isStatsLoading ? (
                      <Skeleton className="h-7 w-14" />
                    ) : (
                      <div className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                        {c.value}
                      </div>
                    )}
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {c.sub}
                    </p>
                  </SurfaceCard>
                );
              })}
            </div>
          )}

          {/* Attendance Sheet */}
          <AttendanceTable
            key={refreshKey}
            selectedDate={selectedDate}
            selectedDepartment={selectedDepartment}
            searchQuery={searchQuery}
            onStatsUpdate={() => {
              void fetchStats();
              void fetchMonthlyAvg();
            }}
            onRecordsLoaded={setCurrentRecords}
          />
        </>
      )}
    </div>
  );
}
