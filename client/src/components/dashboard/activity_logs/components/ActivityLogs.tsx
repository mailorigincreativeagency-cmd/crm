// components/dashboard/activity_logs/components/ActivityLogs.tsx
import React, { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Globe,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { formatLocalDateTime } from "@/utils/date";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  FilterField,
  LoadingState,
  PageHeader,
  SearchInput,
  SurfaceCard,
  TableShell,
} from "../../shared";

interface ActivityLogEntry {
  id: string;
  created_at: string;
  user_id?: string | null;
  user_name: string;
  user_email: string;
  user_avatar?: string | null;
  action: string;
  action_title: string;
  entity_type?: string | null;
  details: any;
  source?: string | null;
  ai_app_name?: string | null;
  ip_address: string;
}

function getAiAppLabel(log: ActivityLogEntry): string | null {
  if (log.source === "mcp") {
    return log.ai_app_name || (typeof log.details?.aiAppName === "string" ? log.details.aiAppName : "AI App");
  }
  if (log.details?.source === "mcp") {
    return typeof log.details?.aiAppName === "string" ? log.details.aiAppName : "AI App";
  }
  return null;
}

interface FilterUser {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
}

interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

const PAGE_SIZE = 25;

const getEventBadge = (action: string) => {
  const a = action?.toLowerCase() || "";
  const baseClass =
    "rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize";

  if (a.includes("login")) {
    return (
      <Badge
        variant="outline"
        className={`${baseClass} border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300`}
      >
        {action}
      </Badge>
    );
  }
  if (a.includes("delete") || a.includes("removed")) {
    return (
      <Badge
        variant="outline"
        className={`${baseClass} border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300`}
      >
        {action}
      </Badge>
    );
  }
  if (a.includes("update") || a.includes("edit")) {
    return (
      <Badge
        variant="outline"
        className={`${baseClass} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300`}
      >
        {action}
      </Badge>
    );
  }
  if (a.includes("status")) {
    return (
      <Badge
        variant="outline"
        className={`${baseClass} border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300`}
      >
        {action}
      </Badge>
    );
  }
  if (a.includes("create") || a.includes("added")) {
    return (
      <Badge
        variant="outline"
        className={`${baseClass} border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-300`}
      >
        {action}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className={`${baseClass} border-border bg-muted text-muted-foreground`}
    >
      {action || "Event"}
    </Badge>
  );
};

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function hasDetails(details: any): boolean {
  return Boolean(
    details &&
      typeof details === "object" &&
      Object.keys(details).length > 0,
  );
}

export const ActivityLog: React.FC = () => {
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [timezone, setTimezone] = useState<string>("UTC");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });

  // Full-history server filter options
  const [actionOptions, setActionOptions] = useState<string[]>([]);
  const [userOptions, setUserOptions] = useState<FilterUser[]>([]);

  // Active filters
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedAction, setSelectedAction] = useState("all");
  const [selectedUserId, setSelectedUserId] = useState("all");
  const [selectedSource, setSelectedSource] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Expanded metadata row IDs (works without hover on touch screens)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const reqIdRef = useRef(0);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Debounce search and reset to page 1
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Fetch full-history filter options once on mount (strictly privacy-scoped on server)
  const fetchFilterOptions = useCallback(async () => {
    try {
      const res = await apiClient.get("/activities/filters");
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        if (Array.isArray(d.actions)) setActionOptions(d.actions);
        if (Array.isArray(d.users)) setUserOptions(d.users);
        if (d.timezone) setTimezone(d.timezone);
      }
    } catch {
      // Non-fatal; list error state handles primary failures
    }
  }, []);

  useEffect(() => {
    void fetchFilterOptions();
  }, [fetchFilterOptions]);

  const fetchLogs = useCallback(async () => {
    const myReq = ++reqIdRef.current;
    setIsLoading(true);
    setFetchError(null);
    try {
      const params = new URLSearchParams();
      params.set("limit", String(PAGE_SIZE));
      params.set("page", String(page));
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (selectedAction !== "all") params.set("eventType", selectedAction);
      if (selectedUserId !== "all") params.set("userId", selectedUserId);
      if (selectedSource !== "all") params.set("source", selectedSource);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);

      const res = await apiClient.get(`/activities?${params.toString()}`);
      if (reqIdRef.current !== myReq) return;

      if (res.data?.success) {
        const nextLogs: ActivityLogEntry[] = res.data.data || [];
        const totalCount = Number(res.data.total ?? nextLogs.length);
        setLogs(nextLogs);
        if (res.data.timezone) setTimezone(res.data.timezone);
        setPagination(
          res.data.pagination || {
            page,
            pageSize: PAGE_SIZE,
            total: totalCount,
            totalPages: Math.max(1, Math.ceil(totalCount / PAGE_SIZE)),
            hasNextPage: page * PAGE_SIZE < totalCount,
            hasPrevPage: page > 1,
          },
        );
      } else {
        setFetchError("Could not load activity logs. Please try again.");
      }
    } catch (err: any) {
      if (reqIdRef.current !== myReq) return;
      const msg =
        err?.response?.data?.error ||
        "Could not load activity logs. Please try again.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      if (reqIdRef.current === myReq) {
        setIsLoading(false);
      }
    }
  }, [page, debouncedSearch, selectedAction, selectedUserId, selectedSource, dateFrom, dateTo]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const clearAllFilters = () => {
    setSearchTerm("");
    setDebouncedSearch("");
    setSelectedAction("all");
    setSelectedUserId("all");
    setSelectedSource("all");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const activeFiltersCount =
    (searchTerm ? 1 : 0) +
    (selectedAction !== "all" ? 1 : 0) +
    (selectedUserId !== "all" ? 1 : 0) +
    (selectedSource !== "all" ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  const exportCSV = () => {
    if (logs.length === 0) {
      toast.error("No data to export");
      return;
    }
    const headers = ["Timestamp", "User", "Email", "Action", "Detail", "IP"];
    const csvRows = [
      headers.map(escapeCsvCell).join(","),
      ...logs.map((l) =>
        [
          l.created_at,
          l.user_name,
          l.user_email,
          l.action,
          l.action_title,
          l.ip_address,
        ]
          .map(escapeCsvCell)
          .join(","),
      ),
    ];
    const blob = new Blob([csvRows.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `activity-log-page-${pagination.page}-${new Date().toISOString().split("T")[0]}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const pageStart =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const pageEnd = Math.min(
    pagination.total,
    (pagination.page - 1) * pagination.pageSize + logs.length,
  );

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
      <PageHeader
        title="Activity Log"
        badge={pagination.total}
        badgeTone="emerald"
        description="Audit trail of workspace activities, newest first."
        actions={
          <>
            <Badge
              variant="outline"
              className="min-h-[44px] w-fit gap-1.5 px-3 text-xs font-medium text-muted-foreground sm:min-h-[36px]"
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>{timezone}</span>
            </Badge>
            <Button
              variant="outline"
              onClick={exportCSV}
              disabled={logs.length === 0 || isLoading}
              className="min-h-[44px] w-full cursor-pointer gap-1.5 sm:min-h-[36px] sm:w-auto"
              title="Export current page as CSV"
            >
              <Download className="h-4 w-4" />
              <span>Export Page CSV</span>
            </Button>
          </>
        }
      />

      <FilterBar activeCount={activeFiltersCount} onClear={clearAllFilters}>
        <FilterField
          label="Search"
          className="basis-full sm:min-w-[220px] sm:flex-1"
        >
          <SearchInput
            placeholder="Search user, email, action, or detail..."
            ariaLabel="Search activity logs"
            value={searchTerm}
            onChange={setSearchTerm}
          />
        </FilterField>

        <FilterField label="Action" className="sm:w-[165px]">
          <Select
            value={selectedAction}
            onValueChange={(v) => {
              setSelectedAction(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
              <SelectValue placeholder="All Actions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Actions</SelectItem>
              {actionOptions.map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="User" className="sm:w-[190px]">
          <Select
            value={selectedUserId}
            onValueChange={(v) => {
              setSelectedUserId(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
              <SelectValue placeholder="All Users" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Users</SelectItem>
              {userOptions.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="Source" className="sm:w-[155px]">
          <Select
            value={selectedSource}
            onValueChange={(v) => {
              setSelectedSource(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
              <SelectValue placeholder="All Sources" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sources</SelectItem>
              <SelectItem value="mcp">Via AI apps</SelectItem>
              <SelectItem value="web">Web app</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>

        <FilterField label="From Date" className="sm:w-[155px]">
          <Input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="min-h-[44px] w-full sm:min-h-[38px]"
          />
        </FilterField>

        <FilterField label="To Date" className="sm:w-[155px]">
          <Input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="min-h-[44px] w-full sm:min-h-[38px]"
          />
        </FilterField>
      </FilterBar>

      <SurfaceCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">
              Activities{" "}
              <span className="font-normal text-muted-foreground tabular-nums">
                ({pagination.total})
              </span>
            </h2>
          </div>
          {(dateFrom || dateTo) && (
            <span className="text-[11px] text-muted-foreground">
              Dates in {timezone}
            </span>
          )}
        </div>

        {isLoading ? (
          <>
            <div className="lg:hidden">
              <LoadingState variant="cards" rows={5} />
            </div>
            <div className="hidden lg:block">
              <LoadingState variant="list" rows={8} />
            </div>
          </>
        ) : fetchError ? (
          <ErrorState
            title="Could not load activity logs"
            message={fetchError}
            onRetry={() => void fetchLogs()}
          />
        ) : logs.length === 0 ? (
          <EmptyState
            icon={Activity}
            title={
              activeFiltersCount > 0
                ? "No matching activity logs"
                : "No activity recorded yet"
            }
            description={
              activeFiltersCount > 0
                ? "Try adjusting or clearing your search, user, action, or date filters."
                : "Workspace actions will appear here automatically."
            }
            action={
              activeFiltersCount > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={clearAllFilters}
                  className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Mobile / Portrait Tablet Card View (< lg) */}
            <div className="divide-y divide-border lg:hidden">
              {logs.map((log) => {
                const { date, time } = formatLocalDateTime(log.created_at);
                const showMeta = hasDetails(log.details);
                const isExpanded = Boolean(expandedIds[log.id]);

                return (
                  <div
                    key={`m-log-${log.id}`}
                    className="space-y-2.5 bg-card p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          name={log.user_name}
                          avatar={log.user_avatar}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {log.user_name}
                          </p>
                          {log.user_email && (
                            <p className="truncate text-xs text-muted-foreground">
                              {log.user_email}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0">{getEventBadge(log.action)}</div>
                    </div>

                    <p className="break-words text-sm leading-snug text-foreground">
                      {log.action_title}
                    </p>
                    {getAiAppLabel(log) && (
                      <Badge
                        variant="outline"
                        className="inline-flex w-fit items-center gap-1 rounded-full border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                      >
                        <Bot className="h-3 w-3 shrink-0" />
                        via {getAiAppLabel(log)}
                      </Badge>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 shrink-0" />
                        {date}, {time}
                      </span>
                      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                        {log.ip_address || "N/A"}
                      </code>
                    </div>

                    {showMeta && (
                      <div className="space-y-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => toggleExpand(log.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-md border border-border bg-muted/40 px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted motion-reduce:transition-none lg:min-h-[36px] lg:px-2.5"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="h-3.5 w-3.5" />
                              Hide details
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" />
                              Show details
                            </>
                          )}
                        </button>
                        {isExpanded && (
                          <pre className="max-h-48 overflow-auto rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed text-foreground whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                            {JSON.stringify(log.details, null, 2)}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View (lg+) */}
            <div className="hidden lg:block">
              <TableShell>
                <Table className="w-full table-auto">
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="w-[155px] pl-5 text-[11px] font-semibold uppercase tracking-wide">
                        Timestamp
                      </TableHead>
                      <TableHead className="w-[210px] text-[11px] font-semibold uppercase tracking-wide">
                        User
                      </TableHead>
                      <TableHead className="w-[130px] text-[11px] font-semibold uppercase tracking-wide">
                        Action
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Activity Detail
                      </TableHead>
                      <TableHead className="w-[130px] pr-5 text-right text-[11px] font-semibold uppercase tracking-wide">
                        IP Address
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((log) => {
                      const { date, time } = formatLocalDateTime(log.created_at);
                      const showMeta = hasDetails(log.details);
                      const isExpanded = Boolean(expandedIds[log.id]);

                      return (
                        <TableRow
                          key={log.id}
                          className="align-top transition-colors hover:bg-muted/30 motion-reduce:transition-none"
                        >
                          <TableCell className="py-3.5 pl-5 whitespace-nowrap">
                            <div className="text-sm font-medium text-foreground tabular-nums">
                              {date}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                              <Clock className="h-3 w-3 shrink-0" />
                              {time}
                            </div>
                          </TableCell>

                          <TableCell className="py-3.5">
                            <div className="flex max-w-[200px] items-center gap-2.5">
                              <UserAvatar
                                name={log.user_name}
                                avatar={log.user_avatar}
                                size="md"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground">
                                  {log.user_name}
                                </p>
                                {log.user_email && (
                                  <p className="truncate text-xs text-muted-foreground">
                                    {log.user_email}
                                  </p>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="py-3.5 whitespace-nowrap">
                            {getEventBadge(log.action)}
                          </TableCell>

                          <TableCell className="max-w-[420px] py-3.5 whitespace-normal">
                            <div className="space-y-1">
                              <p className="break-words text-sm leading-snug text-foreground">
                                {log.action_title}
                              </p>
                              {getAiAppLabel(log) && (
                                <Badge
                                  variant="outline"
                                  className="inline-flex w-fit items-center gap-1 rounded-full border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                                >
                                  <Bot className="h-3 w-3 shrink-0" />
                                  via {getAiAppLabel(log)}
                                </Badge>
                              )}
                            </div>
                            {showMeta && (
                              <div className="mt-1.5 space-y-1.5">
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(log.id)}
                                  aria-expanded={isExpanded}
                                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                                >
                                  {isExpanded ? (
                                    <>
                                      <ChevronUp className="h-3 w-3" />
                                      Hide metadata
                                    </>
                                  ) : (
                                    <>
                                      <ChevronDown className="h-3 w-3" />
                                      View metadata
                                    </>
                                  )}
                                </button>
                                {isExpanded && (
                                  <pre className="max-h-48 overflow-auto rounded-lg border border-border bg-muted/40 p-2 font-mono text-[11px] leading-relaxed text-foreground whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                    {JSON.stringify(log.details, null, 2)}
                                  </pre>
                                )}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="py-3.5 pr-5 text-right whitespace-nowrap">
                            <code className="rounded-md border border-border bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground">
                              {log.ip_address || "N/A"}
                            </code>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableShell>
            </div>
          </>
        )}

        {!isLoading && !fetchError && pagination.total > 0 && (
          <div className="flex flex-col gap-3 border-t border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
            <div className="tabular-nums">
              Showing{" "}
              <span className="font-medium text-foreground">
                {pageStart}–{pageEnd}
              </span>{" "}
              of{" "}
              <span className="font-medium text-foreground">
                {pagination.total}
              </span>{" "}
              {pagination.total === 1 ? "entry" : "entries"}
            </div>
            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-[44px] shrink-0 cursor-pointer px-3 text-xs sm:min-h-[34px] sm:px-2.5"
                disabled={!pagination.hasPrevPage || isLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="mr-0.5 h-3.5 w-3.5" />
                Prev
              </Button>
              <span className="shrink-0 whitespace-nowrap px-1 font-medium text-foreground tabular-nums">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-[44px] shrink-0 cursor-pointer px-3 text-xs sm:min-h-[34px] sm:px-2.5"
                disabled={!pagination.hasNextPage || isLoading}
                onClick={() =>
                  setPage((p) => Math.min(pagination.totalPages, p + 1))
                }
              >
                Next
                <ChevronRight className="ml-0.5 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
};
