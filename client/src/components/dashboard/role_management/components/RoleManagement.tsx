// src/components/dashboard/RoleManagement.tsx
import React, { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  SurfaceCard,
  TableShell,
  responsiveDialogClass,
} from "../../shared";

// Types
interface Permission {
  id: string;
  name: string;
  description: string;
  module: string;
}

interface Role {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: Permission[];
  permissionsCount: number;
  permissionNames: string[];
}

const PERMISSION_LABELS: Record<string, string> = {
  dashboard_access: "Dashboard Access",
  my_tasks: "My Tasks",
  kanban_board: "Kanban Board",
  calendar: "Calendar",
  analytics: "Analytics",
  hr_dashboard: "HR Dashboard",
  attendance: "Attendance",
  leave_management: "Leave Management",
  hr_calendar: "HR Calendar",
  email_center: "Email Center",
  team_management: "Team Management",
  user_management: "User Management",
  workspaces: "Workspaces",
  activity_logs: "Activity Logs",
  reimbursment_management: "Reimbursment Management",

  // ============================================================
  // REIMBURSEMENTS
  // ============================================================

  "reimbursements.view": "View Reimbursements",

  "reimbursements.create": "Create Reimbursements",

  "reimbursements.approve": "Approve Reimbursements",

  "reimbursements.reject": "Reject Reimbursements",

  "reimbursements.pay": "Pay Reimbursements",

  // ============================================================
  // REIMBURSEMENT EXPENSE TYPES
  // ============================================================

  "reimbursements.expense_types.view": "View Reimbursement Expense Types",

  "reimbursements.expense_types.create": "Create Reimbursement Expense Types",

  "reimbursements.expense_types.edit": "Edit Reimbursement Expense Types",

  "reimbursements.expense_types.delete": "Delete Reimbursement Expense Types",
};

