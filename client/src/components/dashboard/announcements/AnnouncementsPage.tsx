import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Loader2,
  Mail,
  Megaphone,
  Plus,
  Send,
  Sparkles,
  Trophy,
  Users,
  XCircle,
} from "lucide-react";
import apiClient from "@/api/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LinkifiedText } from "@/components/ui/linkified-text";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { UserAvatar } from "@/components/ui/user-avatar";

type AnnouncementType =
  | "company.announcement.important"
  | "company.announcement.normal"
  | "company.info_rollout"
  | "company.achievement";

type AudienceType = "all" | "team" | "role" | "users";

interface ComposerOptions {
  timezone: string;
  teams: Array<{ id: string; name: string; color?: string | null }>;
  roles: Array<{ id: string; name: string }>;
  members: Array<{
    id: string;
    name: string;
    email: string;
    avatar?: string | null;
    roleName: string;
    teamName?: string | null;
  }>;
}

interface AnnouncementRow {
  id: string;
  type: AnnouncementType;
  priority: "normal" | "high" | "critical";
  sendEmail: boolean;
  audienceType: AudienceType;
  targetIds: string[];
  title: string;
  body: string;
  status: "scheduled" | "processing" | "sent" | "cancelled" | "failed";
  scheduledAt: string | null;
  sentAt: string | null;
  cancelledAt: string | null;
  recipientCount: number;
  inAppCreated: number;
  emailsQueued: number;
  lastError: string | null;
  createdAt: string;
  createdByName?: string | null;
}

const TYPE_META: Record<
  AnnouncementType,
  { label: string; hint: string; icon: any; badgeClass: string }
> = {
  "company.announcement.important": {
    label: "Important Announcement",
    hint: "Sends immediately by email (can be turned off) + Bell. Always respects user preferences.",
    icon: Megaphone,
    badgeClass:
      "bg-red-100 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30",
  },
  "company.announcement.normal": {
    label: "Announcement",
    hint: "Appears in the Bell and is bundled into the daily email digest (per user preferences).",
    icon: Bell,
    badgeClass:
      "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30",
  },
  "company.info_rollout": {
    label: "Information Roll-out",
    hint: "Appears in the Bell and is bundled into the daily email digest (per user preferences).",
    icon: Sparkles,
    badgeClass:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
  },
  "company.achievement": {
    label: "Achievement",
    hint: "Bell and Notification Center only (no email).",
    icon: Trophy,
    badgeClass:
      "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
  },
};

const STATUS_BADGE: Record<AnnouncementRow["status"], string> = {
  scheduled:
    "bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
  processing:
    "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
  sent:
    "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
  cancelled:
    "bg-muted text-muted-foreground border-border",
  failed:
    "bg-red-100 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30",
};

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "scheduled", label: "Scheduled" },
  { key: "sent", label: "Sent" },
  { key: "processing", label: "Processing" },
  { key: "cancelled", label: "Cancelled" },
  { key: "failed", label: "Failed" },
] as const;

function formatDateTime(iso: string | null, timeZone: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      dateStyle: "medium",
      timeStyle: "short",
    }).format(d);
  } catch {
    return format(d, "MMM d, yyyy, h:mm a");
  }
}

/**
 * Convert a `YYYY-MM-DDTHH:mm` wall-clock string interpreted in `timeZone`
 * into an exact UTC ISO timestamp string.
 */
function localInputToUtcIso(localValue: string, timeZone: string): string | null {
  if (!localValue) return null;
  const match = localValue.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, y, mo, da, h, mi] = match;
  const naiveUtcMs = Date.UTC(Number(y), Number(mo) - 1, Number(da), Number(h), Number(mi));

  const formatParts = (ms: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    return Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(map.hour),
      Number(map.minute),
      Number(map.second),
    );
  };

  try {
    const approxOffset = formatParts(naiveUtcMs) - naiveUtcMs;
    const adjustedMs = naiveUtcMs - approxOffset;
    const refinedOffset = formatParts(adjustedMs) - adjustedMs;
    return new Date(naiveUtcMs - refinedOffset).toISOString();
  } catch {
    const fallback = new Date(localValue);
    return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
  }
}

function utcIsoToLocalInput(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
  } catch {
    return d.toISOString().slice(0, 16);
  }
}

