import { useEffect, useMemo, useState } from "react";
import { Clock, Heart, Search, Smile, Sparkles, ThumbsUp, Briefcase, Hash } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface EmojiEntry {
  char: string;
  keywords: string;
}

interface EmojiCategory {
  id: string;
  label: string;
  icon: typeof Smile;
  emojis: EmojiEntry[];
}

const RECENT_KEY = "origin_crm_recent_emojis";
const MAX_RECENT = 18;

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: "smileys",
    label: "Smileys",
    icon: Smile,
    emojis: [
      { char: "😀", keywords: "smile happy grin" },
      { char: "😃", keywords: "happy big smile" },
      { char: "😄", keywords: "smile laugh eyes" },
      { char: "😁", keywords: "grin teeth happy" },
      { char: "😅", keywords: "sweat relief laugh" },
      { char: "😂", keywords: "laugh cry lol joy" },
      { char: "🤣", keywords: "rofl laugh floor" },
      { char: "😊", keywords: "blush warm smile" },
      { char: "🙂", keywords: "slight smile ok" },
      { char: "😉", keywords: "wink" },
      { char: "😍", keywords: "love heart eyes" },
      { char: "🤩", keywords: "star awesome excited" },
      { char: "😎", keywords: "cool sunglasses" },
      { char: "🥳", keywords: "party celebrate birthday" },
      { char: "🤗", keywords: "hug warm" },
      { char: "🤔", keywords: "think hmm question" },
      { char: "🤨", keywords: "raised eyebrow skeptical" },
      { char: "😐", keywords: "neutral meh" },
      { char: "🙄", keywords: "eye roll" },
      { char: "😬", keywords: "awkward grimace" },
      { char: "😌", keywords: "relieved calm" },
      { char: "😔", keywords: "sad pensive" },
      { char: "😕", keywords: "confused" },
      { char: "😟", keywords: "worried" },
      { char: "😮", keywords: "surprised wow" },
      { char: "😳", keywords: "shocked flushed" },
      { char: "😴", keywords: "sleep tired" },
      { char: "🤯", keywords: "mind blown" },
      { char: "😅", keywords: "phew nervous" },
      { char: "🥲", keywords: "smile tear grateful" },
      { char: "🙏", keywords: "thanks please namaste folded hands" },
      { char: "🥺", keywords: "pleading puppy" },
      { char: "😤", keywords: "determined huff" },
      { char: "😢", keywords: "cry sad tear" },
      { char: "😭", keywords: "sob crying" },
      { char: "😡", keywords: "angry mad" },
    ],
  },
  {
    id: "gestures",
    label: "Gestures",
    icon: ThumbsUp,
    emojis: [
      { char: "👍", keywords: "thumbs up ok approve yes good" },
      { char: "👎", keywords: "thumbs down no bad" },
      { char: "👏", keywords: "clap applause bravo" },
      { char: "🙌", keywords: "yay celebrate hands up" },
      { char: "🤝", keywords: "handshake deal agree" },
      { char: "👌", keywords: "ok perfect" },
      { char: "✌️", keywords: "peace victory two" },
      { char: "🤞", keywords: "fingers crossed luck hope" },
      { char: "💪", keywords: "strong muscle flex" },
      { char: "👋", keywords: "wave hello hi bye" },
      { char: "🫡", keywords: "salute yes sir" },
      { char: "✍️", keywords: "writing note" },
      { char: "👉", keywords: "point right this" },
      { char: "👈", keywords: "point left" },
      { char: "👆", keywords: "point up above" },
      { char: "👇", keywords: "point down below" },
      { char: "✋", keywords: "stop hand raise" },
      { char: "🫶", keywords: "heart hands love" },
      { char: "🤙", keywords: "call me shaka" },
      { char: "👀", keywords: "eyes look reviewing watching" },
      { char: "🧠", keywords: "brain smart idea" },
      { char: "💯", keywords: "100 percent perfect score" },
      { char: "🔥", keywords: "fire hot awesome lit" },
      { char: "🚀", keywords: "rocket launch ship fast" },
    ],
  },
  {
    id: "work",
    label: "Work",
    icon: Briefcase,
    emojis: [
      { char: "✅", keywords: "check done complete approved" },
      { char: "☑️", keywords: "checkbox checked" },
      { char: "❌", keywords: "x cross cancel wrong" },
      { char: "⚠️", keywords: "warning alert caution" },
      { char: "🚨", keywords: "urgent alarm siren" },
      { char: "⏳", keywords: "hourglass waiting pending" },
      { char: "⌛", keywords: "time up done" },
      { char: "⏰", keywords: "alarm clock reminder due" },
      { char: "📅", keywords: "calendar date schedule" },
      { char: "📌", keywords: "pin important" },
      { char: "📍", keywords: "location pin" },
      { char: "📝", keywords: "memo note edit task" },
      { char: "📎", keywords: "paperclip attachment file" },
      { char: "📁", keywords: "folder file" },
      { char: "📊", keywords: "chart analytics report" },
      { char: "📈", keywords: "growth up trend" },
      { char: "📉", keywords: "down trend" },
      { char: "💡", keywords: "idea bulb tip" },
      { char: "🛠️", keywords: "tools fix build" },
      { char: "🔧", keywords: "wrench fix" },
      { char: "🐛", keywords: "bug issue defect" },
      { char: "🧪", keywords: "test qa experiment" },
      { char: "🔒", keywords: "lock private secure" },
      { char: "🔓", keywords: "unlock open" },
      { char: "💬", keywords: "comment chat message" },
      { char: "📣", keywords: "announce megaphone" },
      { char: "📧", keywords: "email mail" },
      { char: "🔗", keywords: "link url" },
      { char: "🎯", keywords: "target goal bullseye" },
      { char: "🏆", keywords: "trophy win award" },
      { char: "💰", keywords: "money budget cost" },
      { char: "₹", keywords: "rupee inr currency india price" },
    ],
  },
  {
    id: "hearts",
    label: "Hearts",
    icon: Heart,
    emojis: [
      { char: "❤️", keywords: "red heart love" },
      { char: "🧡", keywords: "orange heart" },
      { char: "💛", keywords: "yellow heart" },
      { char: "💚", keywords: "green heart" },
      { char: "💙", keywords: "blue heart" },
      { char: "💜", keywords: "purple heart" },
      { char: "🖤", keywords: "black heart" },
      { char: "🤍", keywords: "white heart" },
      { char: "💖", keywords: "sparkle heart" },
      { char: "🎉", keywords: "party popper confetti celebrate" },
      { char: "🎊", keywords: "confetti ball celebrate" },
      { char: "✨", keywords: "sparkles shine new" },
      { char: "⭐", keywords: "star favorite" },
      { char: "🌟", keywords: "glowing star" },
      { char: "🥇", keywords: "gold medal first" },
      { char: "🎈", keywords: "balloon party" },
      { char: "☕", keywords: "coffee tea break" },
      { char: "🍕", keywords: "pizza food" },
    ],
  },
  {
    id: "symbols",
    label: "Symbols",
    icon: Hash,
    emojis: [
      { char: "🔴", keywords: "red circle urgent blocker" },
      { char: "🟠", keywords: "orange circle high" },
      { char: "🟡", keywords: "yellow circle medium" },
      { char: "🟢", keywords: "green circle done good" },
      { char: "🔵", keywords: "blue circle info" },
      { char: "⚪", keywords: "white circle todo" },
      { char: "➡️", keywords: "arrow right next" },
      { char: "⬅️", keywords: "arrow left back" },
      { char: "⬆️", keywords: "arrow up" },
      { char: "⬇️", keywords: "arrow down" },
      { char: "🔄", keywords: "refresh repeat sync" },
      { char: "➕", keywords: "plus add" },
      { char: "➖", keywords: "minus remove" },
      { char: "❓", keywords: "question help" },
      { char: "❗", keywords: "exclamation important" },
      { char: "ℹ️", keywords: "info" },
      { char: "🆕", keywords: "new" },
      { char: "🆗", keywords: "ok" },
      { char: "🇮🇳", keywords: "india flag in" },
      { char: "🇺🇸", keywords: "usa flag us" },
      { char: "🇬🇧", keywords: "uk flag gb" },
      { char: "🏁", keywords: "finish flag done" },
    ],
  },
];

