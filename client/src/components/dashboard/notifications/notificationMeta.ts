import {
  AlertTriangle,
  ArrowRightLeft,
  AtSign,
  Bell,
  BellRing,
  Calendar,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Info,
  Megaphone,
  MessageSquare,
  Paperclip,
  PartyPopper,
  PencilLine,
  Receipt,
  ShieldAlert,
  Trophy,
  UserPlus,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { format, formatDistanceToNowStrict, isToday, isYesterday } from "date-fns";

export interface NotificationItem {
  id: string;
  type: string;
  category: "task" | "hr" | "company" | "system" | "direct";
  priority: "low" | "normal" | "high" | "critical";
  isEssential: boolean;
  title: string;
  body: string | null;
  entityType?: string | null;
  entityId?: string | null;
  linkUrl: string | null;
  readAt: string | null;
  createdAt: string;
  actorName: string | null;
  actorAvatar?: string | null;
}

export interface NotificationCounts {
  all: number;
  unread: number;
  mentions: number;
  tasks: number;
  hr: number;
  announcements: number;
}

export type NotificationFilterTab =
  | "all"
  | "unread"
  | "mentions"
  | "tasks"
  | "hr"
  | "announcements";

export const NOTIFICATION_FILTER_TABS: Array<{
  key: NotificationFilterTab;
  label: string;
  emptyTitle: string;
  emptyDescription: string;
}> = [
  {
    key: "all",
    label: "All",
    emptyTitle: "You're all caught up",
    emptyDescription: "New task updates, mentions, HR alerts, and announcements will appear here.",
  },
  {
    key: "unread",
    label: "Unread",
    emptyTitle: "No unread notifications",
    emptyDescription: "Everything has been read. Check the All tab for earlier updates.",
  },
  {
    key: "mentions",
    label: "Mentions",
    emptyTitle: "No mentions yet",
    emptyDescription: "When someone @mentions you, your team, or @everyone in a comment, it shows up here.",
  },
  {
    key: "tasks",
    label: "Tasks",
    emptyTitle: "No task notifications",
    emptyDescription: "Assignments, comments, attachments, and due reminders will appear here.",
  },
  {
    key: "hr",
    label: "HR",
    emptyTitle: "No HR notifications",
    emptyDescription: "Leave requests, reimbursement updates, and attendance reminders will appear here.",
  },
  {
    key: "announcements",
    label: "Announcements",
    emptyTitle: "No announcements yet",
    emptyDescription: "Company announcements, info roll-outs, and achievements will appear here.",
  },
];

export interface NotificationVisual {
  icon: LucideIcon;
  label: string;
  iconWrapClass: string;
  badgeClass: string;
}

export function getNotificationVisual(item: {
  type: string;
  category?: string;
  priority?: string;
}): NotificationVisual {
  switch (item.type) {
    case "task.mention":
      return {
        icon: AtSign,
        label: "Mention",
        iconWrapClass:
          "bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300",
        badgeClass:
          "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70",
      };
    case "task.comment":
      return {
        icon: MessageSquare,
        label: "Comment",
        iconWrapClass:
          "bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300",
        badgeClass:
          "bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70",
      };
    case "task.assigned":
      return {
        icon: UserPlus,
        label: "Assigned",
        iconWrapClass:
          "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300",
        badgeClass:
          "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70",
      };
    case "task.status_changed":
      return {
        icon: ArrowRightLeft,
        label: "Status",
        iconWrapClass:
          "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300",
        badgeClass:
          "bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70",
      };
    case "task.updated":
      return {
        icon: PencilLine,
        label: "Updated",
        iconWrapClass:
          "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
        badgeClass:
          "bg-slate-50 text-slate-700 border-slate-200/80 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700",
      };
    case "task.attachment_added":
      return {
        icon: Paperclip,
        label: "Attachment",
        iconWrapClass:
          "bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300",
        badgeClass:
          "bg-teal-50 text-teal-700 border-teal-200/80 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/70",
      };
    case "task.due_soon":
    case "task.due_today":
      return {
        icon: CalendarClock,
        label: item.type === "task.due_today" ? "Due today" : "Due soon",
        iconWrapClass:
          "bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300",
        badgeClass:
          "bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70",
      };
    case "task.overdue":
      return {
        icon: AlertTriangle,
        label: "Overdue",
        iconWrapClass:
          "bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300",
        badgeClass:
          "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70",
      };
    case "attendance.missed_punch_in":
      return {
        icon: Clock,
        label: "Attendance",
        iconWrapClass:
          "bg-orange-100 text-orange-700 dark:bg-orange-950/70 dark:text-orange-300",
        badgeClass:
          "bg-orange-50 text-orange-700 border-orange-200/80 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/70",
      };
    case "leave.requested":
      return {
        icon: CalendarDays,
        label: "Leave",
        iconWrapClass:
          "bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300",
        badgeClass:
          "bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70",
      };
    case "leave.approved":
      return {
        icon: CheckCircle2,
        label: "Leave",
        iconWrapClass:
          "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300",
        badgeClass:
          "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70",
      };
    case "leave.rejected":
      return {
        icon: XCircle,
        label: "Leave",
        iconWrapClass:
          "bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300",
        badgeClass:
          "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70",
      };
    case "reimbursement.requested":
    case "reimbursement.submitted":
      return {
        icon: Receipt,
        label: "Expense",
        iconWrapClass:
          "bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300",
        badgeClass:
          "bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70",
      };
    case "reimbursement.approved":
    case "reimbursement.paid":
      return {
        icon: CheckCircle2,
        label: item.type === "reimbursement.paid" ? "Paid" : "Expense",
        iconWrapClass:
          "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300",
        badgeClass:
          "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70",
      };
    case "reimbursement.rejected":
      return {
        icon: XCircle,
        label: "Expense",
        iconWrapClass:
          "bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300",
        badgeClass:
          "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70",
      };
    case "company.announcement.important":
      return {
        icon: Megaphone,
        label: "Important",
        iconWrapClass:
          "bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300",
        badgeClass:
          "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70",
      };
    case "company.announcement.normal":
      return {
        icon: Megaphone,
        label: "Announcement",
        iconWrapClass:
          "bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300",
        badgeClass:
          "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70",
      };
    case "company.info_rollout":
      return {
        icon: Info,
        label: "Info",
        iconWrapClass:
          "bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300",
        badgeClass:
          "bg-cyan-50 text-cyan-700 border-cyan-200/80 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800/70",
      };
    case "company.achievement":
      return {
        icon: Trophy,
        label: "Achievement",
        iconWrapClass:
          "bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300",
        badgeClass:
          "bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70",
      };
    case "company.celebration":
      return {
        icon: PartyPopper,
        label: "Celebration",
        iconWrapClass:
          "bg-pink-100 text-pink-700 dark:bg-pink-950/70 dark:text-pink-300",
        badgeClass:
          "bg-pink-50 text-pink-700 border-pink-200/80 dark:bg-pink-950/50 dark:text-pink-300 dark:border-pink-800/70",
      };
    case "event.invited":
    case "event.updated":
    case "event.cancelled":
    case "event.reminder":
      return {
        icon: Calendar,
        label: "Event",
        iconWrapClass:
          "bg-purple-100 text-purple-700 dark:bg-purple-950/70 dark:text-purple-300",
        badgeClass:
          "bg-purple-50 text-purple-700 border-purple-200/80 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/70",
      };
    case "system.essential":
      return {
        icon: ShieldAlert,
        label: "Required",
        iconWrapClass:
          "bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300",
        badgeClass:
          "bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70",
      };
    case "system.notice":
      return {
        icon: BellRing,
        label: "System",
        iconWrapClass:
          "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
        badgeClass:
          "bg-slate-50 text-slate-700 border-slate-200/80 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700",
      };
    default:
      return {
        icon: Bell,
        label: "Notice",
        iconWrapClass:
          "bg-muted text-muted-foreground",
        badgeClass:
          "bg-muted/70 text-muted-foreground border-border",
      };
  }
}

export function formatRelativeTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 45_000) return "Just now";
    const dist = formatDistanceToNowStrict(d, { addSuffix: true });
    return dist
      .replace(" seconds ago", "s ago")
      .replace(" second ago", "s ago")
      .replace(" minutes ago", "m ago")
      .replace(" minute ago", "m ago")
      .replace(" hours ago", "h ago")
      .replace(" hour ago", "h ago")
      .replace(" days ago", "d ago")
      .replace(" day ago", "d ago");
  } catch {
    return "";
  }
}

