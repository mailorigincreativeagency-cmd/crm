export const DEFAULT_WEEKLY_OFF_DAYS = "0"; // Sunday off

export function isValidIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseWeeklyOffDays(raw?: string | null): number[] {
  if (raw === null || raw === undefined) return [0];
  const trimmed = String(raw).trim();
  if (trimmed === "") return [];
  const seen = new Set<number>();
  for (const part of trimmed.split(",")) {
    const t = part.trim();
    if (!/^[0-6]$/.test(t)) continue;
    seen.add(Number(t));
  }
  return Array.from(seen).sort((a, b) => a - b);
}