// Deduplicate within categories
const NORMALIZED_CATEGORIES = EMOJI_CATEGORIES.map((cat) => {
  const seen = new Set<string>();
  return {
    ...cat,
    emojis: cat.emojis.filter((e) => {
      if (seen.has(e.char)) return false;
      seen.add(e.char);
      return true;
    }),
  };
});

function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string").slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function saveRecent(emoji: string): string[] {
  const prev = loadRecents();
  const next = [emoji, ...prev.filter((e) => e !== emoji)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
  return next;
}

interface CommentEmojiPickerProps {
  onSelect: (emoji: string) => void;
  mobile?: boolean;
}

export default function CommentEmojiPicker({
  onSelect,
  mobile = false,
}: CommentEmojiPickerProps) {
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState<string>("smileys");
  const [recents, setRecents] = useState<string[]>([]);

  useEffect(() => {
    setRecents(loadRecents());
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const seen = new Set<string>();
    const hits: EmojiEntry[] = [];
    for (const cat of NORMALIZED_CATEGORIES) {
      for (const e of cat.emojis) {
        if (seen.has(e.char)) continue;
        if (e.keywords.includes(q) || e.char.includes(q)) {
          seen.add(e.char);
          hits.push(e);
        }
      }
    }
    return hits;
  }, [query]);

  const currentList = useMemo(() => {
    if (filtered !== null) return filtered;
    if (activeCat === "recent") {
      return recents.map((char) => ({ char, keywords: "" }));
    }
    return (
      NORMALIZED_CATEGORIES.find((c) => c.id === activeCat)?.emojis ||
      NORMALIZED_CATEGORIES[0].emojis
    );
  }, [activeCat, filtered, recents]);

  const handlePick = (char: string) => {
    setRecents(saveRecent(char));
    onSelect(char);
  };

  return (
    <div
      className={cn(
        "flex flex-col bg-popover text-popover-foreground",
        mobile ? "w-full max-h-[55vh]" : "w-[296px] max-h-[340px]",
      )}
    >
      {/* Search */}
      <div className="border-b border-border p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search emoji..."
            className="h-8 pl-8 text-xs"
            autoComplete="off"
          />
        </div>
      </div>

      {/* Category tabs */}
      {filtered === null && (
        <div className="flex items-center gap-0.5 overflow-x-auto border-b border-border px-1.5 py-1">
          {recents.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveCat("recent")}
              title="Recent"
              className={cn(
                "flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors",
                activeCat === "recent"
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Clock className="h-4 w-4" />
            </button>
          )}
          {NORMALIZED_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCat(cat.id)}
                title={cat.label}
                aria-label={cat.label}
                className={cn(
                  "flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors",
                  activeCat === cat.id
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      )}

      {/* Grid */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {currentList.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-muted-foreground">
            <Sparkles className="mb-1.5 h-4 w-4 opacity-60" />
            No emoji matched &ldquo;{query}&rdquo;
          </div>
        ) : (
          <div
            className={cn(
              "grid gap-1",
              mobile ? "grid-cols-7 sm:grid-cols-8" : "grid-cols-7",
            )}
          >
            {currentList.map((e) => (
              <button
                key={`${activeCat}-${e.char}`}
                type="button"
                onClick={() => handlePick(e.char)}
                aria-label={e.keywords ? e.keywords.split(" ")[0] : e.char}
                className={cn(
                  "flex cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-accent active:scale-95",
                  mobile ? "h-10 w-full text-2xl" : "h-9 w-9 text-xl",
                )}
              >
                {e.char}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
