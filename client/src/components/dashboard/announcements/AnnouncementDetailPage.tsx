import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  Loader2,
  Megaphone,
  ShieldAlert,
  Sparkles,
  Trophy,
} from "lucide-react";
import apiClient from "@/api/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { UserAvatar } from "@/components/ui/user-avatar";
import { LinkifiedText } from "@/components/ui/linkified-text";

interface AnnouncementDetail {
  id: string;
  type:
    | "company.announcement.important"
    | "company.announcement.normal"
    | "company.info_rollout"
    | "company.achievement";
  priority: "normal" | "high" | "critical";
  title: string;
  body: string;
  status: string;
  sentAt: string | null;
  scheduledAt?: string | null;
  createdAt: string;
  createdByName?: string | null;
  createdByAvatar?: string | null;
}

const TYPE_META = {
  "company.announcement.important": {
    label: "Important Announcement",
    icon: Megaphone,
    className:
      "bg-red-100 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30",
  },
  "company.announcement.normal": {
    label: "Announcement",
    icon: Bell,
    className:
      "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30",
  },
  "company.info_rollout": {
    label: "Information Roll-out",
    icon: Sparkles,
    className:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
  },
  "company.achievement": {
    label: "Achievement",
    icon: Trophy,
    className:
      "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
  },
} as const;

function formatTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return format(d, "MMM d, yyyy, h:mm a");
  } catch {
    return iso;
  }
}

export default function AnnouncementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [item, setItem] = useState<AnnouncementDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setErrorStatus(null);

    apiClient
      .get(`/announcements/${encodeURIComponent(id)}`)
      .then((res) => {
        if (!active) return;
        if (res.data?.success && res.data?.data) {
          setItem(res.data.data);
        } else {
          setErrorStatus(404);
          setErrorMessage("Announcement not found.");
        }
      })
      .catch((err) => {
        if (!active) return;
        setErrorStatus(err?.response?.status ?? 500);
        setErrorMessage(
          err?.response?.data?.message ||
            err?.response?.data?.error ||
            "Could not load this announcement.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground gap-2">
        <Loader2 className="size-5 animate-spin" />
        Loading announcement...
      </div>
    );
  }

  if (errorStatus || !item) {
    return (
      <div className="max-w-2xl mx-auto py-12 space-y-4">
        <Card className="border-border bg-card">
          <CardContent className="py-12 flex flex-col items-center text-center gap-3">
            <ShieldAlert className="size-10 text-muted-foreground" />
            <h2 className="text-lg font-semibold text-foreground">
              {errorStatus === 403
                ? "Access denied"
                : "Announcement unavailable"}
            </h2>
            <p className="text-sm text-muted-foreground max-w-md">
              {errorMessage || "This announcement could not be found."}
            </p>
            <Button
              variant="outline"
              onClick={() => navigate("/dashboard/notifications")}
              className="mt-2 gap-2 cursor-pointer"
            >
              <ArrowLeft className="size-4" />
              Back to Notifications
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const meta = TYPE_META[item.type] || TYPE_META["company.announcement.normal"];
  const Icon = meta.icon;

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => navigate(-1)}
        className="gap-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
      >
        <ArrowLeft className="size-4" />
        Back
      </Button>

      <Card className="border-border bg-card">
        <CardHeader className="space-y-3 border-b border-border">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={meta.className}>
              <Icon className="size-3.5 mr-1" />
              {meta.label}
            </Badge>
            {item.priority === "critical" && (
              <Badge
                variant="outline"
                className="bg-red-100 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30"
              >
                Critical
              </Badge>
            )}
            {item.status === "scheduled" && (
              <Badge variant="outline" className="gap-1">
                <CalendarClock className="size-3" />
                Scheduled
              </Badge>
            )}
          </div>

          <CardTitle className="text-2xl leading-snug text-foreground">
            {item.title}
          </CardTitle>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {item.createdByName && (
              <span className="inline-flex items-center gap-1.5">
                <UserAvatar
                  name={item.createdByName}
                  avatar={item.createdByAvatar}
                  size="xs"
                />
                <span className="font-medium text-foreground">
                  {item.createdByName}
                </span>
              </span>
            )}
            <span>
              {item.sentAt
                ? `Published ${formatTimestamp(item.sentAt)}`
                : item.scheduledAt
                  ? `Scheduled for ${formatTimestamp(item.scheduledAt)}`
                  : `Created ${formatTimestamp(item.createdAt)}`}
            </span>
          </div>
        </CardHeader>

        <CardContent className="py-6">
          <div className="text-sm leading-7 text-foreground whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            <LinkifiedText text={item.body} showExternalIcon />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
