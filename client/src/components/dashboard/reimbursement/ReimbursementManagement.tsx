import { useEffect, useMemo, useState } from "react";
import {
  Banknote,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  PowerCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  WalletCards,
  X,
} from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  FilterField,
  LoadingState,
  PageHeader,
  SearchInput,
  SurfaceCard,
  TableShell,
  responsiveDialogClass,
} from "../shared";

import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  SecureReimbursementImage,
  openSecureReimbursementFile,
} from "./utils/reimbursementFiles";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { useHasPermission } from "@/stores";

type ReimbursementStatus = "PENDING" | "APPROVED" | "REJECTED" | "PAID";
type PaymentMethod = "BANK" | "UPI" | "QR";

interface ReimbursementAttachment {
  id: string;
  name: string;
  url: string;
  type: string;
  size?: number;
  attachmentType?:
    | "RECEIPT"
    | "INVOICE"
    | "PAYMENT_PROOF"
    | "QR_CODE"
    | "OTHER";
}

interface ReimbursementActor {
  id: string;
  name: string;
}

interface Reimbursement {
  id: string;
  claimNumber: string;

  employee: {
    id: string;
    name: string;
    email: string;
    avatar?: string | null;
  };

  title: string;
  description: string;

  expenseType: {
    id: string;
    name: string;
  };

  amount: number;
  currency: string;

  expenseDate: string;
  submittedAt: string;

  paymentMethod: PaymentMethod;

  upiId?: string | null;

  bankDetails?: {
    accountHolderName: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
  } | null;

  qrCodeUrl?: string | null;

  attachments: ReimbursementAttachment[];

  additionalNotes?: string | null;

  status: ReimbursementStatus;

  rejectionReason?: string | null;

  approvedBy?: ReimbursementActor | null;
  approvedAt?: string | null;

  rejectedBy?: ReimbursementActor | null;
  rejectedAt?: string | null;

  paidBy?: ReimbursementActor | null;
  paidAt?: string | null;

  paymentReference?: string | null;
  paymentNotes?: string | null;
}

interface PaymentForm {
  paymentReference: string;
  paymentNotes: string;
}

interface ReimbursementExpenseType {
  id: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

interface ExpenseTypeForm {
  name: string;
  description: string;
}

const statusConfig: Record<
  ReimbursementStatus,
  {
    label: string;
    className: string;
  }
> = {
  PENDING: {
    label: "Pending",
    className: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  },
  APPROVED: {
    label: "Approved",
    className: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300",
  },
  REJECTED: {
    label: "Rejected",
    className: "border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300",
  },
  PAID: {
    label: "Paid",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
};

const formatCurrency = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
};

const formatAmountByCurrency = (claims: Reimbursement[]) => {
  if (claims.length === 0) return "No amount";

  const totals = new Map<string, number>();

  for (const claim of claims) {
    totals.set(
      claim.currency,
      (totals.get(claim.currency) ?? 0) + Number(claim.amount || 0),
    );
  }

  return Array.from(totals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => formatCurrency(amount, currency))
    .join(" • ");
};

const formatDate = (value?: string | null) => {
  if (!value) return "—";

  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(value));
  } catch {
    return value;
  }
};

const formatDateTime = (value?: string | null) => {
  if (!value) return "—";

  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return value;
  }
};

const maskAccountNumber = (accountNumber?: string | null) => {
  if (!accountNumber) return "—";
  if (accountNumber.length <= 4) return accountNumber;
  return `•••• ${accountNumber.slice(-4)}`;
};

const getInitials = (name?: string | null) => {
  if (!name?.trim()) return "U";

  const parts = name.trim().split(/\s+/);

  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  return name.charAt(0).toUpperCase();
};

const extractArray = <T,>(value: unknown): T[] => {
  if (Array.isArray(value)) return value as T[];
  return [];
};

