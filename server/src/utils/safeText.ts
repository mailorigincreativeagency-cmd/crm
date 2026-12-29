/**
 * Remove unpaired UTF-16 surrogates so MySQL/MariaDB utf8mb4 never rejects
 * truncated strings with ER_TRUNCATED_WRONG_VALUE_FOR_FIELD.
 */
export function stripLoneSurrogates(value: string): string {
  const input = String(value ?? "");
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i += 1;
      }
      // Otherwise skip lone high surrogate
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Skip lone low surrogate
    } else {
      out += input[i];
    }
  }
  return out;
}

const graphemeSegmenter: { segment(input: string): Iterable<{ segment: string }> } | null =
  typeof Intl !== "undefined" && typeof (Intl as any).Segmenter === "function"
    ? new (Intl as any).Segmenter("en", { granularity: "grapheme" })
    : null;

/**
 * Truncate text without ever splitting an emoji surrogate pair, ZWJ sequence,
 * flag, or Indic combining mark. Enforces maxCodeUnits in UTF-16 length.
 */
export function truncateSafe(
  value: string | null | undefined,
  maxCodeUnits: number,
  ellipsis = "",
): string {
  const clean = stripLoneSurrogates(String(value ?? ""));
  if (maxCodeUnits <= 0) return "";
  if (clean.length <= maxCodeUnits) return clean;

  const suffix = ellipsis && ellipsis.length < maxCodeUnits ? ellipsis : "";
  const budget = maxCodeUnits - suffix.length;
  const units = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(clean), (s) => s.segment)
    : Array.from(clean);

  let result = "";
  for (const unit of units) {
    if (result.length + unit.length > budget) break;
    result += unit;
  }
  return `${result}${suffix}`;
}

/**
 * Serialize JSON with all non-ASCII characters escaped as \uXXXX (including
 * surrogate pairs for 4-byte emoji). MariaDB/MySQL decode this as valid UTF-8
 * JSON even if a legacy `json` / `longtext` column happens to use latin1.
 */
export function toAsciiJsonString(value: unknown): string {
  return JSON.stringify(value).replace(/[\u0080-\uFFFF]/g, (ch) => {
    return "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0");
  });
}
