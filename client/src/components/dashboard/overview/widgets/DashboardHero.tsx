import { useEffect, useState } from "react";
import {
  CalendarPlus,
  Clock,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Plane,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { DashboardRange } from "@/services/dashboard.service";

interface DashboardHeroProps {
  userName: string;
  roleName: string;
  workspaceName: string;
  timezone: string;
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
  canCreateTask: boolean;
  canCreateEvent: boolean;
  showWorkspaceTrendNote: boolean;
  onNewTask: () => void;
  onNewEvent: () => void;
  onApplyLeave: () => void;
  onPunchChanged?: () => void;
}

function getGreeting(timeZone: string): string {
  try {
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      timeZone: timeZone || "UTC",
      hour: "2-digit",
      hour12: false,
    }).format(new Date());
    const hour = parseInt(hourStr, 10);
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  } catch {
    return "Welcome back";
  }
}

function formatDateInTz(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "UTC",
      weekday: "long",
      month: "long",
      day: "numeric",
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString();
  }
}

function formatHMS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

const RANGE_OPTIONS: { value: DashboardRange; label: string }[] = [
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
];

export function DashboardHero({
  userName,
  roleName,
  workspaceName,
  timezone,
  range,
  onRangeChange,
  canCreateTask,
  canCreateEvent,
  showWorkspaceTrendNote,
  onNewTask,
  onNewEvent,
  onApplyLeave,
  onPunchChanged,
}: DashboardHeroProps) {
  const [status, setStatus] = useState<"IN" | "OUT" | "LOADING">("LOADING");
  const [lastPunch, setLastPunch] = useState<string | null>(null);
  const [previousSeconds, setPreviousSeconds] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);

  const firstName = (userName || "there").trim().split(/\s+/)[0];

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiClient.get("/attendance/today-status");
        if (!active) return;
        if (res.data?.success) {
          const prevSec = (res.data.data.totalMinutes || 0) * 60;
          setStatus(res.data.data.currentStatus === "IN" ? "IN" : "OUT");
          setLastPunch(res.data.data.lastPunchTime || null);
          setPreviousSeconds(prevSec);
          setElapsedSeconds(prevSec);
        } else {
          setStatus("OUT");
        }
      } catch {
        if (active) setStatus("OUT");
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const tick = () => {
      if (status === "IN" && lastPunch) {
        const diff = Math.max(0, Math.floor((Date.now() - new Date(lastPunch).getTime()) / 1000));
        setElapsedSeconds(previousSeconds + diff);
      } else {
        setElapsedSeconds(previousSeconds);
      }
    };
    tick();
    if (status === "IN" && lastPunch) {
      const id = setInterval(tick, 1000);
      return () => clearInterval(id);
    }
  }, [status, lastPunch, previousSeconds]);

  const handlePunch = async () => {
    setIsProcessing(true);
    try {
      const res = await apiClient.post("/attendance/punch");
      const { lastType, time } = res.data.data;
      if (lastType === "OUT" && lastPunch) {
        const diff = Math.max(0, Math.floor((Date.now() - new Date(lastPunch).getTime()) / 1000));
        const nextPrev = previousSeconds + diff;
        setPreviousSeconds(nextPrev);
        setElapsedSeconds(nextPrev);
      }
      setStatus(lastType);
      setLastPunch(time);
      toast.success(`Successfully punched ${lastType === "IN" ? "In" : "Out"}`);
      onPunchChanged?.();
    } catch (error: any) {
      const serverMessage = error.response?.data?.message || "";
      if (serverMessage.startsWith("PUNCH_BLOCKED_PRESENT")) {
        const checkoutTime = serverMessage.split("|")[1];
        toast.error(
          `You are marked Present with a checkout time of ${checkoutTime}. You can punch in again after ${checkoutTime}.`,
        );
      } else {
        toast.error(serverMessage || "Failed to record punch");
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-br from-indigo-600/10 via-card to-emerald-500/10 dark:from-indigo-500/15 dark:via-card dark:to-emerald-500/10 p-4 sm:p-5 lg:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Greeting */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{formatDateInTz(timezone)}</span>
              <span>·</span>
              <span className="font-medium text-foreground/80">{workspaceName}</span>
              {roleName && (
                <Badge variant="secondary" className="text-[11px] font-medium px-2 py-0">
                  {roleName}
                </Badge>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
              {getGreeting(timezone)}, {firstName}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Your day, tasks, attendance, and updates in{" "}
              <span className="font-medium text-foreground/80">{timezone}</span>.
            </p>
          </div>

          {/* Punch-In Card */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-xl border border-border/80 bg-card/90 backdrop-blur px-4 py-3 shadow-sm shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  status === "IN"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      status === "IN"
                        ? "bg-emerald-500 animate-pulse motion-reduce:animate-none"
                        : "bg-muted-foreground/50"
                    }`}
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {status === "LOADING"
                      ? "Syncing…"
                      : status === "IN"
                        ? "Punched In"
                        : "Punched Out"}
                  </span>
                </div>
                <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-foreground">
                  {formatHMS(elapsedSeconds)}
                </div>
              </div>
            </div>

            <Button
              onClick={handlePunch}
              disabled={status === "LOADING" || isProcessing}
              className={`gap-2 sm:ml-2 shrink-0 ${
                status === "IN"
                  ? "bg-rose-600 hover:bg-rose-700 text-white"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white"
              }`}
              size="sm"
            >
              {status === "LOADING" || isProcessing ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              ) : status === "IN" ? (
                <LogOut className="h-4 w-4" />
              ) : (
                <LogIn className="h-4 w-4" />
              )}
              {status === "IN" ? "Punch Out" : "Punch In"}
            </Button>
          </div>
        </div>

        {/* Quick Actions + Date Range Bar */}
        <div className="mt-4 pt-4 border-t border-border/60 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {canCreateTask && (
              <Button size="sm" onClick={onNewTask} className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white">
                <Plus className="h-3.5 w-3.5" />
                New Task
              </Button>
            )}
            {canCreateEvent && (
              <Button size="sm" variant="outline" onClick={onNewEvent} className="gap-1.5">
                <CalendarPlus className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                New Event
              </Button>
            )}
            {/* Visible to all active members (Decision #3) */}
            <Button size="sm" variant="outline" onClick={onApplyLeave} className="gap-1.5">
              <Plane className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              Apply Leave
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground font-medium">Range:</span>
            <div
              className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5"
              role="tablist"
              aria-label="Date range filter"
            >
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  role="tab"
                  aria-selected={range === opt.value}
                  onClick={() => onRangeChange(opt.value)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    range === opt.value
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Explicit date filter scope note */}
      <div className="flex items-start sm:items-center gap-2 text-[11px] sm:text-xs text-muted-foreground px-1">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 sm:mt-0 text-indigo-500" />
        <span>
          Date range (<strong className="text-foreground">{range}</strong>) updates:{" "}
          <strong className="text-foreground">Completed KPI</strong>,{" "}
          <strong className="text-foreground">Hours Logged</strong>, and{" "}
          <strong className="text-foreground">Completed Tasks Trend</strong>
          {showWorkspaceTrendNote ? (
            <>
              , plus <strong className="text-foreground">Workspace Trends</strong>.
            </>
          ) : (
            "."
          )}{" "}
          My Day, Overdue, Attendance Month, Leave Balance, Team Status, and Approvals always reflect current status.
        </span>
      </div>
    </div>
  );
}
