import { useEffect, useState, useCallback, useRef, type ReactNode } from "react";
import { format } from "date-fns";
import {
  Activity,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import apiClient from "@/api/client";
import { toast } from "sonner";
import { CommentBody } from "./CommentBody";
import type { CommentMentionDict } from "./commentMentions";

export interface TaskActivityChange {
  field: string;
  label: string;
  oldValue: string | string[] | null;
  newValue: string | string[] | null;
}

export interface TaskActivityItem {
  id: string;
  action: string;
  actionTitle: string;
  details: {
    taskTitle?: string;
    source?: "tasks" | "kanban" | "calendar" | "comments" | string;
    changes?: TaskActivityChange[];
    oldStatus?: string;
    newStatus?: string;
    oldDueDate?: string | null;
    newDueDate?: string | null;
    comment?: string;
    commentRaw?: string;
    mentions?: CommentMentionDict;
    attachments?: Array<{ id: string; name: string; sizeBytes: number; mimeType?: string }>;
    attachment?: { id: string; name: string; sizeBytes: number; mimeType?: string };
  };
  createdAt: string;
  actor: {
    id: string;
    name: string;
    avatar: string | null;
  };
}

const DESCRIPTION_COLLAPSE_LENGTH = 180;
const PAGE_SIZE = 25;

function formatTimelineDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return format(date, "MMM d, yyyy, h:mm a");
  } catch {
    return value;
  }
}

function hasValue(val: string | string[] | null | undefined): boolean {
  if (val === null || val === undefined) return false;
  if (Array.isArray(val)) return val.length > 0;
  return String(val).trim().length > 0;
}

function formatValue(val: string | string[] | null | undefined): string {
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) return val.join(", ");
  return String(val).trim();
}

function isLongText(value: string): boolean {
  return value.length > DESCRIPTION_COLLAPSE_LENGTH || value.split("\n").length > 3;
}

