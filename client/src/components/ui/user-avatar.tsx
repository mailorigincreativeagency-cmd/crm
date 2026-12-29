import * as React from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

function getApiOrigin(): string {
  try {
    return new URL(API_URL, window.location.origin).origin;
  } catch {
    return window.location.origin;
  }
}

export function resolveAvatarUrl(avatar?: string | null): string | undefined {
  if (!avatar) return undefined;
  if (
    avatar.startsWith("http://") ||
    avatar.startsWith("https://") ||
    avatar.startsWith("blob:") ||
    avatar.startsWith("data:")
  ) {
    return avatar;
  }
  if (avatar.startsWith("/")) {
    return `${getApiOrigin()}${avatar}`;
  }
  return avatar;
}

export function getAvatarInitials(
  name?: string | null,
  explicitInitials?: string | null,
): string {
  if (explicitInitials && explicitInitials.trim().length > 0) {
    return explicitInitials.trim().slice(0, 2).toUpperCase();
  }
  if (!name || name.trim().length === 0) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export type UserAvatarSize = "xs" | "sm" | "md" | "lg" | "xl" | "2xl";

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: "h-5 w-5 text-[9px]",
  sm: "h-6 w-6 text-[10px]",
  md: "h-8 w-8 text-xs",
  lg: "h-9 w-9 text-xs",
  xl: "h-16 w-16 text-lg",
  "2xl": "h-20 w-20 text-2xl",
};

export interface UserAvatarProps {
  name?: string | null;
  avatar?: string | null;
  initials?: string | null;
  size?: UserAvatarSize;
  className?: string;
  fallbackClassName?: string;
  title?: string;
}

export function UserAvatar({
  name,
  avatar,
  initials,
  size = "md",
  className,
  fallbackClassName,
  title,
}: UserAvatarProps) {
  const src = resolveAvatarUrl(avatar);
  const label = getAvatarInitials(name, initials);

  return (
    <Avatar
      title={title ?? name ?? undefined}
      className={cn(SIZE_CLASSES[size], className)}
    >
      {src ? (
        <AvatarImage
          src={src}
          alt={name || "User avatar"}
          crossOrigin="use-credentials"
          className="object-cover"
        />
      ) : null}
      <AvatarFallback
        className={cn(
          "bg-primary/10 text-primary font-semibold dark:bg-primary/20 dark:text-primary",
          fallbackClassName,
        )}
      >
        {label}
      </AvatarFallback>
    </Avatar>
  );
}
