import { useState, useCallback, useEffect, useMemo } from "react";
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
import { parseLocalDateInput } from "../analytics/components/chartHelpers";

import HRKPICards from "./components/HRKPICards";
import HRCharts from "./components/HRCharts";
import EmployeeLists from "./components/EmployeeLists";

type HRDatePreset = "today" | "7d" | "30d" | "month" | "custom";

const PRESET_OPTIONS: SegmentOption<Exclude<HRDatePreset, "custom">>[] = [
  { key: "today", label: "Today" },
  { key: "7d", label: "7D" },
  { key: "30d", label: "30D" },
  { key: "month", label: "This Month" },
];

function getPresetRange(preset: Exclude<HRDatePreset, "custom">) {
  const today = new Date();
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (preset === "7d") return { from: subDays(end, 6), to: end };
  if (preset === "30d") return { from: subDays(end, 29), to: end };
  if (preset === "month") return { from: startOfMonth(end), to: end };
  return { from: end, to: end };
}

export default function HRDashboard() {
  const [preset, setPreset] = useState<HRDatePreset>("today");
  const [dateRange, setDateRange] = useState(() => getPresetRange("today"));
  const [selectedDepartment, setSelectedDepartment] = useState<string>("all");
  const [selectedMember, setSelectedMember] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [timezone, setTimezone] = useState<string>("");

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
        console.error("Failed to fetch HR filters:", error);
      }
    };
    void fetchFilters();
  }, []);

  const handlePresetChange = (next: Exclude<HRDatePreset, "custom">) => {
    setPreset(next);
    setDateRange(getPresetRange(next));
  };

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    setLastUpdated(new Date());
    toast.success("HR Dashboard refreshed");
    setTimeout(() => setIsRefreshing(false), 600);
  }, []);

  const activeFilterCount = useMemo(
    () =>
      (selectedDepartment !== "all" ? 1 : 0) +
      (selectedMember !== "all" ? 1 : 0) +
      (preset !== "today" ? 1 : 0),
    [selectedDepartment, selectedMember, preset],
  );

  const clearFilters = () => {
    setSelectedDepartment("all");
    setSelectedMember("all");
    setPreset("today");
    setDateRange(getPresetRange("today"));
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const params = new URLSearchParams();
      if (selectedDepartment !== "all")
        params.append("department", selectedDepartment);
      if (selectedMember !== "all") params.append("memberId", selectedMember);
      params.append("dateFrom", format(dateRange.from, "yyyy-MM-dd"));
      params.append("dateTo", format(dateRange.to, "yyyy-MM-dd"));

      const response = await apiClient.get(
        `/hr-dashboard/export?${params.toString()}`,
        { responseType: "blob" },
      );
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `hr-report-${format(new Date(), "yyyy-MM-dd")}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success("Report exported successfully");
    } catch {
      toast.error("Failed to export report");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-w-0 flex-1 space-y-5 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title="HR Dashboard"
        description={`Workforce attendance, approvals, and holidays${
          timezone ? ` · ${timezone}` : ""
        } · Updated ${format(lastUpdated, "HH:mm:ss")}`}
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
              onClick={handleExport}
              disabled={isExporting}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
            >
              <Download className="h-4 w-4" />
              <span>{isExporting ? "Exporting..." : "Export CSV"}</span>
            </Button>
          </>
        }
      />

      <FilterBar onClear={clearFilters} activeCount={activeFilterCount}>
        <div className="w-full pb-1 sm:w-auto sm:pb-0">
          <SegmentedControl
            options={PRESET_OPTIONS}
            value={preset === "custom" ? "today" : preset}
            onChange={handlePresetChange}
            ariaLabel="HR date range preset"
          />
        </div>

        <FilterField label="From" className="sm:w-[155px]">
          <input
            type="date"
            aria-label="HR dashboard from date"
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
            aria-label="HR dashboard to date"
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

        <FilterField label="Member" className="sm:w-[180px]">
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

        <FilterField label="Team / Department" className="sm:w-[180px]">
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

      {/* KPI Cards + Pending Approvals + Upcoming Holidays */}
      <HRKPICards
        dateRange={dateRange}
        selectedDepartment={selectedDepartment}
        selectedMember={selectedMember}
        refreshKey={lastUpdated.getTime()}
        onTimezoneLoaded={setTimezone}
      />

      {/* Charts */}
      <HRCharts
        dateRange={dateRange}
        selectedDepartment={selectedDepartment}
        selectedMember={selectedMember}
        refreshKey={lastUpdated.getTime()}
      />

      {/* Employee Status Directory */}
      <EmployeeLists
        dateRange={dateRange}
        selectedDepartment={selectedDepartment}
        selectedMember={selectedMember}
        refreshKey={lastUpdated.getTime()}
      />
    </div>
  );
}
