// components/dashboard/overview/components/PunchCard.tsx
import React, { useState, useEffect } from "react";
import { Clock, LogIn, LogOut, Loader2 } from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { Card, CardContent } from "@/components/ui/card";

const PunchCard = () => {
  const [status, setStatus] = useState<"IN" | "OUT" | "LOADING">("LOADING");
  const [lastPunch, setLastPunch] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [elapsedTime, setElapsedTime] = useState<string>("00:00:00");
  const [previousSeconds, setPreviousSeconds] = useState<number>(0); // Added this
  /**
   * 1. Initial Sync: Check if the user is already punched in
   */
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await apiClient.get("/attendance/today-status");
        if (res.data.success) {
          setStatus(res.data.data.currentStatus);
          setLastPunch(res.data.data.lastPunchTime);
          // Convert stored minutes to seconds for the timer
          setPreviousSeconds((res.data.data.totalMinutes || 0) * 60);
        }
      } catch (err) {
        setStatus("OUT");
      }
    };
    fetchStatus();
  }, []);

  /**
   * 2. Live Timer Logic:
   * Calculates the difference between 'now' and the 'lastPunch' time.
   */
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;

    if (status === "IN" && lastPunch) {
      interval = setInterval(() => {
        const start = new Date(lastPunch).getTime();
        const now = new Date().getTime();

        // Cumulative seconds = (Current session seconds) + (Previous sessions seconds)
        const currentSessionSeconds = Math.floor(
          Math.max(0, now - start) / 1000,
        );
        const totalSeconds = currentSessionSeconds + previousSeconds;

        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;

        setElapsedTime(
          `${hours.toString().padStart(2, "0")}:${minutes
            .toString()
            .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`,
        );
      }, 1000);
    } else {
      // If offline, just show the formatted previous total
      const hours = Math.floor(previousSeconds / 3600);
      const minutes = Math.floor((previousSeconds % 3600) / 60);
      const seconds = previousSeconds % 60;
      setElapsedTime(
        `${hours.toString().padStart(2, "0")}:${minutes
          .toString()
          .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`,
      );
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [status, lastPunch, previousSeconds]);

  /**
   * 3. Handle Punch Toggle
   */
  const handlePunch = async () => {
    setIsProcessing(true);
    try {
      const res = await apiClient.post("/attendance/punch");

      // Explicitly grab the results of the punch action
      const { lastType, time } = res.data.data;

      setStatus(lastType);
      setLastPunch(time); // Sets the starting point for the timer

      toast.success(`Successfully punched ${lastType === "IN" ? "In" : "Out"}`);
    } catch (error: any) {
      const serverMessage = error.response?.data?.message || "";

      if (serverMessage.startsWith("PUNCH_BLOCKED_PRESENT")) {
        const checkoutTime = serverMessage.split("|")[1];
        toast.error(
          `You are marked Present with a checkout time of ${checkoutTime}. You can punch in again after ${checkoutTime}.`,
          { duration: 8000 },
        );
      } else if (serverMessage.startsWith("PUNCH_BLOCKED_HALF_DAY")) {
        const checkoutTime = serverMessage.split("|")[1];
        toast.error(
          `You are marked for a Half Day with a checkout time of ${checkoutTime}. You can punch in again after ${checkoutTime}.`,
          { duration: 8000 },
        );
      } else if (serverMessage === "PUNCH_BLOCKED_ABSENT") {
        toast.error(
          "Punch-in blocked: You have been marked Absent for today. Please contact HR or your Manager.",
          { duration: 6000 },
        );
      } else if (serverMessage === "PUNCH_BLOCKED_ON_LEAVE") {
        toast.error("Punch-in blocked: You are marked On Leave for today.", {
          duration: 6000,
        });
      } else if (serverMessage.includes("FUTURE_LOG_EXISTS")) {
        const checkoutTime = serverMessage.split("|")[1];
        toast.error(
          `You are already marked present for the day until ${checkoutTime}. You can continue working and punch in for overtime only after that time.`,
          { duration: 8000 },
        );
      } else if (serverMessage.startsWith("ON_LEAVE_BLOCK")) {
        const leaveName = serverMessage.split(":")[1] || "Leave";
        toast.error(
          `Punch-in blocked: You have an approved ${leaveName} for today. Please contact HR or Manager if you need to work today.`,
          { duration: 6000 },
        );
      } else {
        toast.error("Failed to record attendance. Please try again.");
      }
    } finally {
      setIsProcessing(false);
    }
  };

  if (status === "LOADING") {
    return (
      <Card className="border-none shadow-sm bg-white dark:bg-neutral-900">
        <CardContent className="p-6 flex justify-center">
          <Loader2 className="animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden border-none shadow-sm bg-white dark:bg-neutral-900">
      <CardContent className="p-0">
        <div className="flex flex-col sm:flex-row items-center justify-between p-6 gap-4">
          <div className="flex items-center gap-4">
            <div
              className={`p-3 rounded-2xl ${
                status === "IN"
                  ? "bg-green-50 text-green-600 dark:bg-green-500/10"
                  : "bg-slate-50 text-slate-600 dark:text-muted-foreground dark:bg-neutral-800"
              }`}
            >
              <Clock
                size={28}
                className={status === "IN" ? "animate-pulse" : ""}
              />
            </div>
            <div>
              <h3 className="text-sm font-medium text-muted-foreground">
                Workday Session
              </h3>
              <div className="flex items-baseline gap-2">
                <p className="text-2xl font-bold tracking-tight">
                  {status === "IN" ? elapsedTime : "Shift Paused"}
                </p>
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                    status === "IN"
                      ? "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300"
                      : "bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground"
                  }`}
                >
                  {status === "IN" ? "Active" : "Offline"}
                </span>
              </div>
              {lastPunch && (
                <p className="text-xs text-muted-foreground mt-1">
                  {status === "IN" ? "Started at" : "Last Activity"}:{" "}
                  {new Date(lastPunch).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={handlePunch}
            disabled={isProcessing}
            className={`w-full sm:w-auto flex items-center cursor-pointer justify-center gap-2 px-8 py-3 rounded-xl font-bold transition-all active:scale-95 ${
              status === "IN"
                ? "bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-500/10 dark:hover:bg-red-500/20"
                : "bg-indigo-600 text-white hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none"
            } disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {isProcessing ? (
              <Loader2 className="animate-spin" size={20} />
            ) : status === "IN" ? (
              <>
                <LogOut size={20} /> Punch Out
              </>
            ) : (
              <>
                <LogIn size={20} /> Punch In
              </>
            )}
          </button>
        </div>
      </CardContent>
    </Card>
  );
};

export default PunchCard;
