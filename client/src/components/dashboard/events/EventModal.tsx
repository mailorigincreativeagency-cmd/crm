import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DIALOG_FULLSCREEN_CLASS } from "../shared";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  AlertTriangle,
  Bell,
  Calendar,
  CalendarClock,
  Check,
  Clock,
  Edit2,
  Loader2,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  EVENT_REMINDER_OPTIONS,
  QUICK_TIME_PRESETS,
  formatEventDateDDMMYYYY,
  formatEventTimeSummary,
  userEventsService,
  type UserEvent,
} from "@/services/user-events.service";
import { LinkifiedText } from "@/components/ui/linkified-text";

interface AssignableMember {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  teamName: string | null;
}

interface HolidayItem {
  id: string;
  holidayDate: string;
  name: string;
}

interface EventModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Existing event to view (or edit if creator). Omit for create mode. */
  event?: UserEvent | null;
  /** Pre-fill date (YYYY-MM-DD) when creating. */
  initialDate?: string;
  /** Optional schedule info for live holiday / week-off warning. */
  holidays?: HolidayItem[];
  weeklyOffDays?: number[];
  workspaceTimezone?: string;
  /** Called after create / update / delete. */
  onSaved: () => void;
}

function getTodayIsoInTz(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
}

function getDefaultStartEndTimes(timeZone: string): {
  start: string;
  end: string;
} {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "UTC",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 10);
    const startH = Math.min(h + 1, 22);
    const endH = Math.min(startH + 1, 23);
    return {
      start: `${String(startH).padStart(2, "0")}:00`,
      end: `${String(endH).padStart(2, "0")}:00`,
    };
  } catch {
    return { start: "10:00", end: "11:00" };
  }
}

function extractApiError(err: any, fallback: string): string {
  const raw = err?.response?.data?.error;
  if (typeof raw === "string") return raw;
  if (raw && typeof raw.message === "string") return raw.message;
  return fallback;
}

