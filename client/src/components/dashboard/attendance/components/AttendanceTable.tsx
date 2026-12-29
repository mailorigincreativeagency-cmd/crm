import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Loader2, Settings, Users } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import apiClient from "@/api/client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  SurfaceCard,
  TableShell,
  LoadingState,
  EmptyState,
  ErrorState,
  responsiveDialogClass,
} from "@/components/dashboard/shared";

export interface AttendanceRecord {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  initials: string;
  team: string;
  department: string;
  role: string;
  status: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  totalMinutes: number | null;
  notes: string | null;
  attendanceId: string | null;
}

interface AttendanceSettings {
  id: string;
  workspaceId: string;
  minimumPresentMinutes: number;
  minimumHalfDayMinutes: number;
  createdAt: string;
  updatedAt: string;
}

interface AttendanceTableProps {
  selectedDate: Date;
  selectedDepartment: string;
  searchQuery: string;
  onStatsUpdate?: () => void;
  onRecordsLoaded?: (rows: AttendanceRecord[]) => void;
}

const MANUAL_STATUSES = [
  "Present",
  "Half Day",
  "Late",
  "Absent",
  "On Leave",
] as const;

const STATUS_BADGE_MAP: Record<
  string,
  { label: string; className: string }
> = {
  PRESENT: {
    label: "Present",
    className:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  ABSENT: {
    label: "Absent",
    className:
      "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
  },
  LATE: {
    label: "Late",
    className:
      "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  },
  HALF_DAY: {
    label: "Half Day",
    className:
      "bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300",
  },
  ON_LEAVE: {
    label: "On Leave",
    className:
      "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  },
};

const ACTION_BTN_TONE: Record<string, string> = {
  Present:
    "text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40",
  "Half Day":
    "text-violet-700 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-violet-950/40",
  Late: "text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40",
  Absent:
    "text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40",
  "On Leave":
    "text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40",
};

const AttendanceTable: React.FC<AttendanceTableProps> = ({
  selectedDate,
  selectedDepartment,
  searchQuery,
  onStatsUpdate,
  onRecordsLoaded,
}) => {
  const [attendanceData, setAttendanceData] = useState<AttendanceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [submittingInfo, setSubmittingInfo] = useState<{
    userId: string;
    status: string;
  } | null>(null);

  // Manual attendance modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<AttendanceRecord | null>(null);
  const [pendingStatus, setPendingStatus] = useState<string>("");
  const [manualTimes, setManualTimes] = useState({
    checkIn: "09:00",
    checkOut: "18:00",
  });

  // Attendance settings modal
  const [attendanceSettings, setAttendanceSettings] =
    useState<AttendanceSettings | null>(null);
  const [isSettingsDialogOpen, setIsSettingsDialogOpen] = useState(false);
  const [isSettingsLoading, setIsSettingsLoading] = useState(false);
  const [isSettingsSaving, setIsSettingsSaving] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    minimumPresentMinutes: "480",
    minimumHalfDayMinutes: "240",
  });

  const dateStr = format(selectedDate, "yyyy-MM-dd");

  const formatWorkingHours = (minutes: number | null) => {
    if (minutes === null || minutes === undefined || minutes === 0) return "--";
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h}h ${m}m`;
  };

  const formatHoursFromMinutes = (minutes: string) => {
    const value = Number(minutes);
    if (!Number.isFinite(value) || value <= 0) return "--";
    return `${(value / 60).toFixed(2)} hours`;
  };

  const fetchAttendance = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await apiClient.get(`/attendance?date=${dateStr}`);
      if (response.data?.success) {
        const rows: AttendanceRecord[] = response.data.data || [];
        setAttendanceData(rows);
        onRecordsLoaded?.(rows);
      } else {
        setError("Failed to load attendance sheet.");
      }
    } catch (err) {
      console.error("Failed to load attendance:", err);
      setError("Could not load attendance records. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [dateStr, onRecordsLoaded]);

  useEffect(() => {
    void fetchAttendance();
  }, [fetchAttendance]);

  const fetchAttendanceSettings = useCallback(async () => {
    try {
      setIsSettingsLoading(true);
      const response = await apiClient.get("/attendance/settings");
      if (response.data?.success) {
        const settings = response.data.data as AttendanceSettings;
        setAttendanceSettings(settings);
        setSettingsForm({
          minimumPresentMinutes: String(settings.minimumPresentMinutes),
          minimumHalfDayMinutes: String(settings.minimumHalfDayMinutes),
        });
      }
    } catch (err: any) {
      toast.error(
        err.response?.data?.error || "Failed to load attendance settings",
      );
    } finally {
      setIsSettingsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAttendanceSettings();
  }, [fetchAttendanceSettings]);

  const handleOpenSettings = () => {
    if (attendanceSettings) {
      setSettingsForm({
        minimumPresentMinutes: String(attendanceSettings.minimumPresentMinutes),
        minimumHalfDayMinutes: String(attendanceSettings.minimumHalfDayMinutes),
      });
    }
    setIsSettingsDialogOpen(true);
  };

  const handleSaveSettings = async () => {
    const minimumPresentMinutes = Number(settingsForm.minimumPresentMinutes);
    const minimumHalfDayMinutes = Number(settingsForm.minimumHalfDayMinutes);

    if (
      !Number.isInteger(minimumPresentMinutes) ||
      !Number.isInteger(minimumHalfDayMinutes)
    ) {
      toast.error("Attendance minutes must be whole numbers.");
      return;
    }
    if (minimumPresentMinutes <= 0 || minimumHalfDayMinutes <= 0) {
      toast.error("Attendance minutes must be greater than 0.");
      return;
    }
    if (minimumPresentMinutes > 1440 || minimumHalfDayMinutes > 1440) {
      toast.error("Attendance minutes cannot exceed 1440 minutes.");
      return;
    }
    if (minimumPresentMinutes <= minimumHalfDayMinutes) {
      toast.error(
        "Minimum Present minutes must be greater than Minimum Half Day minutes.",
      );
      return;
    }

    try {
      setIsSettingsSaving(true);
      const response = await apiClient.patch("/attendance/settings", {
        minimumPresentMinutes,
        minimumHalfDayMinutes,
      });
      if (response.data?.success) {
        const updatedSettings = response.data.data as AttendanceSettings;
        setAttendanceSettings(updatedSettings);
        setSettingsForm({
          minimumPresentMinutes: String(updatedSettings.minimumPresentMinutes),
          minimumHalfDayMinutes: String(updatedSettings.minimumHalfDayMinutes),
        });
        toast.success("Attendance settings updated successfully");
        setIsSettingsDialogOpen(false);
      }
    } catch (err: any) {
      toast.error(
        err.response?.data?.error || "Failed to update attendance settings",
      );
    } finally {
      setIsSettingsSaving(false);
    }
  };

  // Fixed case-insensitive team filter (previously compared lowercased team to mixed-case filter!)
  const filteredData = useMemo(() => {
    const dept = selectedDepartment.toLowerCase();
    const q = searchQuery.trim().toLowerCase();
    return attendanceData.filter((emp) => {
      const matchesDept =
        dept === "all" || (emp.team || "").toLowerCase() === dept;
      const matchesSearch =
        !q ||
        emp.name.toLowerCase().includes(q) ||
        (emp.email || "").toLowerCase().includes(q) ||
        (emp.team || "").toLowerCase().includes(q);
      return matchesDept && matchesSearch;
    });
  }, [attendanceData, selectedDepartment, searchQuery]);

  const handleManualClick = (emp: AttendanceRecord, status: string) => {
    setSelectedEmp(emp);
    setPendingStatus(status);
    if (status === "Half Day") {
      setManualTimes({ checkIn: "09:00", checkOut: "13:00" });
    } else if (status === "Late") {
      setManualTimes({ checkIn: "11:00", checkOut: "18:00" });
    } else {
      setManualTimes({ checkIn: "09:00", checkOut: "18:00" });
    }
    setIsModalOpen(true);
  };

  const confirmManualAttendance = async () => {
    if (!selectedEmp) return;
    setSubmittingInfo({ userId: selectedEmp.id, status: pendingStatus });
    try {
      const statusMap: Record<string, string> = {
        Present: "PRESENT",
        "Half Day": "HALF_DAY",
        Late: "LATE",
        Absent: "ABSENT",
        "On Leave": "ON_LEAVE",
      };
      const response = await apiClient.post("/attendance", {
        userId: selectedEmp.id,
        date: dateStr,
        status: statusMap[pendingStatus] || pendingStatus.toUpperCase(),
        checkInTime: manualTimes.checkIn,
        checkOutTime: manualTimes.checkOut,
        isManual: true,
      });
      if (response.data?.success) {
        toast.success(`Marked ${selectedEmp.name} as ${pendingStatus}`);
        await fetchAttendance();
        onStatsUpdate?.();
        setIsModalOpen(false);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to update attendance");
    } finally {
      setSubmittingInfo(null);
    }
  };

  const renderStatusBadge = (status: string | null) => {
    if (!status) {
      return (
        <Badge variant="outline" className="text-[11px] text-muted-foreground">
          Not Marked
        </Badge>
      );
    }
    const cfg = STATUS_BADGE_MAP[status] || { label: status, className: "" };
    return (
      <Badge variant="secondary" className={`text-[11px] ${cfg.className}`}>
        {cfg.label}
      </Badge>
    );
  };

  const isRowSubmitting = (userId: string) =>
    submittingInfo?.userId === userId;

  return (
    <>
      <SurfaceCard className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              Attendance Sheet — {format(selectedDate, "dd MMMM yyyy")}
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {filteredData.length} employee
              {filteredData.length === 1 ? "" : "s"} shown
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleOpenSettings}
            disabled={isSettingsLoading}
            className="min-h-[44px] w-full cursor-pointer gap-1.5 sm:min-h-[36px] sm:w-auto"
          >
            {isSettingsLoading ? (
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <Settings className="h-4 w-4" />
            )}
            <span>Hour Thresholds</span>
          </Button>
        </div>

        {isLoading ? (
          <LoadingState variant="list" rows={6} />
        ) : error ? (
          <ErrorState
            title="Could not load attendance sheet"
            message={error}
            onRetry={() => void fetchAttendance()}
          />
        ) : filteredData.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No employees found"
            description="Try adjusting your team or search filter."
          />
        ) : (
          <>
            {/* Mobile / Tablet Card View (< lg) */}
            <div className="divide-y divide-border lg:hidden">
              {filteredData.map((emp) => {
                const rowDisabled = isRowSubmitting(emp.id);
                return (
                  <div key={emp.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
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
                          <p className="break-words text-xs text-muted-foreground">
                            {emp.team || "No Team"} · {emp.role}
                          </p>
                        </div>
                      </div>
                      {renderStatusBadge(emp.status)}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2.5 text-center text-[11px] tabular-nums">
                      <div>
                        <div className="text-muted-foreground">In</div>
                        <div className="mt-0.5 font-mono font-medium text-foreground">
                          {emp.checkInTime || "--"}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Out</div>
                        <div className="mt-0.5 font-mono font-medium text-foreground">
                          {emp.checkOutTime || "--"}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Hours</div>
                        <div className="mt-0.5 font-medium text-foreground">
                          {formatWorkingHours(emp.totalMinutes)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {MANUAL_STATUSES.map((status) => (
                        <Button
                          key={status}
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={rowDisabled}
                          onClick={() => handleManualClick(emp, status)}
                          className={`min-h-[44px] cursor-pointer text-xs ${ACTION_BTN_TONE[status] || ""}`}
                        >
                          {submittingInfo?.userId === emp.id &&
                          submittingInfo?.status === status ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                          ) : (
                            status
                          )}
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (lg+) */}
            <TableShell className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Employee</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Check-in</TableHead>
                    <TableHead>Check-out</TableHead>
                    <TableHead>Hours</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Mark Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredData.map((emp) => {
                    const rowDisabled = isRowSubmitting(emp.id);
                    return (
                      <TableRow key={emp.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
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
                        <TableCell className="text-xs text-muted-foreground">
                          {emp.team || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {emp.role}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-foreground">
                          {emp.checkInTime || "--"}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-foreground">
                          {emp.checkOutTime || "--"}
                        </TableCell>
                        <TableCell className="text-xs font-medium text-foreground tabular-nums">
                          {formatWorkingHours(emp.totalMinutes)}
                        </TableCell>
                        <TableCell>{renderStatusBadge(emp.status)}</TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1">
                            {MANUAL_STATUSES.map((status) => (
                              <Button
                                key={status}
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={rowDisabled}
                                onClick={() => handleManualClick(emp, status)}
                                className={`cursor-pointer ${ACTION_BTN_TONE[status] || ""}`}
                              >
                                {submittingInfo?.userId === emp.id &&
                                submittingInfo?.status === status ? (
                                  <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" />
                                ) : (
                                  status
                                )}
                              </Button>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableShell>
          </>
        )}
      </SurfaceCard>

      {/* Attendance Settings Modal */}
      <Dialog
        open={isSettingsDialogOpen}
        onOpenChange={setIsSettingsDialogOpen}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-[480px]")}>
          <DialogHeader className="shrink-0 border-b border-border px-5 py-4">
            <DialogTitle>Attendance Hour Thresholds</DialogTitle>
            <DialogDescription>
              Configure minimum working minutes required for Present and Half
              Day.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div className="space-y-2">
              <Label htmlFor="minimumPresentMinutes">
                Minimum Present Minutes
              </Label>
              <Input
                id="minimumPresentMinutes"
                type="number"
                min={1}
                max={1440}
                step={1}
                value={settingsForm.minimumPresentMinutes}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    minimumPresentMinutes: e.target.value,
                  }))
                }
                disabled={isSettingsSaving}
                className="min-h-[44px] sm:min-h-[38px]"
              />
              <p className="text-xs text-muted-foreground">
                Minimum working time required for Present (
                {formatHoursFromMinutes(settingsForm.minimumPresentMinutes)}).
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="minimumHalfDayMinutes">
                Minimum Half Day Minutes
              </Label>
              <Input
                id="minimumHalfDayMinutes"
                type="number"
                min={1}
                max={1440}
                step={1}
                value={settingsForm.minimumHalfDayMinutes}
                onChange={(e) =>
                  setSettingsForm((prev) => ({
                    ...prev,
                    minimumHalfDayMinutes: e.target.value,
                  }))
                }
                disabled={isSettingsSaving}
                className="min-h-[44px] sm:min-h-[38px]"
              />
              <p className="text-xs text-muted-foreground">
                Minimum working time required for Half Day (
                {formatHoursFromMinutes(settingsForm.minimumHalfDayMinutes)}).
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-border bg-muted/40 p-3.5 text-xs">
              <p className="font-medium text-muted-foreground">
                Calculation rules
              </p>
              <p className="text-foreground">
                <strong>Present:</strong> ≥{" "}
                {settingsForm.minimumPresentMinutes || "--"} min
              </p>
              <p className="text-foreground">
                <strong>Half Day:</strong> ≥{" "}
                {settingsForm.minimumHalfDayMinutes || "--"} min
              </p>
              <p className="text-foreground">
                <strong>Absent:</strong> below the Half Day threshold
              </p>
            </div>
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-muted/20 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsSettingsDialogOpen(false)}
              disabled={isSettingsSaving}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleSaveSettings()}
              disabled={isSettingsSaving}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              {isSettingsSaving && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
              )}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Entry Modal */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-[425px]")}>
          <DialogHeader className="shrink-0 border-b border-border px-5 py-4">
            <DialogTitle>Manual Attendance</DialogTitle>
            <DialogDescription>
              {selectedEmp?.name} · {format(selectedDate, "dd MMM yyyy")}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3.5 py-2.5">
              <span className="text-xs font-medium text-muted-foreground">
                Selected Status
              </span>
              <Badge variant="secondary">{pendingStatus}</Badge>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="manual-checkIn">Check-in Time</Label>
              <Input
                id="manual-checkIn"
                type="time"
                value={manualTimes.checkIn}
                onChange={(e) =>
                  setManualTimes({ ...manualTimes, checkIn: e.target.value })
                }
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="manual-checkOut">Check-out Time</Label>
              <Input
                id="manual-checkOut"
                type="time"
                value={manualTimes.checkOut}
                onChange={(e) =>
                  setManualTimes({ ...manualTimes, checkOut: e.target.value })
                }
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-muted/20 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsModalOpen(false)}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void confirmManualAttendance()}
              disabled={!!submittingInfo}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              {submittingInfo && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
              )}
              Confirm & Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default React.memo(AttendanceTable);
