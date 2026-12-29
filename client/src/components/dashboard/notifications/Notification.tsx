import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  Loader2,
  MailOpen,
  MoreVertical,
  RefreshCw,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import apiClient from "@/api/client";
import { useNotificationStore } from "@/stores";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { resolveNotificationLink } from "./notificationLink";
import { NotificationPreferences } from "./NotificationPreferences";
import {
  NOTIFICATION_FILTER_TABS,
  formatFullDateTime,
  formatRelativeTime,
  getNotificationVisual,
  groupNotificationsByDate,
  type NotificationCounts,
  type NotificationFilterTab,
  type NotificationItem,
} from "./notificationMeta";

const PAGE_SIZE = 25;

const EMPTY_COUNTS: NotificationCounts = {
  all: 0,
  unread: 0,
  mentions: 0,
  tasks: 0,
  hr: 0,
  announcements: 0,
};

const VALID_TABS = new Set<string>(NOTIFICATION_FILTER_TABS.map((t) => t.key));

function normalizeTab(raw: string | null): NotificationFilterTab {
  if (raw && VALID_TABS.has(raw.toLowerCase())) {
    return raw.toLowerCase() as NotificationFilterTab;
  }
  return "all";
}

export default function Notifications() {
  const navigate = useNavigate();
  const setGlobalUnreadCount = useNotificationStore((s) => s.setUnreadCount);
  const adjustGlobalUnread = useNotificationStore((s) => s.adjustUnread);
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = normalizeTab(searchParams.get("tab"));
  const settingsParam = searchParams.get("settings") === "1";

  const [settingsOpen, setSettingsOpen] = useState(settingsParam);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<NotificationCounts>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const reqIdRef = useRef(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (settingsParam) {
      setSettingsOpen(true);
    }
  }, [settingsParam]);

  const setActiveTab = (next: NotificationFilterTab) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === "all") nextParams.delete("tab");
    else nextParams.set("tab", next);
    setSearchParams(nextParams, { replace: true });
  };

  const handleSettingsOpenChange = (nextOpen: boolean) => {
    setSettingsOpen(nextOpen);
    if (!nextOpen && searchParams.has("settings")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("settings");
      setSearchParams(nextParams, { replace: true });
    }
  };

  const fetchList = useCallback(
    async (offset = 0, append = false) => {
      const myReq = ++reqIdRef.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }

      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        if (activeTab !== "all") params.set("tab", activeTab);

        const res = await apiClient.get(`/notifications?${params.toString()}`);
        if (reqIdRef.current !== myReq) return;

        if (res.data?.success) {
          const next: NotificationItem[] = res.data.data || [];
          setTotal(Number(res.data.total ?? next.length));
          if (res.data.counts) {
            setCounts(res.data.counts);
            if (typeof res.data.counts.unread === "number") {
              setGlobalUnreadCount(res.data.counts.unread);
            }
          }
          setItems((prev) => (append ? [...prev, ...next] : next));
        } else {
          setError("Could not load notifications.");
        }
      } catch (err: any) {
        if (reqIdRef.current !== myReq) return;
        const msg =
          err?.response?.data?.error ||
          "Could not load notifications. Please try again.";
        if (append) toast.error(msg);
        else setError(msg);
      } finally {
        if (reqIdRef.current === myReq) {
          if (append) setLoadingMore(false);
          else setLoading(false);
        }
      }
    },
    [activeTab],
  );

  useEffect(() => {
    void fetchList(0, false);
  }, [fetchList]);

  const applyReadDelta = (deltaUnread: number) => {
    setCounts((prev) => ({
      ...prev,
      unread: Math.max(0, prev.unread + deltaUnread),
    }));
    adjustGlobalUnread(deltaUnread);
  };

  const handleMarkRead = async (item: NotificationItem, navigateAfter = false) => {
    if (!item.readAt) {
      try {
        await apiClient.patch(`/notifications/${item.id}/read`);
        const nowIso = new Date().toISOString();
        setItems((prev) =>
          activeTab === "unread"
            ? prev.filter((n) => n.id !== item.id)
            : prev.map((n) => (n.id === item.id ? { ...n, readAt: nowIso } : n)),
        );
        if (activeTab === "unread") setTotal((t) => Math.max(0, t - 1));
        applyReadDelta(-1);
      } catch {
        if (!navigateAfter) toast.error("Failed to mark as read");
      }
    }
    if (navigateAfter) {
      navigate(resolveNotificationLink(item));
    }
  };

  const handleMarkUnread = async (item: NotificationItem) => {
    if (!item.readAt) return;
    try {
      await apiClient.patch(`/notifications/${item.id}/unread`);
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, readAt: null } : n)),
      );
      applyReadDelta(1);
      toast.success("Marked as unread");
    } catch {
      toast.error("Failed to mark as unread");
    }
  };

  const handleCopyLink = async (item: NotificationItem) => {
    try {
      const target = resolveNotificationLink(item);
      const url = new URL(target, window.location.origin).toString();
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy link");
    }
  };

  const handleMarkAllRead = async (scope: "all" | "tab") => {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      const body =
        scope === "tab" && activeTab !== "all" && activeTab !== "unread"
          ? { tab: activeTab }
          : undefined;
      await apiClient.post("/notifications/read-all", body);
      await fetchList(0, false);
      toast.success(
        body
          ? `Marked all ${activeTab} notifications as read`
          : "All notifications marked as read",
      );
    } catch {
      toast.error("Failed to mark notifications as read");
    } finally {
      setMarkingAll(false);
    }
  };

  const groups = useMemo(() => groupNotificationsByDate(items), [items]);
  const activeTabDef =
    NOTIFICATION_FILTER_TABS.find((t) => t.key === activeTab) ||
    NOTIFICATION_FILTER_TABS[0];
  const hasMore = items.length < total;
  const isScopedTab =
    activeTab !== "all" && activeTab !== "unread";

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    const len = NOTIFICATION_FILTER_TABS.length;
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % len;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + len) % len;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = len - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      setActiveTab(NOTIFICATION_FILTER_TABS[nextIdx].key);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0 space-y-5 overflow-x-hidden pb-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Notifications
            </h1>
            {counts.unread > 0 && (
              <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                {counts.unread} unread
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Mentions, task updates, HR requests, and workspace announcements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isScopedTab ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={markingAll || counts.unread === 0}
                  className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
                >
                  {markingAll ? (
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <CheckCheck className="h-4 w-4" />
                  )}
                  <span>Mark read</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  onClick={() => void handleMarkAllRead("tab")}
                  className="min-h-[40px] cursor-pointer"
                >
                  <Check className="mr-2 h-4 w-4" />
                  Mark {activeTabDef.label.toLowerCase()} as read
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => void handleMarkAllRead("all")}
                  className="min-h-[40px] cursor-pointer"
                >
                  <CheckCheck className="mr-2 h-4 w-4" />
                  Mark everything as read
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={markingAll || counts.unread === 0}
              onClick={() => void handleMarkAllRead("all")}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
            >
              {markingAll ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <CheckCheck className="h-4 w-4" />
              )}
              <span>Mark all read</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
          >
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </Button>
        </div>
      </div>

      {/* Filter Bar (scrollable chip strip on narrow phones, zero page overflow) */}
      <div
        role="tablist"
        aria-label="Filter notifications"
        className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible"
      >
        {NOTIFICATION_FILTER_TABS.map((tabDef, idx) => {
          const active = activeTab === tabDef.key;
          const chipCount = counts[tabDef.key];
          return (
            <button
              key={tabDef.key}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tabDef.key)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={cn(
                "inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:min-h-[34px]",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <span>{tabDef.label}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums",
                  active
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : tabDef.key === "unread" && chipCount > 0
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {chipCount}
              </span>
            </button>
          );
        })}
      </div>

      {/* Feed */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {loading ? (
          <div className="divide-y divide-border" aria-busy="true" aria-label="Loading notifications">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-start gap-3 p-4">
                <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-4 w-3/5" />
                    <Skeleton className="h-3 w-12" />
                  </div>
                  <Skeleton className="h-3 w-11/12" />
                  <Skeleton className="h-5 w-20 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <AlertCircle className="h-6 w-6" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                Failed to load notifications
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{error}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void fetchList(0, false)}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
            >
              <RefreshCw className="h-4 w-4" />
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
              <Bell className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-foreground">
              {activeTabDef.emptyTitle}
            </p>
            <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
              {activeTabDef.emptyDescription}
            </p>
            {activeTab !== "all" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("all")}
                className="mt-4 min-h-[44px] cursor-pointer sm:min-h-[34px]"
              >
                Show all notifications
              </Button>
            )}
          </div>
        ) : (
          <div>
            {groups.map((group) => (
              <section key={group.key} aria-label={group.label}>
                <div className="sticky top-0 z-10 flex items-center justify-between border-y border-border bg-muted/60 px-4 py-2 backdrop-blur-sm first:border-t-0">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {group.label}
                  </h2>
                  <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                    {group.items.length}
                  </span>
                </div>

                <ul className="divide-y divide-border">
                  {group.items.map((item) => {
                    const unread = !item.readAt;
                    const visual = getNotificationVisual(item);
                    const Icon = visual.icon;

                    return (
                      <li
                        key={item.id}
                        className={cn(
                          "relative flex items-start gap-2 px-3 py-3 transition-colors motion-reduce:transition-none sm:gap-3 sm:px-4 sm:py-3.5",
                          unread
                            ? "bg-emerald-50/50 dark:bg-emerald-950/20"
                            : "hover:bg-muted/35",
                        )}
                      >
                        {unread && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 w-[3px] bg-emerald-500"
                          />
                        )}

                        <button
                          type="button"
                          onClick={() => void handleMarkRead(item, true)}
                          className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-lg p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3"
                        >
                          <span
                            className={cn(
                              "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full sm:h-10 sm:w-10",
                              visual.iconWrapClass,
                            )}
                          >
                            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-0.5">
                              <p
                                className={cn(
                                  "min-w-0 flex-1 break-words text-sm leading-5",
                                  unread
                                    ? "font-semibold text-foreground"
                                    : "font-medium text-foreground/85",
                                )}
                              >
                                {item.title}
                              </p>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {unread && (
                                  <span
                                    aria-label="Unread"
                                    className="h-2 w-2 rounded-full bg-emerald-500"
                                  />
                                )}
                                <time
                                  dateTime={item.createdAt}
                                  title={formatFullDateTime(item.createdAt)}
                                  className="text-xs text-muted-foreground"
                                >
                                  {formatRelativeTime(item.createdAt)}
                                </time>
                              </div>
                            </div>

                            {item.body && (
                              <p className="mt-1 line-clamp-2 break-words text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere] sm:line-clamp-3">
                                {item.body}
                              </p>
                            )}

                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium",
                                  visual.badgeClass,
                                )}
                              >
                                {visual.label}
                              </span>
                              {(item.priority === "high" ||
                                item.priority === "critical") && (
                                <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                  {item.priority === "critical" ? "Critical" : "High priority"}
                                </span>
                              )}
                              {item.isEssential && (
                                <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  Required
                                </span>
                              )}
                            </div>
                          </div>
                        </button>

                        {/* Always-visible action menu (never depends on hover) */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Actions for ${item.title}`}
                              className="h-11 w-11 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:text-foreground sm:h-9 sm:w-9"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem
                              onClick={() => void handleMarkRead(item, true)}
                              className="min-h-[40px] cursor-pointer"
                            >
                              <ExternalLink className="mr-2 h-4 w-4" />
                              Open
                            </DropdownMenuItem>
                            {unread ? (
                              <DropdownMenuItem
                                onClick={() => void handleMarkRead(item, false)}
                                className="min-h-[40px] cursor-pointer"
                              >
                                <Check className="mr-2 h-4 w-4" />
                                Mark as read
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onClick={() => void handleMarkUnread(item)}
                                className="min-h-[40px] cursor-pointer"
                              >
                                <MailOpen className="mr-2 h-4 w-4" />
                                Mark as unread
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => void handleCopyLink(item)}
                              className="min-h-[40px] cursor-pointer"
                            >
                              <Copy className="mr-2 h-4 w-4" />
                              Copy link
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Pagination / Load more */}
      {!loading && !error && items.length > 0 && (
        <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
          <p className="text-xs text-muted-foreground tabular-nums">
            Showing {items.length} of {total}
          </p>
          {hasMore && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void fetchList(items.length, true)}
              disabled={loadingMore}
              className="min-h-[44px] w-full cursor-pointer gap-1.5 sm:min-h-[36px] sm:w-auto"
            >
              {loadingMore ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Loading...
                </>
              ) : (
                `Load more (${total - items.length} older)`
              )}
            </Button>
          )}
        </div>
      )}

      {/* Easy-to-reach Notification Settings Drawer (full-width on phone, comfortable width on desktop) */}
      <Sheet open={settingsOpen} onOpenChange={handleSettingsOpenChange}>
        <SheetContent
          side="right"
          className="flex flex-col gap-0 overflow-hidden p-0 data-[side=right]:w-full data-[side=right]:max-w-full data-[side=right]:sm:max-w-xl"
        >
          <SheetHeader className="shrink-0 border-b border-border px-4 py-4 pr-12 sm:px-6">
            <SheetTitle className="text-base">Notification Settings</SheetTitle>
            <SheetDescription className="text-xs">
              Control in-app alerts, email mode, and your daily digest time.
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
            <NotificationPreferences compact />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
