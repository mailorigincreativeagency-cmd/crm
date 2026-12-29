import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AtSign,
  CornerDownRight,
  Hash,
  Loader2,
  Lock,
  Megaphone,
  Send,
  Smile,
  Users,
} from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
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
import apiClient from "@/api/client";
import { cn } from "@/lib/utils";
import {
  MAX_COMMENT_LENGTH,
  detectMentionTrigger,
  serializeComposerText,
  type ActiveTrigger,
  type ComposerTokenEntry,
} from "./commentMentions";

const CommentEmojiPicker = lazy(() => import("./CommentEmojiPicker"));

interface SuggestUser {
  id: string;
  name: string;
  avatar: string | null;
  teamName: string | null;
  hasTaskAccess: boolean;
}

interface SuggestTeam {
  id: string;
  name: string;
  color: string | null;
}

interface SuggestTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  isSubtask: boolean;
}

interface SuggestResponse {
  trigger: "@" | "#";
  users: SuggestUser[];
  teams: SuggestTeam[];
  everyone: { scope: "workspace" | "team"; label: string } | null;
  tasks: SuggestTask[];
}

type FlatSuggestion =
  | { kind: "everyone"; scope: "workspace" | "team"; label: string }
  | { kind: "user"; data: SuggestUser }
  | { kind: "team"; data: SuggestTeam }
  | { kind: "task"; data: SuggestTask };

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

interface CommentComposerProps {
  taskId: string;
  user?: {
    name?: string | null;
    avatar?: string | null;
    avatarInitials?: string | null;
  } | null;
  sending: boolean;
  onSubmit: (canonicalContent: string) => Promise<boolean>;
  onDropdownOpenChange?: (open: boolean) => void;
}