export default function AnnouncementsPage() {
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [items, setItems] = useState<AnnouncementRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<ComposerOptions>({
    timezone: "UTC",
    teams: [],
    roles: [],
    members: [],
  });

  // Composer / edit state
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<AnnouncementType>("company.announcement.normal");
  const [priority, setPriority] = useState<"normal" | "high" | "critical">("normal");
  const [sendEmail, setSendEmail] = useState(true);
  const [audienceType, setAudienceType] = useState<AudienceType>("all");
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Live recipient preview
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [previewSample, setPreviewSample] = useState<
    Array<{ id: string; name: string; email: string; avatar?: string | null }>
  >([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Cancel confirmation
  const [cancelTarget, setCancelTarget] = useState<AnnouncementRow | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadOptions = useCallback(async () => {
    try {
      const res = await apiClient.get("/announcements/options");
      if (res.data?.success && res.data?.data) {
        setOptions(res.data.data);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to load audience options");
    }
  }, []);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (statusFilter !== "all") params.set("status", statusFilter);
      const res = await apiClient.get(`/announcements?${params.toString()}`);
      if (res.data?.success) {
        setItems(res.data.data || []);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to load announcements");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Debounced live recipient preview while composer is open
  useEffect(() => {
    if (!composerOpen) return;
    if (audienceType !== "all" && selectedTargetIds.length === 0) {
      setPreviewCount(0);
      setPreviewSample([]);
      return;
    }

    const timer = setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const res = await apiClient.post("/announcements/preview-recipients", {
          audienceType,
          targetIds: audienceType === "all" ? [] : selectedTargetIds,
        });
        if (res.data?.success) {
          setPreviewCount(Number(res.data.data?.count ?? 0));
          setPreviewSample(res.data.data?.sample || []);
        }
      } catch {
        setPreviewCount(null);
        setPreviewSample([]);
      } finally {
        setPreviewLoading(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [composerOpen, audienceType, selectedTargetIds]);

  const openNewComposer = () => {
    setEditingId(null);
    setType("company.announcement.normal");
    setPriority("normal");
    setSendEmail(true);
    setAudienceType("all");
    setSelectedTargetIds([]);
    setMemberSearch("");
    setTitle("");
    setBody("");
    setIsScheduled(false);
    setScheduledLocal("");
    setComposerOpen(true);
  };

  const openEditComposer = (row: AnnouncementRow) => {
    setEditingId(row.id);
    setType(row.type);
    setPriority(row.priority);
    setSendEmail(row.sendEmail);
    setAudienceType(row.audienceType);
    setSelectedTargetIds(row.targetIds || []);
    setMemberSearch("");
    setTitle(row.title);
    setBody(row.body);
    setIsScheduled(true);
    setScheduledLocal(utcIsoToLocalInput(row.scheduledAt, options.timezone));
    setComposerOpen(true);
  };

  const handleTypeChange = (next: AnnouncementType) => {
    setType(next);
    if (next === "company.announcement.important") {
      setPriority("high");
      setSendEmail(true);
    } else {
      setPriority("normal");
      setSendEmail(false);
    }
  };

  const toggleTarget = (id: string) => {
    setSelectedTargetIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return options.members;
    return options.members.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.roleName.toLowerCase().includes(q),
    );
  }, [memberSearch, options.members]);

  const handleSubmit = async () => {
    if (!title.trim()) {
      toast.error("Please enter a title");
      return;
    }
    if (!body.trim()) {
      toast.error("Please enter a message");
      return;
    }
    if (audienceType !== "all" && selectedTargetIds.length === 0) {
      toast.error("Please select at least one recipient target");
      return;
    }
    if (isScheduled && !scheduledLocal) {
      toast.error("Please pick a future date and time");
      return;
    }

    const scheduledAt = isScheduled
      ? localInputToUtcIso(scheduledLocal, options.timezone)
      : null;

    if (isScheduled && !scheduledAt) {
      toast.error("Invalid schedule date/time");
      return;
    }

    const payload = {
      type,
      priority,
      sendEmail: type === "company.announcement.important" ? sendEmail : false,
      audienceType,
      targetIds: audienceType === "all" ? [] : selectedTargetIds,
      title: title.trim(),
      body: body.trim(),
      scheduledAt,
    };

    setSubmitting(true);
    try {
      if (editingId) {
        await apiClient.put(`/announcements/${editingId}`, payload);
        toast.success("Scheduled announcement updated");
      } else {
        await apiClient.post("/announcements", payload);
        toast.success(
          isScheduled ? "Announcement scheduled" : "Announcement sent",
        );
      }
      setComposerOpen(false);
      await loadList();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to save announcement",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiClient.post(`/announcements/${cancelTarget.id}/cancel`);
      toast.success("Scheduled announcement cancelled");
      setCancelTarget(null);
      await loadList();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          "Failed to cancel announcement",
      );
    } finally {
      setCancelling(false);
    }
  };

  const activeMeta = TYPE_META[type];

  const describeAudience = (row: AnnouncementRow): string => {
    if (row.audienceType === "all") return "Everyone";
    const count = row.targetIds?.length ?? 0;
    if (row.audienceType === "team") return `${count} team${count === 1 ? "" : "s"}`;
    if (row.audienceType === "role") return `${count} role${count === 1 ? "" : "s"}`;
    return `${count} ${count === 1 ? "person" : "people"}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Announcements
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Send announcements, information roll-outs, and achievements to everyone, a team, a role, or selected people.
          </p>
        </div>
        <Button onClick={openNewComposer} className="gap-2 cursor-pointer shrink-0">
          <Plus className="size-4" />
          New Announcement
        </Button>
      </div>

      {/* Status filter tabs */}
      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                active
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* List */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">
            {statusFilter === "all"
              ? "All Announcements"
              : `${STATUS_TABS.find((t) => t.key === statusFilter)?.label} Announcements`}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
              <Loader2 className="size-4 animate-spin" />
              Loading announcements...
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
              <Megaphone className="size-8 mb-3 opacity-50" />
              <p className="text-sm font-medium text-foreground">No announcements yet</p>
              <p className="text-xs mt-1">
                Create an announcement to notify your team via the bell and email.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {items.map((row) => {
                const meta = TYPE_META[row.type];
                const Icon = meta.icon;
                return (
                  <div
                    key={row.id}
                    className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className={meta.badgeClass}>
                          <Icon className="size-3 mr-1" />
                          {meta.label}
                        </Badge>
                        <Badge variant="outline" className={STATUS_BADGE[row.status]}>
                          {row.status}
                        </Badge>
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Users className="size-3" />
                          {describeAudience(row)} ({row.recipientCount})
                        </span>
                        {row.type === "company.announcement.important" && row.sendEmail && (
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <Mail className="size-3" />
                            Immediate email
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/announcements/${row.id}`)}
                        className="text-left text-sm font-semibold text-foreground hover:text-primary transition-colors cursor-pointer block"
                      >
                        {row.title}
                      </button>

                      <p className="text-xs text-muted-foreground line-clamp-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        <LinkifiedText text={row.body} stopPropagation />
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground pt-0.5">
                        {row.status === "scheduled" ? (
                          <span className="flex items-center gap-1">
                            <CalendarClock className="size-3" />
                            Scheduled: {formatDateTime(row.scheduledAt, options.timezone)} ({options.timezone})
                          </span>
                        ) : row.sentAt ? (
                          <span className="flex items-center gap-1">
                            <CheckCircle2 className="size-3 text-emerald-500" />
                            Sent: {formatDateTime(row.sentAt, options.timezone)}
                          </span>
                        ) : null}
                        {row.createdByName && <span>By {row.createdByName}</span>}
                        {row.status === "sent" && (
                          <span>
                            Bell: {row.inAppCreated} · Emails queued: {row.emailsQueued}
                          </span>
                        )}
                        {row.status === "failed" && row.lastError && (
                          <span className="text-destructive">Error: {row.lastError}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate(`/dashboard/announcements/${row.id}`)}
                        className="cursor-pointer"
                      >
                        View
                      </Button>
                      {row.status === "scheduled" && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditComposer(row)}
                            className="gap-1 cursor-pointer"
                          >
                            <Edit3 className="size-3.5" />
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setCancelTarget(row)}
                            className="gap-1 text-destructive hover:text-destructive cursor-pointer"
                          >
                            <XCircle className="size-3.5" />
                            Cancel
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Composer / Edit Dialog */}
      <Dialog open={composerOpen} onOpenChange={setComposerOpen}>
        <DialogContent className="flex flex-col gap-0 p-0 m-0 overflow-hidden w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] sm:w-[calc(100vw-2rem)] sm:max-w-2xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[min(90dvh,calc(100dvh-2rem))] bg-card border-border">
          <DialogHeader className="shrink-0 border-b border-border bg-card px-4 py-3.5 sm:px-6 sm:py-4 pr-12 text-left">
            <DialogTitle className="text-base sm:text-lg text-foreground">
              {editingId ? "Edit Scheduled Announcement" : "New Announcement"}
            </DialogTitle>
            <DialogDescription className="text-xs sm:text-sm text-muted-foreground">
              Plain text with line breaks. Emoji, ₹, and Hindi are supported.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 space-y-5">
            {/* Section 1: Type & Delivery */}
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                1. Type &amp; Delivery
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="space-y-1.5">
                  <Label>Type</Label>
                  <Select
                    value={type}
                    onValueChange={(v) => handleTypeChange(v as AnnouncementType)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(TYPE_META).map(([key, meta]) => (
                        <SelectItem key={key} value={key}>
                          {meta.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {type === "company.announcement.important" && (
                  <div className="space-y-1.5">
                    <Label>Priority</Label>
                    <Select
                      value={priority}
                      onValueChange={(v) =>
                        setPriority(v as "normal" | "high" | "critical")
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="high">High</SelectItem>
                        <SelectItem value="critical">Critical</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground leading-relaxed">
                {activeMeta.hint}
              </div>

              {type === "company.announcement.important" && (
                <div className="flex items-start sm:items-center justify-between gap-3 rounded-lg border border-border bg-background/60 dark:bg-muted/20 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">
                      Send immediate email
                    </p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Turn off to send via Bell and Notification Center only. User email preferences are always respected.
                    </p>
                  </div>
                  <Switch
                    checked={sendEmail}
                    onCheckedChange={setSendEmail}
                    className="shrink-0 mt-0.5 sm:mt-0"
                  />
                </div>
              )}
            </section>

            <div className="border-t border-border" />

            {/* Section 2: Message */}
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                2. Message
              </h3>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="ann-title">Title</Label>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {title.length}/255
                  </span>
                </div>
                <Input
                  id="ann-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={255}
                  placeholder="e.g., Office holiday schedule update"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="ann-body">Message</Label>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {body.length}/10000
                  </span>
                </div>
                <Textarea
                  id="ann-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={5}
                  maxLength={10000}
                  className="min-h-[120px] resize-y"
                  placeholder="Write your message here (line breaks are preserved)..."
                />
              </div>
            </section>

            <div className="border-t border-border" />

            {/* Section 3: Audience */}
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                3. Audience
              </h3>

              <div className="space-y-2">
                <Label>Send to</Label>
                <Select
                  value={audienceType}
                  onValueChange={(v) => {
                    setAudienceType(v as AudienceType);
                    setSelectedTargetIds([]);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Everyone (all active members)</SelectItem>
                    <SelectItem value="team">Specific team(s)</SelectItem>
                    <SelectItem value="role">Specific role(s)</SelectItem>
                    <SelectItem value="users">Selected people</SelectItem>
                  </SelectContent>
                </Select>

                {audienceType === "team" && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {options.teams.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No teams found.</p>
                    ) : (
                      options.teams.map((team) => {
                        const selected = selectedTargetIds.includes(team.id);
                        return (
                          <button
                            key={team.id}
                            type="button"
                            onClick={() => toggleTarget(team.id)}
                            className={`px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer ${
                              selected
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-card text-foreground border-border hover:bg-muted"
                            }`}
                          >
                            {team.name}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {audienceType === "role" && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {options.roles.map((role) => {
                      const selected = selectedTargetIds.includes(role.id);
                      return (
                        <button
                          key={role.id}
                          type="button"
                          onClick={() => toggleTarget(role.id)}
                          className={`px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer ${
                            selected
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-card text-foreground border-border hover:bg-muted"
                          }`}
                        >
                          {role.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {audienceType === "users" && (
                  <div className="space-y-2 pt-1">
                    <Input
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="Search active workspace members..."
                    />
                    <div className="max-h-44 overflow-y-auto rounded-lg border border-border divide-y divide-border bg-background/60 dark:bg-muted/20">
                      {filteredMembers.length === 0 ? (
                        <p className="px-3 py-4 text-xs text-center text-muted-foreground">
                          No matching active members.
                        </p>
                      ) : (
                        filteredMembers.map((member) => {
                          const selected = selectedTargetIds.includes(member.id);
                          return (
                            <button
                              key={member.id}
                              type="button"
                              onClick={() => toggleTarget(member.id)}
                              className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors cursor-pointer ${
                                selected ? "bg-primary/10" : "hover:bg-muted/60"
                              }`}
                            >
                              <UserAvatar
                                name={member.name}
                                avatar={member.avatar}
                                size="xs"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium text-foreground truncate">
                                  {member.name}
                                </p>
                                <p className="text-[11px] text-muted-foreground truncate">
                                  {member.email} · {member.roleName}
                                  {member.teamName ? ` · ${member.teamName}` : ""}
                                </p>
                              </div>
                              {selected && (
                                <CheckCircle2 className="size-4 text-primary shrink-0" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Live recipient count preview */}
                <div className="rounded-lg border border-border bg-muted/40 p-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground flex items-center gap-1.5">
                      <Users className="size-3.5 shrink-0" />
                      Recipients who will receive this
                    </span>
                    {previewLoading ? (
                      <span className="text-muted-foreground flex items-center gap-1">
                        <Loader2 className="size-3 animate-spin" /> Counting...
                      </span>
                    ) : (
                      <span className="font-semibold text-foreground tabular-nums">
                        {previewCount ?? "—"} active {previewCount === 1 ? "person" : "people"}
                      </span>
                    )}
                  </div>
                  {previewSample.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {previewSample.map((u) => (
                        <span
                          key={u.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-card border border-border text-[11px] text-muted-foreground max-w-full"
                        >
                          <UserAvatar name={u.name} avatar={u.avatar} size="xs" />
                          <span className="truncate">{u.name}</span>
                        </span>
                      ))}
                      {previewCount !== null && previewCount > previewSample.length && (
                        <span className="px-2 py-0.5 text-[11px] text-muted-foreground">
                          +{previewCount - previewSample.length} more
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            <div className="border-t border-border" />

            {/* Section 4: Schedule */}
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                4. Schedule
              </h3>

              <div className="flex items-start sm:items-center justify-between gap-3 rounded-lg border border-border bg-background/60 dark:bg-muted/20 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    Schedule for later
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Timezone: {options.timezone} (sent by server Cron within ~5 minutes of scheduled time)
                  </p>
                </div>
                <Switch
                  checked={isScheduled}
                  onCheckedChange={setIsScheduled}
                  disabled={Boolean(editingId)}
                  className="shrink-0 mt-0.5 sm:mt-0"
                />
              </div>

              {isScheduled && (
                <div className="space-y-1.5">
                  <Label htmlFor="ann-schedule">
                    Publish date &amp; time ({options.timezone})
                  </Label>
                  <Input
                    id="ann-schedule"
                    type="datetime-local"
                    value={scheduledLocal}
                    onChange={(e) => setScheduledLocal(e.target.value)}
                    className="w-full sm:max-w-xs"
                  />
                </div>
              )}
            </section>
          </div>

          <DialogFooter className="mx-0 mb-0 p-0 px-4 py-3 sm:px-6 sm:py-3.5 shrink-0 border-t border-border bg-card flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
            <span className="text-xs text-muted-foreground hidden sm:inline">
              {previewLoading
                ? "Calculating recipients..."
                : previewCount !== null
                  ? `${previewCount} active recipient${previewCount === 1 ? "" : "s"}`
                  : ""}
            </span>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
              <Button
                variant="outline"
                onClick={() => setComposerOpen(false)}
                disabled={submitting}
                className="cursor-pointer w-full sm:w-auto"
              >
                Close
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={submitting || previewCount === 0}
                className="gap-2 cursor-pointer w-full sm:w-auto"
              >
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : isScheduled ? (
                  <CalendarClock className="size-4" />
                ) : (
                  <Send className="size-4" />
                )}
                {editingId
                  ? "Save Changes"
                  : isScheduled
                    ? `Schedule${previewCount ? ` (${previewCount})` : ""}`
                    : `Send Now${previewCount ? ` (${previewCount})` : ""}`}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel confirmation dialog */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => !open && setCancelTarget(null)}
      >
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle>Cancel scheduled announcement?</DialogTitle>
            <DialogDescription className="break-words">
              "{cancelTarget?.title}" will not be sent.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => setCancelTarget(null)}
              disabled={cancelling}
              className="cursor-pointer w-full sm:w-auto"
            >
              Keep Scheduled
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmCancel}
              disabled={cancelling}
              className="gap-2 cursor-pointer w-full sm:w-auto"
            >
              {cancelling && <Loader2 className="size-4 animate-spin" />}
              Cancel Announcement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
