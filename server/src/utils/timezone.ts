
const MAX_FORMATTER_CACHE = 64;
const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();
const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = dateFormatterCache.get(timeZone);
  if (!fmt) {
    if (dateFormatterCache.size >= MAX_FORMATTER_CACHE) {
      dateFormatterCache.clear();
    }
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dateFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

function getDateTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = dateTimeFormatterCache.get(timeZone);
  if (!fmt) {
    if (dateTimeFormatterCache.size >= MAX_FORMATTER_CACHE) {
      dateTimeFormatterCache.clear();
    }
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    dateTimeFormatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function getWorkspaceDateString(
  timeZone: string,
  date: Date = new Date(),
): string {
  return getDateFormatter(timeZone).format(date);
}


export function getUTCFromLocal(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): Date {
  const target = new Date(`${dateStr}T${timeStr}:00Z`);
  if (timeZone.toUpperCase() === "UTC") return target;

  const parts = getDateTimeFormatter(timeZone).formatToParts(target);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const reconstructedLocal = new Date(
    `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}Z`,
  );
  const difference = target.getTime() - reconstructedLocal.getTime();

  return new Date(target.getTime() + difference);
}


export function formatToWorkspaceTime(date: Date, timeZone: string): string {
  return date.toLocaleTimeString([], {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
}
