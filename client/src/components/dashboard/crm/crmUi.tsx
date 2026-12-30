import { Loader2, ChevronLeft, ChevronRight, Phone, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type {
  CompanyStatus,
  DealStatus,
  LeadSource,
  LeadStatus,
} from "@/services/crm.service";

export const LEAD_STATUS_OPTIONS: Array<{ value: LeadStatus; label: string }> = [
  { value: "NEW", label: "Untouched" },
  { value: "CONTACTED", label: "Contacted" },
  { value: "QUALIFIED", label: "Qualified" },
  { value: "UNQUALIFIED", label: "Unqualified" },
  { value: "CONVERTED", label: "Converted" },
];

export const LEAD_SOURCE_OPTIONS: Array<{ value: LeadSource; label: string }> = [
  { value: "WEBSITE", label: "Website" },
  { value: "FACEBOOK", label: "Facebook" },
  { value: "GOOGLE", label: "Google" },
  { value: "WALK_IN", label: "Walk-in" },
  { value: "SOCIAL", label: "Social" },
  { value: "OFFLINE", label: "Offline" },
  { value: "EVENT", label: "Event" },
  { value: "REFERRAL", label: "Referral" },
  { value: "OUTBOUND", label: "Outbound" },
  { value: "OTHER", label: "Other" },
];

export const COMPANY_STATUS_OPTIONS: Array<{
  value: CompanyStatus;
  label: string;
}> = [
  { value: "PROSPECT", label: "Prospect" },
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
];

export const DEAL_STATUS_OPTIONS: Array<{
  value: DealStatus;
  label: string;
}> = [
  { value: "OPEN", label: "Open" },
  { value: "WON", label: "Won" },
  { value: "LOST", label: "Lost" },
];

const DEAL_STATUS_STYLES: Record<DealStatus, string> = {
  OPEN: "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
  WON: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  LOST: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
};

export function DealStatusBadge({ status }: { status: DealStatus }) {
  const label =
    DEAL_STATUS_OPTIONS.find((o) => o.value === status)?.label || status;
  return (
    <Badge variant="outline" className={DEAL_STATUS_STYLES[status] || ""}>
      {label}
    </Badge>
  );
}

export function formatMoney(
  value?: string | number | null,
  currency = "INR",
): string {
  if (value === undefined || value === null || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 0,
    }).format(num);
  } catch {
    return `${currency || "INR"} ${num.toLocaleString("en-IN")}`;
  }
}

const LEAD_STATUS_STYLES: Record<LeadStatus, string> = {
  NEW: "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
  CONTACTED:
    "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  QUALIFIED:
    "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  UNQUALIFIED:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700",
  CONVERTED:
    "bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800",
};

const COMPANY_STATUS_STYLES: Record<CompanyStatus, string> = {
  PROSPECT:
    "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  ACTIVE:
    "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  INACTIVE:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700",
};

export function LeadStatusBadge({
  status,
  stages,
}: {
  status: string;
  stages?: Array<{ slug: string; label: string }>;
}) {
  const fromStages = stages?.find((s) => s.slug === status);
  const known = LEAD_STATUS_OPTIONS.find((o) => o.value === status);
  const label = fromStages?.label || known?.label || status.replace(/_/g, " ");
  const style = (LEAD_STATUS_STYLES as Record<string, string>)[status] || "bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700";
  return (
    <Badge variant="outline" className={style}>
      {label}
    </Badge>
  );
}

function toPhoneDigitsForLinks(phone?: string | null): string {
  if (!phone) return "";
  return phone.replace(/\D/g, "");
}

function toWhatsappDigits(phone?: string | null): string {
  const d = toPhoneDigitsForLinks(phone);
  if (!d) return "";
  // Default 10-digit Indian mobile numbers to +91 for wa.me
  if (d.length === 10) return `91${d}`;
  return d;
}