export const RoleManagement: React.FC = () => {
  const [roles, setRoles] = useState<Role[]>([]);
  const [allPermissions, setAllPermissions] = useState<Permission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dialog states
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [deletingRole, setDeletingRole] = useState<Role | null>(null);

  // Form state
  const [formData, setFormData] = useState({ name: "", description: "" });
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);

  // Fetch data
  const fetchRoles = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const response = await apiClient.get("/roles");
      if (response.data.success) setRoles(response.data.data);
      else setFetchError("Could not load roles. Please try again.");
    } catch (error: any) {
      const msg =
        error?.response?.data?.error ||
        "Could not load roles. Please try again.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchPermissions = useCallback(async () => {
    try {
      const response = await apiClient.get("/roles/permissions/list");
      if (response.data.success) setAllPermissions(response.data.data);
    } catch (error: any) {
      toast.error("Failed to load permissions");
    }
  }, []);

  useEffect(() => {
    fetchRoles();
    fetchPermissions();
  }, [fetchRoles, fetchPermissions]);

  // Helpers
  const resetForm = () => {
    setFormData({ name: "", description: "" });
    setSelectedPermissions([]);
    setEditingRole(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setIsCreateDialogOpen(true);
  };

  const openEditDialog = (role: Role) => {
    setEditingRole(role);
    setFormData({ name: role.name, description: role.description || "" });
    setSelectedPermissions(role.permissions.map((p) => p.id));
    setIsEditDialogOpen(true);
  };

  const togglePermission = (permId: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(permId)
        ? prev.filter((id) => id !== permId)
        : [...prev, permId],
    );
  };

  // CRUD Operations
  const handleCreate = async () => {
    if (!formData.name.trim()) {
      toast.error("Role name is required");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiClient.post("/roles", {
        name: formData.name,
        description: formData.description,
        permissions: selectedPermissions,
      });
      toast.success("Role created!");
      setIsCreateDialogOpen(false);
      resetForm();
      fetchRoles();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to create role");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdate = async () => {
    if (!editingRole || !formData.name.trim()) {
      toast.error("Role name is required");
      return;
    }

    setIsSubmitting(true);
    try {
      await apiClient.put(`/roles/${editingRole.id}`, {
        name: formData.name,
        description: formData.description,
        permissions: selectedPermissions,
      });
      toast.success("Role updated!");
      setIsEditDialogOpen(false);
      resetForm();
      fetchRoles();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to update role");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingRole) return;

    setIsSubmitting(true);
    try {
      await apiClient.delete(`/roles/${deletingRole.id}`);
      toast.success("Role deleted!");
      setDeletingRole(null);
      fetchRoles();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to delete role");
      setDeletingRole(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
      {/* Header */}
      <PageHeader
        title="Role Management"
        badge={roles.length > 0 ? roles.length : undefined}
        badgeTone="emerald"
        description="Create and manage workspace roles and their permissions."
        actions={
          <Button
            onClick={openCreateDialog}
            className="min-h-[44px] w-full cursor-pointer gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 sm:min-h-[36px] sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            <span>Create Role</span>
          </Button>
        }
      />

      {/* Roles Surface */}
      <SurfaceCard className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-foreground">
            All Roles{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              ({roles.length})
            </span>
          </h2>
        </div>

        {isLoading ? (
          <>
            <div className="lg:hidden">
              <LoadingState variant="cards" rows={4} />
            </div>
            <div className="hidden lg:block">
              <LoadingState variant="list" rows={4} />
            </div>
          </>
        ) : fetchError ? (
          <ErrorState
            title="Could not load roles"
            message={fetchError}
            onRetry={() => void fetchRoles()}
          />
        ) : roles.length === 0 ? (
          <EmptyState
            icon={Shield}
            title="No roles found"
            description="Create a custom role to configure access for your workspace."
            action={
              <Button
                type="button"
                onClick={openCreateDialog}
                className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
              >
                <Plus className="h-4 w-4" />
                Create Role
              </Button>
            }
          />
        ) : (
          <>
            {/* Mobile / Portrait Tablet Cards (< lg) */}
            <div className="divide-y divide-border lg:hidden">
              {roles.map((role) => (
                <div
                  key={`m-role-${role.id}`}
                  className="space-y-2.5 bg-card p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-foreground">
                          {role.name}
                        </p>
                        <Badge variant={role.isSystem ? "secondary" : "outline"}>
                          {role.isSystem ? (
                            <>
                              <ShieldAlert className="mr-1 h-3 w-3" /> System
                            </>
                          ) : (
                            <>
                              <Shield className="mr-1 h-3 w-3" /> Custom
                            </>
                          )}
                        </Badge>
                      </div>
                      {role.description && (
                        <p className="text-xs text-muted-foreground">
                          {role.description}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        className="h-11 w-11 cursor-pointer text-muted-foreground hover:text-foreground"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${role.name}`}
                        onClick={() => openEditDialog(role)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {!role.isSystem && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${role.name}`}
                          className="h-11 w-11 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                          onClick={() => setDeletingRole(role)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {role.permissionsCount} permissions
                  </p>
                </div>
              ))}
            </div>

            {/* Desktop Table (lg+) */}
            <div className="hidden lg:block">
              <TableShell>
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Role
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Type
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Permissions
                      </TableHead>
                      <TableHead className="text-right text-[11px] font-semibold uppercase tracking-wide">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {roles.map((role) => (
                      <TableRow key={role.id} className="hover:bg-muted/30">
                        <TableCell>
                          <p className="font-medium text-foreground">
                            {role.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {role.description}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={role.isSystem ? "secondary" : "outline"}
                          >
                            {role.isSystem ? (
                              <>
                                <ShieldAlert className="mr-1 h-3 w-3" /> System
                              </>
                            ) : (
                              <>
                                <Shield className="mr-1 h-3 w-3" /> Custom
                              </>
                            )}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground tabular-nums">
                          {role.permissionsCount} permissions
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              className="h-9 w-9 cursor-pointer text-muted-foreground hover:text-foreground"
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit ${role.name}`}
                              onClick={() => openEditDialog(role)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            {!role.isSystem && (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Delete ${role.name}`}
                                className="h-9 w-9 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                onClick={() => setDeletingRole(role)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableShell>
            </div>
          </>
        )}
      </SurfaceCard>

      {/* Create/Edit Dialog */}
      <Dialog
        open={isCreateDialogOpen || isEditDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setIsCreateDialogOpen(false);
            setIsEditDialogOpen(false);
            resetForm();
          }
        }}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-lg")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>
              {editingRole ? "Edit Role" : "Create Role"}
            </DialogTitle>
            <DialogDescription>
              {editingRole
                ? "Update role details and permissions"
                : "Create a new custom role with permissions"}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-1.5">
              <Label>Role Name*</Label>
              <Input
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                placeholder="e.g., Content Manager"
                disabled={isSubmitting}
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                placeholder="Brief description of this role"
                disabled={isSubmitting}
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            {/* Permissions */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Permissions ({selectedPermissions.length})
              </Label>
              <div className="space-y-1.5 rounded-xl border border-border p-2 sm:max-h-72 sm:overflow-y-auto">
                {allPermissions.map((perm) => (
                  <label
                    key={perm.id}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors motion-reduce:transition-none ${
                      selectedPermissions.includes(perm.id)
                        ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30"
                        : "border-transparent hover:bg-muted/50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedPermissions.includes(perm.id)}
                      onChange={() => togglePermission(perm.id)}
                      className="h-4 w-4 shrink-0 rounded accent-emerald-600"
                      disabled={isSubmitting}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">
                        {PERMISSION_LABELS[perm.name] || perm.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {perm.description}
                      </p>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              variant="outline"
              onClick={() => {
                setIsCreateDialogOpen(false);
                setIsEditDialogOpen(false);
                resetForm();
              }}
            >
              Cancel
            </Button>
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={editingRole ? handleUpdate : handleCreate}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
              ) : null}
              {editingRole ? "Save Changes" : "Create Role"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={!!deletingRole}
        onOpenChange={() => setDeletingRole(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Role</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <strong>{deletingRole?.name}</strong>? Users with this role will
              need to be reassigned.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-[44px] cursor-pointer sm:min-h-[36px]">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="min-h-[44px] cursor-pointer bg-destructive sm:min-h-[36px]"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
