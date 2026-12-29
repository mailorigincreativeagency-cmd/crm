import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  IndianRupee,
  Loader2,
  Paperclip,
  QrCode,
  Receipt,
  Search,
  Send,
  Trash2,
  Upload,
  WalletCards,
  XCircle,
} from "lucide-react";

import { toast } from "sonner";

import apiClient from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  SecureReimbursementImage,
  openSecureReimbursementFile,
} from "./utils/reimbursementFiles";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

type PaymentMethod = "BANK" | "UPI" | "QR";
type ClaimStatus = "PENDING" | "APPROVED" | "REJECTED" | "PAID";
type Currency = "INR" | "USD" | "EUR";

interface ExpenseType {
  id: string;
  name: string;
  description?: string | null;
  isActive: boolean;
}

interface LocalAttachment {
  id: string;
  file: File;
  previewUrl: string | null;
}

interface ReimbursementAttachment {
  id: string;
  name: string;
  url: string;
  type: string;
  size?: number | null;
  attachmentType?: string;
}

interface BankDetails {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
}

interface ReimbursementActor {
  id: string;
  name: string;
}

interface ReimbursementClaim {
  id: string;
  claimNumber: string;
  employee?: {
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
    description?: string | null;
  };
  amount: number;
  currency: Currency | string;
  expenseDate: string;
  submittedAt: string;
  paymentMethod: PaymentMethod;
  upiId?: string | null;
  bankDetails?: BankDetails | null;
  qrCodeUrl?: string | null;
  attachments: ReimbursementAttachment[];
  additionalNotes?: string | null;
  status: ClaimStatus;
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

interface ApiErrorShape {
  response?: {
    data?: {
      error?: string;
      message?: string;
    };
  };
  message?: string;
}

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_NOTES_LENGTH = 2000;
const SUPPORTED_CURRENCIES: Currency[] = ["INR", "USD", "EUR"];

const statusConfig: Record<
  ClaimStatus,
  { label: string; className: string; icon: typeof Clock3 }
> = {
  PENDING: {
    label: "Pending",
    className: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
    icon: Clock3,
  },
  APPROVED: {
    label: "Approved",
    className: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300",
    icon: FileCheck2,
  },
  REJECTED: {
    label: "Rejected",
    className: "border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300",
    icon: XCircle,
  },
  PAID: {
    label: "Paid",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
    icon: CheckCircle2,
  },
};

function getErrorMessage(error: unknown, fallback: string) {
  const value = error as ApiErrorShape;

  return (
    value.response?.data?.error ||
    value.response?.data?.message ||
    value.message ||
    fallback
  );
}

function getTodayInputValue() {
  const now = new Date();
  const offset = now.getTimezoneOffset();

  return new Date(now.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

function formatCurrency(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${Number(amount || 0).toFixed(2)}`;
  }
}

function formatDate(value?: string | null) {
  if (!value) return "—";

  try {
    const dateOnly = value.slice(0, 10);
    const date = new Date(`${dateOnly}T00:00:00`);

    if (Number.isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return "—";
  }
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";

  try {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "—";
  }
}

function formatFileSize(bytes?: number | null) {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function maskAccountNumber(value?: string | null) {
  if (!value) return "—";
  if (value.length <= 4) return value;
  return `•••• ${value.slice(-4)}`;
}

function normalizeExpenseType(value: any): ExpenseType {
  return {
    id: String(value?.id ?? ""),
    name: String(value?.name ?? "Unnamed expense type"),
    description: value?.description ?? null,
    isActive: value?.isActive !== false,
  };
}

function normalizeAttachment(value: any): ReimbursementAttachment {
  return {
    id: String(value?.id ?? crypto.randomUUID()),
    name: String(value?.name ?? "Attachment"),
    url: String(value?.url ?? ""),
    type: String(value?.type ?? value?.mimeType ?? "application/octet-stream"),
    size: value?.size == null ? null : Number(value.size),
    attachmentType: value?.attachmentType,
  };
}

function normalizeClaim(value: any): ReimbursementClaim {
  const status: ClaimStatus =
    value?.status === "APPROVED" ||
    value?.status === "REJECTED" ||
    value?.status === "PAID"
      ? value.status
      : "PENDING";

  const paymentMethod: PaymentMethod =
    value?.paymentMethod === "BANK" || value?.paymentMethod === "QR"
      ? value.paymentMethod
      : "UPI";

  const currency = String(value?.currency ?? "INR").toUpperCase();

  return {
    id: String(value?.id ?? ""),
    claimNumber: String(value?.claimNumber ?? "—"),
    employee: value?.employee
      ? {
          id: String(value.employee.id ?? ""),
          name: String(value.employee.name ?? "Unknown employee"),
          email: String(value.employee.email ?? ""),
          avatar: value.employee.avatar ?? null,
        }
      : undefined,
    title: String(value?.title ?? "Untitled claim"),
    description: String(value?.description ?? ""),
    expenseType: {
      id: String(value?.expenseType?.id ?? ""),
      name: String(value?.expenseType?.name ?? "Unknown"),
      description: value?.expenseType?.description ?? null,
    },
    amount: Number.isFinite(Number(value?.amount)) ? Number(value.amount) : 0,
    currency,
    expenseDate: String(value?.expenseDate ?? ""),
    submittedAt: String(value?.submittedAt ?? ""),
    paymentMethod,
    upiId: value?.upiId ?? null,
    bankDetails: value?.bankDetails
      ? {
          accountHolderName: String(value.bankDetails.accountHolderName ?? ""),
          bankName: String(value.bankDetails.bankName ?? ""),
          accountNumber: String(value.bankDetails.accountNumber ?? ""),
          ifsc: String(value.bankDetails.ifsc ?? ""),
        }
      : null,
    qrCodeUrl: value?.qrCodeUrl ?? null,
    attachments: Array.isArray(value?.attachments)
      ? value.attachments.map(normalizeAttachment)
      : [],
    additionalNotes: value?.additionalNotes ?? null,
    status,
    rejectionReason: value?.rejectionReason ?? null,
    approvedBy: value?.approvedBy
      ? {
          id: String(value.approvedBy.id ?? ""),
          name: String(value.approvedBy.name ?? ""),
        }
      : null,
    approvedAt: value?.approvedAt ?? null,
    rejectedBy: value?.rejectedBy
      ? {
          id: String(value.rejectedBy.id ?? ""),
          name: String(value.rejectedBy.name ?? ""),
        }
      : null,
    rejectedAt: value?.rejectedAt ?? null,
    paidBy: value?.paidBy
      ? {
          id: String(value.paidBy.id ?? ""),
          name: String(value.paidBy.name ?? ""),
        }
      : null,
    paidAt: value?.paidAt ?? null,
    paymentReference: value?.paymentReference ?? null,
    paymentNotes: value?.paymentNotes ?? null,
  };
}

function extractArray<T>(value: any): T[] {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.claims)) return value.claims;
  if (Array.isArray(value?.expenseTypes)) return value.expenseTypes;
  if (Array.isArray(value?.data)) return value.data;
  return [];
}

export default function ClaimReimbursement() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const qrCodeInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [expenseType, setExpenseType] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("INR");
  const [expenseDate, setExpenseDate] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");

  const [upiId, setUpiId] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");

  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [qrCodeFile, setQrCodeFile] = useState<LocalAttachment | null>(null);
  const [additionalNotes, setAdditionalNotes] = useState("");

  const [claims, setClaims] = useState<ReimbursementClaim[]>([]);
  const [expenseTypes, setExpenseTypes] = useState<ExpenseType[]>([]);
  const [claimsLoading, setClaimsLoading] = useState(false);
  const [claimsError, setClaimsError] = useState<string | null>(null);
  const [expenseTypesLoading, setExpenseTypesLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<"submit" | "claims">("submit");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | ClaimStatus>("ALL");
  const [selectedClaim, setSelectedClaim] = useState<ReimbursementClaim | null>(
    null,
  );
  const [detailsLoading, setDetailsLoading] = useState(false);

  const activeExpenseTypes = useMemo(
    () => expenseTypes.filter((item) => item.isActive),
    [expenseTypes],
  );

  const selectedExpenseType = useMemo(
    () => expenseTypes.find((item) => item.id === expenseType),
    [expenseType, expenseTypes],
  );

  const filteredClaims = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return claims.filter((claim) => {
      const matchesStatus =
        statusFilter === "ALL" || claim.status === statusFilter;

      if (!matchesStatus) return false;
      if (!query) return true;

      return (
        claim.claimNumber.toLowerCase().includes(query) ||
        claim.title.toLowerCase().includes(query) ||
        claim.expenseType.name.toLowerCase().includes(query)
      );
    });
  }, [claims, searchQuery, statusFilter]);

  const claimStats = useMemo(
    () => ({
      total: claims.length,
      pending: claims.filter((claim) => claim.status === "PENDING").length,
      approved: claims.filter((claim) => claim.status === "APPROVED").length,
      paid: claims.filter((claim) => claim.status === "PAID").length,
      rejected: claims.filter((claim) => claim.status === "REJECTED").length,
    }),
    [claims],
  );

  const revokePreviewUrl = (url: string | null) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    previewUrlsRef.current.delete(url);
  };

  const resetForm = () => {
    setTitle("");
    setDescription("");
    setExpenseType("");
    setAmount("");
    setCurrency("INR");
    setExpenseDate("");
    setPaymentMethod("UPI");
    setUpiId("");
    setAccountHolderName("");
    setBankName("");
    setAccountNumber("");
    setIfsc("");
    setAdditionalNotes("");

    attachments.forEach((attachment) =>
      revokePreviewUrl(attachment.previewUrl),
    );
    setAttachments([]);

    if (qrCodeFile) revokePreviewUrl(qrCodeFile.previewUrl);
    setQrCodeFile(null);

    if (fileInputRef.current) fileInputRef.current.value = "";
    if (qrCodeInputRef.current) qrCodeInputRef.current.value = "";
  };

  const fetchClaims = async () => {
    setClaimsLoading(true);
    setClaimsError(null);

    try {
      const response = await apiClient.get("/reimbursements");

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to load reimbursement claims.",
        );
      }

      setClaims(extractArray<any>(response.data.data).map(normalizeClaim));
    } catch (error) {
      const message = getErrorMessage(
        error,
        "Failed to load your reimbursement claims.",
      );

      console.error("Failed to fetch reimbursement claims:", error);
      setClaimsError(message);
      toast.error(message);
    } finally {
      setClaimsLoading(false);
    }
  };

  const fetchExpenseTypes = async () => {
    setExpenseTypesLoading(true);

    try {
      const response = await apiClient.get("/reimbursements/expense-types", {
        params: { activeOnly: true },
      });

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to load expense types.",
        );
      }

      setExpenseTypes(
        extractArray<any>(response.data.data)
          .map(normalizeExpenseType)
          .filter((item) => item.id),
      );
    } catch (error) {
      console.error("Failed to fetch reimbursement expense types:", error);
      toast.error(
        getErrorMessage(error, "Failed to load reimbursement expense types."),
      );
    } finally {
      setExpenseTypesLoading(false);
    }
  };

  useEffect(() => {
    void Promise.all([fetchClaims(), fetchExpenseTypes()]);
  }, []);

  useEffect(() => {
    if (!expenseType && activeExpenseTypes.length === 1) {
      setExpenseType(activeExpenseTypes[0].id);
    }
  }, [activeExpenseTypes, expenseType]);

  useEffect(() => {
    return () => {
      previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      previewUrlsRef.current.clear();
    };
  }, []);

  const addFiles = (fileList: FileList | null) => {
    if (!fileList) return;

    const incoming = Array.from(fileList);
    const existingKeys = new Set(
      attachments.map((item) => `${item.file.name}::${item.file.size}`),
    );
    const newAttachments: LocalAttachment[] = [];

    for (const file of incoming) {
      if (attachments.length + newAttachments.length >= MAX_FILES) {
        toast.error(`You can upload up to ${MAX_FILES} receipt/proof files.`);
        break;
      }

      const validType =
        file.type.startsWith("image/") || file.type === "application/pdf";

      if (!validType) {
        toast.error(
          `${file.name} is not supported. Please upload an image or PDF.`,
        );
        continue;
      }

      if (file.size <= 0) {
        toast.error(`${file.name} is empty and cannot be uploaded.`);
        continue;
      }

      if (file.size > MAX_FILE_SIZE) {
        toast.error(`${file.name} exceeds the 10 MB limit.`);
        continue;
      }

      const key = `${file.name}::${file.size}`;

      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      const previewUrl = file.type.startsWith("image/")
        ? URL.createObjectURL(file)
        : null;

      if (previewUrl) previewUrlsRef.current.add(previewUrl);

      newAttachments.push({
        id: `${Date.now()}-${Math.random()}-${file.name}`,
        file,
        previewUrl,
      });
    }

    if (newAttachments.length) {
      setAttachments((previous) => [...previous, ...newAttachments]);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((previous) => {
      const item = previous.find((attachment) => attachment.id === id);
      if (item) revokePreviewUrl(item.previewUrl);
      return previous.filter((attachment) => attachment.id !== id);
    });
  };

  const handleQrCodeFile = (file?: File) => {
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("QR code must be an image file.");
      return;
    }

    if (file.size <= 0) {
      toast.error("The selected QR code file is empty.");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      toast.error("QR code image exceeds the 10 MB limit.");
      return;
    }

    if (qrCodeFile) revokePreviewUrl(qrCodeFile.previewUrl);

    const previewUrl = URL.createObjectURL(file);
    previewUrlsRef.current.add(previewUrl);

    setQrCodeFile({
      id: `${Date.now()}-${Math.random()}-${file.name}`,
      file,
      previewUrl,
    });
  };

  const removeQrCodeFile = () => {
    if (qrCodeFile) revokePreviewUrl(qrCodeFile.previewUrl);
    setQrCodeFile(null);
    if (qrCodeInputRef.current) qrCodeInputRef.current.value = "";
  };

  const validateForm = () => {
    if (!title.trim()) {
      toast.error("Please enter an expense title.");
      return false;
    }

    if (title.trim().length > MAX_TITLE_LENGTH) {
      toast.error(
        `Expense title cannot exceed ${MAX_TITLE_LENGTH} characters.`,
      );
      return false;
    }

    if (!expenseType) {
      toast.error("Please select an expense type.");
      return false;
    }

    if (!activeExpenseTypes.some((item) => item.id === expenseType)) {
      toast.error("Please select a valid active expense type.");
      return false;
    }

    const numericAmount = Number(amount);

    if (!amount || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Please enter a valid expense amount.");
      return false;
    }

    if (numericAmount > 999999999999.99) {
      toast.error("Expense amount is too large.");
      return false;
    }

    if (!SUPPORTED_CURRENCIES.includes(currency)) {
      toast.error("Please select a supported currency.");
      return false;
    }

    if (!expenseDate) {
      toast.error("Please select the expense date.");
      return false;
    }

    if (expenseDate > getTodayInputValue()) {
      toast.error("Expense date cannot be in the future.");
      return false;
    }

    if (!description.trim()) {
      toast.error("Please provide a description.");
      return false;
    }

    if (description.trim().length > MAX_DESCRIPTION_LENGTH) {
      toast.error(
        `Description cannot exceed ${MAX_DESCRIPTION_LENGTH} characters.`,
      );
      return false;
    }

    if (attachments.length === 0) {
      toast.error("Please attach at least one receipt or proof.");
      return false;
    }

    if (paymentMethod === "UPI") {
      const value = upiId.trim();

      if (!value) {
        toast.error("Please enter your UPI ID.");
        return false;
      }

      if (!/^[^\s@]+@[^\s@]+$/.test(value)) {
        toast.error("Please enter a valid UPI ID.");
        return false;
      }
    }

    if (paymentMethod === "BANK") {
      if (
        !accountHolderName.trim() ||
        !bankName.trim() ||
        !accountNumber.trim() ||
        !ifsc.trim()
      ) {
        toast.error("Please complete all bank account details.");
        return false;
      }

      if (!/^[0-9]{4,34}$/.test(accountNumber.trim())) {
        toast.error("Please enter a valid bank account number.");
        return false;
      }

      if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(ifsc.trim())) {
        toast.error("Please enter a valid IFSC code.");
        return false;
      }
    }

    if (paymentMethod === "QR" && !qrCodeFile) {
      toast.error("Please upload your UPI QR code.");
      return false;
    }

    if (additionalNotes.trim().length > MAX_NOTES_LENGTH) {
      toast.error(
        `Additional notes cannot exceed ${MAX_NOTES_LENGTH} characters.`,
      );
      return false;
    }

    return true;
  };

  const handleSubmit = async () => {
    if (isSubmitting || !validateForm()) return;

    setIsSubmitting(true);

    try {
      const formData = new FormData();

      formData.append("title", title.trim());
      formData.append("description", description.trim());
      formData.append("expenseTypeId", expenseType);
      formData.append("amount", amount);
      formData.append("currency", currency);
      formData.append("expenseDate", expenseDate);
      formData.append("paymentMethod", paymentMethod);

      if (paymentMethod === "UPI") {
        formData.append("upiId", upiId.trim());
      }

      if (paymentMethod === "BANK") {
        formData.append(
          "bankDetails",
          JSON.stringify({
            accountHolderName: accountHolderName.trim(),
            bankName: bankName.trim(),
            accountNumber: accountNumber.trim(),
            ifsc: ifsc.trim().toUpperCase(),
          }),
        );
      }

      if (additionalNotes.trim()) {
        formData.append("additionalNotes", additionalNotes.trim());
      }

      const uploadAttachments = [...attachments];

      /*
       * Current backend compatibility:
       * The service validates QR claims by requiring at least one image in
       * `attachments`, while the controller separately accepts `qrCode`.
       * Reuse the selected QR image as a proof attachment only when there is
       * no other image already attached.
       */
      if (paymentMethod === "QR" && qrCodeFile) {
        const hasImageAttachment = uploadAttachments.some((attachment) =>
          attachment.file.type.startsWith("image/"),
        );

        if (!hasImageAttachment) {
          if (uploadAttachments.length >= MAX_FILES) {
            throw new Error(
              `QR payment requires an image attachment. Remove one proof file so the QR image can also be included (maximum ${MAX_FILES} attachments).`,
            );
          }

          uploadAttachments.push(qrCodeFile);
        }

        formData.append("qrCode", qrCodeFile.file);
      }

      uploadAttachments.forEach((attachment) => {
        formData.append("attachments", attachment.file);
      });

      const response = await apiClient.post("/reimbursements", formData);

      console.log("========== FRONTEND UPLOAD DEBUG ==========");

      console.log(
        [...formData.entries()].map(([key, value]) => ({
          key,
          value:
            value instanceof File
              ? {
                  type: "File",
                  name: value.name,
                  mimeType: value.type,
                  size: value.size,
                }
              : value,
        })),
      );

      console.log("===========================================");

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to submit reimbursement claim.",
        );
      }

      toast.success(
        response.data.message || "Reimbursement claim submitted successfully.",
      );

      resetForm();
      await fetchClaims();
      setActiveTab("claims");
    } catch (error) {
      console.error("Failed to submit reimbursement claim:", error);
      toast.error(
        getErrorMessage(error, "Failed to submit reimbursement claim."),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenClaim = async (claim: ReimbursementClaim) => {
    setSelectedClaim(claim);
    setDetailsLoading(true);

    try {
      const response = await apiClient.get(`/reimbursements/${claim.id}`);

      if (!response.data?.success) {
        throw new Error(
          response.data?.error || "Failed to load claim details.",
        );
      }

      setSelectedClaim(normalizeClaim(response.data.data));
    } catch (error) {
      console.error("Failed to load reimbursement claim:", error);
      toast.error(getErrorMessage(error, "Failed to load claim details."));
    } finally {
      setDetailsLoading(false);
    }
  };

  const openAttachment = (attachment: ReimbursementAttachment) => {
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

  const selectedStatus = selectedClaim
    ? statusConfig[selectedClaim.status]
    : null;
  const SelectedStatusIcon = selectedStatus?.icon;

  return (
    <div className="min-h-screen">
      <div className="mx-auto w-full max-w-6xl py-6">
        {/* HEADER */}
        <div className="mb-6 flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300">
            <Receipt className="h-5 w-5" />
          </div>

          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-foreground">
              Claim Reimbursement
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-muted-foreground">
              Submit business expenses and track every reimbursement claim in
              one place.
            </p>
          </div>
        </div>

        {/* TABS */}
        <div className="mb-6 flex w-full rounded-xl border bg-white dark:bg-card p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setActiveTab("submit")}
            className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
              activeTab === "submit"
                ? "bg-violet-600 text-white shadow-sm hover:bg-violet-700"
                : "text-slate-600 dark:text-muted-foreground hover:bg-slate-100 dark:hover:bg-muted hover:text-slate-900"
            }`}
          >
            <Receipt className="h-4 w-4" />
            Submit Claim
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("claims")}
            className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
              activeTab === "claims"
                ? "bg-violet-600 text-white shadow-sm hover:bg-violet-700"
                : "text-slate-600 dark:text-muted-foreground hover:bg-slate-100 dark:hover:bg-muted hover:text-slate-900"
            }`}
          >
            <FileText className="h-4 w-4" />
            My Claims
            <span
              className={`min-w-5 rounded-full px-1.5 py-0.5 text-center text-[11px] ${
                activeTab === "claims"
                  ? "bg-white/15 text-white"
                  : "bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground"
              }`}
            >
              {claimStats.total}
            </span>
          </button>
        </div>

        {/* SUBMIT TAB */}
        {activeTab === "submit" ? (
          <section className="overflow-hidden rounded-2xl border bg-white dark:bg-card shadow-sm">
            <div className="border-b px-6 py-5">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-slate-500 dark:text-muted-foreground" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-foreground">
                  Expense Details
                </h2>
              </div>
              <p className="mt-1 text-sm text-slate-500 dark:text-muted-foreground">
                Provide the details of the expense you want to claim.
              </p>
            </div>

            <div className="space-y-8 p-6">
              {/* BASIC INFORMATION */}
              <section className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="expense-title">
                    Expense Title <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="expense-title"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="e.g. Client dinner, taxi to office, hotel stay"
                    className="h-11"
                    maxLength={MAX_TITLE_LENGTH}
                    disabled={isSubmitting}
                  />
                  <div className="flex justify-end text-xs text-slate-400">
                    {title.length}/{MAX_TITLE_LENGTH}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>
                      Expense Type <span className="text-red-500">*</span>
                    </Label>
                    <Select
                      value={expenseType}
                      onValueChange={setExpenseType}
                      disabled={isSubmitting || expenseTypesLoading}
                    >
                      <SelectTrigger className="h-11 w-full">
                        <SelectValue
                          placeholder={
                            expenseTypesLoading
                              ? "Loading expense types..."
                              : "Select expense type"
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {activeExpenseTypes.length === 0 ? (
                          <SelectItem value="__none" disabled>
                            No active expense types available
                          </SelectItem>
                        ) : (
                          activeExpenseTypes.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.name}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                    {selectedExpenseType?.description && (
                      <p className="text-xs leading-5 text-slate-500 dark:text-muted-foreground">
                        {selectedExpenseType.description}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="expense-amount">
                      Expense Amount <span className="text-red-500">*</span>
                    </Label>
                    <div className="flex">
                      <Select
                        value={currency}
                        onValueChange={(value) =>
                          setCurrency(value as Currency)
                        }
                        disabled={isSubmitting}
                      >
                        <SelectTrigger className="h-11 w-[105px] rounded-r-none border-r-0 bg-slate-50 dark:bg-muted/40">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="INR">₹ INR</SelectItem>
                          <SelectItem value="USD">$ USD</SelectItem>
                          <SelectItem value="EUR">€ EUR</SelectItem>
                        </SelectContent>
                      </Select>

                      <div className="relative flex-1">
                        {currency === "INR" && (
                          <IndianRupee className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        )}
                        <Input
                          id="expense-amount"
                          type="number"
                          min="0"
                          step="0.01"
                          value={amount}
                          onChange={(event) => setAmount(event.target.value)}
                          placeholder="0.00"
                          className={`h-11 rounded-l-none ${
                            currency === "INR" ? "pl-9" : ""
                          }`}
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-muted-foreground">
                      Enter the total amount you paid.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="expense-date">
                    Expense Date <span className="text-red-500">*</span>
                  </Label>
                  <div className="relative">
                    <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="expense-date"
                      type="date"
                      value={expenseDate}
                      max={getTodayInputValue()}
                      onChange={(event) => setExpenseDate(event.target.value)}
                      className="h-11 pl-10"
                      disabled={isSubmitting}
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-muted-foreground">
                    Select the date when the expense occurred.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="expense-description">
                    Description <span className="text-red-500">*</span>
                  </Label>
                  <Textarea
                    id="expense-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Explain what this expense was for and provide useful context..."
                    className="min-h-[130px] resize-y"
                    maxLength={MAX_DESCRIPTION_LENGTH}
                    disabled={isSubmitting}
                  />
                  <div className="flex justify-end text-xs text-slate-400">
                    {description.length}/{MAX_DESCRIPTION_LENGTH}
                  </div>
                </div>
              </section>

              <Separator />

              {/* RECEIPTS */}
              <section className="space-y-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Paperclip className="h-4 w-4 text-slate-500 dark:text-muted-foreground" />
                    <h2 className="text-base font-semibold text-slate-900 dark:text-foreground">
                      Receipt / Proof <span className="text-red-500">*</span>
                    </h2>
                  </div>
                  <p className="mt-1 text-sm text-slate-500 dark:text-muted-foreground">
                    Upload receipts, invoices, payment screenshots or other
                    supporting documents.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf,application/pdf"
                  multiple
                  className="hidden"
                  disabled={isSubmitting}
                  onChange={(event) => {
                    addFiles(event.target.files);
                    event.target.value = "";
                  }}
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isSubmitting}
                  className="group flex w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 dark:border-border bg-slate-50/70 dark:bg-muted/40 px-6 py-9 text-center transition-colors hover:border-violet-300 hover:bg-violet-50/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white dark:bg-card shadow-sm ring-1 ring-slate-200 transition-transform group-hover:scale-105">
                    <Upload className="h-5 w-5 text-slate-500 dark:text-muted-foreground" />
                  </div>
                  <p className="text-sm font-medium text-slate-700 dark:text-muted-foreground">
                    Click to upload your proof
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-muted-foreground">
                    PNG, JPG, WEBP or PDF • Max 10 MB per file • Up to 5 files
                  </p>
                </button>

                {attachments.length > 0 && (
                  <div className="space-y-2">
                    {attachments.map((attachment) => {
                      const isImage = attachment.file.type.startsWith("image/");

                      return (
                        <div
                          key={attachment.id}
                          className="flex items-center gap-3 rounded-xl border bg-white dark:bg-card p-3"
                        >
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-muted">
                            {isImage && attachment.previewUrl ? (
                              <img
                                src={attachment.previewUrl}
                                alt={attachment.file.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <FileText className="h-5 w-5 text-slate-400" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-slate-700 dark:text-muted-foreground">
                              {attachment.file.name}
                            </p>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                              {isImage ? (
                                <ImageIcon className="h-3 w-3" />
                              ) : (
                                <FileText className="h-3 w-3" />
                              )}
                              <span>
                                {formatFileSize(attachment.file.size)}
                              </span>
                            </div>
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeAttachment(attachment.id)}
                            disabled={isSubmitting}
                            className="h-8 w-8 shrink-0 cursor-pointer text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            title="Remove attachment"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <Separator />

              {/* PAYMENT METHOD */}
              <section className="space-y-5">
                <div>
                  <div className="flex items-center gap-2">
                    <WalletCards className="h-4 w-4 text-slate-500 dark:text-muted-foreground" />
                    <h2 className="text-base font-semibold text-slate-900 dark:text-foreground">
                      Reimbursement Method
                    </h2>
                  </div>
                  <p className="mt-1 text-sm text-slate-500 dark:text-muted-foreground">
                    Choose where you want to receive the reimbursement.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {[
                    {
                      method: "BANK" as const,
                      label: "Bank Account",
                      description:
                        "Receive the amount directly in your bank account.",
                      icon: Banknote,
                    },
                    {
                      method: "UPI" as const,
                      label: "UPI ID",
                      description:
                        "Receive the reimbursement through your UPI ID.",
                      icon: QrCode,
                    },
                    {
                      method: "QR" as const,
                      label: "QR Code",
                      description: "Upload your UPI QR code for payment.",
                      icon: QrCode,
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = paymentMethod === item.method;

                    return (
                      <button
                        key={item.method}
                        type="button"
                        onClick={() => setPaymentMethod(item.method)}
                        disabled={isSubmitting}
                        className={`cursor-pointer rounded-xl border p-4 text-left transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
                          active
                            ? "border-violet-500 bg-violet-50/60 ring-1 ring-violet-500 dark:bg-violet-950/40"
                            : "border-slate-200 dark:border-border bg-white dark:bg-card hover:border-slate-300 hover:bg-slate-50 dark:hover:bg-muted"
                        }`}
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 dark:bg-muted">
                            <Icon className="h-4 w-4 text-slate-600 dark:text-muted-foreground" />
                          </div>
                          {active && (
                            <CheckCircle2 className="h-4 w-4 text-violet-600" />
                          )}
                        </div>
                        <p className="mt-3 text-sm font-semibold">
                          {item.label}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-muted-foreground">
                          {item.description}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-xl border bg-slate-50/70 dark:bg-muted/40 p-4">
                  {paymentMethod === "UPI" && (
                    <div className="space-y-2">
                      <Label htmlFor="upi-id">
                        UPI ID <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        id="upi-id"
                        value={upiId}
                        onChange={(event) => setUpiId(event.target.value)}
                        placeholder="example@upi"
                        className="h-11 bg-white dark:bg-card"
                        disabled={isSubmitting}
                      />
                      <p className="text-xs text-slate-500 dark:text-muted-foreground">
                        Make sure the UPI ID is correct before submitting.
                      </p>
                    </div>
                  )}

                  {paymentMethod === "BANK" && (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="account-holder">
                          Account Holder Name{" "}
                          <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="account-holder"
                          value={accountHolderName}
                          onChange={(event) =>
                            setAccountHolderName(event.target.value)
                          }
                          placeholder="Full name"
                          className="h-11 bg-white dark:bg-card"
                          disabled={isSubmitting}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="bank-name">
                          Bank Name <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="bank-name"
                          value={bankName}
                          onChange={(event) => setBankName(event.target.value)}
                          placeholder="e.g. HDFC Bank"
                          className="h-11 bg-white dark:bg-card"
                          disabled={isSubmitting}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="account-number">
                          Account Number <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="account-number"
                          value={accountNumber}
                          onChange={(event) =>
                            setAccountNumber(
                              event.target.value.replace(/\D/g, ""),
                            )
                          }
                          placeholder="Enter account number"
                          inputMode="numeric"
                          maxLength={34}
                          className="h-11 bg-white dark:bg-card"
                          disabled={isSubmitting}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="ifsc">
                          IFSC Code <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="ifsc"
                          value={ifsc}
                          onChange={(event) =>
                            setIfsc(event.target.value.toUpperCase())
                          }
                          placeholder="HDFC0001234"
                          maxLength={11}
                          className="h-11 bg-white dark:bg-card uppercase"
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                  )}

                  {paymentMethod === "QR" && (
                    <div className="space-y-3">
                      <input
                        ref={qrCodeInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={isSubmitting}
                        onChange={(event) => {
                          handleQrCodeFile(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />

                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white dark:bg-card ring-1 ring-slate-200">
                          <QrCode className="h-5 w-5 text-slate-600 dark:text-muted-foreground" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-slate-700 dark:text-muted-foreground">
                            Upload your UPI QR code{" "}
                            <span className="text-red-500">*</span>
                          </p>
                          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-muted-foreground">
                            This QR image will be used for the reimbursement
                            payment. If you do not upload another image proof,
                            the QR image will also be included in the claim's
                            proof attachments.
                          </p>
                        </div>
                      </div>

                      {!qrCodeFile ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="cursor-pointer gap-2"
                          onClick={() => qrCodeInputRef.current?.click()}
                          disabled={isSubmitting}
                        >
                          <Upload className="h-4 w-4" />
                          Choose QR Image
                        </Button>
                      ) : (
                        <div className="flex items-center gap-3 rounded-xl border bg-white dark:bg-card p-3">
                          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-muted">
                            {qrCodeFile.previewUrl && (
                              <img
                                src={qrCodeFile.previewUrl}
                                alt="UPI QR code"
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-slate-700 dark:text-muted-foreground">
                              {qrCodeFile.file.name}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-400">
                              {formatFileSize(qrCodeFile.file.size)}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={removeQrCodeFile}
                            disabled={isSubmitting}
                            className="h-8 w-8 cursor-pointer text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            title="Remove QR code"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <Separator />

              {/* NOTES */}
              <section className="space-y-2">
                <Label htmlFor="additional-notes">
                  Additional Notes{" "}
                  <span className="text-xs font-normal text-slate-400">
                    (optional)
                  </span>
                </Label>
                <Textarea
                  id="additional-notes"
                  value={additionalNotes}
                  onChange={(event) => setAdditionalNotes(event.target.value)}
                  placeholder="Add anything the reviewer should know about this expense..."
                  className="min-h-[100px] resize-y"
                  maxLength={MAX_NOTES_LENGTH}
                  disabled={isSubmitting}
                />
                <div className="flex justify-end text-xs text-slate-400">
                  {additionalNotes.length}/{MAX_NOTES_LENGTH}
                </div>
              </section>

              {/* FORM FOOTER */}
              <div className="flex flex-col-reverse gap-3 border-t pt-6 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-500 dark:text-muted-foreground">
                  Your claim will be sent for approval after submission.
                </p>
                <div className="flex justify-end gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="cursor-pointer"
                    disabled={isSubmitting}
                    onClick={resetForm}
                  >
                    Reset
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleSubmit()}
                    disabled={
                      isSubmitting ||
                      expenseTypesLoading ||
                      activeExpenseTypes.length === 0
                    }
                    className="cursor-pointer gap-2 bg-violet-600 hover:bg-violet-700 text-white sm:min-w-[170px]"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        Submit Claim
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </section>
        ) : (
          /* MY CLAIMS */
          <section className="space-y-6 rounded-2xl border bg-white dark:bg-card p-5 shadow-sm sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-slate-500 dark:text-muted-foreground" />
                  <h2 className="text-base font-semibold text-slate-900 dark:text-foreground">
                    My Claims
                  </h2>
                </div>
                <p className="mt-1 text-sm text-slate-500 dark:text-muted-foreground">
                  Track every reimbursement claim you have submitted.
                </p>
              </div>

              <Button
                type="button"
                className="cursor-pointer gap-2 bg-violet-600 hover:bg-violet-700 text-white"
                onClick={() => setActiveTab("submit")}
              >
                <Receipt className="h-4 w-4" />
                Submit New Claim
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[
                { label: "Total", value: claimStats.total },
                { label: "Pending", value: claimStats.pending },
                { label: "Approved", value: claimStats.approved },
                { label: "Paid", value: claimStats.paid },
                { label: "Rejected", value: claimStats.rejected },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border bg-slate-50/70 dark:bg-muted/40 p-4"
                >
                  <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">
                    {item.label}
                  </p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-foreground">
                    {item.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="relative w-full md:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search by claim, title or type..."
                  className="h-10 pl-9"
                />
              </div>

              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as "ALL" | ClaimStatus)
                }
              >
                <SelectTrigger className="h-10 w-full md:w-[170px]">
                  <SelectValue placeholder="Filter by status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  <SelectItem value="PENDING">Pending</SelectItem>
                  <SelectItem value="APPROVED">Approved</SelectItem>
                  <SelectItem value="PAID">Paid</SelectItem>
                  <SelectItem value="REJECTED">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="overflow-hidden rounded-xl border">
              {claimsLoading ? (
                <div className="flex min-h-[300px] items-center justify-center">
                  <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-muted-foreground">
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <p className="text-sm">Loading your claims...</p>
                  </div>
                </div>
              ) : claimsError && claims.length === 0 ? (
                <div className="flex min-h-[300px] flex-col items-center justify-center px-6 text-center">
                  <FileText className="h-8 w-8 text-slate-300" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-muted-foreground">
                    Unable to load claims
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-muted-foreground">
                    {claimsError}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-4 cursor-pointer"
                    onClick={() => void fetchClaims()}
                  >
                    Try Again
                  </Button>
                </div>
              ) : filteredClaims.length === 0 ? (
                <div className="flex min-h-[280px] flex-col items-center justify-center px-6 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 dark:bg-muted">
                    <FileText className="h-5 w-5 text-slate-400" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-muted-foreground">
                    No claims found
                  </p>
                  <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500 dark:text-muted-foreground">
                    {claims.length
                      ? "Try changing your search or status filter."
                      : "You have not submitted any reimbursement claims yet."}
                  </p>
                  {!claims.length && (
                    <Button
                      type="button"
                      className="mt-4 cursor-pointer bg-violet-600 hover:bg-violet-700 text-white"
                      onClick={() => setActiveTab("submit")}
                    >
                      Submit your first claim
                    </Button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="border-b bg-slate-50/80 dark:bg-muted/40 text-left">
                      <tr>
                        <th className="px-4 py-3 font-medium text-slate-600 dark:text-muted-foreground">
                          Claim
                        </th>
                        <th className="px-4 py-3 font-medium text-slate-600 dark:text-muted-foreground">
                          Type
                        </th>
                        <th className="px-4 py-3 font-medium text-slate-600 dark:text-muted-foreground">
                          Amount
                        </th>
                        <th className="px-4 py-3 font-medium text-slate-600 dark:text-muted-foreground">
                          Expense Date
                        </th>
                        <th className="px-4 py-3 font-medium text-slate-600 dark:text-muted-foreground">
                          Status
                        </th>
                        <th className="px-4 py-3 text-right font-medium text-slate-600 dark:text-muted-foreground">
                          Action
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y">
                      {filteredClaims.map((claim) => {
                        const config = statusConfig[claim.status];
                        const Icon = config.icon;

                        return (
                          <tr key={claim.id} className="hover:bg-slate-50/60 dark:hover:bg-muted">
                            <td className="px-4 py-4">
                              <p className="font-medium text-slate-900 dark:text-foreground">
                                {claim.title}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-muted-foreground">
                                {claim.claimNumber}
                              </p>
                            </td>
                            <td className="px-4 py-4 text-slate-600 dark:text-muted-foreground">
                              {claim.expenseType.name}
                            </td>
                            <td className="px-4 py-4 font-semibold text-slate-900 dark:text-foreground">
                              {formatCurrency(claim.amount, claim.currency)}
                            </td>
                            <td className="px-4 py-4 text-slate-600 dark:text-muted-foreground">
                              {formatDate(claim.expenseDate)}
                            </td>
                            <td className="px-4 py-4">
                              <Badge
                                variant="outline"
                                className={`inline-flex items-center gap-1.5 ${config.className}`}
                              >
                                <Icon className="h-3.5 w-3.5" />
                                {config.label}
                              </Badge>
                            </td>
                            <td className="px-4 py-4 text-right">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="cursor-pointer gap-2"
                                onClick={() => void handleOpenClaim(claim)}
                              >
                                <FileText className="h-4 w-4" />
                                View
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* CLAIM DETAIL */}
        <Dialog
          open={Boolean(selectedClaim)}
          onOpenChange={(open) => {
            if (!open && !detailsLoading) setSelectedClaim(null);
          }}
        >
          <DialogContent className="flex max-h-[90vh] w-[calc(100%-1.5rem)] !max-w-4xl flex-col overflow-hidden p-0 sm:w-full">
            {selectedClaim && (
              <>
                <DialogHeader className="shrink-0 border-b px-6 py-5 text-left">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="min-w-0">
                      <DialogTitle className="text-xl">
                        {selectedClaim.title}
                      </DialogTitle>
                      <DialogDescription className="mt-1">
                        {selectedClaim.claimNumber} • Submitted{" "}
                        {formatDateTime(selectedClaim.submittedAt)}
                      </DialogDescription>
                    </div>

                    <Badge
                      variant="outline"
                      className={`inline-flex w-fit items-center gap-1.5 ${selectedStatus?.className}`}
                    >
                      {SelectedStatusIcon && (
                        <SelectedStatusIcon className="h-3.5 w-3.5" />
                      )}
                      {selectedStatus?.label}
                    </Badge>
                  </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                  {detailsLoading ? (
                    <div className="flex min-h-[350px] items-center justify-center">
                      <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-muted-foreground">
                        <Loader2 className="h-6 w-6 animate-spin" />
                        <p className="text-sm">Loading claim details...</p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-7">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <DetailCard
                          label="Claim Amount"
                          value={formatCurrency(
                            selectedClaim.amount,
                            selectedClaim.currency,
                          )}
                        />
                        <DetailCard
                          label="Expense Type"
                          value={selectedClaim.expenseType.name}
                        />
                        <DetailCard
                          label="Expense Date"
                          value={formatDate(selectedClaim.expenseDate)}
                        />
                      </div>

                      {selectedClaim.employee && (
                        <section>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground">
                            Employee
                          </h3>
                          <div className="mt-3 flex items-center gap-3 rounded-xl border bg-slate-50/60 dark:bg-muted/40 p-4">
                            <UserAvatar
                              name={selectedClaim.employee.name}
                              avatar={selectedClaim.employee.avatar}
                              size="lg"
                              className="h-10 w-10 shadow-sm"
                              fallbackClassName="bg-white dark:bg-card text-slate-600 dark:text-muted-foreground"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-slate-800 dark:text-foreground">
                                {selectedClaim.employee.name}
                              </p>
                              <p className="truncate text-sm text-slate-500 dark:text-muted-foreground">
                                {selectedClaim.employee.email}
                              </p>
                            </div>
                          </div>
                        </section>
                      )}

                      <section>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground">
                          Expense Details
                        </h3>
                        <div className="mt-3 rounded-xl border bg-white dark:bg-card p-4">
                          <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-muted-foreground">
                            {selectedClaim.description ||
                              "No description provided."}
                          </p>

                          {selectedClaim.additionalNotes && (
                            <div className="mt-4 border-t pt-4">
                              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                                Additional Notes
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-muted-foreground">
                                {selectedClaim.additionalNotes}
                              </p>
                            </div>
                          )}
                        </div>
                      </section>

                      <section>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground">
                          Reimbursement Method
                        </h3>
                        <div className="mt-3 rounded-xl border bg-slate-50/70 dark:bg-muted/40 p-4">
                          <div className="flex items-center gap-3">
                            {selectedClaim.paymentMethod === "BANK" ? (
                              <Banknote className="h-5 w-5 text-slate-500 dark:text-muted-foreground" />
                            ) : (
                              <QrCode className="h-5 w-5 text-slate-500 dark:text-muted-foreground" />
                            )}
                            <p className="text-sm font-semibold text-slate-800 dark:text-foreground">
                              {selectedClaim.paymentMethod === "BANK"
                                ? "Bank Account"
                                : selectedClaim.paymentMethod === "QR"
                                  ? "UPI QR Code"
                                  : "UPI ID"}
                            </p>
                          </div>

                          <Separator className="my-4" />

                          {selectedClaim.paymentMethod === "UPI" && (
                            <div>
                              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                                UPI ID
                              </p>
                              <p className="mt-1 break-all text-sm font-medium text-slate-800 dark:text-foreground">
                                {selectedClaim.upiId || "—"}
                              </p>
                            </div>
                          )}

                          {selectedClaim.paymentMethod === "BANK" &&
                            selectedClaim.bankDetails && (
                              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <InfoRow
                                  label="Account Holder"
                                  value={
                                    selectedClaim.bankDetails.accountHolderName
                                  }
                                />
                                <InfoRow
                                  label="Bank"
                                  value={selectedClaim.bankDetails.bankName}
                                />
                                <InfoRow
                                  label="Account Number"
                                  value={maskAccountNumber(
                                    selectedClaim.bankDetails.accountNumber,
                                  )}
                                />
                                <InfoRow
                                  label="IFSC"
                                  value={selectedClaim.bankDetails.ifsc}
                                />
                              </div>
                            )}

                          {selectedClaim.paymentMethod === "QR" && (
                            <div className="flex flex-col items-center gap-4 sm:flex-row">
                              {selectedClaim.qrCodeUrl ? (
                                <SecureReimbursementImage
                                  src={selectedClaim.qrCodeUrl}
                                  alt="UPI QR code"
                                  className="h-36 w-36 rounded-xl border bg-white dark:bg-card object-contain p-2"
                                />
                              ) : (
                                <div className="flex h-36 w-36 items-center justify-center rounded-xl border bg-white dark:bg-card">
                                  <QrCode className="h-10 w-10 text-slate-300" />
                                </div>
                              )}
                              <div>
                                <p className="text-sm font-medium text-slate-800 dark:text-foreground">
                                  UPI QR Code
                                </p>
                                <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-muted-foreground">
                                  QR code supplied for reimbursement payment.
                                </p>
                                {selectedClaim.qrCodeUrl && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="mt-3 cursor-pointer gap-2"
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
                                    Open QR
                                  </Button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </section>

                      <section>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground">
                          Receipts & Proof
                        </h3>
                        <div className="mt-3 space-y-2">
                          {selectedClaim.attachments.length === 0 ? (
                            <div className="rounded-xl border border-dashed p-5 text-center">
                              <FileText className="mx-auto h-5 w-5 text-slate-400" />
                              <p className="mt-2 text-sm text-slate-500 dark:text-muted-foreground">
                                No attachments available.
                              </p>
                            </div>
                          ) : (
                            selectedClaim.attachments.map((attachment) => {
                              const isImage =
                                attachment.type?.startsWith("image/");

                              return (
                                <div
                                  key={attachment.id}
                                  className="flex items-center gap-3 rounded-xl border p-3"
                                >
                                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-muted">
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
                                      {formatFileSize(attachment.size)}
                                      {attachment.attachmentType
                                        ? ` • ${attachment.attachmentType.replaceAll("_", " ")}`
                                        : ""}
                                    </p>
                                  </div>
                                  {attachment.url && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="cursor-pointer gap-2"
                                      onClick={() => openAttachment(attachment)}
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" />
                                      Open
                                    </Button>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </section>

                      {selectedClaim.status === "REJECTED" && (
                        <section>
                          <div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-950/40">
                            <div className="flex items-start gap-3">
                              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                              <div>
                                <p className="text-sm font-semibold text-red-800 dark:text-red-200">
                                  Rejection Reason
                                </p>
                                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-red-700 dark:text-red-300">
                                  {selectedClaim.rejectionReason ||
                                    "Your claim was rejected."}
                                </p>
                                {selectedClaim.rejectedBy && (
                                  <p className="mt-2 text-xs text-red-700 dark:text-red-300">
                                    Rejected by {selectedClaim.rejectedBy.name}
                                    {selectedClaim.rejectedAt
                                      ? ` on ${formatDateTime(selectedClaim.rejectedAt)}`
                                      : ""}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        </section>
                      )}

                      {selectedClaim.status === "PAID" && (
                        <section>
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/40">
                            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                              Payment Recorded
                            </p>
                            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <InfoRow
                                label="Payment Date"
                                value={formatDateTime(selectedClaim.paidAt)}
                              />
                              <InfoRow
                                label="Payment Reference"
                                value={selectedClaim.paymentReference}
                              />
                            </div>
                            {selectedClaim.paymentNotes && (
                              <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-emerald-800 dark:text-emerald-200">
                                {selectedClaim.paymentNotes}
                              </p>
                            )}
                          </div>
                        </section>
                      )}

                      {/* TIMELINE */}
                      <section>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground">
                          Claim Timeline
                        </h3>
                        <div className="mt-3 space-y-4 rounded-xl border p-4">
                          <TimelineItem
                            icon={Receipt}
                            title="Claim submitted"
                            date={selectedClaim.submittedAt}
                            description="Your reimbursement claim was submitted for review."
                          />

                          {selectedClaim.status === "PENDING" && (
                            <TimelineItem
                              icon={Clock3}
                              title="Awaiting review"
                              description="Your claim is waiting for review by an administrator."
                            />
                          )}

                          {selectedClaim.status === "APPROVED" && (
                            <TimelineItem
                              icon={FileCheck2}
                              title="Claim approved"
                              date={selectedClaim.approvedAt}
                              description={
                                selectedClaim.approvedBy
                                  ? `Approved by ${selectedClaim.approvedBy.name}.`
                                  : "Your claim was approved."
                              }
                            />
                          )}

                          {selectedClaim.status === "REJECTED" && (
                            <TimelineItem
                              icon={XCircle}
                              title="Claim rejected"
                              date={selectedClaim.rejectedAt}
                              description={
                                selectedClaim.rejectionReason ||
                                "Your claim was rejected."
                              }
                            />
                          )}

                          {selectedClaim.status === "PAID" && (
                            <>
                              <TimelineItem
                                icon={FileCheck2}
                                title="Claim approved"
                                date={selectedClaim.approvedAt}
                                description={
                                  selectedClaim.approvedBy
                                    ? `Approved by ${selectedClaim.approvedBy.name}.`
                                    : "Your claim was approved."
                                }
                              />
                              <TimelineItem
                                icon={Banknote}
                                title="Payment completed"
                                date={selectedClaim.paidAt}
                                description={
                                  selectedClaim.paymentReference
                                    ? `Payment reference: ${selectedClaim.paymentReference}`
                                    : "Reimbursement payment completed."
                                }
                              />
                            </>
                          )}
                        </div>
                      </section>
                    </div>
                  )}
                </div>

                <DialogFooter className="flex my-auto shrink-0 border-t bg-slate-50/50 dark:bg-muted/40 px-6 py-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="cursor-pointer"
                    onClick={() => setSelectedClaim(null)}
                    disabled={detailsLoading}
                  >
                    Close
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

function DetailCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-slate-50/70 dark:bg-muted/40 p-4">
      <p className="text-xs font-medium text-slate-500 dark:text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-foreground">{value}</p>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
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
  icon: Icon,
  title,
  date,
  description,
}: {
  icon: typeof Receipt;
  title: string;
  date?: string | null;
  description?: string;
}) {
  return (
    <div className="flex gap-3">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-muted text-slate-600 dark:text-muted-foreground">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-sm font-medium text-slate-900 dark:text-foreground">{title}</p>
          {date && (
            <span className="text-xs text-slate-400">
              {formatDateTime(date)}
            </span>
          )}
        </div>
        {description && (
          <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-500 dark:text-muted-foreground">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