export function CommentComposer({
  taskId,
  user,
  sending,
  onSubmit,
  onDropdownOpenChange,
}: CommentComposerProps) {
  const [text, setText] = useState("");
  const [tokenEntries, setTokenEntries] = useState<ComposerTokenEntry[]>([]);
  const [trigger, setTrigger] = useState<ActiveTrigger | null>(null);
  const [dropdownSide, setDropdownSide] = useState<"top" | "bottom">("top");
  const [dropdownMaxHeight, setDropdownMaxHeight] = useState<number>(240);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [emojiOpen, setEmojiOpen] = useState(false);

  const composerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposingRef = useRef(false);
  const requestIdRef = useRef(0);
  const isMobile = useIsMobile();

  // Notify parent dialog when mention/task dropdown is open so Escape closes only the dropdown
  useEffect(() => {
    onDropdownOpenChange?.(Boolean(trigger));
  }, [trigger, onDropdownOpenChange]);

  useEffect(() => {
    return () => {
      onDropdownOpenChange?.(false);
    };
  }, [onDropdownOpenChange]);

  // Measure available space inside viewport/dialog to flip dropdown below if top would clip
  const recomputeDropdownPlacement = useCallback(() => {
    const el = composerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // Estimate top boundary (dialog header or viewport top)
    const dialog = el.closest('[role="dialog"]') as HTMLElement | null;
    const dialogTop = dialog ? dialog.getBoundingClientRect().top + 72 : 16;
    const dialogBottom = dialog ? dialog.getBoundingClientRect().bottom - 16 : window.innerHeight - 16;
    const spaceAbove = Math.max(0, rect.top - Math.max(16, dialogTop));
    const spaceBelow = Math.max(0, Math.min(window.innerHeight - 16, dialogBottom) - rect.bottom);

    if (spaceAbove < 220 && spaceBelow > spaceAbove) {
      setDropdownSide("bottom");
      setDropdownMaxHeight(Math.min(240, Math.max(140, spaceBelow - 12)));
    } else {
      setDropdownSide("top");
      setDropdownMaxHeight(Math.min(240, Math.max(140, spaceAbove - 12)));
    }
  }, []);

  useEffect(() => {
    if (!trigger) return;
    recomputeDropdownPlacement();
    const handleReposition = () => recomputeDropdownPlacement();
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [trigger, recomputeDropdownPlacement]);

  // Handle Escape even when focus is on toolbar button instead of textarea
  useEffect(() => {
    if (!trigger) return;
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setTrigger(null);
      }
    };
    document.addEventListener("keydown", onDocKeyDown, true);
    return () => document.removeEventListener("keydown", onDocKeyDown, true);
  }, [trigger]);

  // Clear draft when switching task
  useEffect(() => {
    setText("");
    setTokenEntries([]);
    setTrigger(null);
    setSuggestions(null);
    setSuggestError(null);
    setActiveIndex(0);
  }, [taskId]);

  const flatItems = useMemo<FlatSuggestion[]>(() => {
    if (!suggestions) return [];
    const list: FlatSuggestion[] = [];
    if (suggestions.everyone) {
      list.push({
        kind: "everyone",
        scope: suggestions.everyone.scope,
        label: suggestions.everyone.label,
      });
    }
    for (const u of suggestions.users) list.push({ kind: "user", data: u });
    for (const t of suggestions.teams) list.push({ kind: "team", data: t });
    for (const tk of suggestions.tasks) list.push({ kind: "task", data: tk });
    return list;
  }, [suggestions]);

  // Debounced suggestion fetch
  useEffect(() => {
    if (!trigger || !taskId) {
      setSuggestions(null);
      setSuggestError(null);
      setSuggestLoading(false);
      return;
    }

    const reqId = ++requestIdRef.current;
    setSuggestLoading(true);
    setSuggestError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await apiClient.get(
          `/tasks/${encodeURIComponent(taskId)}/mention-suggestions`,
          {
            params: {
              trigger: trigger.trigger,
              q: trigger.query,
            },
          },
        );
        if (requestIdRef.current !== reqId) return;
        if (res.data?.success) {
          setSuggestions(res.data.data);
          setActiveIndex(0);
        } else {
          setSuggestError("Could not load suggestions.");
        }
      } catch {
        if (requestIdRef.current !== reqId) return;
        setSuggestError("Could not load suggestions.");
      } finally {
        if (requestIdRef.current === reqId) {
          setSuggestLoading(false);
        }
      }
    }, 160);

    return () => window.clearTimeout(timer);
  }, [trigger?.trigger, trigger?.query, taskId]);

  const syncTriggerFromInput = useCallback((value: string, caret: number) => {
    if (isComposingRef.current) return;
    setTrigger(detectMentionTrigger(value, caret));
  }, []);

  const insertTextAtCursor = useCallback(
    (snippet: string, keepOpenTrigger?: "@" | "#") => {
      const el = textareaRef.current;
      const start = el?.selectionStart ?? text.length;
      const end = el?.selectionEnd ?? text.length;
      const needsSpace =
        keepOpenTrigger &&
        start > 0 &&
        !/[\s([{"']/.test(text[start - 1] || "");
      const inserted = `${needsSpace ? " " : ""}${snippet}`;
      const next = text.slice(0, start) + inserted + text.slice(end);
      const nextCaret = start + inserted.length;
      setText(next);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        }
        if (keepOpenTrigger) {
          setTrigger(detectMentionTrigger(next, nextCaret));
        }
      });
    },
    [text],
  );

  const applySuggestion = useCallback(
    (item: FlatSuggestion) => {
      if (!trigger) return;
      let display = "";
      let entry: ComposerTokenEntry | null = null;

      if (item.kind === "everyone") {
        display = "@everyone";
      } else if (item.kind === "user") {
        display = `@${item.data.name}`;
        entry = { display, token: `@[user:${item.data.id}]` };
      } else if (item.kind === "team") {
        display = `@${item.data.name}`;
        entry = { display, token: `@[team:${item.data.id}]` };
      } else if (item.kind === "task") {
        display = `#${item.data.title}`;
        entry = { display, token: `#[task:${item.data.id}]` };
      }

      const insertion = `${display} `;
      const next =
        text.slice(0, trigger.start) + insertion + text.slice(trigger.end);
      const nextCaret = trigger.start + insertion.length;

      setText(next);
      if (entry) {
        setTokenEntries((prev) => [...prev, entry!]);
      }
      setTrigger(null);
      setSuggestions(null);
      setActiveIndex(0);

      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        }
      });
    },
    [trigger, text],
  );

  const handleSend = async () => {
    const trimmedDisplay = text.trim();
    if (!trimmedDisplay || sending) return;
    const canonical = serializeComposerText(trimmedDisplay, tokenEntries);
    if (canonical.length > MAX_COMMENT_LENGTH) return;
    const ok = await onSubmit(canonical);
    if (ok) {
      setText("");
      setTokenEntries([]);
      setTrigger(null);
      setSuggestions(null);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Never intercept Enter while IME (Hindi/emoji composition) is active
    if (isComposingRef.current || (event.nativeEvent as any)?.isComposing) {
      return;
    }

    if (trigger && flatItems.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((idx) => (idx + 1) % flatItems.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((idx) => (idx - 1 + flatItems.length) % flatItems.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        applySuggestion(flatItems[activeIndex] || flatItems[0]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setTrigger(null);
        return;
      }
    } else if (trigger && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setTrigger(null);
      return;
    }

    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void handleSend();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  const serializedPreviewLen = useMemo(
    () => serializeComposerText(text.trim(), tokenEntries).length,
    [text, tokenEntries],
  );
  const overLimit = serializedPreviewLen > MAX_COMMENT_LENGTH;

  const emojiButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      disabled={sending}
      aria-label="Add emoji"
      title="Add emoji"
      className="h-8 w-8 cursor-pointer text-muted-foreground hover:text-foreground"
    >
      <Smile className="h-4 w-4" />
    </Button>
  );

  return (
    <div
      ref={composerRef}
      className="relative mt-3 rounded-xl border bg-background p-2.5 shadow-sm"
    >
      {/* Autocomplete dropdown auto-flips top/bottom & clamps height so it never clips */}
      {trigger && (
        <div
          role="listbox"
          aria-label={trigger.trigger === "@" ? "Mention suggestions" : "Task suggestions"}
          style={{ maxHeight: `${dropdownMaxHeight}px` }}
          className={cn(
            "absolute inset-x-0 z-50 overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-lg",
            dropdownSide === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5",
          )}
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
            <span>
              {trigger.trigger === "@"
                ? "Mention a person, team, or @everyone"
                : "Link a task you can view"}
            </span>
            <span className="hidden sm:inline">↑↓ · Enter · Esc</span>
          </div>

          {suggestLoading ? (
            <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Searching...
            </div>
          ) : suggestError ? (
            <div className="px-3 py-4 text-center text-xs text-rose-600 dark:text-rose-400">
              {suggestError}
            </div>
          ) : flatItems.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-muted-foreground">
              {trigger.trigger === "@"
                ? "No matching people or teams"
                : "No accessible tasks matched"}
            </div>
          ) : (
            <div className="p-1">
              {flatItems.map((item, idx) => {
                const selected = idx === activeIndex;
                const rowClass = cn(
                  "flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
                  selected
                    ? "bg-accent text-accent-foreground"
                    : "hover:bg-muted/70",
                );

                if (item.kind === "everyone") {
                  return (
                    <button
                      key="ev"
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applySuggestion(item)}
                      className={rowClass}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                        <Megaphone className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">@everyone</div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {item.label}
                        </div>
                      </div>
                    </button>
                  );
                }

                if (item.kind === "user") {
                  const u = item.data;
                  return (
                    <button
                      key={`u-${u.id}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applySuggestion(item)}
                      className={rowClass}
                    >
                      <UserAvatar name={u.name} avatar={u.avatar} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium">{u.name}</span>
                          {!u.hasTaskAccess && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              <Lock className="h-2.5 w-2.5" />
                              won&apos;t be notified
                            </span>
                          )}
                        </div>
                        {u.teamName && (
                          <div className="truncate text-[11px] text-muted-foreground">
                            {u.teamName}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                }

                if (item.kind === "team") {
                  const t = item.data;
                  return (
                    <button
                      key={`tm-${t.id}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applySuggestion(item)}
                      className={rowClass}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
                        <Users className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">@{t.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          Team (viewers only notified)
                        </div>
                      </div>
                    </button>
                  );
                }

                const tk = item.data;
                return (
                  <button
                    key={`tk-${tk.id}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applySuggestion(item)}
                    className={rowClass}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {tk.isSubtask ? (
                        <CornerDownRight className="h-3.5 w-3.5" />
                      ) : (
                        <Hash className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{tk.title}</div>
                      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                        <span>{tk.status.replace("_", " ")}</span>
                        <span>·</span>
                        <span>{tk.priority}</span>
                        {tk.isSubtask && (
                          <>
                            <span>·</span>
                            <span>Sub-task</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="flex items-start gap-2.5">
        <UserAvatar
          name={user?.name}
          avatar={user?.avatar}
          initials={user?.avatarInitials}
          size="sm"
          className="mt-1 hidden sm:flex"
        />
        <div className="min-w-0 flex-1">
          <Textarea
            ref={textareaRef}
            placeholder="Write a comment... type @ to mention, # to link a task"
            value={text}
            onChange={(event) => {
              const val = event.target.value;
              setText(val);
              syncTriggerFromInput(val, event.target.selectionStart ?? val.length);
            }}
            onClick={(event) => {
              const el = event.currentTarget;
              syncTriggerFromInput(el.value, el.selectionStart ?? el.value.length);
            }}
            onKeyUp={(event) => {
              if (
                ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(
                  event.key,
                )
              ) {
                return;
              }
              const el = event.currentTarget;
              syncTriggerFromInput(el.value, el.selectionStart ?? el.value.length);
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(event) => {
              isComposingRef.current = false;
              const el = event.currentTarget;
              syncTriggerFromInput(el.value, el.selectionStart ?? el.value.length);
            }}
            onKeyDown={handleKeyDown}
            disabled={sending}
            rows={2}
            className="min-h-[64px] resize-none border-0 bg-transparent px-0 py-0 text-sm leading-6 shadow-none focus-visible:ring-0"
          />

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            <div className="flex items-center gap-0.5">
              {isMobile ? (
                <Sheet open={emojiOpen} onOpenChange={setEmojiOpen}>
                  <SheetTrigger asChild>{emojiButton}</SheetTrigger>
                  <SheetContent
                    side="bottom"
                    className="rounded-t-2xl p-0 pb-4"
                  >
                    <SheetHeader className="border-b border-border px-4 py-3 text-left">
                      <SheetTitle className="text-sm">Insert emoji</SheetTitle>
                    </SheetHeader>
                    <Suspense
                      fallback={
                        <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Loading emoji...
                        </div>
                      }
                    >
                      <CommentEmojiPicker
                        mobile
                        onSelect={(emoji) => {
                          insertTextAtCursor(emoji);
                          setEmojiOpen(false);
                        }}
                      />
                    </Suspense>
                  </SheetContent>
                </Sheet>
              ) : (
                <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
                  <PopoverTrigger asChild>{emojiButton}</PopoverTrigger>
                  <PopoverContent
                    align="start"
                    side="top"
                    className="w-auto overflow-hidden p-0"
                  >
                    <Suspense
                      fallback={
                        <div className="flex h-[200px] w-[296px] items-center justify-center text-xs text-muted-foreground">
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Loading emoji...
                        </div>
                      }
                    >
                      <CommentEmojiPicker
                        onSelect={(emoji) => {
                          insertTextAtCursor(emoji);
                          setEmojiOpen(false);
                        }}
                      />
                    </Suspense>
                  </PopoverContent>
                </Popover>
              )}

              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={sending}
                aria-label="Mention someone"
                title="Mention someone (@)"
                onClick={() => insertTextAtCursor("@", "@")}
                className="h-8 w-8 cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <AtSign className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={sending}
                aria-label="Link a task"
                title="Link a task (#)"
                onClick={() => insertTextAtCursor("#", "#")}
                className="h-8 w-8 cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <Hash className="h-4 w-4" />
              </Button>
              <span className="ml-1 hidden text-[11px] text-muted-foreground md:inline">
                Enter to send · Shift+Enter new line
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {text.length > 0 && (
                <span
                  className={cn(
                    "text-[11px]",
                    overLimit
                      ? "font-medium text-rose-600 dark:text-rose-400"
                      : serializedPreviewLen > MAX_COMMENT_LENGTH - 200
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-muted-foreground",
                  )}
                >
                  {serializedPreviewLen}/{MAX_COMMENT_LENGTH}
                </span>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSend()}
                disabled={!text.trim() || sending || overLimit}
                className="h-8 cursor-pointer gap-1.5 px-3 text-xs"
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Send
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
