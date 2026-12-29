import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Users,
  Clock,
  CheckCircle,
  XCircle,
  RefreshCw,
  CalendarDays,
  Eye,
  Loader2,
  Plus,
  Palette,
  Check,
  Pencil,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import apiClient from "@/api/client";
import { toast } from "sonner";
import {
  PageHeader,
  FilterBar,
  FilterField,
  SearchInput,
  SegmentedControl,
  SurfaceCard,
  TableShell,
  LoadingState,
  EmptyState,
  ErrorState,
  responsiveDialogClass,
  type SegmentOption,
} from "@/components/dashboard/shared";
import ViewLeaveDetailsDialog from "./ViewLeaveDetailsDialog";

interface LeaveRequest {
  id: string;
  employee: string;
  email: string;
  avatar: string | null;
  initials: string;
  department: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: string;
  requestedAt: string;
}

interface LeaveStats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

interface LeaveType {
  id: string;
  name: string;
  description: string | null;
  color: string;
  isPaid: boolean;
  defaultDays: number;
  requiresApproval: boolean;
  isActive: boolean;
}

const COLOR_OPTIONS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#f97316",
  "#6366f1",
  "#14b8a6",
  "#e11d48",
  "#ca8a04",
];

const STATUS_BADGE: Record<string, string> = {
  Approved:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  Rejected: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
  Pending:
    "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
};

const cleanReason = (reason?: string | null): string => {
  if (!reason) return "";
  const trimmed = reason.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") return "";
  return trimmed;
};

