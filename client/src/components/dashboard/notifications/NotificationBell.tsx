import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  ChevronRight,
  RefreshCw,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import apiClient from "@/api/client";
import { useAuthStore, useNotificationStore } from "@/stores";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { resolveNotificationLink } from "./notificationLink";
import {
  formatFullDateTime,
  formatRelativeTime,
  getNotificationVisual,
  shortPreview,
  type NotificationItem,
} from "./notificationMeta";

export type { NotificationItem };

const POLL_INTERVAL_MS = 30_000;
const POPUP_LIMIT = 10;

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isMobile;
}

export function NotificationBell() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const isMobile = useIsMobile();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "unread">("all");
  const unreadCount = useNotificationStore((state) => state.unreadCount);
  const setUnreadCount = useNotificationStore((state) => state.setUnreadCount);
  const adjustUnread = useNotificationStore((state) => state.adjustUnread);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const etagRef = useRef<string | null>(null);
  const reqIdRef = useRef(0);

  const fetchSummary = useCallback(async () => {
    if (!user?.id) return;
    try {
      const headers: Record<string, string> = {};
      if (etagRef.current) {
        headers["If-None-Match"] = etagRef.current;
      }
      const res = await apiClient.get("/notifications/summary", {
        headers,
        validateStatus: (s) => s === 200 || s === 304,
      });
      if (res.status === 200 && res.data?.success) {
        const nextEtag = res.headers?.etag;
        if (nextEtag) etagRef.current = nextEtag;
        setUnreadCount(Number(res.data.data?.unreadCount ?? 0));
      }
    } catch {
      // Quietly ignore transient polling failures
    }
  }, [user?.id, setUnreadCount]);

  const fetchList = useCallback(
    async (activeTab: "all" | "unread") => {
      if (!user?.id) return;
      const myReq = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          limit: String(POPUP_LIMIT),
          offset: "0",
        });
        if (activeTab === "unread") {
          params.set("tab", "unread");
        }
        const res = await apiClient.get(`/notifications?${params.toString()}`);
        if (reqIdRef.current !== myReq) return;
        if (res.data?.success) {
          setItems(res.data.data || []);
          if (typeof res.data.counts?.unread === "number") {
            setUnreadCount(res.data.counts.unread);
          }
        } else {
          setError("Could not load notifications.");
        }
      } catch {
        if (reqIdRef.current !== myReq) return;
        setError("Could not load notifications. Please try again.");
      } finally {
        if (reqIdRef.current === myReq) {
          setLoading(false);
        }
      }
    },
    [user?.id],
  );

  useEffect(() => {
    if (!user?.id) return;
    void fetchSummary();

    let timer: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (document.visibilityState === "visible") {
          void fetchSummary();
        }
      }, POLL_INTERVAL_MS);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchSummary();
      }
    };

    startPolling();
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);

    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
    };
  }, [user?.id, fetchSummary]);

  // Refetch whenever opened or tab switched
  useEffect(() => {
    if (open) {
      void fetchList(tab);
    }
  }, [open, tab, fetchList]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      void fetchSummary();
    }
  };

  const handleItemOpen = async (item: NotificationItem) => {
    if (!item.readAt) {
      try {
        await apiClient.patch(`/notifications/${item.id}/read`);
        setItems((prev) =>
          tab === "unread"
            ? prev.filter((n) => n.id !== item.id)
            : prev.map((n) =>
                n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n,
              ),
        );
        adjustUnread(-1);
        etagRef.current = null;
      } catch {
        // Still navigate on transient error
      }
    }
    setOpen(false);
    navigate(resolveNotificationLink(item));
  };

  const handleMarkOneRead = async (
    e: React.MouseEvent,
    item: NotificationItem,
  ) => {
    e.stopPropagation();
    if (item.readAt) return;
    try {
      await apiClient.patch(`/notifications/${item.id}/read`);
      setItems((prev) =>
        tab === "unread"
          ? prev.filter((n) => n.id !== item.id)
          : prev.map((n) =>
              n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n,
            ),
      );
      adjustUnread(-1);
      etagRef.current = null;
    } catch {
      toast.error("Failed to mark as read");
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await apiClient.post("/notifications/read-all");
      const nowIso = new Date().toISOString();
      setItems((prev) =>
        tab === "unread"
          ? []
          : prev.map((n) => ({ ...n, readAt: n.readAt || nowIso })),
      );
      setUnreadCount(0);
      etagRef.current = null;
      toast.success("All notifications marked as read");
    } catch {
      toast.error("Failed to mark all as read");
    } finally {
      setMarkingAll(false);
    }
  };

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  const triggerButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="relative h-11 w-11 cursor-pointer rounded-full transition-colors motion-reduce:transition-none sm:h-9 sm:w-9"
      aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
    >
      <Bell className="h-5 w-5 text-muted-foreground" />
      {unreadCount > 0 && (
        <span className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-background sm:-right-0.5 sm:-top-0.5">
          {badgeText}
        </span>
      )}
    </Button>
  );

  const panelBody = (
    <div className={cn("flex min-h-0 flex-col", isMobile ? "max-h-[78dvh]" : "max-h-[520px]")}>
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-border px-3 py-2.5 sm:gap-2 sm:px-4 sm:py-3">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <h2 className="shrink-0 text-sm font-semibold text-foreground">
            Notifications
          </h2>
          {unreadCount > 0 && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 sm:px-2">
              {badgeText}
              <span className="hidden sm:inline">&nbsp;new</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {unreadCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Mark all read"
              disabled={markingAll}
              onClick={() => void handleMarkAllRead()}
              className="h-11 cursor-pointer gap-1 px-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 sm:h-8 sm:gap-1.5 sm:px-2.5"
            >
              <CheckCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">Read all</span>
              <span className="hidden sm:inline">Mark all read</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Notification preferences"
            title="Notification preferences"
            onClick={() => {
              setOpen(false);
              navigate("/dashboard/notifications?settings=1");
            }}
            className="h-11 w-11 cursor-pointer text-muted-foreground hover:text-foreground sm:h-8 sm:w-8"
          >
            <Settings className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* All / Unread tabs */}
      <div
        role="tablist"
        aria-label="Notification filter"
        className="flex shrink-0 gap-1 border-b border-border bg-muted/30 px-3 py-2"
      >
        {(["all", "unread"] as const).map((key) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  setTab(key === "all" ? "unread" : "all");
                }
              }}
              className={cn(
                "inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:min-h-[32px]",
                active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
              )}
            >
              <span>{key === "all" ? "All" : "Unread"}</span>
              {key === "unread" && unreadCount > 0 && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                    active
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {badgeText}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable list */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {loading ? (
          <div className="space-y-1 p-3" aria-busy="true" aria-label="Loading notifications">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-start gap-3 rounded-lg p-2">
                <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-4/5" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-2.5 w-16" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <AlertCircle className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-foreground">{error}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fetchList(tab)}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[34px]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
              <Bell className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-foreground">
              {tab === "unread" ? "No unread notifications" : "You're all caught up"}
            </p>
            <p className="mt-1 max-w-[240px] text-xs leading-5 text-muted-foreground">
              {tab === "unread"
                ? "Switch to All to see earlier updates."
                : "Task updates, mentions, HR alerts, and announcements will appear here."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => {
              const unread = !item.readAt;
              const visual = getNotificationVisual(item);
              const Icon = visual.icon;
              const preview = shortPreview(item.body, 88);

              return (
                <li
                  key={item.id}
                  className={cn(
                    "relative flex items-start gap-2.5 px-3 py-2.5 transition-colors motion-reduce:transition-none",
                    unread
                      ? "bg-emerald-50/60 dark:bg-emerald-950/20"
                      : "hover:bg-muted/40",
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
                    onClick={() => void handleItemOpen(item)}
                    className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-lg p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                        visual.iconWrapClass,
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-1.5">
                        <p
                          className={cn(
                            "min-w-0 flex-1 break-words text-[13px] leading-snug [overflow-wrap:anywhere]",
                            unread
                              ? "font-semibold text-foreground"
                              : "font-medium text-foreground/85",
                          )}
                        >
                          {item.title}
                        </p>
                        {unread && (
                          <span
                            className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                            aria-label="Unread"
                          />
                        )}
                      </div>
                      {preview && (
                        <p className="mt-0.5 line-clamp-2 break-words text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                          {preview}
                        </p>
                      )}
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="font-medium">{visual.label}</span>
                        <span aria-hidden="true">·</span>
                        <time
                          dateTime={item.createdAt}
                          title={formatFullDateTime(item.createdAt)}
                        >
                          {formatRelativeTime(item.createdAt)}
                        </time>
                      </div>
                    </div>
                  </button>

                  {unread && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Mark "${item.title}" as read`}
                      title="Mark as read"
                      onClick={(e) => void handleMarkOneRead(e, item)}
                      className="mt-0.5 h-11 w-11 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:bg-emerald-100/80 hover:text-emerald-700 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-300 sm:h-8 sm:w-8"
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer */}
      <div className="shrink-0 border-t border-border bg-muted/20 p-2">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setOpen(false);
            navigate(
              tab === "unread"
                ? "/dashboard/notifications?tab=unread"
                : "/dashboard/notifications",
            );
          }}
          className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 sm:min-h-[36px]"
        >
          <span>View all notifications</span>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetTrigger asChild>{triggerButton}</SheetTrigger>
        <SheetContent
          side="bottom"
          className="rounded-t-2xl border-t border-border p-0 [&>button]:hidden"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Notifications</SheetTitle>
          </SheetHeader>
          <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
          {panelBody}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[400px] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-border p-0 shadow-xl"
      >
        {panelBody}
      </PopoverContent>
    </Popover>
  );
}
