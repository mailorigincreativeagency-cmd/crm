import React, { useEffect, useState, useCallback, useMemo } from "react";
import { Users } from "lucide-react";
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
import {
  SurfaceCard,
  TableShell,
  SegmentedControl,
  SearchInput,
  LoadingState,
  EmptyState,
  ErrorState,
  type SegmentOption,
} from "@/components/dashboard/shared";

interface EmployeeListsProps {
  dateRange: { from: Date; to: Date };
  selectedDepartment: string;
  selectedMember: string;
  refreshKey?: number;
}

interface Employee {
  id: string;
  name: string;
  email: string;
  department: string;
  role: string;
  status: string;
  avatar?: string | null;
  initials: string;
}

interface EmployeeData {
  present: Employee[];
  late: Employee[];
  absent: Employee[];
  onLeave: Employee[];
  halfDay: Employee[];
  notMarked: Employee[];
}

type StatusTab =
  | "present"
  | "late"
  | "absent"
  | "onLeave"
  | "halfDay"
  | "notMarked";

const STATUS_BADGE: Record<StatusTab, { label: string; className: string }> = {
  present: {
    label: "Present",
    className:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  late: {
    label: "Late",
    className:
      "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  },
  absent: {
    label: "Absent",
    className:
      "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
  },
  onLeave: {
    label: "On Leave",
    className:
      "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  },
  halfDay: {
    label: "Half Day",
    className:
      "bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300",
  },
  notMarked: {
    label: "Not Marked",
    className: "bg-muted text-muted-foreground",
  },
};

const EmployeeLists: React.FC<EmployeeListsProps> = ({
  dateRange,
  selectedDepartment,
  selectedMember,
  refreshKey,
}) => {
  const [employeeData, setEmployeeData] = useState<EmployeeData | null>(null);
  const [activeTab, setActiveTab] = useState<StatusTab>("present");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchEmployees = useCallback(async () => {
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
        `/hr-dashboard/employees?${params.toString()}`,
      );
      if (response.data?.success) {
        const d = response.data.data || {};
        setEmployeeData({
          present: d.present || [],
          late: d.late || [],
          absent: d.absent || [],
          onLeave: d.onLeave || [],
          halfDay: d.halfDay || [],
          notMarked: d.notMarked || [],
        });
      } else {
        setError("Failed to load employee status lists.");
      }
    } catch (err) {
      console.error("Failed to fetch employee data:", err);
      setError("Could not load employee status lists. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [selectedDepartment, selectedMember, dateRange]);

  useEffect(() => {
    void fetchEmployees();
  }, [fetchEmployees, refreshKey]);

  const tabOptions: SegmentOption<StatusTab>[] = useMemo(
    () => [
      {
        key: "present",
        label: "Present",
        count: employeeData?.present.length ?? 0,
      },
      { key: "late", label: "Late", count: employeeData?.late.length ?? 0 },
      {
        key: "absent",
        label: "Absent",
        count: employeeData?.absent.length ?? 0,
      },
      {
        key: "onLeave",
        label: "On Leave",
        count: employeeData?.onLeave.length ?? 0,
      },
      {
        key: "halfDay",
        label: "Half Day",
        count: employeeData?.halfDay.length ?? 0,
      },
      {
        key: "notMarked",
        label: "Not Marked",
        count: employeeData?.notMarked.length ?? 0,
      },
    ],
    [employeeData],
  );

  const visibleEmployees = useMemo(() => {
    const list = employeeData?.[activeTab] || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.role.toLowerCase().includes(q),
    );
  }, [employeeData, activeTab, search]);

  const activeBadge = STATUS_BADGE[activeTab];

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="space-y-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              Employee Status Directory
            </h2>
            <p className="text-xs text-muted-foreground">
              Browse members grouped by attendance status for the selected range
            </p>
          </div>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search name, team, or role..."
            ariaLabel="Search employees"
            className="sm:w-64"
          />
        </div>

        <SegmentedControl
          options={tabOptions}
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel="Employee attendance status tabs"
        />
      </div>

      {isLoading ? (
        <LoadingState variant="list" rows={5} />
      ) : error ? (
        <ErrorState
          title="Could not load employees"
          message={error}
          onRetry={() => void fetchEmployees()}
        />
      ) : visibleEmployees.length === 0 ? (
        <EmptyState
          icon={Users}
          title={
            search
              ? "No matching employees"
              : `No employees marked ${activeBadge.label.toLowerCase()}`
          }
          description={
            search
              ? "Try a different search term or status tab."
              : "Adjust your date range, team filter, or switch status tabs."
          }
        />
      ) : (
        <>
          {/* Mobile / Tablet Card View (< lg) */}
          <div className="divide-y divide-border lg:hidden">
            {visibleEmployees.map((emp) => (
              <div key={emp.id} className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar
                      name={emp.name}
                      avatar={emp.avatar}
                      initials={emp.initials}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {emp.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {emp.email}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="secondary"
                    className={`shrink-0 text-[11px] ${activeBadge.className}`}
                  >
                    {activeBadge.label}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="rounded bg-muted px-2 py-0.5 font-medium text-foreground">
                    {emp.department}
                  </span>
                  <span>{emp.role}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (lg+) */}
          <TableShell className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>Employee</TableHead>
                  <TableHead>Team</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleEmployees.map((emp) => (
                  <TableRow key={emp.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          name={emp.name}
                          avatar={emp.avatar}
                          initials={emp.initials}
                          size="md"
                        />
                        <span className="font-medium text-foreground">
                          {emp.name}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {emp.department}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {emp.role}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {emp.email}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="secondary"
                        className={`text-[11px] ${activeBadge.className}`}
                      >
                        {activeBadge.label}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableShell>
        </>
      )}
    </SurfaceCard>
  );
};

export default React.memo(EmployeeLists);