export default function ReimbursementManagement() {
  const [claims, setClaims] = useState<Reimbursement[]>([]);
  const [selectedClaim, setSelectedClaim] = useState<Reimbursement | null>(
    null,
  );

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<ReimbursementStatus | "ALL">(
    "ALL",
  );

  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [isRejectDialogOpen, setIsRejectDialogOpen] = useState(false);

  const [paymentForm, setPaymentForm] = useState<PaymentForm>({
    paymentReference: "",
    paymentNotes: "",
  });

  const [rejectionReason, setRejectionReason] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);

  const [expenseTypes, setExpenseTypes] = useState<ReimbursementExpenseType[]>(
    [],
  );
  const [expenseTypesLoading, setExpenseTypesLoading] = useState(false);
  const [isExpenseTypesDialogOpen, setIsExpenseTypesDialogOpen] =
    useState(false);
  const [isExpenseTypeFormOpen, setIsExpenseTypeFormOpen] = useState(false);
  const [editingExpenseType, setEditingExpenseType] =
    useState<ReimbursementExpenseType | null>(null);
  const [expenseTypeForm, setExpenseTypeForm] = useState<ExpenseTypeForm>({
    name: "",
    description: "",
  });
  const [isExpenseTypeSubmitting, setIsExpenseTypeSubmitting] = useState(false);
  const [deletingExpenseTypeId, setDeletingExpenseTypeId] = useState<
    string | null
  >(null);
  const [togglingExpenseTypeId, setTogglingExpenseTypeId] = useState<
    string | null
  >(null);

  const canApprove = useHasPermission("reimbursements.approve");
  const canReject = useHasPermission("reimbursements.reject");
  const canPay = useHasPermission("reimbursements.pay");

  const canViewExpenseTypes = useHasPermission(
    "reimbursements.expense_types.view",
  );
  const canCreateExpenseType = useHasPermission(
    "reimbursements.expense_types.create",
  );
  const canEditExpenseType = useHasPermission(
    "reimbursements.expense_types.edit",
  );
  const canDeleteExpenseType = useHasPermission(
    "reimbursements.expense_types.delete",
  );

  const fetchClaims = async () => {
    setLoading(true);
    setFetchError(null);

    try {
      const response = await apiClient.get("/reimbursements");

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to load reimbursement claims.",
        );
      }

      setClaims(extractArray<Reimbursement>(response.data.data));
    } catch (error: any) {
      console.error("Failed to fetch reimbursements:", error);
      const msg =
        error.response?.data?.error ||
        error.message ||
        "Failed to load reimbursement claims.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchClaims();
  }, []);

  const handleOpenClaim = async (claim: Reimbursement) => {
    setSelectedClaim(claim);
    setDetailsLoading(true);

    try {
      const response = await apiClient.get(`/reimbursements/${claim.id}`);

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to load claim details.",
        );
      }

      setSelectedClaim(response.data.data as Reimbursement);
    } catch (error: any) {
      console.error("Failed to fetch reimbursement detail:", error);

      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Failed to load claim details.",
      );
    } finally {
      setDetailsLoading(false);
    }
  };

  const filteredClaims = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();

    return claims.filter((claim) => {
      const matchesStatus =
        statusFilter === "ALL" || claim.status === statusFilter;

      if (!matchesStatus) return false;
      if (!search) return true;

      return (
        claim.claimNumber?.toLowerCase().includes(search) ||
        claim.title?.toLowerCase().includes(search) ||
        claim.employee?.name?.toLowerCase().includes(search) ||
        claim.employee?.email?.toLowerCase().includes(search) ||
        claim.expenseType?.name?.toLowerCase().includes(search)
      );
    });
  }, [claims, searchTerm, statusFilter]);

  const summary = useMemo(() => {
    const pending = claims.filter((claim) => claim.status === "PENDING");
    const approved = claims.filter((claim) => claim.status === "APPROVED");
    const paid = claims.filter((claim) => claim.status === "PAID");

    return {
      total: claims.length,
      pending: pending.length,
      approved: approved.length,
      paid: paid.length,
      pendingAmount: formatAmountByCurrency(pending),
      approvedAmount: formatAmountByCurrency(approved),
      paidAmount: formatAmountByCurrency(paid),
    };
  }, [claims]);

  const replaceClaim = (updatedClaim: Reimbursement) => {
    setClaims((prev) =>
      prev.map((claim) =>
        claim.id === updatedClaim.id ? updatedClaim : claim,
      ),
    );
    setSelectedClaim(updatedClaim);
  };

  const handleApprove = async () => {
    if (!selectedClaim || selectedClaim.status !== "PENDING") return;

    if (!canApprove) {
      toast.error(
        "You do not have permission to approve reimbursement claims.",
      );
      return;
    }

    setIsUpdating(true);

    try {
      const response = await apiClient.patch(
        `/reimbursements/${selectedClaim.id}/status`,
        { status: "APPROVED" },
      );

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to approve reimbursement claim.",
        );
      }

      replaceClaim(response.data.data as Reimbursement);
      toast.success("Reimbursement claim approved.");
    } catch (error: any) {
      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Failed to approve claim.",
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const handleOpenReject = (claim: Reimbursement) => {
    if (!canReject) {
      toast.error("You do not have permission to reject reimbursement claims.");
      return;
    }

    setSelectedClaim(claim);
    setRejectionReason("");
    setIsRejectDialogOpen(true);
  };

  const handleReject = async () => {
    if (!selectedClaim || selectedClaim.status !== "PENDING") return;

    if (!canReject) {
      toast.error("You do not have permission to reject reimbursement claims.");
      return;
    }

    const reason = rejectionReason.trim();

    if (!reason) {
      toast.error("Please provide a reason for rejection.");
      return;
    }

    setIsUpdating(true);

    try {
      const response = await apiClient.patch(
        `/reimbursements/${selectedClaim.id}/status`,
        {
          status: "REJECTED",
          rejectionReason: reason,
        },
      );

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to reject reimbursement claim.",
        );
      }

      replaceClaim(response.data.data as Reimbursement);
      setRejectionReason("");
      setIsRejectDialogOpen(false);
      toast.success("Reimbursement claim rejected.");
    } catch (error: any) {
      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Failed to reject claim.",
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const handleOpenPayment = (claim: Reimbursement) => {
    if (claim.status !== "APPROVED") return;

    if (!canPay) {
      toast.error("You do not have permission to mark reimbursements as paid.");
      return;
    }

    setSelectedClaim(claim);
    setPaymentForm({
      paymentReference: "",
      paymentNotes: "",
    });
    setIsPaymentDialogOpen(true);
  };

  const handleMarkAsPaid = async () => {
    if (!selectedClaim || selectedClaim.status !== "APPROVED") return;

    if (!canPay) {
      toast.error("You do not have permission to mark reimbursements as paid.");
      return;
    }

    const paymentReference = paymentForm.paymentReference.trim();

    if (!paymentReference) {
      toast.error("Please enter the payment reference.");
      return;
    }

    setIsUpdating(true);

    try {
      const response = await apiClient.post(
        `/reimbursements/${selectedClaim.id}/pay`,
        {
          paymentReference,
          paymentNotes: paymentForm.paymentNotes.trim() || null,
        },
      );

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to record reimbursement payment.",
        );
      }

      replaceClaim(response.data.data as Reimbursement);
      setIsPaymentDialogOpen(false);
      toast.success("Payment recorded successfully.");
    } catch (error: any) {
      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Failed to record payment.",
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const handleOpenAttachment = (attachment: ReimbursementAttachment) => {
    if (!attachment.url) {
      toast.error("Attachment URL is not available.");
      return;
    }

    void openSecureReimbursementFile(attachment.url).catch((error: any) => {
      toast.error(
        error?.response?.data?.error ||
          error?.message ||
          "Unable to open attachment.",
      );
    });
  };

  const fetchExpenseTypes = async () => {
    setExpenseTypesLoading(true);

    try {
      const response = await apiClient.get("/reimbursements/expense-types");

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to load reimbursement expense types.",
        );
      }

      setExpenseTypes(
        extractArray<ReimbursementExpenseType>(response.data.data),
      );
    } catch (error: any) {
      console.error("Failed to fetch reimbursement expense types:", error);

      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Failed to load reimbursement expense types.",
      );
    } finally {
      setExpenseTypesLoading(false);
    }
  };

  const handleOpenExpenseTypes = async () => {
    if (!canViewExpenseTypes) {
      toast.error(
        "You do not have permission to view reimbursement expense types.",
      );
      return;
    }

    setIsExpenseTypesDialogOpen(true);
    await fetchExpenseTypes();
  };

  const resetExpenseTypeForm = () => {
    setExpenseTypeForm({
      name: "",
      description: "",
    });
    setEditingExpenseType(null);
    setIsExpenseTypeFormOpen(false);
  };

  const handleOpenCreateExpenseType = () => {
    if (!canCreateExpenseType) {
      toast.error("You do not have permission to create expense types.");
      return;
    }

    setEditingExpenseType(null);
    setExpenseTypeForm({
      name: "",
      description: "",
    });
    setIsExpenseTypeFormOpen(true);
  };

  const handleOpenEditExpenseType = (expenseType: ReimbursementExpenseType) => {
    if (!canEditExpenseType) {
      toast.error("You do not have permission to edit expense types.");
      return;
    }

    setEditingExpenseType(expenseType);
    setExpenseTypeForm({
      name: expenseType.name,
      description: expenseType.description || "",
    });
    setIsExpenseTypeFormOpen(true);
  };

  const handleSaveExpenseType = async () => {
    const name = expenseTypeForm.name.trim();
    const description = expenseTypeForm.description.trim();

    if (!name) {
      toast.error("Please enter an expense type name.");
      return;
    }

    if (editingExpenseType ? !canEditExpenseType : !canCreateExpenseType) {
      toast.error("You do not have permission to perform this action.");
      return;
    }

    setIsExpenseTypeSubmitting(true);

    try {
      if (editingExpenseType) {
        const response = await apiClient.patch(
          `/reimbursements/expense-types/${editingExpenseType.id}`,
          {
            name,
            description: description || null,
          },
        );

        if (!response.data?.success) {
          throw new Error(
            response.data?.error || "Failed to update expense type.",
          );
        }

        const updatedExpenseType = response.data
          .data as ReimbursementExpenseType;

        setExpenseTypes((prev) =>
          prev.map((item) =>
            item.id === updatedExpenseType.id ? updatedExpenseType : item,
          ),
        );

        toast.success("Expense type updated successfully.");
      } else {
        const response = await apiClient.post("/reimbursements/expense-types", {
          name,
          description: description || null,
        });

        if (!response.data?.success) {
          throw new Error(
            response.data?.error || "Failed to create expense type.",
          );
        }

        const newExpenseType = response.data.data as ReimbursementExpenseType;
        setExpenseTypes((prev) =>
          [...prev, newExpenseType].sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        );

        toast.success("Expense type created successfully.");
      }

      resetExpenseTypeForm();
    } catch (error: any) {
      console.error("Failed to save reimbursement expense type:", error);

      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Failed to save expense type.",
      );
    } finally {
      setIsExpenseTypeSubmitting(false);
    }
  };

  const handleToggleExpenseType = async (
    expenseType: ReimbursementExpenseType,
  ) => {
    if (!canEditExpenseType) {
      toast.error("You do not have permission to edit expense types.");
      return;
    }

    setTogglingExpenseTypeId(expenseType.id);

    try {
      const response = await apiClient.patch(
        `/reimbursements/expense-types/${expenseType.id}`,
        {
          isActive: !expenseType.isActive,
        },
      );

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to update expense type status.",
        );
      }

      const updatedExpenseType = response.data.data as ReimbursementExpenseType;

      setExpenseTypes((prev) =>
        prev.map((item) =>
          item.id === updatedExpenseType.id ? updatedExpenseType : item,
        ),
      );

      toast.success(
        updatedExpenseType.isActive
          ? "Expense type activated."
          : "Expense type deactivated.",
      );
    } catch (error: any) {
      console.error("Failed to update expense type status:", error);

      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Failed to update expense type.",
      );
    } finally {
      setTogglingExpenseTypeId(null);
    }
  };

  const handleDeleteExpenseType = async (
    expenseType: ReimbursementExpenseType,
  ) => {
    if (!canDeleteExpenseType) {
      toast.error("You do not have permission to delete expense types.");
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to delete "${expenseType.name}"?`,
    );

    if (!confirmed) return;

    setDeletingExpenseTypeId(expenseType.id);

    try {
      const response = await apiClient.delete(
        `/reimbursements/expense-types/${expenseType.id}`,
      );

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to delete expense type.",
        );
      }

      setExpenseTypes((prev) =>
        prev.filter((item) => item.id !== expenseType.id),
      );

      toast.success("Expense type deleted successfully.");
    } catch (error: any) {
      console.error("Failed to delete expense type:", error);

      toast.error(
        error.response?.data?.error ||
          error.message ||
          "Unable to delete expense type. It may already be used by reimbursement claims.",
      );
    } finally {
      setDeletingExpenseTypeId(null);
    }
  };

  const activeFiltersCount =
    (searchTerm ? 1 : 0) + (statusFilter !== "ALL" ? 1 : 0);

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0 space-y-4 overflow-x-hidden pb-6">
      {/* =====================================================
          PAGE HEADER
      ====================================================== */}
      <PageHeader
        title="Reimbursement Management"
        badge={summary.total > 0 ? summary.total : undefined}
        badgeTone="emerald"
        description="Review employee expense claims and manage reimbursements."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[36px] sm:flex-none"
              onClick={() => void fetchClaims()}
              disabled={loading}
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
              />
              <span>Refresh</span>
            </Button>
            {canViewExpenseTypes && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[36px] sm:flex-none"
                onClick={handleOpenExpenseTypes}
              >
                <FileText className="h-4 w-4" />
                <span>Expense Types</span>
              </Button>
            )}
          </>
        }
      />

      {/* =====================================================
          SUMMARY CARDS
      ====================================================== */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <SummaryCard
          icon={<FileText className="h-4 w-4" />}
          title="Total Claims"
          value={summary.total}
          description="All submitted claims"
        />

        <SummaryCard
          icon={<Clock3 className="h-4 w-4" />}
          title="Pending Review"
          value={summary.pending}
          description={`${summary.pendingAmount} awaiting review`}
        />

        <SummaryCard
          icon={<ShieldCheck className="h-4 w-4" />}
          title="Approved"
          value={summary.approved}
          description={`${summary.approvedAmount} ready for payment`}
        />

        <SummaryCard
          icon={<CheckCircle2 className="h-4 w-4" />}
          title="Paid"
          value={summary.paid}
          description={`${summary.paidAmount} reimbursed`}
        />
      </div>

      {/* =====================================================
          FILTERS
      ====================================================== */}
      <FilterBar
        activeCount={activeFiltersCount}
        onClear={() => {
          setSearchTerm("");
          setStatusFilter("ALL");
        }}
      >
        <FilterField
          label="Search"
          className="basis-full sm:min-w-[220px] sm:flex-1"
        >
          <SearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by employee, title, claim #..."
            ariaLabel="Search reimbursement claims"
          />
        </FilterField>

        <FilterField label="Status" className="sm:w-[175px]">
          <Select
            value={statusFilter}
            onValueChange={(value) =>
              setStatusFilter(value as ReimbursementStatus | "ALL")
            }
          >
            <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
              <SelectValue placeholder="Status" />
            </SelectTrigger>

            <SelectContent>
              <SelectItem value="ALL">All Status</SelectItem>
              <SelectItem value="PENDING">Pending</SelectItem>
              <SelectItem value="APPROVED">Approved</SelectItem>
              <SelectItem value="REJECTED">Rejected</SelectItem>
              <SelectItem value="PAID">Paid</SelectItem>
            </SelectContent>
          </Select>
        </FilterField>
      </FilterBar>

      {/* =====================================================
          MAIN SURFACE
      ====================================================== */}
      <SurfaceCard className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-foreground">
            Expense Claims{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              ({filteredClaims.length})
            </span>
          </h2>
          {summary.pending > 0 && (
            <span className="text-xs font-medium text-amber-700 tabular-nums dark:text-amber-300">
              {summary.pending} pending review
            </span>
          )}
        </div>

        {loading ? (
          <>
            <div className="lg:hidden">
              <LoadingState variant="cards" rows={4} />
            </div>
            <div className="hidden lg:block">
              <LoadingState variant="list" rows={6} />
            </div>
          </>
        ) : fetchError ? (
          <ErrorState
            title="Could not load claims"
            message={fetchError}
            onRetry={() => void fetchClaims()}
          />
        ) : filteredClaims.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={
              activeFiltersCount > 0
                ? "No matching reimbursement claims"
                : "No reimbursement claims yet"
            }
            description={
              activeFiltersCount > 0
                ? "Try clearing your search or status filter."
                : "Submitted expense claims will appear here for review and payment."
            }
            action={
              activeFiltersCount > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearchTerm("");
                    setStatusFilter("ALL");
                  }}
                  className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Mobile / Portrait Tablet Card View (< lg) */}
            <div className="divide-y divide-border lg:hidden">
              {filteredClaims.map((claim) => (
                <div
                  key={`m-claim-${claim.id}`}
                  className="cursor-pointer space-y-3 bg-card p-3.5 transition-colors hover:bg-muted/30 motion-reduce:transition-none"
                  onClick={() => void handleOpenClaim(claim)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar
                        name={claim.employee?.name}
                        avatar={claim.employee?.avatar}
                        size="md"
                        fallbackClassName="bg-muted text-muted-foreground"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {claim.employee?.name || "Unknown employee"}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {claim.claimNumber}
                        </p>
                      </div>
                    </div>

                    <div onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-11 w-11 shrink-0 cursor-pointer text-muted-foreground"
                            aria-label={`Actions for ${claim.claimNumber}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem
                            className="min-h-[44px] cursor-pointer"
                            onClick={() => void handleOpenClaim(claim)}
                          >
                            <ChevronRight className="mr-2 h-4 w-4" />
                            View Details
                          </DropdownMenuItem>
                          {claim.status === "APPROVED" && canPay && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="min-h-[44px] cursor-pointer text-emerald-600 focus:text-emerald-600"
                                onClick={() => handleOpenPayment(claim)}
                              >
                                <Banknote className="mr-2 h-4 w-4" />
                                Mark as Paid
                              </DropdownMenuItem>
                            </>
                          )}
                          {claim.status === "PENDING" &&
                            (canApprove || canReject) && (
                              <>
                                <DropdownMenuSeparator />
                                {canApprove && (
                                  <DropdownMenuItem
                                    className="min-h-[44px] cursor-pointer"
                                    onClick={() => void handleOpenClaim(claim)}
                                  >
                                    <ShieldCheck className="mr-2 h-4 w-4" />
                                    Review Claim
                                  </DropdownMenuItem>
                                )}
                                {canReject && (
                                  <DropdownMenuItem
                                    className="min-h-[44px] cursor-pointer text-rose-600 focus:text-rose-600"
                                    onClick={() => handleOpenReject(claim)}
                                  >
                                    <X className="mr-2 h-4 w-4" />
                                    Reject Claim
                                  </DropdownMenuItem>
                                )}
                              </>
                            )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="break-words text-sm font-medium text-foreground">
                      {claim.title}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {claim.expenseType?.name || "—"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-bold text-foreground tabular-nums">
                      {formatCurrency(claim.amount, claim.currency)}
                    </span>
                    <StatusBadge status={claim.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="h-3 w-3 shrink-0" />
                      Expense {formatDate(claim.expenseDate)}
                    </span>
                    <span>Submitted {formatDate(claim.submittedAt)}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table View (lg+) */}
            <div className="hidden lg:block">
              <TableShell>
                <table className="w-full table-auto">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      <th className="px-3.5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:px-4">
                        Employee
                      </th>
                      <th className="px-3.5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:px-4">
                        Expense
                      </th>
                      <th className="px-3.5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:px-4">
                        Amount
                      </th>
                      <th className="px-3.5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:px-4">
                        Expense Date
                      </th>
                      <th className="px-3.5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:px-4">
                        Submitted
                      </th>
                      <th className="px-3.5 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:px-4">
                        Status
                      </th>
                      <th className="w-16 px-3.5 py-3 text-right text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:px-4">
                        Actions
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-border">
                    {filteredClaims.map((claim) => (
                      <tr
                        key={claim.id}
                        className="cursor-pointer transition-colors hover:bg-muted/40 motion-reduce:transition-none"
                        onClick={() => void handleOpenClaim(claim)}
                      >
                        <td className="px-3.5 py-3.5 xl:px-4">
                          <div className="flex max-w-[200px] items-center gap-2.5">
                            <UserAvatar
                              name={claim.employee?.name}
                              avatar={claim.employee?.avatar}
                              size="md"
                              fallbackClassName="bg-muted text-muted-foreground"
                            />

                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground">
                                {claim.employee?.name || "Unknown employee"}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {claim.employee?.email || "—"}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-3.5 py-3.5 xl:px-4">
                          <div className="max-w-[200px]">
                            <p className="truncate text-sm font-medium text-foreground">
                              {claim.title}
                            </p>

                            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="truncate">
                                {claim.expenseType?.name || "—"}
                              </span>
                              <span className="shrink-0 opacity-50">•</span>
                              <span className="shrink-0 tabular-nums">
                                {claim.claimNumber}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-3.5 py-3.5 xl:px-4">
                          <span className="text-sm font-semibold text-foreground tabular-nums">
                            {formatCurrency(claim.amount, claim.currency)}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-3.5 py-3.5 xl:px-4">
                          <div className="flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
                            <CalendarDays className="h-3.5 w-3.5 opacity-70" />
                            {formatDate(claim.expenseDate)}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-3.5 py-3.5 xl:px-4">
                          <span className="text-sm text-muted-foreground tabular-nums">
                            {formatDate(claim.submittedAt)}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-3.5 py-3.5 xl:px-4">
                          <StatusBadge status={claim.status} />
                        </td>

                        <td
                          className="whitespace-nowrap px-3.5 py-3.5 text-right xl:px-4"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 cursor-pointer text-muted-foreground hover:text-foreground"
                                aria-label={`Actions for ${claim.claimNumber}`}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>

                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                className="cursor-pointer"
                                onClick={() => void handleOpenClaim(claim)}
                              >
                                <ChevronRight className="mr-2 h-4 w-4" />
                                View Details
                              </DropdownMenuItem>

                              {claim.status === "APPROVED" && canPay && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className="cursor-pointer text-emerald-600 focus:text-emerald-600"
                                    onClick={() => handleOpenPayment(claim)}
                                  >
                                    <Banknote className="mr-2 h-4 w-4" />
                                    Mark as Paid
                                  </DropdownMenuItem>
                                </>
                              )}

                              {claim.status === "PENDING" &&
                                (canApprove || canReject) && (
                                  <>
                                    <DropdownMenuSeparator />
                                    {canApprove && (
                                      <DropdownMenuItem
                                        className="cursor-pointer"
                                        onClick={() =>
                                          void handleOpenClaim(claim)
                                        }
                                      >
                                        <ShieldCheck className="mr-2 h-4 w-4" />
                                        Review Claim
                                      </DropdownMenuItem>
                                    )}
                                    {canReject && (
                                      <DropdownMenuItem
                                        className="cursor-pointer text-rose-600 focus:text-rose-600"
                                        onClick={() => handleOpenReject(claim)}
                                      >
                                        <X className="mr-2 h-4 w-4" />
                                        Reject Claim
                                      </DropdownMenuItem>
                                    )}
                                  </>
                                )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableShell>
            </div>
          </>
        )}

        {!loading && !fetchError && filteredClaims.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:px-5 tabular-nums">
            <p>
              Showing {filteredClaims.length} of {claims.length} claims
            </p>
            <p>{summary.pending} pending review</p>
          </div>
        )}
      </SurfaceCard>

      {/* =======================================================
          CLAIM DETAIL DIALOG
      ======================================================== */}

      <Dialog
        open={!!selectedClaim}
        onOpenChange={(open) => {
          if (!open && !isUpdating) {
            setSelectedClaim(null);
            setIsRejectDialogOpen(false);
            setIsPaymentDialogOpen(false);
          }
        }}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-5xl lg:max-w-5xl")}>
          {selectedClaim && (
            <>
              <div className="shrink-0 border-b border-border px-4 py-4 sm:px-6 sm:py-5">
                <div className="pr-10">
                  <div className="flex flex-wrap items-center gap-2">
                    <DialogTitle className="text-xl">
                      {selectedClaim.title}
                    </DialogTitle>
                    <StatusBadge status={selectedClaim.status} />
                  </div>

                  <DialogDescription className="mt-1">
                    {selectedClaim.claimNumber}
                  </DialogDescription>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                {detailsLoading ? (
                  <div className="flex min-h-[200px] items-center justify-center">
                    <div className="flex flex-col items-center gap-3 text-muted-foreground">
                      <Loader2 className="h-6 w-6 animate-spin" />
                      <span className="text-sm">Loading claim details...</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-7">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <DetailStat
                        label="Claim Amount"
                        value={formatCurrency(
                          selectedClaim.amount,
                          selectedClaim.currency,
                        )}
                        icon={<CircleDollarSign className="h-4 w-4" />}
                      />

                      <DetailStat
                        label="Expense Date"
                        value={formatDate(selectedClaim.expenseDate)}
                        icon={<CalendarDays className="h-4 w-4" />}
                      />

                      <DetailStat
                        label="Expense Type"
                        value={selectedClaim.expenseType?.name || "—"}
                        icon={<FileText className="h-4 w-4" />}
                      />
                    </div>

                    <DetailSection title="Employee">
                      <div className="flex items-center gap-4 rounded-xl border bg-slate-50/60 dark:bg-muted/40 p-4">
                        <UserAvatar
                          name={selectedClaim.employee?.name}
                          avatar={selectedClaim.employee?.avatar}
                          size="lg"
                          className="h-11 w-11 shadow-sm"
                          fallbackClassName="bg-white dark:bg-card text-slate-600 dark:text-muted-foreground"
                        />

                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 dark:text-foreground">
                            {selectedClaim.employee?.name || "Unknown employee"}
                          </p>
                          <p className="text-sm text-slate-500 dark:text-muted-foreground">
                            {selectedClaim.employee?.email || "—"}
                          </p>
                        </div>
                      </div>
                    </DetailSection>

                    <DetailSection title="Expense Details">
                      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                        <InfoItem label="Title" value={selectedClaim.title} />
                        <InfoItem
                          label="Expense Type"
                          value={selectedClaim.expenseType?.name}
                        />
                        <InfoItem
                          label="Expense Date"
                          value={formatDate(selectedClaim.expenseDate)}
                        />
                        <InfoItem
                          label="Submitted On"
                          value={formatDateTime(selectedClaim.submittedAt)}
                        />
                      </div>

                      <div className="mt-5">
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-muted-foreground">
                          Description
                        </p>
                        <div className="rounded-xl border bg-slate-50/50 dark:bg-muted/40 p-4">
                          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-muted-foreground">
                            {selectedClaim.description ||
                              "No description provided."}
                          </p>
                        </div>
                      </div>

                      {selectedClaim.additionalNotes && (
                        <div className="mt-4">
                          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-muted-foreground">
                            Additional Notes
                          </p>
                          <div className="rounded-xl border bg-slate-50/50 dark:bg-muted/40 p-4">
                            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-muted-foreground">
                              {selectedClaim.additionalNotes}
                            </p>
                          </div>
                        </div>
                      )}
                    </DetailSection>

                    <DetailSection title="Proof & Attachments">
                      {selectedClaim.attachments?.length === 0 ? (
                        <div className="rounded-xl border border-dashed p-6 text-center">
                          <FileText className="mx-auto h-6 w-6 text-slate-400" />
                          <p className="mt-2 text-sm font-medium text-slate-600 dark:text-muted-foreground">
                            No attachments
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {selectedClaim.attachments.map((attachment) => {
                            const isImage =
                              attachment.type.startsWith("image/");

                            return (
                              <button
                                type="button"
                                key={attachment.id}
                                onClick={() => handleOpenAttachment(attachment)}
                                className="flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-muted"
                              >
                                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-muted">
                                  {isImage ? (
                                    <ImageIcon className="h-5 w-5 text-slate-500 dark:text-muted-foreground" />
                                  ) : (
                                    <FileText className="h-5 w-5 text-slate-500 dark:text-muted-foreground" />
                                  )}
                                </div>

                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium text-slate-700 dark:text-muted-foreground">
                                    {attachment.name}
                                  </p>
                                  <p className="mt-0.5 text-xs text-slate-400">
                                    {attachment.size
                                      ? `${Math.max(
                                          1,
                                          Math.round(attachment.size / 1024),
                                        )} KB • `
                                      : ""}
                                    Click to open
                                  </p>
                                </div>

                                <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </DetailSection>

                    <DetailSection title="Reimbursement Method">
                      <div className="rounded-xl border bg-slate-50/50 dark:bg-muted/40 p-4">
                        <div className="flex items-center gap-3">
                          <PaymentMethodIcon
                            method={selectedClaim.paymentMethod}
                          />

                          <div>
                            <p className="text-sm font-semibold text-slate-800 dark:text-foreground">
                              {getPaymentMethodLabel(
                                selectedClaim.paymentMethod,
                              )}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-muted-foreground">
                              Employee's preferred reimbursement method
                            </p>
                          </div>
                        </div>

                        <Separator className="my-4" />

                        {selectedClaim.paymentMethod === "UPI" && (
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-sm text-slate-500 dark:text-muted-foreground">
                              UPI ID
                            </span>
                            <span className="break-all text-sm font-medium text-slate-800 dark:text-foreground">
                              {selectedClaim.upiId || "—"}
                            </span>
                          </div>
                        )}

                        {selectedClaim.paymentMethod === "BANK" &&
                          selectedClaim.bankDetails && (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <InfoItem
                                label="Account Holder"
                                value={
                                  selectedClaim.bankDetails.accountHolderName
                                }
                              />
                              <InfoItem
                                label="Bank"
                                value={selectedClaim.bankDetails.bankName}
                              />
                              <InfoItem
                                label="Account Number"
                                value={maskAccountNumber(
                                  selectedClaim.bankDetails.accountNumber,
                                )}
                              />
                              <InfoItem
                                label="IFSC"
                                value={selectedClaim.bankDetails.ifsc}
                              />
                            </div>
                          )}

                        {selectedClaim.paymentMethod === "QR" &&
                          selectedClaim.qrCodeUrl && (
                            <div className="flex flex-col items-center gap-3">
                              <SecureReimbursementImage
                                src={selectedClaim.qrCodeUrl}
                                alt="Employee UPI QR"
                                className="h-48 w-48 rounded-xl border object-contain p-2"
                              />

                              <Button
                                type="button"
                                variant="outline"
                                className="cursor-pointer gap-2"
                                onClick={() =>
                                  void openSecureReimbursementFile(
                                    selectedClaim.qrCodeUrl!,
                                  ).catch((error: any) => {
                                    toast.error(
                                      error?.response?.data?.error ||
                                        error?.message ||
                                        "Unable to open QR code.",
                                    );
                                  })
                                }
                              >
                                <Download className="h-4 w-4" />
                                Open QR Code
                              </Button>
                            </div>
                          )}
                      </div>
                    </DetailSection>

                    <DetailSection title="Claim Timeline">
                      <div className="space-y-4">
                        <TimelineItem
                          icon={<FileText className="h-4 w-4" />}
                          title="Claim Submitted"
                          description={`Submitted by ${
                            selectedClaim.employee?.name || "employee"
                          }`}
                          date={selectedClaim.submittedAt}
                          completed
                        />

                        {selectedClaim.status === "PENDING" && (
                          <TimelineItem
                            icon={<Clock3 className="h-4 w-4" />}
                            title="Awaiting Review"
                            description="The claim is waiting for review."
                            completed={false}
                          />
                        )}

                        {selectedClaim.status === "REJECTED" && (
                          <TimelineItem
                            icon={<X className="h-4 w-4" />}
                            title="Claim Rejected"
                            description={
                              selectedClaim.rejectionReason ||
                              "Claim was rejected."
                            }
                            date={selectedClaim.rejectedAt}
                            completed
                            rejected
                          />
                        )}

                        {(selectedClaim.status === "APPROVED" ||
                          selectedClaim.status === "PAID") && (
                          <TimelineItem
                            icon={<Check className="h-4 w-4" />}
                            title="Claim Approved"
                            description={
                              selectedClaim.approvedBy
                                ? `Approved by ${selectedClaim.approvedBy.name}`
                                : "Claim approved."
                            }
                            date={selectedClaim.approvedAt}
                            completed
                          />
                        )}

                        {(selectedClaim.status === "PAID" ||
                          selectedClaim.paidAt) && (
                          <TimelineItem
                            icon={<Banknote className="h-4 w-4" />}
                            title="Payment Completed"
                            description={
                              selectedClaim.paidBy
                                ? `Paid by ${selectedClaim.paidBy.name}${
                                    selectedClaim.paymentReference
                                      ? ` • Ref: ${selectedClaim.paymentReference}`
                                      : ""
                                  }`
                                : selectedClaim.paymentReference
                                  ? `Payment reference: ${selectedClaim.paymentReference}`
                                  : "Payment recorded."
                            }
                            date={selectedClaim.paidAt}
                            completed
                          />
                        )}
                      </div>
                    </DetailSection>

                    {selectedClaim.status === "PAID" &&
                      selectedClaim.paymentNotes && (
                        <DetailSection title="Payment Notes">
                          <div className="rounded-xl border bg-slate-50/50 dark:bg-muted/40 p-4">
                            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-muted-foreground">
                              {selectedClaim.paymentNotes}
                            </p>
                          </div>
                        </DetailSection>
                      )}
                  </div>
                )}
              </div>

              <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/30 px-4 py-3 sm:rounded-b-xl sm:px-6 sm:py-4">
                <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                    onClick={() => setSelectedClaim(null)}
                    disabled={isUpdating}
                  >
                    Close
                  </Button>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    {selectedClaim.status === "PENDING" && canReject && (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-[44px] cursor-pointer gap-2 border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 sm:min-h-[36px]"
                        onClick={() => handleOpenReject(selectedClaim)}
                        disabled={isUpdating}
                      >
                        <X className="h-4 w-4" />
                        Reject
                      </Button>
                    )}

                    {selectedClaim.status === "PENDING" && canApprove && (
                      <Button
                        type="button"
                        className="min-h-[44px] cursor-pointer gap-2 sm:min-h-[36px]"
                        onClick={() => void handleApprove()}
                        disabled={isUpdating || detailsLoading}
                      >
                        {isUpdating ? (
                          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                        ) : (
                          <Check className="h-4 w-4" />
                        )}
                        Approve Claim
                      </Button>
                    )}

                    {selectedClaim.status === "APPROVED" && canPay && (
                      <Button
                        type="button"
                        className="min-h-[44px] cursor-pointer gap-2 bg-emerald-600 text-white hover:bg-emerald-700 sm:min-h-[36px]"
                        onClick={() => handleOpenPayment(selectedClaim)}
                        disabled={isUpdating || detailsLoading}
                      >
                        <Banknote className="h-4 w-4" />
                        Pay & Mark as Paid
                      </Button>
                    )}

                    {selectedClaim.status === "PAID" && (
                      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        Payment Completed
                      </div>
                    )}

                    {selectedClaim.status === "REJECTED" && (
                      <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
                        <X className="h-4 w-4" />
                        Claim Rejected
                      </div>
                    )}
                  </div>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ========================================================
          EXPENSE TYPES DIALOG
      ======================================================== */}

      <Dialog
        open={isExpenseTypesDialogOpen}
        onOpenChange={(open) => {
          if (
            !isExpenseTypeSubmitting &&
            !deletingExpenseTypeId &&
            !togglingExpenseTypeId
          ) {
            setIsExpenseTypesDialogOpen(open);

            if (!open) {
              resetExpenseTypeForm();
            }
          }
        }}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-[700px]")}>
          <DialogHeader className="shrink-0 border-b border-border px-4 py-4 text-left sm:px-6 sm:py-5">
            <div className="flex flex-col gap-3 pr-10 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <DialogTitle className="text-lg">
                  Reimbursement Expense Types
                </DialogTitle>

                <DialogDescription className="mt-1">
                  Create and manage the expense categories employees can select
                  when submitting reimbursement claims.
                </DialogDescription>
              </div>

              {canCreateExpenseType && (
                <Button
                  type="button"
                  size="sm"
                  className="shrink-0 cursor-pointer gap-2"
                  onClick={handleOpenCreateExpenseType}
                  disabled={expenseTypesLoading}
                >
                  <Plus className="h-4 w-4" />
                  Add Type
                </Button>
              )}
            </div>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <div className="space-y-5">
              {isExpenseTypeFormOpen && (
                <div className="rounded-xl border bg-slate-50/70 dark:bg-muted/40 p-4">
                  <div className="mb-4">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground">
                      {editingExpenseType
                        ? "Edit Expense Type"
                        : "Add Expense Type"}
                    </h3>

                    <p className="mt-1 text-xs text-slate-500 dark:text-muted-foreground">
                      {editingExpenseType
                        ? "Update the expense type details."
                        : "Create a new category employees can use for reimbursement claims."}
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div className="flex flex-col space-y-2">
                      <label
                        htmlFor="expense-type-name"
                        className="text-sm font-medium text-slate-700 dark:text-muted-foreground"
                      >
                        Name
                        <span className="ml-1 text-red-500">*</span>
                      </label>

                      <Input
                        id="expense-type-name"
                        value={expenseTypeForm.name}
                        onChange={(event) =>
                          setExpenseTypeForm((prev) => ({
                            ...prev,
                            name: event.target.value,
                          }))
                        }
                        placeholder="e.g. Travel, Food & Meals, Internet"
                        className="h-11 bg-white dark:bg-card"
                        maxLength={100}
                        disabled={isExpenseTypeSubmitting}
                      />

                      <p className="text-xs text-slate-400">
                        Maximum 100 characters.
                      </p>
                    </div>

                    <div className="flex flex-col space-y-2">
                      <label
                        htmlFor="expense-type-description"
                        className="text-sm font-medium text-slate-700 dark:text-muted-foreground"
                      >
                        Description
                        <span className="ml-1 text-xs font-normal text-slate-400">
                          (Optional)
                        </span>
                      </label>

                      <Textarea
                        id="expense-type-description"
                        value={expenseTypeForm.description}
                        onChange={(event) =>
                          setExpenseTypeForm((prev) => ({
                            ...prev,
                            description: event.target.value,
                          }))
                        }
                        placeholder="Explain what kind of expenses belong to this category..."
                        className="min-h-[90px] resize-none bg-white dark:bg-card"
                        disabled={isExpenseTypeSubmitting}
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="cursor-pointer"
                        onClick={resetExpenseTypeForm}
                        disabled={isExpenseTypeSubmitting}
                      >
                        Cancel
                      </Button>

                      <Button
                        type="button"
                        className="cursor-pointer gap-2"
                        onClick={() => void handleSaveExpenseType()}
                        disabled={isExpenseTypeSubmitting}
                      >
                        {isExpenseTypeSubmitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {editingExpenseType ? "Updating..." : "Creating..."}
                          </>
                        ) : (
                          <>
                            <Check className="h-4 w-4" />
                            {editingExpenseType ? "Update Type" : "Create Type"}
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground">
                      Available Expense Types
                    </h3>

                    <p className="mt-0.5 text-xs text-slate-500 dark:text-muted-foreground">
                      {expenseTypes.length}{" "}
                      {expenseTypes.length === 1
                        ? "expense type"
                        : "expense types"}
                    </p>
                  </div>
                </div>

                {expenseTypesLoading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 5 }).map((_, index) => (
                      <div
                        key={index}
                        className="flex items-center gap-3 rounded-xl border p-4"
                      >
                        <div className="h-9 w-9 animate-pulse rounded-lg bg-slate-200 dark:bg-muted" />
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="h-3.5 w-40 animate-pulse rounded bg-slate-200 dark:bg-muted" />
                          <div className="h-3 w-64 animate-pulse rounded bg-slate-100 dark:bg-muted" />
                        </div>
                        <div className="h-7 w-16 animate-pulse rounded-full bg-slate-200 dark:bg-muted" />
                      </div>
                    ))}
                  </div>
                ) : expenseTypes.length === 0 ? (
                  <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed px-6 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 dark:bg-muted">
                      <FileText className="h-5 w-5 text-slate-400" />
                    </div>

                    <p className="mt-3 text-sm font-medium text-slate-700 dark:text-muted-foreground">
                      No expense types yet
                    </p>

                    <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500 dark:text-muted-foreground">
                      Create your first reimbursement expense type so employees
                      can select it when submitting claims.
                    </p>

                    {canCreateExpenseType && (
                      <Button
                        type="button"
                        size="sm"
                        className="mt-4 cursor-pointer gap-2"
                        onClick={handleOpenCreateExpenseType}
                      >
                        <Plus className="h-4 w-4" />
                        Add Expense Type
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {expenseTypes.map((expenseType) => (
                      <div
                        key={expenseType.id}
                        className="flex items-center gap-3 rounded-xl border bg-white dark:bg-card p-4"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground">
                          <FileText className="h-4 w-4" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-800 dark:text-foreground">
                              {expenseType.name}
                            </p>

                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                expenseType.isActive
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                  : "border-slate-200 dark:border-border bg-slate-100 dark:bg-muted text-slate-500 dark:text-muted-foreground"
                              }`}
                            >
                              {expenseType.isActive ? "Active" : "Inactive"}
                            </span>
                          </div>

                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-500 dark:text-muted-foreground">
                            {expenseType.description ||
                              "No description provided."}
                          </p>
                        </div>

                        {(canEditExpenseType || canDeleteExpenseType) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0 cursor-pointer text-slate-500 dark:text-muted-foreground hover:text-slate-800"
                                disabled={
                                  deletingExpenseTypeId === expenseType.id ||
                                  togglingExpenseTypeId === expenseType.id
                                }
                                aria-label={`Actions for ${expenseType.name}`}
                              >
                                {deletingExpenseTypeId === expenseType.id ||
                                togglingExpenseTypeId === expenseType.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <MoreHorizontal className="h-4 w-4" />
                                )}
                              </Button>
                            </DropdownMenuTrigger>

                            <DropdownMenuContent align="end" className="w-44">
                              {canEditExpenseType && (
                                <>
                                  <DropdownMenuItem
                                    className="cursor-pointer"
                                    onClick={() =>
                                      handleOpenEditExpenseType(expenseType)
                                    }
                                  >
                                    <Pencil className="mr-2 h-4 w-4" />
                                    Edit
                                  </DropdownMenuItem>

                                  <DropdownMenuItem
                                    className="cursor-pointer"
                                    onClick={() =>
                                      void handleToggleExpenseType(expenseType)
                                    }
                                  >
                                    <PowerCircle className="mr-2 h-4 w-4" />
                                    {expenseType.isActive
                                      ? "Deactivate"
                                      : "Activate"}
                                  </DropdownMenuItem>
                                </>
                              )}

                              {canEditExpenseType && canDeleteExpenseType && (
                                <DropdownMenuSeparator />
                              )}

                              {canDeleteExpenseType && (
                                <DropdownMenuItem
                                  className="cursor-pointer text-red-600 focus:text-red-600"
                                  onClick={() =>
                                    void handleDeleteExpenseType(expenseType)
                                  }
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Delete
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-muted/30 px-4 py-3 sm:rounded-b-xl sm:px-6 sm:py-4">
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={() => setIsExpenseTypesDialogOpen(false)}
              disabled={
                isExpenseTypeSubmitting ||
                !!deletingExpenseTypeId ||
                !!togglingExpenseTypeId
              }
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================
          PAYMENT DIALOG
      ======================================================== */}

      <Dialog
        open={isPaymentDialogOpen}
        onOpenChange={(open) => {
          if (!isUpdating) setIsPaymentDialogOpen(open);
        }}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-[500px]")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Complete Reimbursement</DialogTitle>
            <DialogDescription>
              Confirm that the employee has been paid before marking this claim
              as paid.
            </DialogDescription>
          </DialogHeader>

          {selectedClaim && (
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
              <div className="rounded-xl border bg-slate-50 dark:bg-muted/40 p-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-muted-foreground">Employee</p>
                    <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-foreground">
                      {selectedClaim.employee?.name || "Unknown employee"}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-xs text-slate-500 dark:text-muted-foreground">Amount</p>
                    <p className="mt-1 text-lg font-bold text-slate-900 dark:text-foreground">
                      {formatCurrency(
                        selectedClaim.amount,
                        selectedClaim.currency,
                      )}
                    </p>
                  </div>
                </div>

                <Separator className="my-3" />

                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-muted-foreground">
                  <PaymentMethodIcon method={selectedClaim.paymentMethod} />
                  {getPaymentMethodLabel(selectedClaim.paymentMethod)}
                </div>
              </div>

              <div className="flex flex-col space-y-2">
                <label
                  htmlFor="payment-reference"
                  className="text-sm font-medium"
                >
                  Payment Reference
                  <span className="ml-1 text-red-500">*</span>
                </label>

                <Input
                  id="payment-reference"
                  value={paymentForm.paymentReference}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({
                      ...prev,
                      paymentReference: event.target.value,
                    }))
                  }
                  placeholder="e.g. UTR / transaction ID / payment reference"
                  className="h-11"
                  disabled={isUpdating}
                />
              </div>

              <div className="flex flex-col space-y-2">
                <label htmlFor="payment-notes" className="text-sm font-medium">
                  Payment Notes
                  <span className="ml-1 text-xs font-normal text-slate-400">
                    (Optional)
                  </span>
                </label>

                <Textarea
                  id="payment-notes"
                  value={paymentForm.paymentNotes}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({
                      ...prev,
                      paymentNotes: event.target.value,
                    }))
                  }
                  placeholder="Add any payment-related note..."
                  className="min-h-[90px] resize-none"
                  disabled={isUpdating}
                />
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
                <p className="text-xs leading-5 text-amber-800 dark:text-amber-200">
                  Only mark the claim as paid after the actual reimbursement has
                  been successfully transferred.
                </p>
              </div>
            </div>
          )}

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={() => setIsPaymentDialogOpen(false)}
              disabled={isUpdating}
            >
              Cancel
            </Button>

            <Button
              type="button"
              className="min-h-[44px] cursor-pointer gap-2 bg-emerald-600 text-white hover:bg-emerald-700 sm:min-h-[36px]"
              onClick={() => void handleMarkAsPaid()}
              disabled={isUpdating}
            >
              {isUpdating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Recording...
                </>
              ) : (
                <>
                  <Banknote className="h-4 w-4" />
                  Confirm Payment
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================
          REJECTION DIALOG
      ======================================================== */}

      <Dialog
        open={isRejectDialogOpen}
        onOpenChange={(open) => {
          if (!isUpdating) setIsRejectDialogOpen(open);
        }}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-[480px]")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Reject Reimbursement</DialogTitle>
            <DialogDescription>
              Provide a reason so the employee knows why the claim was rejected.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 flex-col space-y-2 overflow-y-auto px-4 py-4 sm:px-6">
            <label htmlFor="rejection-reason" className="text-sm font-medium">
              Rejection Reason
              <span className="ml-1 text-red-500">*</span>
            </label>

            <Textarea
              id="rejection-reason"
              value={rejectionReason}
              onChange={(event) => setRejectionReason(event.target.value)}
              placeholder="e.g. Receipt is missing or the expense is not eligible for reimbursement."
              className="min-h-[120px] resize-none"
              disabled={isUpdating}
            />
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={() => setIsRejectDialogOpen(false)}
              disabled={isUpdating}
            >
              Cancel
            </Button>

            <Button
              type="button"
              variant="destructive"
              className="min-h-[44px] cursor-pointer gap-2 sm:min-h-[36px]"
              onClick={() => void handleReject()}
              disabled={isUpdating}
            >
              {isUpdating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <X className="h-4 w-4" />
              )}
              Reject Claim
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ============================================================
// SUB COMPONENTS
// ============================================================

function SummaryCard({
  icon,
  title,
  value,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  value: string | number;
  description: string;
}) {
  return (
    <SurfaceCard className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {title}
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {value}
          </p>
        </div>

        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          {icon}
        </div>
      </div>

      <p className="mt-2.5 line-clamp-2 text-xs text-muted-foreground">
        {description}
      </p>
    </SurfaceCard>
  );
}

function StatusBadge({ status }: { status: ReimbursementStatus }) {
  const config = statusConfig[status];

  return (
    <Badge variant="outline" className={`font-medium ${config.className}`}>
      {status === "PAID" && <CheckCircle2 className="mr-1 h-3 w-3" />}
      {status === "APPROVED" && <Check className="mr-1 h-3 w-3" />}
      {status === "PENDING" && <Clock3 className="mr-1 h-3 w-3" />}
      {status === "REJECTED" && <X className="mr-1 h-3 w-3" />}
      {config.label}
    </Badge>
  );
}

function DetailStat({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-white dark:bg-card p-4">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-400">
        {icon}
        {label}
      </div>

      <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-foreground">{value}</p>
    </div>
  );
}

function DetailSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function InfoItem({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 break-words text-sm font-medium text-slate-700 dark:text-muted-foreground">
        {value || "—"}
      </p>
    </div>
  );
}

function TimelineItem({
  icon,
  title,
  description,
  date,
  completed,
  rejected,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  date?: string | null;
  completed: boolean;
  rejected?: boolean;
}) {
  return (
    <div className="flex gap-3">
      <div
        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          rejected
            ? "bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-300"
            : completed
              ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "bg-slate-100 dark:bg-muted text-slate-400"
        }`}
      >
        {icon}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-foreground">{title}</p>

          {date && (
            <span className="text-xs text-slate-400">
              {formatDateTime(date)}
            </span>
          )}
        </div>

        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function PaymentMethodIcon({ method }: { method: PaymentMethod }) {
  if (method === "BANK") {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground">
        <CreditCard className="h-4 w-4" />
      </div>
    );
  }

  if (method === "QR") {
    return (
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground">
        <WalletCards className="h-4 w-4" />
      </div>
    );
  }

  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground">
      <Smartphone className="h-4 w-4" />
    </div>
  );
}

function getPaymentMethodLabel(method: PaymentMethod) {
  switch (method) {
    case "BANK":
      return "Bank Account";
    case "UPI":
      return "UPI ID";
    case "QR":
      return "UPI QR Code";
    default:
      return method;
  }
}

function EmptyClaimsState() {
  return (
    <div className="flex min-h-[380px] flex-col items-center justify-center px-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 dark:bg-muted">
        <FileText className="h-5 w-5 text-slate-400" />
      </div>

      <h3 className="mt-4 text-sm font-semibold text-slate-700 dark:text-muted-foreground">
        No reimbursement claims found
      </h3>

      <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500 dark:text-muted-foreground">
        Submitted expense claims will appear here for review and payment.
      </p>
    </div>
  );
}

function ReimbursementTableLoader() {
  return (
    <div className="divide-y">
      {Array.from({ length: 7 }).map((_, index) => (
        <div key={index} className="flex items-center gap-6 px-5 py-5">
          <div className="flex flex-1 items-center gap-3">
            <div className="h-9 w-9 animate-pulse rounded-full bg-slate-200 dark:bg-muted" />
            <div className="space-y-2">
              <div className="h-3.5 w-28 animate-pulse rounded bg-slate-200 dark:bg-muted" />
              <div className="h-3 w-40 animate-pulse rounded bg-slate-100 dark:bg-muted" />
            </div>
          </div>

          <div className="w-48 space-y-2">
            <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200 dark:bg-muted" />
            <div className="h-3 w-20 animate-pulse rounded bg-slate-100 dark:bg-muted" />
          </div>

          <div className="w-24">
            <div className="h-4 w-20 animate-pulse rounded bg-slate-200 dark:bg-muted" />
          </div>

          <div className="w-28">
            <div className="h-3.5 w-20 animate-pulse rounded bg-slate-200 dark:bg-muted" />
          </div>

          <div className="w-28">
            <div className="h-3.5 w-20 animate-pulse rounded bg-slate-200 dark:bg-muted" />
          </div>

          <div className="w-24">
            <div className="h-6 w-20 animate-pulse rounded-full bg-slate-200 dark:bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}