export function LeadContactActions({
  phone,
  dndCall,
  dndWhatsapp,
  consentStatus,
  showLabels = false,
  compact = false,
}: {
  phone?: string | null;
  dndCall?: boolean;
  dndWhatsapp?: boolean;
  consentStatus?: string;
  showLabels?: boolean;
  compact?: boolean;
}) {
  const rawDigits = toPhoneDigitsForLinks(phone);
  const waDigits = toWhatsappDigits(phone);
  const hasPhone = rawDigits.length >= 5;
  const withdrawn = consentStatus === "WITHDRAWN";
  const callBlocked = Boolean(dndCall || withdrawn);
  const waBlocked = Boolean(dndWhatsapp || withdrawn);

  if (!hasPhone) return null;

  const btnSize = compact ? "h-8 w-8" : "h-9 px-2.5";

  return (
    <div className="inline-flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          {callBlocked ? (
            <span className="inline-flex cursor-not-allowed" tabIndex={0}>
              <Button
                type="button"
                variant="ghost"
                size={showLabels ? "sm" : "icon"}
                disabled
                aria-label="Call blocked by DND"
                className={`${showLabels ? "" : btnSize} pointer-events-none opacity-40`}
              >
                <Phone className="h-3.5 w-3.5" />
                {showLabels && <span className="ml-1.5">Call (DND)</span>}
              </Button>
            </span>
          ) : (
            <Button
              asChild
              variant={showLabels ? "outline" : "ghost"}
              size={showLabels ? "sm" : "icon"}
              className={`${showLabels ? "" : btnSize} cursor-pointer text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40`}
            >
              <a href={`tel:${phone}`} aria-label={`Call ${phone}`}>
                <Phone className="h-3.5 w-3.5" />
                {showLabels && <span className="ml-1.5">Call</span>}
              </a>
            </Button>
          )}
        </TooltipTrigger>
        <TooltipContent>
          {withdrawn
            ? "Call disabled — consent withdrawn"
            : dndCall
              ? "Call disabled — DND Call active"
              : `Call ${phone}`}
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          {waBlocked ? (
            <span className="inline-flex cursor-not-allowed" tabIndex={0}>
              <Button
                type="button"
                variant="ghost"
                size={showLabels ? "sm" : "icon"}
                disabled
                aria-label="WhatsApp blocked by DND"
                className={`${showLabels ? "" : btnSize} pointer-events-none opacity-40`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {showLabels && <span className="ml-1.5">WhatsApp (DND)</span>}
              </Button>
            </span>
          ) : (
            <Button
              asChild
              variant={showLabels ? "outline" : "ghost"}
              size={showLabels ? "sm" : "icon"}
              className={`${showLabels ? "" : btnSize} cursor-pointer text-green-700 hover:bg-green-50 hover:text-green-800 dark:text-green-400 dark:hover:bg-green-950/40`}
            >
              <a
                href={`https://wa.me/${waDigits}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`WhatsApp ${phone}`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {showLabels && <span className="ml-1.5">WhatsApp</span>}
              </a>
            </Button>
          )}
        </TooltipTrigger>
        <TooltipContent>
          {withdrawn
            ? "WhatsApp disabled — consent withdrawn"
            : dndWhatsapp
              ? "WhatsApp disabled — DND WhatsApp active"
              : `Open WhatsApp for ${phone}`}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export function LeadSourceBadge({ source }: { source: LeadSource }) {
  const label =
    LEAD_SOURCE_OPTIONS.find((o) => o.value === source)?.label || source;
  return (
    <Badge variant="secondary" className="font-normal">
      {label}
    </Badge>
  );
}

export function CompanyStatusBadge({ status }: { status: CompanyStatus }) {
  const label =
    COMPANY_STATUS_OPTIONS.find((o) => o.value === status)?.label || status;
  return (
    <Badge variant="outline" className={COMPANY_STATUS_STYLES[status] || ""}>
      {label}
    </Badge>
  );
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface ConfirmDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Delete",
  loading = false,
  onConfirm,
}: ConfirmDeleteDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={loading}
            className="min-h-[44px] w-full cursor-pointer sm:min-h-[36px] sm:w-auto"
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={loading}
            onClick={(e) => {
              e.preventDefault();
              void onConfirm();
            }}
            className="min-h-[44px] w-full cursor-pointer bg-rose-600 text-white hover:bg-rose-700 sm:min-h-[36px] sm:w-auto"
          >
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface PaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
}

export function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize && page === 1) return null;
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-col gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <span className="tabular-nums">
        Showing {start}–{end} of {total}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="min-h-[38px] cursor-pointer gap-1 sm:min-h-[32px]"
        >
          <ChevronLeft className="h-4 w-4" />
          Prev
        </Button>
        <span className="tabular-nums">
          Page {page} / {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="min-h-[38px] cursor-pointer gap-1 sm:min-h-[32px]"
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
