import { useState, useEffect, useMemo } from "react";
import { format, subDays, startOfMonth } from "date-fns";
import { Download, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import apiClient from "@/api/client";
import {
  PageHeader,
  FilterBar,
  FilterField,
  SegmentedControl,
  type SegmentOption,
} from "@/components/dashboard/shared";

import KPICards from "./components/KPICards";
import OverviewCharts from "./components/OverviewCharts";
import TaskDetailsTable from "./components/TaskDetailsTable";
import TeamPerformance from "./components/TeamPerformance";
import InsightsSection from "./components/InsightsSection";
import { parseLocalDateInput } from "./components/chartHelpers";

type AnalyticsTab = "overview" | "team" | "tasks" | "insights";
type DatePreset = "7d" | "30d" | "90d" | "month" | "custom";

const TAB_OPTIONS: SegmentOption<AnalyticsTab>[] = [
  { key: "overview", label: "Overview" },
  { key: "team", label: "Team Performance" },
  { key: "tasks", label: "Task Details" },
  { key: "insights", label: "Insights" },
];

const PRESET_OPTIONS: SegmentOption<Exclude<DatePreset, "custom">>[] = [
  { key: "7d", label: "7D" },
  { key: "30d", label: "30D" },
  { key: "90d", label: "90D" },
  { key: "month", label: "This Month" },
];

function getPresetRange(preset: Exclude<DatePreset, "custom">) {
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (preset === "7d") return { from: subDays(end, 6), to: end };
  if (preset === "90d") return { from: subDays(end, 89), to: end };
  if (preset === "month") return { from: startOfMonth(end), to: end };
  return { from: subDays(end, 29), to: end };
}

export default function AnalyticsReport() {
  const [preset, setPreset] = useState<DatePreset>("30d");
  const [dateRange, setDateRange] = useState(() => getPresetRange("30d"));
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("overview");

  const [selectedMember, setSelectedMember] = useState<string>("all");
  const [selectedTeam, setSelectedTeam] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedPriority, setSelectedPriority] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    const fetchFilters = async () => {
      try {
        const [membersRes, teamsRes] = await Promise.all([
          apiClient.get("/users/workspace-members"),
          apiClient.get("/teams"),
        ]);
        if (membersRes.data?.success) setMembers(membersRes.data.data || []);
        if (teamsRes.data?.success) setTeams(teamsRes.data.data || []);
      } catch (error) {
        console.error("Failed to fetch analytics filters:", error);
      }
    };
    void fetchFilters();
  }, []);

  const handlePresetChange = (next: Exclude<DatePreset, "custom">) => {
    setPreset(next);
    setDateRange(getPresetRange(next));
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    setLastUpdated(new Date());
    setTimeout(() => setIsRefreshing(false), 600);
  };

  const activeFilterCount = useMemo(() => {
    return (
      (selectedMember !== "all" ? 1 : 0) +
      (selectedTeam !== "all" ? 1 : 0) +
      (selectedStatus !== "all" ? 1 : 0) +
      (selectedPriority !== "all" ? 1 : 0) +
      (preset !== "30d" ? 1 : 0)
    );
  }, [selectedMember, selectedTeam, selectedStatus, selectedPriority, preset]);

  const clearFilters = () => {
    setSelectedMember("all");
    setSelectedTeam("all");
    setSelectedStatus("all");
    setSelectedPriority("all");
    setPreset("30d");
    setDateRange(getPresetRange("30d"));
  };

  const filterProps = {
    dateRange,
    selectedMember,
    selectedTeam,
    selectedStatus,
    selectedPriority,
    refreshKey: lastUpdated.getTime(),
  };

  const handleExportPDF = async () => {
    setIsExporting(true);
    const loadingToast = toast.loading("Generating PDF report...");

    try {
      const { default: ExportPdfService } = await import(
        "@/services/exportPdf.service"
      );
      const exporter = new ExportPdfService();

      const params = new URLSearchParams();
      if (dateRange.from)
        params.append("dateFrom", format(dateRange.from, "yyyy-MM-dd"));
      if (dateRange.to)
        params.append("dateTo", format(dateRange.to, "yyyy-MM-dd"));
      if (selectedMember !== "all") params.append("memberId", selectedMember);
      if (selectedTeam !== "all") params.append("teamId", selectedTeam);
      if (selectedStatus !== "all") params.append("status", selectedStatus);
      if (selectedPriority !== "all")
        params.append("priority", selectedPriority);
      const filterParams = params.toString();

      const [
        kpiRes,
        chartsRes,
        taskRes,
        performanceRes,
        workloadRes,
        completionRes,
        attendanceRes,
        employeeDistRes,
        leaveTrendsRes,
      ] = await Promise.all([
        apiClient.get(`/analytics/kpi?${filterParams}`),
        apiClient.get(`/analytics/charts?${filterParams}`),
        apiClient.get(`/analytics/tasks?${filterParams}`),
        apiClient.get(`/analytics/team?${filterParams}`),
        apiClient.get(`/analytics/team-workload?${filterParams}`),
        apiClient.get(`/analytics/team-completion-rate?${filterParams}`),
        apiClient.get(`/analytics/attendance-trend?${filterParams}`),
        apiClient.get(`/analytics/employee-distribution`),
        apiClient.get(`/analytics/leave-trends?${filterParams}`),
      ]);

      exporter.addReportHeader(
        format(dateRange.from, "dd/MM/yyyy"),
        format(dateRange.to, "dd/MM/yyyy"),
      );

      if (kpiRes.data.success) exporter.addKPISection(kpiRes.data.data);
      if (chartsRes.data.success && chartsRes.data.data.statusDistribution) {
        exporter.addStatusDistribution(chartsRes.data.data.statusDistribution);
      }
      if (chartsRes.data.success && chartsRes.data.data.priorityBreakdown) {
        exporter.addPriorityBreakdown(chartsRes.data.data.priorityBreakdown);
      }
      if (taskRes.data.success) exporter.addTaskDetailsSection(taskRes.data.data);
      if (performanceRes.data.success) {
        exporter.addTeamPerformanceSection(performanceRes.data.data);
      }
      if (workloadRes.data.success) {
        exporter.addTeamWorkloadSection(workloadRes.data.data);
      }
      if (attendanceRes.data.success) {
        exporter.addAttendanceSection(attendanceRes.data.data);
      }
      if (employeeDistRes.data.success) {
        exporter.addEmployeeDistributionSection(employeeDistRes.data.data);
      }
      if (leaveTrendsRes.data.success) {
        const leaveRes = leaveTrendsRes.data.data;
        exporter.addLeaveTrendsSection(
          leaveRes.data || [],
          leaveRes.leaveTypeKeys || [],
          leaveRes.leaveTypeLabels || {},
        );
      }

      exporter.save();
      toast.dismiss(loadingToast);
      toast.success("PDF report downloaded successfully!");
    } catch (error) {
      toast.dismiss(loadingToast);
      console.error("PDF export failed:", error);
      toast.error("Failed to generate PDF report. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-w-0 flex-1 space-y-5 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title="Analytics"
        description={`Real-time task, team, and workforce insights · Updated ${format(lastUpdated, "HH:mm:ss")}`}
        badge="● Live"
        badgeTone="emerald"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefresh}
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
              onClick={handleExportPDF}
              disabled={isExporting}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
            >
              <Download className="h-4 w-4" />
              <span>{isExporting ? "Exporting..." : "Export PDF"}</span>
            </Button>
          </>
        }
      />

      <FilterBar onClear={clearFilters} activeCount={activeFilterCount}>
        <div className="w-full pb-1 sm:w-auto sm:pb-0">
          <SegmentedControl
            options={PRESET_OPTIONS}
            value={preset === "custom" ? "30d" : preset}
            onChange={handlePresetChange}
            ariaLabel="Date range preset"
          />
        </div>

        <FilterField label="From" className="sm:w-[155px]">
          <input
            type="date"
            aria-label="Analytics from date"
            value={format(dateRange.from, "yyyy-MM-dd")}
            onChange={(e) => {
              const nextFrom = parseLocalDateInput(
                e.target.value,
                dateRange.from,
              );
              setPreset("custom");
              setDateRange((prev) => ({
                from: nextFrom,
                to: nextFrom > prev.to ? nextFrom : prev.to,
              }));
            }}
            className="flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[38px]"
          />
        </FilterField>

        <FilterField label="To" className="sm:w-[155px]">
          <input
            type="date"
            aria-label="Analytics to date"
            value={format(dateRange.to, "yyyy-MM-dd")}
            onChange={(e) => {
              const nextTo = parseLocalDateInput(e.target.value, dateRange.to);
              setPreset("custom");
              setDateRange((prev) => ({
                from: nextTo < prev.from ? nextTo : prev.from,
                to: nextTo,
              }));
            }}
            className="flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[38px]"
          />
        </FilterField>

        <FilterField label="Member" className="sm:w-[170px]">
          <Select value={selectedMember} onValueChange={setSelectedMember}>
            <SelectTrigger
              aria-label="Filter by member"
              className="min-h-[44px] w-full sm:min-h-[38px]"
            >
              <SelectValue placeholder="All Members" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Members</SelectItem>
              {members.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Team" className="sm:w-[160px]">
          <Select value={selectedTeam} onValueChange={setSelectedTeam}>
            <SelectTrigger
              aria-label="Filter by team"
              className="min-h-[44px] w-full sm:min-h-[38px]"
            >
              <SelectValue placeholder="All Teams" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Teams</SelectItem>
              {teams.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Status" className="sm:w-[150px]">
          <Select value={selectedStatus} onValueChange={setSelectedStatus}>
            <SelectTrigger
              aria-label="Filter by status"
              className="min-h-[44px] w-full sm:min-h-[38px]"
            >
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="Todo">Todo</SelectItem>
              <SelectItem value="In progress">In Progress</SelectItem>
              <SelectItem value="Done">Done</SelectItem>
              <SelectItem value="On Hold">On Hold</SelectItem>
              <SelectItem value="Cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Priority" className="sm:w-[140px]">
          <Select value={selectedPriority} onValueChange={setSelectedPriority}>
            <SelectTrigger
              aria-label="Filter by priority"
              className="min-h-[44px] w-full sm:min-h-[38px]"
            >
              <SelectValue placeholder="All Priority" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priority</SelectItem>
              <SelectItem value="Low">Low</SelectItem>
              <SelectItem value="Medium">Medium</SelectItem>
              <SelectItem value="High">High</SelectItem>
              <SelectItem value="Urgent">Urgent</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>
      </FilterBar>

      {/* Headline KPI Cards */}
      <KPICards {...filterProps} />

      {/* Section Navigation */}
      <SegmentedControl
        options={TAB_OPTIONS}
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel="Analytics sections"
      />

      {/* Active Section */}
      <div className="min-w-0">
        {activeTab === "overview" && <OverviewCharts {...filterProps} />}
        {activeTab === "team" && <TeamPerformance {...filterProps} />}
        {activeTab === "tasks" && <TaskDetailsTable {...filterProps} />}
        {activeTab === "insights" && <InsightsSection {...filterProps} />}
      </div>
    </div>
  );
}
