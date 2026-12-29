const PENDING_REDIRECT_KEY = "taskflow_post_login_redirect";

function isSafeDashboardPath(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  return (
    trimmed.startsWith("/dashboard") &&
    !trimmed.startsWith("//") &&
    !/[\r\n]/.test(trimmed)
  );
}

function isSafePostLoginPath(raw?: string | null): boolean {
  if (isSafeDashboardPath(raw)) return true;
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\r\n]/.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed, "http://local.invalid");
    return parsed.origin === "http://local.invalid" && parsed.pathname === "/oauth/consent";
  } catch {
    return false;
  }
}

/**
 * Resolve a notification's navigation target — guarantees backward compatibility
 * for existing notifications (including comment notifications saved without &tab=comments).
 */
export function resolveNotificationLink(item: {
  type?: string;
  linkUrl?: string | null;
  entityType?: string | null;
  entityId?: string | null;
}): string {
  let target = isSafeDashboardPath(item.linkUrl) ? item.linkUrl!.trim() : "";

  if (!target && item.entityType === "task" && item.entityId) {
    target = `/dashboard/tasks?taskId=${encodeURIComponent(item.entityId)}`;
  }

  if (!target && item.entityType === "leave") {
    const query = item.entityId
      ? `?leaveId=${encodeURIComponent(item.entityId)}`
      : "";
    target =
      item.type === "leave.requested"
        ? `/dashboard/leave-management${query}`
        : `/dashboard/leaves${query}`;
  }

  if (!target && item.entityType === "reimbursement") {
    const query = item.entityId
      ? `?claimId=${encodeURIComponent(item.entityId)}`
      : "";
    target =
      item.type === "reimbursement.requested"
        ? `/dashboard/reimbursment-management${query}`
        : `/dashboard/claim-reimbursement${query}`;
  }

  if (!target && item.entityType === "announcement" && item.entityId) {
    target = `/dashboard/announcements/${encodeURIComponent(item.entityId)}`;
  }

  if (!target) {
    return "/dashboard/notifications";
  }

  // Ensure comment & mention notifications always open the Comments tab (even older rows)
  if (item.type === "task.comment" || item.type === "task.mention") {
    try {
      const url = new URL(target, window.location.origin);
      if (!url.searchParams.get("tab")) {
        url.searchParams.set("tab", "comments");
      }
      if (!url.searchParams.get("taskId") && item.entityId) {
        url.searchParams.set("taskId", item.entityId);
      }
      return `${url.pathname}${url.search}${url.hash}`;
    } catch {
      return target.includes("tab=")
        ? target
        : `${target}${target.includes("?") ? "&" : "?"}tab=comments`;
    }
  }

  return target;
}

export function savePendingRedirect(pathWithSearch: string): void {
  if (!isSafePostLoginPath(pathWithSearch)) return;
  try {
    sessionStorage.setItem(PENDING_REDIRECT_KEY, pathWithSearch);
  } catch {
    // Ignore storage errors (private browsing, etc.)
  }
}

export function consumePendingRedirect(): string | null {
  try {
    const saved = sessionStorage.getItem(PENDING_REDIRECT_KEY);
    if (!saved) return null;
    sessionStorage.removeItem(PENDING_REDIRECT_KEY);
    return isSafePostLoginPath(saved) ? saved : null;
  } catch {
    return null;
  }
}
