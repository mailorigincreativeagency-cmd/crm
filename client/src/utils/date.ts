// src/utils/date.ts

export function toValidDate(
  value: string | Date | null | undefined,
): Date | null {
  if (!value) return null;

  const date = value instanceof Date ? value : new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatLocalDateTime(value: string | Date | null | undefined): {
  date: string;
  time: string;
} {
  const date = toValidDate(value);

  if (!date) {
    return {
      date: "Invalid",
      time: "Date",
    };
  }

  return {
    date: new Intl.DateTimeFormat(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date),

    time: new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(date),
  };
}