export function EventModal({
  open,
  onOpenChange,
  event,
  initialDate,
  holidays = [],
  weeklyOffDays = [0],
  workspaceTimezone = "UTC",
  onSaved,
}: EventModalProps) {
  const { user } = useAuthStore();
  const isEditingExisting = Boolean(event);
  const [mode, setMode] = useState<"view" | "edit">(event ? "view" : "edit");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [isAllDay, setIsAllDay] = useState(false);
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [reminderValue, setReminderValue] = useState("30");
  const [inviteeIds, setInviteeIds] = useState<string[]>([]);

  const [members, setMembers] = useState<AssignableMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const todayIso = useMemo(
    () => getTodayIsoInTz(workspaceTimezone),
    [workspaceTimezone],
  );

  // Sync form state whenever dialog opens or event changes
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setMembersOpen(false);
    setConfirmDeleteOpen(false);

    if (event) {
      setMode("view");
      setTitle(event.title);
      setDescription(event.description || "");
      setEventDate(event.eventDate);
      setIsAllDay(Boolean(event.isAllDay));
      setStartTime(event.startTime || "10:00");
      setEndTime(event.endTime || "11:00");
      setReminderValue(
        event.reminderMinutes === null ? "none" : String(event.reminderMinutes),
      );
      setInviteeIds(event.inviteeIds || []);
    } else {
      setMode("edit");
      const defTimes = getDefaultStartEndTimes(workspaceTimezone);
      setTitle("");
      setDescription("");
      setEventDate(
        initialDate && initialDate >= todayIso ? initialDate : todayIso,
      );
      setIsAllDay(false);
      setStartTime(defTimes.start);
      setEndTime(defTimes.end);
      setReminderValue("30");
      setInviteeIds([]);
    }
  }, [open, event, initialDate, todayIso, workspaceTimezone]);

  // Load active workspace members when editing/creating
  useEffect(() => {
    if (!open || mode !== "edit" || members.length > 0) return;
    setMembersLoading(true);
    apiClient
      .get("/tasks/assignable-members")
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data.data)) {
          setMembers(
            res.data.data.filter((m: AssignableMember) => m.id !== user?.id),
          );
        }
      })
      .catch(() => {
        // silent; invitees are optional
      })
      .finally(() => setMembersLoading(false));
  }, [open, mode, members.length, user?.id]);

  // Live holiday / week-off warning (non-blocking)
  const scheduleWarning = useMemo(() => {
    if (!eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return null;
    const parts: string[] = [];
    const holiday = holidays.find((h) => h.holidayDate === eventDate);
    if (holiday) {
      parts.push(`"${holiday.name}" (company holiday)`);
    }
    const [y, m, d] = eventDate.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (weeklyOffDays.includes(weekday)) {
      parts.push("a weekly off day");
    }
    if (parts.length === 0) return null;
    return `Note: ${formatEventDateDDMMYYYY(eventDate)} falls on ${parts.join(" and ")}. You can still save this event.`;
  }, [eventDate, holidays, weeklyOffDays]);

  const toggleInvitee = (id: string) => {
    setInviteeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const selectedMembers = useMemo(
    () => members.filter((m) => inviteeIds.includes(m.id)),
    [members, inviteeIds],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setErrorMsg("Event title is required.");
      return;
    }
    if (!eventDate) {
      setErrorMsg("Please choose an event date.");
      return;
    }
    if (!isAllDay && endTime <= startTime) {
      setErrorMsg("End time must be after start time.");
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    const payload = {
      title: trimmed,
      description: description.trim() || null,
      eventDate,
      isAllDay,
      startTime: isAllDay ? null : startTime,
      endTime: isAllDay ? null : endTime,
      reminderMinutes: reminderValue === "none" ? null : Number(reminderValue),
      inviteeIds,
    };

    try {
      const res = event
        ? await userEventsService.update(event.id, payload)
        : await userEventsService.create(payload);

      if (res.warning) {
        toast.warning(res.warning);
      } else {
        toast.success(event ? "Event updated!" : "Event created!");
      }
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setErrorMsg(extractApiError(err, "Could not save event."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!event) return;
    setDeleting(true);
    try {
      await userEventsService.remove(event.id);
      toast.success("Event deleted");
      setConfirmDeleteOpen(false);
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      toast.error(extractApiError(err, "Failed to delete event."));
    } finally {
      setDeleting(false);
    }
  };

  const reminderLabel = useMemo(() => {
    if (event?.reminderMinutes === null || reminderValue === "none") {
      return "No reminder";
    }
    const mins = event ? event.reminderMinutes : Number(reminderValue);
    const found = EVENT_REMINDER_OPTIONS.find(
      (o) => o.value === String(mins),
    );
    return found ? found.label : `${mins} min before`;
  }, [event, reminderValue]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className={`flex max-h-[90vh] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[540px] ${DIALOG_FULLSCREEN_CLASS}`}
        >
          {/* Fixed Header */}
          <DialogHeader className="shrink-0 space-y-2 border-b bg-indigo-50/60 px-4 py-3.5 pr-12 text-left dark:bg-indigo-950/25 sm:px-6 sm:py-4">
            <div className="flex items-center gap-2">
              <Badge className="gap-1 border-none bg-indigo-600 text-[10px] font-semibold uppercase tracking-wide text-white hover:bg-indigo-600">
                <CalendarClock className="h-3 w-3" />
                Event
              </Badge>
              <span className="text-[11px] text-muted-foreground">
                {workspaceTimezone}
              </span>
            </div>
            <DialogTitle className="text-lg font-semibold leading-snug sm:text-xl">
              {mode === "view" && event
                ? event.title
                : event
                  ? "Edit Event"
                  : "New Event"}
            </DialogTitle>
            {mode === "view" && event ? (
              <DialogDescription className="text-xs text-muted-foreground">
                Visible only to you, the creator, and invited members.
              </DialogDescription>
            ) : (
              <DialogDescription className="text-xs text-muted-foreground">
                Private event — visible only to you and the people you invite.
              </DialogDescription>
            )}
          </DialogHeader>

          {/* VIEW MODE */}
          {mode === "view" && event ? (
            <>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                {event.description && (
                  <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground/90 [overflow-wrap:anywhere]">
                    <LinkifiedText
                      text={event.description}
                      linkClassName="text-indigo-600 decoration-indigo-300 hover:text-indigo-700 hover:decoration-indigo-600 dark:text-indigo-400 dark:decoration-indigo-500/50 dark:hover:text-indigo-300"
                    />
                  </p>
                )}

                <div className="grid grid-cols-1 gap-3 rounded-xl border bg-muted/20 p-3.5 text-sm sm:grid-cols-2">
                  <div className="flex items-start gap-2.5">
                    <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Date
                      </span>
                      <span className="font-medium">
                        {formatEventDateDDMMYYYY(event.eventDate)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Time
                      </span>
                      <span className="font-medium">
                        {formatEventTimeSummary(event)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Bell className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Reminder
                      </span>
                      <span className="font-medium">
                        {event.isAllDay && event.reminderMinutes !== null
                          ? `09:00 (${workspaceTimezone})`
                          : reminderLabel}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Users className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        Organizer
                      </span>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <UserAvatar
                          name={event.creatorName}
                          avatar={event.creatorAvatar}
                          size="xs"
                        />
                        <span className="font-medium">
                          {event.isCreator ? "You" : event.creatorName}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Invitees list */}
                <div className="space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Invitees ({event.invitees.length})
                  </span>
                  {event.invitees.length === 0 ? (
                    <p className="rounded-lg border border-dashed py-3 text-center text-xs text-muted-foreground">
                      No other invitees (personal event).
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {event.invitees.map((inv) => (
                        <div
                          key={inv.id}
                          className="inline-flex items-center gap-1.5 rounded-full border bg-card py-1 pl-1 pr-2.5 text-xs font-medium"
                        >
                          <UserAvatar
                            name={inv.name}
                            avatar={inv.avatar}
                            size="xs"
                          />
                          <span>{inv.name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-background px-4 py-3 sm:px-6">
                <div>
                  {event.isCreator && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="cursor-pointer gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      onClick={() => setConfirmDeleteOpen(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="cursor-pointer"
                    onClick={() => onOpenChange(false)}
                  >
                    Close
                  </Button>
                  {event.isCreator && (
                    <Button
                      type="button"
                      className="cursor-pointer gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
                      onClick={() => setMode("edit")}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      Edit Event
                    </Button>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* CREATE / EDIT FORM */
            <form
              onSubmit={handleSubmit}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                {errorMsg && (
                  <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Title <span className="text-rose-500">*</span>
                  </label>
                  <Input
                    placeholder="e.g. Sprint planning, Client sync..."
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    maxLength={255}
                    required
                    disabled={saving}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Description
                  </label>
                  <Textarea
                    placeholder="Agenda, meeting link, or notes (optional)..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                    disabled={saving}
                    className="resize-none"
                  />
                </div>

                {/* Date & All-day toggle */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-medium text-foreground">
                      Date <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsAllDay((v) => !v)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                        isAllDay
                          ? "border-indigo-600 bg-indigo-600 text-white"
                          : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Check
                        className={cn(
                          "h-3 w-3",
                          isAllDay ? "opacity-100" : "opacity-30",
                        )}
                      />
                      All day
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      type="date"
                      min={todayIso}
                      value={eventDate}
                      onChange={(e) => {
                        setEventDate(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      required
                      disabled={saving}
                      className="flex-1 min-w-[150px]"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 cursor-pointer text-xs"
                      onClick={() => setEventDate(todayIso)}
                      disabled={saving}
                    >
                      Today
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 cursor-pointer text-xs"
                      onClick={() => {
                        const [y, m, d] = todayIso.split("-").map(Number);
                        const tmr = new Date(Date.UTC(y, m - 1, d + 1));
                        setEventDate(tmr.toISOString().slice(0, 10));
                      }}
                      disabled={saving}
                    >
                      Tomorrow
                    </Button>
                  </div>

                  {scheduleWarning && (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/35 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{scheduleWarning}</span>
                    </div>
                  )}
                </div>

                {/* Start & End time + quick presets */}
                {!isAllDay && (
                  <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-muted-foreground">
                          Start time
                        </label>
                        <Input
                          type="time"
                          value={startTime}
                          onChange={(e) => {
                            setStartTime(e.target.value);
                            if (errorMsg) setErrorMsg(null);
                          }}
                          required
                          disabled={saving}
                          className="bg-background"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-muted-foreground">
                          End time
                        </label>
                        <Input
                          type="time"
                          value={endTime}
                          onChange={(e) => {
                            setEndTime(e.target.value);
                            if (errorMsg) setErrorMsg(null);
                          }}
                          required
                          disabled={saving}
                          className="bg-background"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_TIME_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setStartTime(preset.start);
                            setEndTime(preset.end);
                            if (errorMsg) setErrorMsg(null);
                          }}
                          className={cn(
                            "cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors",
                            startTime === preset.start && endTime === preset.end
                              ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "border-border bg-background text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Reminder */}
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Bell className="h-3.5 w-3.5 text-muted-foreground" />
                    Reminder
                  </label>
                  <Select
                    value={reminderValue}
                    onValueChange={setReminderValue}
                    disabled={saving}
                  >
                    <SelectTrigger className="cursor-pointer">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EVENT_REMINDER_OPTIONS.map((opt) => (
                        <SelectItem
                          key={opt.value}
                          value={opt.value}
                          className="cursor-pointer"
                        >
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {isAllDay && reminderValue !== "none" && (
                    <p className="text-[11px] text-muted-foreground">
                      All-day events send a reminder at 09:00 ({workspaceTimezone}) on the event day.
                    </p>
                  )}
                </div>

                {/* Invitees */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-foreground">
                      Invitees{" "}
                      <span className="font-normal text-muted-foreground">
                        (optional)
                      </span>
                    </label>
                    <Popover open={membersOpen} onOpenChange={setMembersOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 cursor-pointer gap-1.5 text-xs"
                          disabled={saving}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Invite
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-64 p-2">
                        <div className="mb-1.5 flex items-center justify-between px-1">
                          <span className="text-xs font-semibold">
                            Select invitees
                          </span>
                          {inviteeIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setInviteeIds([])}
                              className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        {membersLoading ? (
                          <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Loading...
                          </div>
                        ) : members.length === 0 ? (
                          <p className="py-3 text-center text-xs text-muted-foreground">
                            No other active members.
                          </p>
                        ) : (
                          <div className="max-h-48 space-y-0.5 overflow-y-auto">
                            {members.map((m) => {
                              const selected = inviteeIds.includes(m.id);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => toggleInvitee(m.id)}
                                  className={cn(
                                    "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                    selected
                                      ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                                      : "hover:bg-muted",
                                  )}
                                >
                                  <UserAvatar
                                    name={m.name}
                                    avatar={m.avatar}
                                    size="xs"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate font-medium">
                                      {m.name}
                                    </div>
                                    {m.teamName && (
                                      <div className="truncate text-[10px] text-muted-foreground">
                                        {m.teamName}
                                      </div>
                                    )}
                                  </div>
                                  {selected && (
                                    <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </PopoverContent>
                    </Popover>
                  </div>

                  {selectedMembers.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedMembers.map((m) => (
                        <span
                          key={m.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50/70 py-0.5 pl-0.5 pr-1.5 text-xs font-medium text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-200"
                        >
                          <UserAvatar
                            name={m.name}
                            avatar={m.avatar}
                            size="xs"
                          />
                          <span>{m.name}</span>
                          <button
                            type="button"
                            onClick={() => toggleInvitee(m.id)}
                            className="cursor-pointer rounded-full p-0.5 hover:bg-indigo-200/70 dark:hover:bg-indigo-900"
                            aria-label={`Remove ${m.name}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      Only you will see this event unless you invite others.
                    </p>
                  )}
                </div>
              </div>

              {/* Fixed Footer */}
              <div className="flex shrink-0 items-center justify-end gap-2 border-t bg-background px-4 py-3 sm:px-6">
                <Button
                  type="button"
                  variant="outline"
                  className="cursor-pointer"
                  onClick={() =>
                    isEditingExisting ? setMode("view") : onOpenChange(false)
                  }
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="cursor-pointer gap-1.5 bg-indigo-600 text-white hover:bg-indigo-700"
                  disabled={saving || !title.trim()}
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {event ? "Save Changes" : "Create Event"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete event?</AlertDialogTitle>
            <AlertDialogDescription>
              {event && event.invitees.length > 0
                ? `Delete "${event.title}"? ${event.invitees.length} invitee${event.invitees.length === 1 ? "" : "s"} will be notified of the cancellation.`
                : `Delete "${event?.title}"? This action cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer" disabled={deleting}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="cursor-pointer bg-rose-600 text-white hover:bg-rose-700"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Delete Event
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
