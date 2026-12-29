export type NotificationCategory =
  | "task"
  | "hr"
  | "company"
  | "system"
  | "direct";

export type NotificationEmailMode = "immediate" | "digest" | "off";

export type NotificationPriority = "low" | "normal" | "high" | "critical";

export interface NotificationTypeDefinition {
  type: string;
  category: NotificationCategory;
  label: string;
  description: string;
  defaultInApp: boolean;
  defaultEmailMode: NotificationEmailMode;
  isEssential: boolean;
}

export const NOTIFICATION_CATALOG: NotificationTypeDefinition[] = [
  // Tasks
  {
    type: "task.assigned",
    category: "task",
    label: "Task assigned",
    description: "When a task is assigned to you",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },
  {
    type: "task.updated",
    category: "task",
    label: "Task updated",
    description: "Changes to title, description, priority, due date, team, or assignees",
    defaultInApp: true,
    defaultEmailMode: "digest",
    isEssential: false,
  },
  {
    type: "task.status_changed",
    category: "task",
    label: "Task status changed",
    description: "When a task moves between statuses or Kanban columns",
    defaultInApp: true,
    defaultEmailMode: "digest",
    isEssential: false,
  },
  {
    type: "task.comment",
    category: "task",
    label: "Task comments",
    description: "When someone comments on a task you follow",
    defaultInApp: true,
    defaultEmailMode: "digest",
    isEssential: false,
  },
  {
    type: "task.mention",
    category: "task",
    label: "Task mentions",
    description: "When someone @mentions you, your team, or @everyone in a task comment",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },
  {
    type: "task.attachment_added",
    category: "task",
    label: "Task attachment added",
    description: "When someone attaches a file to a task or sub-task you follow",
    defaultInApp: true,
    defaultEmailMode: "digest",
    isEssential: false,
  },
  {
    type: "task.due_soon",
    category: "task",
    label: "Due tomorrow",
    description: "Reminder at 09:00 workspace time the day before a task is due",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },
  {
    type: "task.due_today",
    category: "task",
    label: "Due today",
    description: "Reminder at 09:00 workspace time on the day a task is due",
    defaultInApp: true,
    defaultEmailMode: "digest",
    isEssential: false,
  },
  {
    type: "task.overdue",
    category: "task",
    label: "Overdue task",
    description: "Reminder on day 1 and day 3 after a task passes its due date",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },

  // System
  {
    type: "system.essential",
    category: "system",
    label: "Essential system notices",
    description: "Account, security, and mandatory workspace notices (cannot be turned off)",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: true,
  },
  {
    type: "system.notice",
    category: "system",
    label: "General system notices",
    description: "Maintenance windows and general product updates",
    defaultInApp: true,
    defaultEmailMode: "digest",
    isEssential: false,
  },

  // User -> User
  {
    type: "user.direct_message",
    category: "direct",
    label: "Direct messages",
    description: "Custom notifications sent to you by colleagues",
    defaultInApp: true,
    defaultEmailMode: "digest",
    isEssential: false,
  },

  // User Events (category reused as "direct" — no notifications table change)
  {
    type: "event.invited",
    category: "direct",
    label: "Event invitations",
    description: "When someone invites you to an event",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },
  {
    type: "event.updated",
    category: "direct",
    label: "Event updates",
    description: "When an event you're invited to changes (emails only for date or time changes)",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },
  {
    type: "event.cancelled",
    category: "direct",
    label: "Event cancellations",
    description: "When an event you're invited to is deleted",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },
  {
    type: "event.reminder",
    category: "direct",
    label: "Event reminders",
    description: "Reminder sent before your scheduled events",
    defaultInApp: true,
    defaultEmailMode: "immediate",
    isEssential: false,
  },
];

export const NOTIFICATION_CATALOG_MAP = new Map<string, NotificationTypeDefinition>(
  NOTIFICATION_CATALOG.map((def) => [def.type, def]),
);

export function getNotificationDefinition(
  type: string,
): NotificationTypeDefinition | undefined {
  return NOTIFICATION_CATALOG_MAP.get(type);
}

/**
 * Only permit relative `/dashboard/...` paths to prevent open redirects or
 * `javascript:` URL injection.
 */
export function sanitizeNotificationLink(
  rawUrl?: string | null,
): string | null {
  if (!rawUrl) return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed.startsWith("/dashboard")) return null;
  if (trimmed.startsWith("//")) return null;
  if (/[\r\n]/.test(trimmed)) return null;
  return trimmed.slice(0, 500);
}
