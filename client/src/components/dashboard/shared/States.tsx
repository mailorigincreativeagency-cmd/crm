import * as React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface LoadingStateProps {
  rows?: number;
  variant?: "list" | "cards" | "board";
  className?: string;
}

export function LoadingState({
  rows = 5,
  variant = "list",
  className,
}: LoadingStateProps) {
  if (variant === "board") {
    return (
      <div
        className={cn(
          "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
          className,
        )}
        aria-busy="true"
        aria-label="Loading board"
      >
        {Array.from({ length: 4 }).map((_, col) => (
          <div
            key={col}
            className="space-y-3 rounded-xl border border-border bg-muted/30 p-3"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-8 rounded-full" />
            </div>
            {Array.from({ length: 3 }).map((__, card) => (
              <div
                key={card}
                className="space-y-2.5 rounded-xl border border-border bg-card p-3.5"
              >
                <Skeleton className="h-4 w-16 rounded-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-3/5" />
                <div className="flex items-center justify-between pt-1">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-6 w-6 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  if (variant === "cards") {
    return (
      <div
        className={cn("space-y-3 p-3 sm:p-4", className)}
        aria-busy="true"
        aria-label="Loading items"
      >
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="space-y-2.5 rounded-xl border border-border bg-card p-3.5"
          >
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-5 w-14 rounded-full" />
            </div>
            <Skeleton className="h-3 w-1/2" />
            <div className="flex items-center justify-between pt-1">
              <Skeleton className="h-7 w-24 rounded-md" />
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={cn("divide-y divide-border", className)}
      aria-busy="true"
      aria-label="Loading items"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <Skeleton className="h-4 w-4 shrink-0 rounded" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-3/5 max-w-xs" />
            <Skeleton className="h-3 w-2/5 max-w-[180px]" />
          </div>
          <Skeleton className="hidden h-5 w-16 rounded-full sm:block" />
          <Skeleton className="h-7 w-24 rounded-md" />
          <Skeleton className="hidden h-7 w-7 rounded-full md:block" />
        </div>
      ))}
    </div>
  );
}

interface EmptyStateProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-4 py-12 text-center sm:py-16",
        className,
      )}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-foreground sm:text-base">
        {title}
      </h3>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground sm:text-sm">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
  retryLabel = "Try again",
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center px-4 py-12 text-center sm:py-16",
        className,
      )}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
        <AlertCircle className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-foreground sm:text-base">
        {title}
      </h3>
      <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground sm:text-sm">
        {message}
      </p>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="mt-4 min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{retryLabel}</span>
        </Button>
      )}
    </div>
  );
}
