import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { tokenizeLinks } from "@/lib/linkify";

interface LinkifiedTextProps {
  text: string;
  linkClassName?: string;
  showExternalIcon?: boolean;
  stopPropagation?: boolean;
}

/**
 * Safely renders plain text with clickable http://, https://, and www. links.
 * Never interprets HTML, never allows javascript:/data:/other schemes, preserves
 * line breaks (when used inside a whitespace-pre-wrap container), and wraps long
 * URLs cleanly on mobile.
 */
export function LinkifiedText({
  text,
  linkClassName,
  showExternalIcon = false,
  stopPropagation = false,
}: LinkifiedTextProps) {
  return (
    <>
      {tokenizeLinks(text).map((token, idx) =>
        token.type === "link" ? (
          <a
            key={`link-${idx}`}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
            className={cn(
              "break-words underline underline-offset-2 transition-colors [overflow-wrap:anywhere]",
              linkClassName ||
                "text-blue-600 decoration-blue-300 hover:text-blue-700 hover:decoration-blue-600 dark:text-blue-400 dark:decoration-blue-500/50 dark:hover:text-blue-300",
            )}
          >
            {token.label}
            {showExternalIcon && (
              <ExternalLink className="ml-1 inline-block h-3 w-3 shrink-0 translate-y-[1px]" />
            )}
          </a>
        ) : (
          <span key={`text-${idx}`}>{token.value}</span>
        ),
      )}
    </>
  );
}