const LeaveManagement: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [typeFilter, setTypeFilter] = useState<string>("All");
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [stats, setStats] = useState<LeaveStats>({
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState<{
    id: string | null;
    type: "approve" | "reject" | null;
  }>({ id: null, type: null });

  // Leave type dialog state
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmittingType, setIsSubmittingType] = useState(false);
  const [editingType, setEditingType] = useState<LeaveType | null>(null);
  const [typeName, setTypeName] = useState("");
  const [typeDescription, setTypeDescription] = useState("");
  const [typeColor, setTypeColor] = useState("#3b82f6");
  const [typeIsPaid, setTypeIsPaid] = useState(true);
  const [typeDefaultDays, setTypeDefaultDays] = useState(0);
  const [typeRequiresApproval, setTypeRequiresApproval] = useState(true);

  // View leave detail dialog state
  const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);

  const fetchLeaveTypes = useCallback(async () => {
    try {
      const response = await apiClient.get("/leave-types");
      if (response.data?.success) setLeaveTypes(response.data.data || []);
    } catch (err) {
      console.error("Failed to fetch leave types:", err);
    }
  }, []);

  const fetchLeaves = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (statusFilter !== "All") params.append("status", statusFilter);
      if (typeFilter !== "All") params.append("leaveType", typeFilter);
      if (searchTerm.trim()) params.append("search", searchTerm.trim());

      const response = await apiClient.get(`/leaves?${params.toString()}`);
      if (response.data?.success) {
        setLeaveRequests(response.data.data || []);
      } else {
        setError("Failed to load leave requests.");
      }
    } catch (err) {
      console.error("Failed to load leave requests:", err);
      setError("Could not load leave requests. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [searchTerm, statusFilter, typeFilter]);

  const fetchStats = useCallback(async () => {
    try {
      const response = await apiClient.get("/leaves/stats");
      if (response.data?.success) setStats(response.data.data);
    } catch {
      /* stats optional on transient failure */
    }
  }, []);

  useEffect(() => {
    void fetchLeaves();
  }, [fetchLeaves]);

  useEffect(() => {
    void fetchStats();
    void fetchLeaveTypes();
  }, [fetchStats, fetchLeaveTypes]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([fetchLeaves(), fetchStats(), fetchLeaveTypes()]);
    setTimeout(() => setIsRefreshing(false), 450);
  };

  // Detect overlapping Pending/Approved leave requests among currently loaded requests
  const overlapMap = useMemo(() => {
    const active = leaveRequests.filter(
      (r) =>
        (r.status === "Pending" || r.status === "Approved") &&
        r.fromDate &&
        r.toDate,
    );
    const map = new Map<string, string[]>();
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        if (a.fromDate <= b.toDate && a.toDate >= b.fromDate) {
          map.set(a.id, [...(map.get(a.id) || []), b.employee]);
          map.set(b.id, [...(map.get(b.id) || []), a.employee]);
        }
      }
    }
    return map;
  }, [leaveRequests]);

  const statusTabs: SegmentOption<string>[] = useMemo(
    () => [
      { key: "All", label: "All", count: stats.total },
      {
        key: "Pending",
        label: "Pending",
        count: stats.pending,
        highlightCount: true,
      },
      { key: "Approved", label: "Approved", count: stats.approved },
      { key: "Rejected", label: "Rejected", count: stats.rejected },
    ],
    [stats],
  );

  const activeFilterCount =
    (searchTerm.trim() ? 1 : 0) +
    (statusFilter !== "All" ? 1 : 0) +
    (typeFilter !== "All" ? 1 : 0);

  const clearFilters = () => {
    setSearchTerm("");
    setStatusFilter("All");
    setTypeFilter("All");
  };

  const resetForm = () => {
    setTypeName("");
    setTypeDescription("");
    setTypeColor("#3b82f6");
    setTypeIsPaid(true);
    setTypeDefaultDays(0);
    setTypeRequiresApproval(true);
    setEditingType(null);
  };

  const handleAddNew = () => {
    resetForm();
    setIsDialogOpen(true);
  };

  const handleEdit = (leaveType: LeaveType) => {
    setEditingType(leaveType);
    setTypeName(leaveType.name);
    setTypeDescription(leaveType.description || "");
    setTypeColor(leaveType.color);
    setTypeIsPaid(leaveType.isPaid);
    setTypeDefaultDays(leaveType.defaultDays);
    setTypeRequiresApproval(leaveType.requiresApproval);
    setIsDialogOpen(true);
  };

  const handleSubmitLeaveType = async () => {
    if (!typeName.trim()) {
      toast.error("Leave type name is required");
      return;
    }

    setIsSubmittingType(true);
    try {
      const payload = {
        name: typeName.trim(),
        description: typeDescription.trim() || null,
        color: typeColor,
        isPaid: typeIsPaid,
        defaultDays: typeDefaultDays,
        requiresApproval: typeRequiresApproval,
      };
      if (editingType) {
        await apiClient.put(`/leave-types/${editingType.id}`, payload);
        toast.success("Leave type updated successfully!");
      } else {
        await apiClient.post("/leave-types", payload);
        toast.success("Leave type created successfully!");
      }
      setIsDialogOpen(false);
      resetForm();
      void fetchLeaveTypes();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to save leave type");
    } finally {
      setIsSubmittingType(false);
    }
  };

  const handleDeleteType = async (id: string) => {
    if (
      !confirm(
        "Are you sure you want to delete this leave type? This may affect existing leave requests.",
      )
    ) {
      return;
    }
    try {
      await apiClient.delete(`/leave-types/${id}`);
      toast.success("Leave type deleted successfully!");
      void fetchLeaveTypes();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete leave type");
    }
  };

  const handleApprove = async (id: string) => {
    setActionLoading({ id, type: "approve" });
    try {
      await apiClient.put(`/leaves/${id}`, { status: "APPROVED" });
      toast.success("Leave request approved!");
      await Promise.all([fetchLeaves(), fetchStats()]);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to approve");
    } finally {
      setActionLoading({ id: null, type: null });
    }
  };

  const handleReject = async (id: string) => {
    setActionLoading({ id, type: "reject" });
    try {
      await apiClient.put(`/leaves/${id}`, { status: "REJECTED" });
      toast.success("Leave request rejected!");
      await Promise.all([fetchLeaves(), fetchStats()]);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to reject");
    } finally {
      setActionLoading({ id: null, type: null });
    }
  };

  const handleViewDetails = (leave: LeaveRequest) => {
    setSelectedLeave(leave);
    setIsViewDialogOpen(true);
  };

  const kpiCards = [
    {
      label: "Total Requests",
      value: stats.total,
      icon: Users,
      iconClass: "text-blue-600 dark:text-blue-400",
      iconBg: "bg-blue-500/10",
    },
    {
      label: "Pending",
      value: stats.pending,
      icon: Clock,
      iconClass: "text-amber-600 dark:text-amber-400",
      iconBg: "bg-amber-500/10",
    },
    {
      label: "Approved",
      value: stats.approved,
      icon: CheckCircle,
      iconClass: "text-emerald-600 dark:text-emerald-400",
      iconBg: "bg-emerald-500/10",
    },
    {
      label: "Rejected",
      value: stats.rejected,
      icon: XCircle,
      iconClass: "text-rose-600 dark:text-rose-400",
      iconBg: "bg-rose-500/10",
    },
  ];

  return (
    <div className="min-w-0 flex-1 space-y-5 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title="Leave Management"
        description="Review requests, spot overlapping dates, and configure leave types"
        badge={stats.pending > 0 ? `${stats.pending} pending` : undefined}
        badgeTone="emerald"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRefresh()}
              disabled={isRefreshing}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? "animate-spin motion-reduce:animate-none" : ""}`}
              />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleAddNew}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Leave Type</span>
            </Button>
          </>
        }
      />

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpiCards.map((c) => {
          const Icon = c.icon;
          return (
            <SurfaceCard key={c.label} padding="md" className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {c.label}
                </span>
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${c.iconBg}`}
                >
                  <Icon className={`h-4 w-4 ${c.iconClass}`} />
                </div>
              </div>
              <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {c.value}
              </p>
              <p className="text-[11px] text-muted-foreground">This year</p>
            </SurfaceCard>
          );
        })}
      </div>

      {/* Leave Types Configuration (actions always visible — never hover-only) */}
      <SurfaceCard padding="md" className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground sm:text-base">
              Leave Types
            </h2>
            <p className="text-xs text-muted-foreground">
              Workspace policies for paid, unpaid, and annual allowance
            </p>
          </div>
          <Badge variant="outline" className="text-[11px] tabular-nums">
            {leaveTypes.length} configured
          </Badge>
        </div>

        {leaveTypes.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No leave types configured"
            description="Create a leave type so employees can start submitting requests."
            action={
              <Button
                type="button"
                size="sm"
                onClick={handleAddNew}
                className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
              >
                <Plus className="h-4 w-4" />
                Add Leave Type
              </Button>
            }
            className="py-8 sm:py-10"
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {leaveTypes.map((type) => (
              <div
                key={type.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/20 p-3.5"
                style={{
                  borderLeftColor: type.color,
                  borderLeftWidth: "4px",
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white"
                      style={{ backgroundColor: type.color }}
                    >
                      {type.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-foreground">
                        {type.name}
                      </h3>
                      {type.description && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {type.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${type.name}`}
                      onClick={() => handleEdit(type)}
                      className="h-11 w-11 cursor-pointer text-muted-foreground hover:text-foreground sm:h-8 sm:w-8"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${type.name}`}
                      onClick={() => void handleDeleteType(type.id)}
                      className="h-11 w-11 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40 sm:h-8 sm:w-8"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="secondary" className="text-[11px]">
                    {type.isPaid ? "Paid" : "Unpaid"}
                  </Badge>
                  <Badge variant="outline" className="text-[11px] tabular-nums">
                    {type.defaultDays > 0
                      ? `${type.defaultDays} days/yr`
                      : "No limit"}
                  </Badge>
                  <Badge variant="outline" className="text-[11px]">
                    {type.requiresApproval
                      ? "Needs approval"
                      : "Auto-approved"}
                  </Badge>
                  {!type.isActive && (
                    <Badge
                      variant="secondary"
                      className="bg-rose-100 text-[11px] text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                    >
                      Inactive
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>

      {/* Filters */}
      <FilterBar onClear={clearFilters} activeCount={activeFilterCount}>
        <div className="w-full pb-1 sm:w-auto sm:pb-0">
          <SegmentedControl
            options={statusTabs}
            value={statusFilter}
            onChange={setStatusFilter}
            ariaLabel="Leave request status"
            className="flex-wrap overflow-visible"
          />
        </div>

        <FilterField label="Search" className="sm:flex-1 sm:min-w-[200px]">
          <SearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by employee or reason..."
            ariaLabel="Search leave requests"
          />
        </FilterField>

        <FilterField label="Leave Type" className="sm:w-[180px]">
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger
              aria-label="Filter by leave type"
              className="min-h-[44px] w-full sm:min-h-[38px]"
            >
              <SelectValue placeholder="All Leave Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Leave Types</SelectItem>
              {leaveTypes.map((type) => (
                <SelectItem key={type.id} value={type.name}>
                  {type.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
      </FilterBar>

      {/* Leave Requests List / Table */}
      <SurfaceCard className="overflow-hidden">
        {isLoading ? (
          <LoadingState variant="list" rows={5} />
        ) : error ? (
          <ErrorState
            title="Could not load leave requests"
            message={error}
            onRetry={() => void fetchLeaves()}
          />
        ) : leaveRequests.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No leave requests found"
            description={
              activeFilterCount > 0
                ? "Try clearing or adjusting your filters."
                : "Submitted leave requests will appear here."
            }
          />
        ) : (
          <>
            {/* Mobile / Tablet Card View (< lg) */}
            <div className="divide-y divide-border lg:hidden">
              {leaveRequests.map((req) => {
                const overlaps = overlapMap.get(req.id) || [];
                return (
                  <div key={req.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          name={req.employee}
                          avatar={req.avatar}
                          initials={req.initials}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {req.employee}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {req.department || "No Team"} · {req.leaveType}
                          </p>
                        </div>
                      </div>
                      <Badge
                        variant="secondary"
                        className={`shrink-0 text-[11px] ${STATUS_BADGE[req.status] || ""}`}
                      >
                        {req.status}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs tabular-nums">
                      <span className="font-medium text-foreground">
                        {req.fromDate} → {req.toDate}
                      </span>
                      <span className="text-muted-foreground">
                        {req.days} day{req.days === 1 ? "" : "s"}
                      </span>
                    </div>

                    {overlaps.length > 0 && (
                      <div className="flex items-start gap-1.5 rounded-lg border border-amber-300/70 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Overlaps with{" "}
                          {overlaps.slice(0, 2).join(", ")}
                          {overlaps.length > 2
                            ? ` +${overlaps.length - 2} more`
                            : ""}
                        </span>
                      </div>
                    )}

                    {cleanReason(req.reason) && (
                      <p className="line-clamp-2 break-words text-xs text-muted-foreground">
                        {cleanReason(req.reason)}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {req.status === "Pending" && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={actionLoading.id === req.id}
                            onClick={() => void handleApprove(req.id)}
                            className="min-h-[44px] flex-1 cursor-pointer gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            {actionLoading.id === req.id &&
                            actionLoading.type === "approve" ? (
                              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                            ) : (
                              <CheckCircle className="h-4 w-4" />
                            )}
                            Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={actionLoading.id === req.id}
                            onClick={() => void handleReject(req.id)}
                            className="min-h-[44px] flex-1 cursor-pointer gap-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                          >
                            {actionLoading.id === req.id &&
                            actionLoading.type === "reject" ? (
                              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                            ) : (
                              <XCircle className="h-4 w-4" />
                            )}
                            Reject
                          </Button>
                        </>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleViewDetails(req)}
                        className="min-h-[44px] flex-1 cursor-pointer gap-1.5"
                      >
                        <Eye className="h-4 w-4" />
                        Details
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (lg+) */}
            <TableShell className="hidden lg:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Employee</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Submitted</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leaveRequests.map((req) => {
                    const overlaps = overlapMap.get(req.id) || [];
                    return (
                      <TableRow key={req.id}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <UserAvatar
                              name={req.employee}
                              avatar={req.avatar}
                              initials={req.initials}
                              size="md"
                            />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">
                                {req.employee}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {req.department || "No Team"}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[11px]">
                            {req.leaveType}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs tabular-nums">
                          <div className="whitespace-nowrap font-medium text-foreground">
                            {req.fromDate} → {req.toDate}
                          </div>
                          <div className="text-muted-foreground">
                            {req.days} day{req.days === 1 ? "" : "s"}
                          </div>
                          {overlaps.length > 0 && (
                            <div className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              Overlaps: {overlaps.slice(0, 2).join(", ")}
                              {overlaps.length > 2
                                ? ` +${overlaps.length - 2}`
                                : ""}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          <p
                            className="truncate text-xs text-muted-foreground"
                            title={cleanReason(req.reason) || undefined}
                          >
                            {cleanReason(req.reason) || "—"}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="secondary"
                            className={`text-[11px] ${STATUS_BADGE[req.status] || ""}`}
                          >
                            {req.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                          {req.requestedAt || "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {req.status === "Pending" && (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Approve ${req.employee}`}
                                  disabled={actionLoading.id === req.id}
                                  onClick={() => void handleApprove(req.id)}
                                  className="cursor-pointer gap-1 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                                >
                                  {actionLoading.id === req.id &&
                                  actionLoading.type === "approve" ? (
                                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                                  ) : (
                                    <CheckCircle className="h-4 w-4" />
                                  )}
                                  <span className="hidden xl:inline">
                                    Approve
                                  </span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Reject ${req.employee}`}
                                  disabled={actionLoading.id === req.id}
                                  onClick={() => void handleReject(req.id)}
                                  className="cursor-pointer gap-1 text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
                                >
                                  {actionLoading.id === req.id &&
                                  actionLoading.type === "reject" ? (
                                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                                  ) : (
                                    <XCircle className="h-4 w-4" />
                                  )}
                                  <span className="hidden xl:inline">
                                    Reject
                                  </span>
                                </Button>
                              </>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`View details for ${req.employee}`}
                              onClick={() => handleViewDetails(req)}
                              className="cursor-pointer gap-1 text-blue-600 hover:bg-muted dark:text-blue-400"
                            >
                              <Eye className="h-4 w-4" />
                              <span className="hidden xl:inline">View</span>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableShell>

            <div className="border-t border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:px-5">
              Showing{" "}
              <strong className="text-foreground tabular-nums">
                {leaveRequests.length}
              </strong>{" "}
              request{leaveRequests.length === 1 ? "" : "s"}
            </div>
          </>
        )}
      </SurfaceCard>

      {/* Add / Edit Leave Type Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-[500px]")}>
          <DialogHeader className="shrink-0 border-b border-border px-5 py-4">
            <DialogTitle className="flex items-center gap-2">
              <Palette className="h-5 w-5 text-primary" />
              {editingType ? "Edit Leave Type" : "Create Leave Type"}
            </DialogTitle>
            <DialogDescription>
              {editingType
                ? "Update the leave type details below."
                : "Define a new leave type for your workspace."}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="typeName">Leave Type Name *</Label>
              <Input
                id="typeName"
                placeholder="e.g., Annual Leave, Sick Leave"
                value={typeName}
                onChange={(e) => setTypeName(e.target.value)}
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="typeDescription">Description</Label>
              <Textarea
                id="typeDescription"
                placeholder="Brief description of this leave type..."
                value={typeDescription}
                onChange={(e) => setTypeDescription(e.target.value)}
                rows={2}
              />
            </div>

            <div className="space-y-2">
              <Label>Color</Label>
              <div className="flex flex-wrap gap-2">
                {COLOR_OPTIONS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Select color ${color}`}
                    aria-pressed={typeColor === color}
                    onClick={() => setTypeColor(color)}
                    className={`h-11 w-11 cursor-pointer rounded-lg transition-transform sm:h-8 sm:w-8 ${
                      typeColor === color
                        ? "scale-105 ring-2 ring-foreground ring-offset-2 ring-offset-background"
                        : "hover:scale-105"
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="defaultDays">Default Days Per Year</Label>
              <Input
                id="defaultDays"
                type="number"
                min="0"
                placeholder="0 = No limit"
                value={typeDefaultDays}
                onChange={(e) =>
                  setTypeDefaultDays(parseInt(e.target.value, 10) || 0)
                }
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label className="text-sm">Paid Leave</Label>
                  <p className="text-xs text-muted-foreground">
                    Employee gets paid during this leave
                  </p>
                </div>
                <Switch checked={typeIsPaid} onCheckedChange={setTypeIsPaid} />
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                <div>
                  <Label className="text-sm">Requires Approval</Label>
                  <p className="text-xs text-muted-foreground">
                    Requests require manager or HR approval
                  </p>
                </div>
                <Switch
                  checked={typeRequiresApproval}
                  onCheckedChange={setTypeRequiresApproval}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-muted/20 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsDialogOpen(false);
                resetForm();
              }}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleSubmitLeaveType()}
              disabled={isSubmittingType || !typeName.trim()}
              className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
            >
              {isSubmittingType ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {editingType ? "Update" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ViewLeaveDetailsDialog
        open={isViewDialogOpen}
        onOpenChange={setIsViewDialogOpen}
        leave={selectedLeave}
      />
    </div>
  );
};

export default LeaveManagement;
