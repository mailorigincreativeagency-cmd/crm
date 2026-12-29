export type LinkToken =
  | { type: "text"; value: string }
  | { type: "link"; label: string; href: string };

/**
 * Match http://, https://, or www. ONLY at start-of-string or after whitespace
 * or an opening delimiter. Prevents matching inside javascript:https://...,
 * data:text/html,https://..., foo@www.example.com, or words like mywww.a.com.
 */
const URL_TOKEN_REGEX =
  /(^|[\s([{"'“‘«—–])((?:https?:\/\/|www\.)[^\s<>"'`]+)/gi;
const TRAILING_PUNCT_REGEX = /[.,!?;:]+$/;

function splitTrailingPunctuation(raw: string): {
  url: string;
  trailing: string;
} {
  let url = raw;
  let trailing = "";

  while (url.length > 0) {
    if (TRAILING_PUNCT_REGEX.test(url)) {
      trailing = url[url.length - 1] + trailing;
      url = url.slice(0, -1);
      continue;
    }

    const openParens = (url.match(/\(/g) || []).length;
    const closeParens = (url.match(/\)/g) || []).length;
    if (closeParens > openParens && url.endsWith(")")) {
      trailing = ")" + trailing;
      url = url.slice(0, -1);
      continue;
    }

    const openBrackets = (url.match(/\[/g) || []).length;
    const closeBrackets = (url.match(/\]/g) || []).length;
    if (closeBrackets > openBrackets && url.endsWith("]")) {
      trailing = "]" + trailing;
      url = url.slice(0, -1);
      continue;
    }

    break;
  }

  return { url, trailing };
}

function toSafeHttpHref(rawUrl: string): string | null {
  const isWww = /^www\./i.test(rawUrl);
  const candidate = isWww ? `https://${rawUrl}` : rawUrl;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) return null;
    if (isWww) {
      const afterWww = parsed.hostname.slice(4);
      if (
        !afterWww.includes(".") ||
        afterWww.startsWith(".") ||
        afterWww.endsWith(".")
      ) {
        return null;
      }
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Split plain text into safe text and http(s)/www link tokens.
 * Never interprets HTML and never permits javascript:, data:, vbscript:, etc.
 */
export function tokenizeLinks(text: string): LinkToken[] {
  if (!text) return [];
  const tokens: LinkToken[] = [];
  const regex = new RegExp(URL_TOKEN_REGEX.source, "gi");
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const prefix = match[1] || "";
    const candidate = match[2] || "";
    const matchStart = match.index;
    const candidateStart = matchStart + prefix.length;

    if (candidateStart > lastIndex) {
      tokens.push({ type: "text", value: text.slice(lastIndex, candidateStart) });
    }

    const { url, trailing } = splitTrailingPunctuation(candidate);
    const href = url ? toSafeHttpHref(url) : null;

    if (href) {
      tokens.push({ type: "link", label: url, href });
      if (trailing) {
        tokens.push({ type: "text", value: trailing });
      }
    } else {
      tokens.push({ type: "text", value: candidate });
    }

    lastIndex = matchStart + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", value: text.slice(lastIndex) });
  }

  return tokens;
}
