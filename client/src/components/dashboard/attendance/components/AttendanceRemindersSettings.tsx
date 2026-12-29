import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BellRing,
  CalendarOff,
  Clock,
  Globe,
  Loader2,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface ReminderSettings {
  missedPunchInEnabled: boolean;
  missedPunchInTime: string;
  weeklyOffDays: number[];
  timezone: string;
  windowHours: number;
}

interface WorkspaceHoliday {
  id: string;
  holidayDate: string;
  name: string;
  createdAt: string;
}

const WEEKDAYS = [
  { value: 0, short: "Sun", long: "Sunday" },
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
];

function computeWindowEnd(timeHHmm: string, windowHours: number): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeHHmm);
  if (!match) return "--:--";
  const total =
    (Number(match[1]) * 60 + Number(match[2]) + windowHours * 60) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function getWeekdayLabel(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

export default function AttendanceRemindersSettings() {
  const currentYear = new Date().getFullYear();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [reminderTime, setReminderTime] = useState("11:30");
  const [weeklyOffDays, setWeeklyOffDays] = useState<number[]>([0]);
  const [timezone, setTimezone] = useState("UTC");
  const [windowHours, setWindowHours] = useState(3);

  const [holidays, setHolidays] = useState<WorkspaceHoliday[]>([]);
  const [holidaysLoading, setHolidaysLoading] = useState(true);
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [newHolidayDate, setNewHolidayDate] = useState("");
  const [newHolidayName, setNewHolidayName] = useState("");
  const [addingHoliday, setAddingHoliday] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get("/attendance/settings/reminders");
      if (res.data?.success && res.data.data) {
        const d = res.data.data as ReminderSettings;
        setEnabled(Boolean(d.missedPunchInEnabled));
        setReminderTime(d.missedPunchInTime || "11:30");
        setWeeklyOffDays(
          Array.isArray(d.weeklyOffDays) ? d.weeklyOffDays : [0],
        );
        setTimezone(d.timezone || "UTC");
        setWindowHours(Number(d.windowHours) || 3);
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          "Failed to load reminder settings",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHolidays = useCallback(async (year: string) => {
    setHolidaysLoading(true);
    try {
      const qs = year !== "all" ? `?year=${encodeURIComponent(year)}` : "";
      const res = await apiClient.get(`/attendance/settings/holidays${qs}`);
      if (res.data?.success && Array.isArray(res.data.data)) {
        setHolidays(res.data.data);
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          "Failed to load holidays",
      );
    } finally {
      setHolidaysLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    void loadHolidays(yearFilter);
  }, [loadHolidays, yearFilter]);

  const toggleWeeklyOff = (day: number) => {
    setWeeklyOffDays((prev) =>
      prev.includes(day)
        ? prev.filter((d) => d !== day)
        : [...prev, day].sort((a, b) => a - b),
    );
  };

  const handleSaveSettings = async () => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)) {
      toast.error("Please pick a valid reminder time (HH:mm).");
      return;
    }

    setSaving(true);
    try {
      const res = await apiClient.patch("/attendance/settings/reminders", {
        missedPunchInEnabled: enabled,
        missedPunchInTime: reminderTime,
        weeklyOffDays,
      });
      if (res.data?.success && res.data.data) {
        const d = res.data.data as ReminderSettings;
        setEnabled(Boolean(d.missedPunchInEnabled));
        setReminderTime(d.missedPunchInTime);
        setWeeklyOffDays(d.weeklyOffDays);
        setTimezone(d.timezone);
        setWindowHours(d.windowHours || 3);
        toast.success("Reminder settings saved");
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          "Failed to save reminder settings",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolidayDate) {
      toast.error("Please select a holiday date.");
      return;
    }
    const trimmedName = newHolidayName.trim();
    if (!trimmedName) {
      toast.error("Please enter a holiday name.");
      return;
    }

    setAddingHoliday(true);
    try {
      const res = await apiClient.post("/attendance/settings/holidays", {
        holidayDate: newHolidayDate,
        name: trimmedName,
      });
      if (res.data?.success) {
        setNewHolidayDate("");
        setNewHolidayName("");
        toast.success("Holiday added");
        await loadHolidays(yearFilter);
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          "Failed to add holiday",
      );
    } finally {
      setAddingHoliday(false);
    }
  };

  const handleDeleteHoliday = async (holiday: WorkspaceHoliday) => {
    setDeletingId(holiday.id);
    try {
      const res = await apiClient.delete(
        `/attendance/settings/holidays/${holiday.id}`,
      );
      if (res.data?.success) {
        toast.success(`Removed "${holiday.name}"`);
        setHolidays((prev) => prev.filter((h) => h.id !== holiday.id));
      }
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          "Failed to remove holiday",
      );
    } finally {
      setDeletingId(null);
    }
  };

  const windowEnd = useMemo(
    () => computeWindowEnd(reminderTime, windowHours),
    [reminderTime, windowHours],
  );

  const selectedOffLabels = useMemo(
    () =>
      WEEKDAYS.filter((d) => weeklyOffDays.includes(d.value)).map(
        (d) => d.long,
      ),
    [weeklyOffDays],
  );

  const yearOptions = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear + 1]);
    for (const h of holidays) {
      const y = Number(h.holidayDate.slice(0, 4));
      if (Number.isInteger(y)) years.add(y);
    }
    return Array.from(years).sort((a, b) => a - b);
  }, [currentYear, holidays]);

  if (loading) {
    return (
      <Card className="bg-card border-border">
        <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Loading reminder settings...
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      {/* Workspace Timezone Callout */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="rounded-md bg-primary/10 p-2 text-primary shrink-0">
            <Globe className="size-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">
              Workspace Timezone:{" "}
              <span className="font-semibold">{timezone}</span>
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">
              All missed punch-in reminder times, working days, and holidays are evaluated in this timezone.
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className={
            enabled
              ? "w-fit shrink-0 bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30"
              : "w-fit shrink-0 bg-muted text-muted-foreground border-border"
          }
        >
          {enabled ? "Reminders Active" : "Reminders Disabled"}
        </Badge>
      </div>

      {/* Missed Punch-In Reminder & Weekly Offs */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <BellRing className="size-5 text-primary shrink-0" />
            <CardTitle className="text-lg">Missed Punch-In Reminder</CardTitle>
          </div>
          <CardDescription>
            Sends at most one bell notification and email (respecting each user&apos;s notification preferences) on working days when an active member hasn&apos;t punched in yet.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Enable / Disable */}
          <div className="flex items-start sm:items-center justify-between gap-4 rounded-lg border border-border bg-background/60 dark:bg-muted/20 p-4">
            <div className="min-w-0 space-y-0.5">
              <Label
                htmlFor="missed-punch-in-enabled"
                className="text-sm font-medium text-foreground cursor-pointer"
              >
                Enable missed punch-in reminders
              </Label>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Skips inactive users, approved leave, weekly off days, workspace holidays, users already marked by HR, and active night-shift sessions.
              </p>
            </div>
            <Switch
              id="missed-punch-in-enabled"
              checked={enabled}
              onCheckedChange={setEnabled}
              className="shrink-0 mt-0.5 sm:mt-0"
            />
          </div>

          {/* Reminder Time */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <Label htmlFor="missed-punch-in-time" className="flex items-center gap-1.5">
                <Clock className="size-4 text-muted-foreground shrink-0" />
                Reminder time ({timezone})
              </Label>
              <Input
                id="missed-punch-in-time"
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="min-h-[44px] w-full sm:min-h-[38px] sm:max-w-[200px]"
              />
              <p className="text-xs text-muted-foreground leading-relaxed">
                Active send window:{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {reminderTime} – {windowEnd}
                </span>{" "}
                ({timezone}, {windowHours} hours). Reminders are never sent outside this window.
              </p>
            </div>

            {/* Weekly Off Days */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <CalendarOff className="size-4 text-muted-foreground shrink-0" />
                Weekly off days
              </Label>
              <div className="flex flex-wrap gap-2 pt-0.5">
                {WEEKDAYS.map((day) => {
                  const active = weeklyOffDays.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      onClick={() => toggleWeeklyOff(day.value)}
                      aria-pressed={active}
                      className={`min-h-[44px] min-w-[48px] rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer sm:min-h-[32px] ${
                        active
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-foreground border-border hover:bg-muted"
                      }`}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {selectedOffLabels.length === 0
                  ? "No weekly off days selected (all 7 days treated as working days)."
                  : `Skipped every: ${selectedOffLabels.join(", ")}.`}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-border">
            <p className="text-xs text-muted-foreground">
              Triggered automatically by server Cron every 15 minutes.
            </p>
            <Button
              onClick={handleSaveSettings}
              disabled={saving}
              className="min-h-[44px] w-full cursor-pointer gap-2 sm:min-h-[38px] sm:w-auto"
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              Save Reminder Settings
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Workspace Holidays */}
      <Card className="bg-card border-border">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <CalendarOff className="size-5 text-primary shrink-0" />
                <CardTitle className="text-lg">Workspace Holidays</CardTitle>
              </div>
              <CardDescription className="mt-1">
                Missed punch-in reminders are skipped on these dates, and they also appear on the HR Calendar. Emoji, ₹, and Hindi names are supported.
              </CardDescription>
            </div>

            <Select value={yearFilter} onValueChange={setYearFilter}>
              <SelectTrigger className="min-h-[44px] w-full shrink-0 sm:min-h-[38px] sm:w-[140px]">
                <SelectValue placeholder="Filter year" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All years</SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Add Holiday Form */}
          <form
            onSubmit={handleAddHoliday}
            className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 rounded-lg border border-border bg-muted/30 p-3.5 sm:p-4"
          >
            <div className="space-y-1.5 sm:w-[180px] shrink-0">
              <Label htmlFor="holiday-date">Date</Label>
              <Input
                id="holiday-date"
                type="date"
                value={newHolidayDate}
                onChange={(e) => setNewHolidayDate(e.target.value)}
                required
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            <div className="space-y-1.5 flex-1 min-w-0">
              <Label htmlFor="holiday-name">Holiday name</Label>
              <Input
                id="holiday-name"
                value={newHolidayName}
                onChange={(e) => setNewHolidayName(e.target.value)}
                maxLength={150}
                placeholder="e.g., Republic Day"
                required
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            <Button
              type="submit"
              disabled={addingHoliday}
              className="min-h-[44px] w-full shrink-0 cursor-pointer gap-1.5 sm:min-h-[38px] sm:w-auto"
            >
              {addingHoliday ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              Add Holiday
            </Button>
          </form>

          {/* Holiday List */}
          {holidaysLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading holidays...
            </div>
          ) : holidays.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 px-4 text-center">
              <CalendarOff className="size-8 mx-auto text-muted-foreground/60 mb-2" />
              <p className="text-sm font-medium text-foreground">
                No holidays added{yearFilter !== "all" ? ` for ${yearFilter}` : ""}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Add your company holidays above so missed punch-in reminders are skipped on those dates.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-border divide-y divide-border overflow-hidden">
              {holidays.map((holiday) => (
                <div
                  key={holiday.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-3 sm:px-4 bg-card hover:bg-muted/30 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 min-w-0">
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        variant="outline"
                        className="font-mono text-xs tabular-nums bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                      >
                        {holiday.holidayDate}
                      </Badge>
                      <span className="text-xs text-muted-foreground w-8">
                        {getWeekdayLabel(holiday.holidayDate)}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-foreground break-words min-w-0">
                      {holiday.name}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDeleteHoliday(holiday)}
                    disabled={deletingId === holiday.id}
                    aria-label={`Remove holiday ${holiday.name}`}
                    className="h-11 w-11 shrink-0 cursor-pointer text-destructive hover:bg-destructive/10 hover:text-destructive sm:h-8 sm:w-8"
                  >
                    {deletingId === holiday.id ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Trash2 className="size-4" />
                    )}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
