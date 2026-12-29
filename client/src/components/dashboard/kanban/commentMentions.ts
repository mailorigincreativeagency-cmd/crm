export interface CommentMentionDict {
  users?: Record<string, { name: string }>;
  teams?: Record<string, { name: string }>;
  tasks?: Record<string, { title: string; status: string | null }>;
}

export const MAX_COMMENT_LENGTH = 4000;

export const COMMENT_UUID_PATTERN =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export type CommentSegment =
  | { type: "text"; value: string }
  | { type: "user"; id: string; label: string }
  | { type: "team"; id: string; label: string }
  | { type: "task"; id: string | null; label: string; restricted: boolean }
  | { type: "everyone"; label: string };

const TOKEN_SPLIT_REGEX = new RegExp(
  `(@\\[user:(${COMMENT_UUID_PATTERN})\\]|@\\[team:(${COMMENT_UUID_PATTERN})\\]|#\\[task:(${COMMENT_UUID_PATTERN}|restricted)\\]|(^|[\\s([{"'“‘«—–])(@everyone)(?=$|[\\s.,!?;:)\\]}"'”’»—–]))`,
  "gi",
);

/**
 * Parse canonical server comment text into safe UI tokens (pure data, never HTML).
 */
export function tokenizeCommentBody(
  content: string,
  dict?: CommentMentionDict | null,
  canUseEveryone = false,
): CommentSegment[] {
  const text = String(content ?? "");
  if (!text) return [];
  const segments: CommentSegment[] = [];
  const regex = new RegExp(TOKEN_SPLIT_REGEX.source, "gi");
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const [, , userId, teamId, taskId, everyonePrefix, everyoneToken] = match;
    if (match.index > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, match.index) });
    }

    if (userId) {
      const u = dict?.users?.[userId.toLowerCase()];
      segments.push({
        type: "user",
        id: userId.toLowerCase(),
        label: u ? `@${u.name}` : "@member",
      });
    } else if (teamId) {
      const t = dict?.teams?.[teamId.toLowerCase()];
      segments.push({
        type: "team",
        id: teamId.toLowerCase(),
        label: t ? `@${t.name}` : "@team",
      });
    } else if (taskId) {
      const lower = taskId.toLowerCase();
      const task = lower === "restricted" ? undefined : dict?.tasks?.[lower];
      if (task) {
        segments.push({
          type: "task",
          id: lower,
          label: `#${task.title}`,
          restricted: false,
        });
      } else {
        segments.push({
          type: "task",
          id: null,
          label: "Restricted task",
          restricted: true,
        });
      }
    } else if (everyoneToken) {
      if (everyonePrefix) {
        segments.push({ type: "text", value: everyonePrefix });
      }
      if (canUseEveryone) {
        segments.push({ type: "everyone", label: "@everyone" });
      } else {
        segments.push({ type: "text", value: everyoneToken });
      }
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }
  return segments;
}

export function formatCommentPlain(
  content: string,
  dict?: CommentMentionDict | null,
  canUseEveryone = false,
): string {
  return tokenizeCommentBody(content, dict, canUseEveryone)
    .map((s) => (s.type === "text" ? s.value : s.label))
    .join("");
}

export interface ActiveTrigger {
  trigger: "@" | "#";
  query: string;
  start: number;
  end: number;
}

/**
 * Detect active @mention or #task trigger immediately before the caret.
 * Only matches at start-of-string or after whitespace / opening punctuation so
 * emails (a@b.com) and URL fragments (https://x/#y) never trigger popups.
 */
export function detectMentionTrigger(
  text: string,
  caretPos: number,
): ActiveTrigger | null {
  const before = text.slice(0, caretPos);
  const m = before.match(/(^|[\s([{"'“‘«—–])([@#])([^\s@#\n]{0,40})$/);
  if (!m) return null;
  const prefix = m[1] || "";
  const trigger = m[2] as "@" | "#";
  const query = m[3] || "";
  const start = (m.index ?? 0) + prefix.length;
  return { trigger, query, start, end: caretPos };
}

export interface ComposerTokenEntry {
  display: string; // e.g. "@Rahul Sharma" or "#Fix login bug"
  token: string;   // e.g. "@[user:<uuid>]" or "#[task:<uuid>]"
}

/**
 * Convert readable composer text into canonical server token text on submit.
 * Leaves any edited/partial label as plain text.
 */
export function serializeComposerText(
  displayText: string,
  entries: ComposerTokenEntry[],
): string {
  if (!entries.length) return displayText;
  const uniqueMap = new Map<string, string>();
  for (const e of entries) {
    if (e.display && e.token && !uniqueMap.has(e.display)) {
      uniqueMap.set(e.display, e.token);
    }
  }
  const sortedDisplays = Array.from(uniqueMap.keys()).sort(
    (a, b) => b.length - a.length,
  );
  if (sortedDisplays.length === 0) return displayText;

  const escaped = sortedDisplays.map((s) =>
    s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const regex = new RegExp(
    `(^|[\\s([{"'“‘«—–])(${escaped.join("|")})(?=$|[\\s.,!?;:)\\]}"'”’»—–])`,
    "g",
  );
  return displayText.replace(regex, (full, prefix: string, matched: string) => {
    const token = uniqueMap.get(matched);
    return token ? `${prefix}${token}` : full;
  });
}