export function formatFullDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return format(d, "MMM d, yyyy 'at' h:mm a");
  } catch {
    return iso;
  }
}

export function shortPreview(text: string | null | undefined, max = 96): string {
  if (!text) return "";
  const cleaned = text.replace(/\s+/g, " ").trim();
  const units = Array.from(cleaned);
  if (units.length <= max) return cleaned;
  return `${units.slice(0, max - 1).join("")}…`;
}

export interface NotificationDateGroup {
  key: "today" | "yesterday" | "earlier";
  label: string;
  items: NotificationItem[];
}

export function groupNotificationsByDate(
  items: NotificationItem[],
): NotificationDateGroup[] {
  const today: NotificationItem[] = [];
  const yesterday: NotificationItem[] = [];
  const earlier: NotificationItem[] = [];

  for (const item of items) {
    const d = new Date(item.createdAt);
    if (Number.isNaN(d.getTime())) {
      earlier.push(item);
    } else if (isToday(d)) {
      today.push(item);
    } else if (isYesterday(d)) {
      yesterday.push(item);
    } else {
      earlier.push(item);
    }
  }

  const groups: NotificationDateGroup[] = [];
  if (today.length > 0) groups.push({ key: "today", label: "Today", items: today });
  if (yesterday.length > 0) groups.push({ key: "yesterday", label: "Yesterday", items: yesterday });
  if (earlier.length > 0) groups.push({ key: "earlier", label: "Earlier", items: earlier });
  return groups;
}
