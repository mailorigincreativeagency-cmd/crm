import { useCallback, useEffect, useState } from "react";
import { MailWarning, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { formatLocalDateTime } from "@/utils/date";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  SegmentedControl,
  SurfaceCard,
  TableShell,
} from "../shared";

interface OutboxItem {
  id: string;
  recipientEmail: string;
  recipientName: string | null;
  kind: string;
  subject: string;
  status: "pending" | "processing" | "sent" | "failed" | "cancelled";
  isEssential: boolean;
  isRedacted: boolean;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  sentAt: string | null;
  bodyClearedAt: string | null;
  lastError: string | null;
  createdAt: string;
}

interface QuotaInfo {
  used: number;
  limit: number;
  remaining: number;
}

const STATUS_TABS = ["failed", "pending", "processing", "sent", "cancelled"] as const;

function statusBadgeClass(status: OutboxItem["status"]): string {
  switch (status) {
    case "sent":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
    case "failed":
      return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300";
    case "processing":
      return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300";
    case "cancelled":
      return "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300";
    default:
      return "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300";
  }
}

export default function EmailOutboxPage() {
  const [status, setStatus] = useState<(typeof STATUS_TABS)[number]>("failed");
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [total, setTotal] = useState(0);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await apiClient.get(
        `/admin/email-outbox?status=${status}&limit=50&offset=0`,
      );
      if (res.data?.success) {
        setItems(res.data.data || []);
        setTotal(Number(res.data.total ?? 0));
        setQuota(res.data.quota || null);
      } else {
        setFetchError("Could not load email queue. Please try again.");
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        "Could not load email queue. Please try again.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const handleRetry = async (id: string) => {
    setActingId(id);
    try {
      await apiClient.post(`/admin/email-outbox/${id}/retry`);
      toast.success("Email re-queued for the next cron cycle");
      await fetchItems();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to retry email");
    } finally {
      setActingId(null);
    }
  };

  const handleCancel = async (id: string) => {
    setActingId(id);
    try {
      await apiClient.post(`/admin/email-outbox/${id}/cancel`);
      toast.success("Email cancelled");
      await fetchItems();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to cancel email");
    } finally {
      setActingId(null);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
      <PageHeader
        title="Email Queue"
        badge={total > 0 ? total : undefined}
        badgeTone={status === "failed" && total > 0 ? "neutral" : "emerald"}
        description="Monitor outgoing emails processed by server Cron. Sensitive auth emails are redacted and never store tokens or links."
        actions={
          <>
            {quota && (
              <Badge
                variant="outline"
                className="min-h-[44px] w-fit px-3 text-xs font-medium tabular-nums sm:min-h-[36px]"
              >
                Quota: {quota.used}/{quota.limit} ({quota.remaining} left)
              </Badge>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => void fetchItems()}
              disabled={loading}
              className="h-11 w-full cursor-pointer gap-1.5 px-3 text-xs sm:h-9 sm:w-auto"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
              />
              <span>Refresh</span>
            </Button>
          </>
        }
      />

      <SegmentedControl
        ariaLabel="Filter email queue by status"
        value={status}
        onChange={setStatus}
        options={STATUS_TABS.map((tab) => ({
          key: tab,
          label: tab.charAt(0).toUpperCase() + tab.slice(1),
          count: tab === status ? total : undefined,
        }))}
      />

      <SurfaceCard className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold capitalize text-foreground">
            {status} emails{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              ({total})
            </span>
          </h2>
        </div>

        {loading ? (
          <>
            <div className="lg:hidden">
              <LoadingState variant="cards" rows={4} />
            </div>
            <div className="hidden lg:block">
              <LoadingState variant="list" rows={5} />
            </div>
          </>
        ) : fetchError ? (
          <ErrorState
            title="Could not load email queue"
            message={fetchError}
            onRetry={() => void fetchItems()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={MailWarning}
            title={`No ${status} emails`}
            description={`There are currently no ${status} emails in this workspace.`}
          />
        ) : (
          <>
            {/* Mobile / Portrait Tablet Cards (< lg) */}
            <div className="divide-y divide-border lg:hidden">
              {items.map((item) => {
                const { date, time } = formatLocalDateTime(item.createdAt);
                const busy = actingId === item.id;
                const canRetry = item.status === "failed" && !item.isRedacted;
                const canCancel =
                  item.status === "pending" || item.status === "failed";

                return (
                  <div
                    key={`m-mail-${item.id}`}
                    className="space-y-2.5 bg-card p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {item.recipientName || item.recipientEmail}
                        </p>
                        {item.recipientName && (
                          <p className="truncate text-xs text-muted-foreground">
                            {item.recipientEmail}
                          </p>
                        )}
                      </div>
                      <Badge
                        variant="outline"
                        className={`shrink-0 rounded-full capitalize ${statusBadgeClass(item.status)}`}
                      >
                        {item.status}
                      </Badge>
                    </div>

                    <div className="space-y-1">
                      <p className="break-words text-sm font-medium text-foreground">
                        {item.subject}
                      </p>
                      {item.lastError && (
                        <p className="break-words text-xs text-rose-600 dark:text-rose-400">
                          {item.lastError}
                        </p>
                      )}
                      {item.isRedacted && (
                        <p className="text-[11px] text-muted-foreground">
                          Body redacted (sensitive auth email)
                        </p>
                      )}
                      {!item.isRedacted && item.bodyClearedAt && (
                        <p className="text-[11px] text-muted-foreground">
                          Body cleared (30-day retention)
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                      <span>{item.kind}</span>
                      <span>
                        {item.attempts}/{item.maxAttempts} attempts · {date},{" "}
                        {time}
                      </span>
                    </div>

                    {(canRetry || canCancel) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {canRetry && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void handleRetry(item.id)}
                            className="min-h-[44px] flex-1 cursor-pointer gap-1.5"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Retry
                          </Button>
                        )}
                        {canCancel && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void handleCancel(item.id)}
                            className="min-h-[44px] flex-1 cursor-pointer gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (lg+) */}
            <div className="hidden lg:block">
              <TableShell>
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Recipient
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Subject
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Type
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Status
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Attempts
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Created
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wide">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => {
                      const { date, time } = formatLocalDateTime(item.createdAt);
                      const busy = actingId === item.id;
                      return (
                        <TableRow key={item.id} className="align-top">
                          <TableCell>
                            <div className="font-medium text-foreground">
                              {item.recipientName || item.recipientEmail}
                            </div>
                            {item.recipientName && (
                              <div className="text-xs text-muted-foreground">
                                {item.recipientEmail}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="max-w-[280px] whitespace-normal align-top">
                            <div className="truncate font-medium text-foreground" title={item.subject}>
                              {item.subject}
                            </div>
                            {item.lastError && (
                              <p className="mt-1 whitespace-normal break-words text-xs leading-snug text-rose-600 [overflow-wrap:anywhere] dark:text-rose-400 line-clamp-3" title={item.lastError}>
                                {item.lastError}
                              </p>
                            )}
                            {item.isRedacted && (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                Body redacted (sensitive auth email)
                              </p>
                            )}
                            {!item.isRedacted && item.bodyClearedAt && (
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                Body cleared (30-day retention)
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {item.kind}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={`rounded-full capitalize ${statusBadgeClass(item.status)}`}
                            >
                              {item.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs tabular-nums">
                            {item.attempts}/{item.maxAttempts}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                            {date}, {time}
                          </TableCell>
                          <TableCell className="space-x-1 whitespace-nowrap text-right">
                            {item.status === "failed" && !item.isRedacted && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => void handleRetry(item.id)}
                                className="h-8 cursor-pointer gap-1 px-2.5 text-xs"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Retry
                              </Button>
                            )}
                            {(item.status === "pending" ||
                              item.status === "failed") && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void handleCancel(item.id)}
                                className="h-8 cursor-pointer gap-1 px-2.5 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                              >
                                <XCircle className="h-3 w-3" />
                                Cancel
                              </Button>
                            )}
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
      </SurfaceCard>
    </div>
  );
}