function CollapsibleText({ text, className = "" }: { text: string; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = isLongText(text);

  if (!long) {
    return <span className={`whitespace-pre-wrap break-words ${className}`}>{text}</span>;
  }

  const display = expanded
    ? text
    : `${text.split("\n").slice(0, 3).join("\n").slice(0, DESCRIPTION_COLLAPSE_LENGTH).trimEnd()}…`;

  return (
    <span className="inline">
      <span className={`whitespace-pre-wrap break-words ${className}`}>{display}</span>{" "}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-0.5 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
      >
        {expanded ? (
          <>
            Show less <ChevronUp className="h-3 w-3" />
          </>
        ) : (
          <>
            Show more <ChevronDown className="h-3 w-3" />
          </>
        )}
      </button>
    </span>
  );
}

function describeChange(ch: TaskActivityChange): {
  summary: string;
  body?: ReactNode;
} {
  const oldPresent = hasValue(ch.oldValue);
  const newPresent = hasValue(ch.newValue);
  const oldText = formatValue(ch.oldValue);
  const newText = formatValue(ch.newValue);

  switch (ch.field) {
    case "status":
      return {
        summary: oldPresent
          ? `Moved from ${oldText} to ${newText}`
          : `Set status to ${newText}`,
      };
    case "priority":
      return {
        summary: oldPresent
          ? `Changed priority from ${oldText} to ${newText}`
          : `Set priority to ${newText}`,
      };
    case "title":
      return {
        summary: oldPresent
          ? `Changed title from "${oldText}" to "${newText}"`
          : `Set title to "${newText}"`,
      };
    case "dueDate":
      if (oldPresent && newPresent) {
        return { summary: `Changed due date from ${oldText} to ${newText}` };
      }
      if (newPresent) {
        return { summary: `Set due date to ${newText}` };
      }
      return { summary: `Cleared due date (was ${oldText})` };
    case "team":
      if (oldPresent && newPresent) {
        return { summary: `Changed team from ${oldText} to ${newText}` };
      }
      if (newPresent) {
        return { summary: `Assigned to team ${newText}` };
      }
      return { summary: `Removed from team ${oldText}` };
    case "assignees":
      if (oldPresent && newPresent) {
        return { summary: `Changed assignees from ${oldText} to ${newText}` };
      }
      if (newPresent) {
        return { summary: `Assigned to ${newText}` };
      }
      return { summary: `Removed assignees (${oldText})` };
    case "description":
      if (oldPresent && newPresent) {
        return {
          summary: "Updated description",
          body: (
            <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              <div>
                <span className="font-medium">Before: </span>
                <CollapsibleText text={oldText} />
              </div>
              <div>
                <span className="font-medium">After: </span>
                <CollapsibleText text={newText} />
              </div>
            </div>
          ),
        };
      }
      if (newPresent) {
        return {
          summary: "Added description",
          body: (
            <div className="mt-0.5 text-xs text-muted-foreground">
              <CollapsibleText text={newText} />
            </div>
          ),
        };
      }
      return {
        summary: "Cleared description",
        body: (
          <div className="mt-0.5 text-xs text-muted-foreground">
            <span className="font-medium">Before: </span>
            <CollapsibleText text={oldText} />
          </div>
        ),
      };
    default:
      if (oldPresent && newPresent) {
        return {
          summary: `Changed ${ch.label.toLowerCase()} from ${oldText} to ${newText}`,
        };
      }
      if (newPresent) {
        return { summary: `Set ${ch.label.toLowerCase()} to ${newText}` };
      }
      return { summary: `Cleared ${ch.label.toLowerCase()} (was ${oldText})` };
  }
}

function buildEntryContent(item: TaskActivityItem): {
  headline: string;
  lines: Array<{ key: string; summary?: string; body?: ReactNode }>;
} {
  const changes = Array.isArray(item.details?.changes)
    ? item.details.changes
    : [];

  if (item.action === "Create") {
    const descChange = changes.find(
      (c) => c.field === "description" && hasValue(c.newValue),
    );
    return {
      headline: "Created this task",
      lines: descChange
        ? [
            {
              key: "create-desc",
              body: (
                <div className="mt-0.5 text-xs text-muted-foreground">
                  <CollapsibleText text={formatValue(descChange.newValue)} />
                </div>
              ),
            },
          ]
        : [],
    };
  }

  if (item.action === "Delete") {
    return { headline: "Deleted this task", lines: [] };
  }

  if (item.action === "Attachment added") {
    const list = Array.isArray(item.details?.attachments)
      ? item.details.attachments
      : [];
    const fmtSize = (b: number) =>
      b < 1024
        ? `${b} B`
        : b < 1024 * 1024
          ? `${(b / 1024).toFixed(1)} KB`
          : `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return {
      headline:
        list.length > 1
          ? `Attached ${list.length} files`
          : "Attached a file",
      lines: list.map((f, idx) => ({
        key: `att-add-${f.id || idx}`,
        summary: `${f.name} (${fmtSize(Number(f.sizeBytes || 0))})`,
      })),
    };
  }

  if (item.action === "Attachment removed") {
    const f = item.details?.attachment;
    const fmtSize = (b: number) =>
      b < 1024
        ? `${b} B`
        : b < 1024 * 1024
          ? `${(b / 1024).toFixed(1)} KB`
          : `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return {
      headline: "Removed an attachment",
      lines: f?.name
        ? [
            {
              key: `att-rem-${f.id || f.name}`,
              summary: `${f.name} (${fmtSize(Number(f.sizeBytes || 0))})`,
            },
          ]
        : [],
    };
  }

  if (item.action === "Comment") {
    const commentText = item.details?.comment;
    const commentRaw = item.details?.commentRaw;
    return {
      headline: "Commented",
      lines:
        commentRaw && commentRaw.trim().length > 0
          ? [
              {
                key: "comment",
                body: (
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    <CommentBody
                      content={commentRaw.trim()}
                      mentions={item.details?.mentions}
                      className="text-xs leading-5 text-muted-foreground"
                    />
                  </div>
                ),
              },
            ]
          : commentText && commentText.trim().length > 0
            ? [
                {
                  key: "comment",
                  body: (
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      <CollapsibleText text={commentText.trim()} />
                    </div>
                  ),
                },
              ]
            : [],
    };
  }

  if (changes.length === 1) {
    const desc = describeChange(changes[0]);
    return {
      headline: desc.summary,
      lines: desc.body ? [{ key: `${changes[0].field}-body`, body: desc.body }] : [],
    };
  }

  if (changes.length > 1) {
    return {
      headline: `Updated ${changes.length} fields`,
      lines: changes.map((ch, idx) => {
        const desc = describeChange(ch);
        return {
          key: `${ch.field}-${idx}`,
          summary: desc.summary,
          body: desc.body,
        };
      }),
    };
  }

  // Legacy entries recorded before structured changes[] existed
  if (item.details?.oldStatus && item.details?.newStatus) {
    return {
      headline: `Moved from ${item.details.oldStatus} to ${item.details.newStatus}`,
      lines: [],
    };
  }

  if (item.details?.newDueDate) {
    return {
      headline: item.details.oldDueDate
        ? `Changed due date from ${item.details.oldDueDate} to ${item.details.newDueDate}`
        : `Set due date to ${item.details.newDueDate} (previous date not recorded)`,
      lines: [],
    };
  }

  if (item.action === "Status") {
    return { headline: "Changed status", lines: [] };
  }

  if (item.action === "Update") {
    return {
      headline: "Updated this task (previous version did not record field details)",
      lines: [],
    };
  }

  // Strip quoted task title from any other legacy actionTitle so we don't repeat it
  const taskTitle = item.details?.taskTitle;
  let fallback = item.actionTitle || "Updated this task";
  if (taskTitle) {
    fallback = fallback
      .replace(`"${taskTitle}"`, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+(on|of)$/i, "")
      .trim();
  }
  const normalized =
    fallback.length > 0
      ? fallback.charAt(0).toUpperCase() + fallback.slice(1)
      : "Updated this task";
  return { headline: normalized, lines: [] };
}

interface TaskActivityTimelineProps {
  taskId: string;
  currentUserId?: string;
  refreshKey?: number;
}

export function TaskActivityTimeline({
  taskId,
  refreshKey = 0,
}: TaskActivityTimelineProps) {
  const [items, setItems] = useState<TaskActivityItem[]>([]);
  const [total, setTotal] = useState(0);
  const [timezone, setTimezone] = useState<string>("UTC");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Full-history server filter options for this task
  const [actionOptions, setActionOptions] = useState<string[]>([]);
  const [userOptions, setUserOptions] = useState<
    Array<{ id: string; name: string; avatar: string | null }>
  >([]);

  // Server-side filters
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedAction, setSelectedAction] = useState("all");
  const [selectedUserId, setSelectedUserId] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const reqIdRef = useRef(0);

  // Reset filters when switching tasks
  useEffect(() => {
    setSearchTerm("");
    setDebouncedSearch("");
    setSelectedAction("all");
    setSelectedUserId("all");
    setDateFrom("");
    setDateTo("");
    setActionOptions([]);
    setUserOptions([]);
  }, [taskId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const activeFiltersCount =
    (searchTerm ? 1 : 0) +
    (selectedAction !== "all" ? 1 : 0) +
    (selectedUserId !== "all" ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  const clearFilters = () => {
    setSearchTerm("");
    setDebouncedSearch("");
    setSelectedAction("all");
    setSelectedUserId("all");
    setDateFrom("");
    setDateTo("");
  };

  const fetchHistory = useCallback(
    async (offset = 0, append = false, includeFilters = false) => {
      if (!taskId) return;
      const myReq = ++reqIdRef.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }

      try {
        const params = new URLSearchParams();
        params.set("limit", String(PAGE_SIZE));
        params.set("offset", String(offset));
        if (includeFilters) params.set("includeFilters", "1");
        if (debouncedSearch) params.set("search", debouncedSearch);
        if (selectedAction !== "all") params.set("action", selectedAction);
        if (selectedUserId !== "all") params.set("userId", selectedUserId);
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);

        const res = await apiClient.get(
          `/tasks/${taskId}/activity?${params.toString()}`,
        );
        if (reqIdRef.current !== myReq) return;

        if (res.data?.success) {
          const nextItems: TaskActivityItem[] = res.data.data || [];
          setTotal(Number(res.data.total ?? nextItems.length));
          if (res.data.timezone) setTimezone(res.data.timezone);
          if (res.data.filterOptions) {
            if (Array.isArray(res.data.filterOptions.actions)) {
              setActionOptions(res.data.filterOptions.actions);
            }
            if (Array.isArray(res.data.filterOptions.users)) {
              setUserOptions(res.data.filterOptions.users);
            }
          }
          setItems((prev) => (append ? [...prev, ...nextItems] : nextItems));
        } else {
          setError("Failed to load task activity history.");
        }
      } catch (err: any) {
        if (reqIdRef.current !== myReq) return;
        const msg =
          err?.response?.data?.error || "Failed to load task activity history";
        if (append) toast.error(msg);
        else setError(msg);
      } finally {
        if (reqIdRef.current === myReq) {
          if (append) setLoadingMore(false);
          else setLoading(false);
        }
      }
    },
    [taskId, debouncedSearch, selectedAction, selectedUserId, dateFrom, dateTo],
  );

  useEffect(() => {
    void fetchHistory(0, false, true);
  }, [fetchHistory, refreshKey]);

  const hasMore = items.length < total;

  return (
    <div className="space-y-3">
      {/* Compact Header: Count + Filter Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {loading
            ? "Loading..."
            : total === 0
              ? "0 entries"
              : `Showing ${items.length} of ${total} ${total === 1 ? "entry" : "entries"}`}
        </span>
        <div className="flex items-center gap-1.5">
          {activeFiltersCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="min-h-[44px] cursor-pointer px-2.5 text-xs text-muted-foreground hover:text-foreground sm:min-h-[28px] sm:h-7 sm:px-2"
            >
              Clear
            </Button>
          )}
          <Button
            type="button"
            variant={filtersOpen || activeFiltersCount > 0 ? "secondary" : "outline"}
            size="sm"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className="min-h-[44px] cursor-pointer gap-1.5 px-3 text-xs sm:min-h-[28px] sm:h-7 sm:px-2.5"
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Filter</span>
            {activeFiltersCount > 0 && (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">
                {activeFiltersCount}
              </span>
            )}
          </Button>
        </div>
      </div>

      {/* Collapsible Server-side Filters */}
      {filtersOpen && (
        <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search action, user, or detail..."
              aria-label="Search task activity"
              className="min-h-[44px] bg-background pr-11 pl-8 text-xs sm:h-8 sm:min-h-[32px] sm:pr-8"
            />
            {searchTerm && (
              <button
                type="button"
                aria-label="Clear activity search"
                onClick={() => setSearchTerm("")}
                className="absolute top-1/2 right-0 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground sm:right-1 sm:h-7 sm:w-7"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Select value={selectedAction} onValueChange={setSelectedAction}>
              <SelectTrigger
                aria-label="Filter by action"
                className="min-h-[44px] w-full bg-background text-xs sm:h-8 sm:min-h-[32px]"
              >
                <SelectValue placeholder="All Actions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Actions</SelectItem>
                {actionOptions.map((a) => (
                  <SelectItem key={a} value={a} className="text-xs">
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger
                aria-label="Filter by user"
                className="min-h-[44px] w-full bg-background text-xs sm:h-8 sm:min-h-[32px]"
              >
                <SelectValue placeholder="All Users" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Users</SelectItem>
                {userOptions.map((u) => (
                  <SelectItem key={u.id} value={u.id} className="text-xs">
                    {u.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Input
              type="date"
              aria-label="Activity from date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="min-h-[44px] bg-background text-xs sm:h-8 sm:min-h-[32px]"
            />
            <Input
              type="date"
              aria-label="Activity to date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="min-h-[44px] bg-background text-xs sm:h-8 sm:min-h-[32px]"
            />
          </div>

          <p className="text-[10px] text-muted-foreground">
            Filters search all history for this task. Dates in {timezone}.
          </p>
        </div>
      )}

      {/* Timeline List */}
      <div className="max-h-[380px] overflow-y-auto py-1 pr-2">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="mb-2 h-5 w-5 animate-spin motion-reduce:animate-none" />
            <span className="text-xs">Loading activity history...</span>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
            <AlertCircle className="h-5 w-5 text-rose-500" />
            <p className="text-xs text-muted-foreground">{error}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void fetchHistory(0, false, true)}
              className="min-h-[44px] cursor-pointer gap-1.5 text-xs sm:h-7 sm:min-h-[30px]"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
              <Activity className="h-4 w-4" />
            </div>
            <p className="text-sm font-medium text-foreground">
              {activeFiltersCount > 0
                ? "No matching activity"
                : "No activity recorded yet"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {activeFiltersCount > 0
                ? "Try adjusting or clearing your filters."
                : "Changes to this task will appear here automatically."}
            </p>
            {activeFiltersCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={clearFilters}
                className="mt-3 min-h-[44px] cursor-pointer text-xs sm:h-7 sm:min-h-[30px]"
              >
                Clear filters
              </Button>
            )}
          </div>
        ) : (
          <>
            <ol className="relative">
              {items.map((item, index) => {
                const isLast = index === items.length - 1;
                const actorName = item.actor?.name || "Unknown User";
                const { headline, lines } = buildEntryContent(item);
                const timestamp = formatTimelineDate(item.createdAt);

                return (
                  <li
                    key={item.id}
                    className={`relative flex gap-3 ${isLast ? "pb-1" : "pb-5"}`}
                  >
                    {/* Vertical connecting line */}
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className="absolute top-6 bottom-0 left-3 w-px -translate-x-1/2 bg-border"
                      />
                    )}

                    {/* Round green activity icon */}
                    <span
                      aria-hidden="true"
                      className="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
                    >
                      <Activity className="h-3.5 w-3.5" />
                    </span>

                    {/* Entry text */}
                    <div className="min-w-0 flex-1 pt-0.5">
                      <p className="break-words text-sm leading-5 text-foreground">
                        <span className="font-semibold">{actorName}:</span>{" "}
                        {headline}
                      </p>

                      {lines.length > 0 && (
                        <div className="mt-1 space-y-1">
                          {lines.map((line) => (
                            <div key={line.key} className="text-xs leading-5">
                              {line.summary && (
                                <p className="break-words text-foreground/90">
                                  {line.summary}
                                </p>
                              )}
                              {line.body}
                            </div>
                          ))}
                        </div>
                      )}

                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {timestamp}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>

            {hasMore && (
              <div className="mt-4 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px] w-full cursor-pointer text-xs sm:h-8 sm:min-h-0 sm:w-auto"
                  onClick={() => void fetchHistory(items.length, true, false)}
                  disabled={loadingMore}
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                      Loading...
                    </>
                  ) : (
                    `Load more (${total - items.length} older)`
                  )}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
