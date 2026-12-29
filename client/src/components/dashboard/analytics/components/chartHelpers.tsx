import React from "react";

export function parseLocalDateInput(value: string, fallback: Date): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(y, m - 1, d);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

export function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const TOOLTIP_CONTENT_STYLE: React.CSSProperties = {
  backgroundColor: "var(--popover)",
  color: "var(--popover-foreground)",
  border: "1px solid var(--border)",
  borderRadius: "10px",
  fontSize: "12px",
  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
};

export interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  fill?: string;
  payload?: Record<string, unknown>;
}

interface SemanticChartTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  valueSuffix?: string;
  labelFormatter?: (label: string) => string;
  nameFormatter?: (name: string) => string;
  showTotal?: boolean;
  totalSuffix?: string;
}

export function SemanticChartTooltip({
  active,
  payload,
  label,
  valueSuffix = "",
  labelFormatter,
  nameFormatter,
  showTotal = false,
  totalSuffix = "",
}: SemanticChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const total = showTotal
    ? payload.reduce((sum, entry) => sum + (Number(entry.value) || 0), 0)
    : 0;

  return (
    <div className="min-w-[160px] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg">
      {label !== undefined && label !== "" && (
        <p className="mb-2 text-xs font-semibold text-foreground">
          {labelFormatter ? labelFormatter(String(label)) : String(label)}
        </p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div
            key={`${entry.name}-${idx}`}
            className="flex items-center justify-between gap-4 text-xs"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: entry.color || entry.fill || "#64748b",
                }}
              />
              <span className="truncate text-muted-foreground">
                {nameFormatter
                  ? nameFormatter(String(entry.name || ""))
                  : String(entry.name || "")}
              </span>
            </div>
            <span className="shrink-0 font-semibold text-foreground tabular-nums">
              {entry.value}
              {valueSuffix}
            </span>
          </div>
        ))}
      </div>
      {showTotal && (
        <div className="mt-2 flex items-center justify-between border-t border-border pt-1.5 text-xs">
          <span className="text-muted-foreground">Total</span>
          <span className="font-bold text-foreground tabular-nums">
            {total}
            {totalSuffix}
          </span>
        </div>
      )}
    </div>
  );
}
