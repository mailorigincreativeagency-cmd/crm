
import { useState, useEffect, useCallback, useRef } from "react";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChevronDown, ChevronUp, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import apiClient from "@/api/client";
import { formatLocalDateTime } from "@/utils/date";
import { extractApiError } from "../widgets/WidgetStates";

const PAGE_SIZE = 20;
const COLLAPSED_COUNT = 3;

interface Activity {
  id: string;
  user: string;
  action: string;
  actionTitle: string;
  target: string;
  createdAt: string;
  status: "success" | "error" | string;
}

export function LiveActivity() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const fetchActivities = useCallback(async (requestedLimit: number, append = false) => {
    try {
      if (append) {
        setIsLoadingMore(true);
        setLoadMoreError(null);
      } else {
        setIsLoading(true);
        setError(null);
        setLoadMoreError(null);
      }

      const response = await apiClient.get(
        `/dashboard/live-activity?limit=${requestedLimit}`,
      );

      if (response.data.success) {
        const rows: Activity[] = response.data.data ?? [];
        const serverTotal =
          typeof response.data.total === "number"
            ? response.data.total
            : rows.length;
        setActivities(rows);
        setTotal(Math.max(serverTotal, rows.length));
        setLimit(requestedLimit);
      }
    } catch (err) {
      console.error("Failed to fetch live activities:", err);
      const message = extractApiError(err, "Failed to load recent activity.");
      if (append) {
        setLoadMoreError(message);
      } else {
        setError(message);
        setActivities([]);
        setTotal(0);
      }
    } finally {
      if (append) {
        setIsLoadingMore(false);
      } else {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchActivities(PAGE_SIZE, false);
  }, [fetchActivities]);

  const handleToggleExpand = () => {
    setIsExpanded((previous) => {
      const next = !previous;
      if (next) {
        requestAnimationFrame(() => {
          scrollContainerRef.current?.focus({ preventScroll: true });
        });
      } else if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      return next;
    });
  };

  const handleLoadMore = () => {
    if (isLoadingMore) return;
    void fetchActivities(limit + PAGE_SIZE, true);
  };

  const displayedActivity = isExpanded
    ? activities
    : activities.slice(0, COLLAPSED_COUNT);
  const remainingLocal = Math.max(0, activities.length - COLLAPSED_COUNT);
  const hiddenTotal = Math.max(0, Math.max(total, activities.length) - COLLAPSED_COUNT);
  const hasMoreOnServer = total > activities.length;

  const formatActivityText = (activity: Activity) => {
    const action = activity.actionTitle?.trim() || "";
    const user = activity.user?.trim() || "";

    const normalizedAction = action.toLowerCase();
    const normalizedUser = user.toLowerCase();

    const userAlreadyInAction =
      normalizedUser &&
      (normalizedAction === normalizedUser ||
        normalizedAction.startsWith(`${normalizedUser} `));

    return {
      displayUser: userAlreadyInAction ? null : user || null,
      displayAction: action,
    };
  };

  return (
    <Card className="flex flex-col border-border/70 bg-white/50 text-neutral-800 backdrop-blur-sm dark:bg-card/80 dark:text-foreground">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-bold uppercase tracking-wider">
            Live Activity
          </CardTitle>
          {total > 0 && (
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {isExpanded
                ? `${activities.length} of ${total}`
                : `${displayedActivity.length} of ${total}`}
            </span>
          )}
        </div>
      </CardHeader>

      <CardContent className="min-w-0 flex-1 pb-3">
        {isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground motion-reduce:animate-none" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-2 py-6 text-center text-sm text-muted-foreground">
            <span>{error}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchActivities(PAGE_SIZE, false)}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        ) : activities.length === 0 ? (
          <div className="flex justify-center py-8 text-sm text-muted-foreground">
            No recent activity
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            tabIndex={isExpanded ? 0 : undefined}
            role={isExpanded ? "region" : undefined}
            aria-label={isExpanded ? "Live activity list" : undefined}
            className={
              isExpanded
                ? "max-h-[280px] overflow-y-auto overscroll-contain touch-pan-y rounded-md pr-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:max-h-[300px]"
                : "overflow-hidden"
            }
          >
            <div className="relative space-y-5 pb-1">
              {displayedActivity.length > 1 && (
                <div className="absolute bottom-2 left-[11px] top-2 w-[1.5px] bg-neutral-200 dark:bg-border" />
              )}

              {displayedActivity.map((activity) => {
                const { displayUser, displayAction } =
                  formatActivityText(activity);

                const { date, time } = formatLocalDateTime(activity.createdAt);

                return (
                  <div key={activity.id} className="relative flex gap-3.5 pl-0">
                    {/* Activity indicator */}
                    <div className="relative z-10 flex shrink-0 items-start justify-center pt-0.5">
                      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white ring-1 ring-neutral-200 dark:bg-card dark:ring-border">
                        <div
                          className={`h-2 w-2 rounded-full ${
                            activity.status === "success"
                              ? "bg-green-500 animate-pulse motion-reduce:animate-none"
                              : activity.status === "error"
                                ? "bg-red-500"
                                : "bg-blue-500 animate-pulse motion-reduce:animate-none"
                          }`}
                        />
                      </div>
                    </div>

                    {/* Activity content */}
                    <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
                      <p className="break-words text-sm leading-snug">
                        {displayUser && <span>{displayUser}</span>}
                        {displayUser && " "}
                        <span
                          className={
                            displayUser
                              ? "text-blue-600 dark:text-blue-400 special-font"
                              : "text-neutral-700 dark:text-foreground"
                          }
                        >
                          {displayAction}
                        </span>
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <time
                          className="text-[11px] font-medium uppercase tracking-tight"
                          dateTime={`${date} ${time}`}
                        >
                          {time}
                        </time>
                        <p className="text-muted-foreground">{date}</p>
                      </div>
                    </div>
                  </div>
                );
              })}

              {isExpanded && hasMoreOnServer && (
                <div className="flex flex-col items-center gap-1.5 pt-2">
                  {loadMoreError && (
                    <p className="text-center text-xs text-rose-600 dark:text-rose-400">
                      {loadMoreError}
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleLoadMore}
                    disabled={isLoadingMore}
                    className="min-h-[44px] w-full cursor-pointer gap-1.5 text-xs sm:min-h-[34px] sm:w-auto"
                  >
                    {isLoadingMore && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                    )}
                    {isLoadingMore
                      ? "Loading more..."
                      : `Load more (${total - activities.length} remaining)`}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>

      {(remainingLocal > 0 || hasMoreOnServer) && (
        <CardFooter className="border-t border-border/60 p-0">
          <button
            type="button"
            onClick={handleToggleExpand}
            aria-expanded={isExpanded}
            className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1 rounded-b-xl px-3 py-2.5 text-xs font-semibold text-blue-600 transition-colors hover:bg-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset dark:text-blue-400"
          >
            {isExpanded ? (
              <>
                Show less
                <ChevronUp className="h-4 w-4" />
              </>
            ) : (
              <>
                View all ({hiddenTotal} more)
                <ChevronDown className="h-4 w-4" />
              </>
            )}
          </button>
        </CardFooter>
      )}
    </Card>
  );
}
