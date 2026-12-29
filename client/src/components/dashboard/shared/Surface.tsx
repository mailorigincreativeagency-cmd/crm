import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Shared responsive full-screen dialog classes matching the Notifications
 * redesign. On phones (< sm) the dialog fills 100dvh x 100vw edge-to-edge
 * with no rounded corners or border; on sm+ it centers cleanly.
 */
export const DIALOG_FULLSCREEN_CLASS =
  "max-sm:inset-0 max-sm:top-0 max-sm:left-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 max-sm:ring-0";

/**
 * Helper to build a consistent responsive DialogContent class list.
 * Pass desktop width classes such as "sm:max-w-[680px] lg:max-w-[1080px]".
 */
export function responsiveDialogClass(desktopWidthClass = "sm:max-w-lg") {
  return cn(
    "flex flex-col gap-0 overflow-hidden p-0 sm:max-h-[90vh] sm:w-[calc(100%-2rem)] sm:rounded-xl",
    DIALOG_FULLSCREEN_CLASS,
    desktopWidthClass,
  );
}

/** Minimum 44px touch target on mobile, compact on desktop. */
export const TOUCH_TARGET_CLASS = "min-h-[44px] sm:min-h-[36px]";
export const TOUCH_ICON_CLASS = "h-11 w-11 sm:h-8 sm:w-8";

interface SurfaceCardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md" | "lg";
}

export function SurfaceCard({
  className,
  padding = "none",
  ...props
}: SurfaceCardProps) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-xl border border-border bg-card text-card-foreground shadow-sm",
        padding === "sm" && "p-3",
        padding === "md" && "p-4",
        padding === "lg" && "p-5 sm:p-6",
        className,
      )}
      {...props}
    />
  );
}

export function TableShell({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("min-w-0 w-full overflow-x-auto", className)}
      {...props}
    />
  );
}
