import { ExternalLink, Lock } from "lucide-react";
import { Link } from "react-router-dom";
import { LinkifiedText } from "@/components/ui/linkified-text";
import { cn } from "@/lib/utils";
import {
  tokenizeCommentBody,
  type CommentMentionDict,
} from "./commentMentions";

interface CommentBodyProps {
  content: string;
  mentions?: CommentMentionDict | null;
  canUseEveryone?: boolean;
  onOpenTask?: (taskId: string) => void;
  className?: string;
}

/**
 * Pure-React comment renderer (zero dangerouslySetInnerHTML).
 * Safely renders @user, @team, @everyone (authorized authors only),
 * #task links (or redacted "Restricted task" pill), and clickable http(s)/www links.
 */
export function CommentBody({
  content,
  mentions,
  canUseEveryone = false,
  onOpenTask,
  className,
}: CommentBodyProps) {
  const segments = tokenizeCommentBody(content, mentions, canUseEveryone);

  return (
    <div
      className={cn(
        "whitespace-pre-wrap break-words text-sm leading-6 text-foreground [overflow-wrap:anywhere]",
        className,
      )}
    >
      {segments.map((seg, idx) => {
        if (seg.type === "text") {
          return (
            <LinkifiedText
              key={`txt-${idx}`}
              text={seg.value}
              showExternalIcon
              stopPropagation
            />
          );
        }

        if (seg.type === "user") {
          return (
            <span
              key={`u-${idx}`}
              className="mx-0.5 inline-flex items-center rounded-md bg-blue-100 px-1.5 py-0.5 text-[12px] font-medium leading-4 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
            >
              {seg.label}
            </span>
          );
        }

        if (seg.type === "team") {
          return (
            <span
              key={`tm-${idx}`}
              className="mx-0.5 inline-flex items-center rounded-md bg-violet-100 px-1.5 py-0.5 text-[12px] font-medium leading-4 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300"
            >
              {seg.label}
            </span>
          );
        }

        if (seg.type === "everyone") {
          return (
            <span
              key={`ev-${idx}`}
              className="mx-0.5 inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 text-[12px] font-semibold leading-4 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
            >
              {seg.label}
            </span>
          );
        }

        // task link or restricted placeholder
        if (seg.restricted || !seg.id) {
          return (
            <span
              key={`tk-r-${idx}`}
              className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium leading-4 text-muted-foreground"
            >
              <Lock className="h-2.5 w-2.5 shrink-0" />
              Restricted task
            </span>
          );
        }

        if (onOpenTask) {
          return (
            <button
              key={`tk-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTask(seg.id!);
              }}
              className="mx-0.5 inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-left text-[12px] font-medium leading-4 text-emerald-800 transition-colors hover:bg-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
            >
              <span className="truncate">{seg.label}</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
            </button>
          );
        }

        return (
          <Link
            key={`tk-${idx}`}
            to={`/dashboard/tasks?taskId=${encodeURIComponent(seg.id)}`}
            onClick={(e) => e.stopPropagation()}
            className="mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[12px] font-medium leading-4 text-emerald-800 transition-colors hover:bg-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
          >
            <span className="truncate">{seg.label}</span>
            <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
          </Link>
        );
      })}
    </div>
  );
}
