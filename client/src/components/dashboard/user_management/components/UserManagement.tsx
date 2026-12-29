// components/hr/UserManagement.tsx
import React, { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Loader2,
  ShieldCheck,
  ShieldPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { UserDetailDialog } from "./UserDetailDialog";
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
} from "../../shared";

// ==================== PERMISSIONS ====================
const ALL_PERMISSIONS = [
  "dashboard_access",
  "my_tasks",
  "kanban_board",
  "calendar",
  "analytics",
  "hr_dashboard",
  "attendance",
  "leave_management",
  "hr_calendar",
  "email_center",
  "team_management",
  "user_management",
  "workspaces",
  "activity_logs",
  "role_management",

  // ============================================================
  // REIMBURSEMENTS
  // ============================================================
  "reimbursements.view",
  "reimbursements.create",
  "reimbursements.approve",
  "reimbursements.reject",
  "reimbursements.pay",

  // ============================================================
  // REIMBURSEMENT EXPENSE TYPES
  // ============================================================
  "reimbursements.expense_types.view",
  "reimbursements.expense_types.create",
  "reimbursements.expense_types.edit",
  "reimbursements.expense_types.delete",
] as const;

type Permission = (typeof ALL_PERMISSIONS)[number];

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

  role_management: "Role Management",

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

const formatPermissionLabel = (perm: string): string =>
  PERMISSION_LABELS[perm] ??
  perm.replace(/[._]/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());

// ==================== TYPES ====================
interface UserData {
  id: string;
  name: string;
  email: string;
  role: string;
  roleId: string;
  team: string | null;
  isActive: "Active" | "Deactivated";
  employmentType: "Full-time" | "Contract" | "Remote";
  avatar?: string | null;
  avatarInitials: string;
  permissions: string[];
  permissionsCount: number;
  createdAt: string;
}

interface Role {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
}

interface PermissionData {
  id: string;
  name: string;
  description: string;
  module: string;
}

const ROLE_COLORS: Record<string, string> = {
  Admin: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
  HR: "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300",
  Manager: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  Employee: "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300",
};

export const UserManagement: React.FC = () => {
  // ==================== STATE ====================
  const [users, setUsers] = useState<UserData[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [availableTeams, setAvailableTeams] = useState<string[]>([]);
  const [allPermissions, setAllPermissions] = useState<PermissionData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedTeamFilter, setSelectedTeamFilter] = useState<string>("All");

  // Dialog States
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserData | null>(null);
  const [deletingUser, setDeletingUser] = useState<UserData | null>(null);
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    roleId: "",
    team: "",
    isActive: "Deactivated" as "Active" | "Deactivated",
    employmentType: "Full-time" as "Full-time" | "Contract" | "Remote",
  });

  // ✅ Permissions given to the user (for create & edit)
  const [givenPermissions, setGivenPermissions] = useState<Permission[]>([]);

  // ===== See user detial =========
  const handleUserClick = (user: any) => {
    setSelectedUser(user);
    setIsDetailOpen(true);
  };

  // ==================== FETCH DATA ====================
  const fetchUsers = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const response = await apiClient.get("/users");
      if (response.data.success) {
        setUsers(response.data.data);
      } else {
        setFetchError("Could not load users. Please try again.");
      }
    } catch (error: any) {
      console.error("Failed to fetch users:", error);
      const msg =
        error?.response?.data?.error ||
        "Could not load users. Please try again.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchRoles = useCallback(async () => {
    try {
      const response = await apiClient.get("/users/roles/list");
      if (response.data.success) {
        setRoles(response.data.data);
      }
    } catch (error: any) {
      console.error("Failed to fetch roles:", error);
    }
  }, []);

  const fetchTeams = useCallback(async () => {
    try {
      const response = await apiClient.get("/teams");
      if (response.data.success) {
        const teamNames = response.data.data.map((t: any) => t.name);
        setAvailableTeams(teamNames);
      }
    } catch (error: any) {
      console.error("Failed to fetch teams:", error);
      setAvailableTeams([]);
    }
  }, []);

  const fetchAllPermissions = useCallback(async () => {
    try {
      const response = await apiClient.get("/users/permissions/list");
      if (response.data.success) {
        setAllPermissions(response.data.data);
      }
    } catch (error: any) {
      console.error("Failed to fetch permissions:", error);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
    fetchRoles();
    fetchTeams();
    fetchAllPermissions();
  }, [fetchUsers, fetchRoles, fetchTeams, fetchAllPermissions]);

  // ==================== FILTERS ====================
  const filteredUsers = users.filter((user) => {
    const matchesSearch =
      user.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesTeam =
      selectedTeamFilter === "All" || user.team === selectedTeamFilter;
    return matchesSearch && matchesTeam;
  });

  // ==================== HELPERS ====================

  /**
   * Get permissions that are NOT in the givenPermissions list
   */
  const getAvailablePermissions = (currentPerms: string[]): Permission[] => {
    return ALL_PERMISSIONS.filter((p) => !currentPerms.includes(p));
  };

  const resetForm = () => {
    setFormData({
      name: "",
      email: "",
      password: "",
      roleId: "",
      team: "",
      isActive: "Deactivated",
      employmentType: "Full-time",
    });
    setGivenPermissions([]);
    setEditingUser(null);
  };

  const openCreateDialog = () => {
    resetForm();
    setIsCreateDialogOpen(true);
  };

  const openEditDialog = (user: UserData) => {
    setEditingUser(user);
    setFormData({
      name: user.name,
      email: user.email,
      password: "",
      roleId: user.roleId,
      team: user.team || "",
      isActive: user.isActive,
      employmentType: user.employmentType,
    });

    // ✅ The user.permissions already includes role defaults + overrides
    // So we can just use them directly
    setGivenPermissions(user.permissions as Permission[]);

    setIsEditDialogOpen(true);
  };

  const handleRoleChange = async (roleId: string) => {
    setFormData({ ...formData, roleId });

    try {
      const response = await apiClient.get(`/roles/${roleId}`);
      if (response.data.success) {
        const roleData = response.data.data;
        const rolePerms = roleData.permissionNames || [];
        setGivenPermissions(rolePerms as Permission[]);
      }
    } catch (error) {
      console.error("Failed to load role permissions:", error);
      // Fallback: keep existing permissions or set empty
      if (!editingUser) {
        setGivenPermissions([]);
      }
    }
  };

  const handleAddPermission = (permission: Permission) => {
    if (!givenPermissions.includes(permission)) {
      setGivenPermissions([...givenPermissions, permission]);
    }
  };

  const handleRemovePermission = (permission: Permission) => {
    setGivenPermissions(givenPermissions.filter((p) => p !== permission));
  };

  /**
   * Sync user permissions with backend
   * Creates overrides for ALL permissions (both granted and revoked)
   */
  const syncUserPermissions = async (userId: string) => {
    try {
      // Get the role's default permission names
      const roleResponse = await apiClient.get(`/roles/${formData.roleId}`);

      let roleDefaultPerms: string[] = [];
      if (roleResponse.data.success) {
        roleDefaultPerms = roleResponse.data.data.permissionNames || [];
      }

      // Get all permissions from DB
      const permsResponse = await apiClient.get("/users/permissions/list");
      const allPerms = permsResponse.data.data;

      // Build overrides for ALL permissions
      const permissionOverrides = ALL_PERMISSIONS.map((permName) => {
        const perm = allPerms.find((p: any) => p.name === permName);
        if (!perm) return null;

        const isGiven = givenPermissions.includes(permName);
        const isInRoleDefault = roleDefaultPerms.includes(permName);

        // Only create override if user's permission differs from role default
        if (isGiven === isInRoleDefault) {
          return null; // No override needed
        }

        return {
          permissionId: perm.id,
          granted: isGiven, // true = add this permission, false = remove this permission
        };
      }).filter(Boolean); // Remove null entries

      // Replace all permission overrides
      if (permissionOverrides.length > 0) {
        await apiClient.put(`/users/${userId}/permissions`, {
          permissions: permissionOverrides,
        });
      } else {
        // If no overrides, clear all overrides (user gets exact role permissions)
        await apiClient.put(`/users/${userId}/permissions`, {
          permissions: [],
        });
      }
    } catch (error: any) {
      console.error("Failed to sync permissions:", error);
      toast.error("Failed to sync permissions");
      throw error;
    }
  };

  // ==================== CRUD OPERATIONS ====================

  const handleCreateUser = async () => {
    if (
      !formData.name ||
      !formData.email ||
      !formData.password ||
      !formData.roleId
    ) {
      toast.error("Please fill all required fields");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await apiClient.post("/users", {
        name: formData.name,
        email: formData.email,
        password: formData.password,
        roleId: formData.roleId,
        team: formData.team || undefined,
        employmentType: formData.employmentType,
      });

      if (response.data.success) {
        const newUserId = response.data.data.id;

        await syncUserPermissions(newUserId);

        toast.success("User created successfully!");

        setIsCreateDialogOpen(false);
        resetForm();
        fetchUsers();
      }
    } catch (error: any) {
      const errorMessage =
        error.response?.data?.error || "Failed to create user";

      toast.error(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateUser = async () => {
    if (!editingUser || !formData.name || !formData.email || !formData.roleId) {
      toast.error("Please fill all required fields");
      return;
    }

    setIsSubmitting(true);

    try {
      await apiClient.put(`/users/${editingUser.id}`, {
        name: formData.name,
        email: formData.email,
        roleId: formData.roleId,
        team: formData.team || undefined,
        isActive: formData.isActive,
        employmentType: formData.employmentType,
      });

      await syncUserPermissions(editingUser.id);

      toast.success("User updated successfully!");

      setIsEditDialogOpen(false);
      resetForm();
      fetchUsers();
    } catch (error: any) {
      const errorMessage =
        error.response?.data?.error || "Failed to update user";

      toast.error(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deletingUser) return;

    setIsSubmitting(true);
    try {
      const response = await apiClient.delete(`/users/${deletingUser.id}`);

      if (response.data.success) {
        toast.success("User deleted successfully!");
        setDeletingUser(null);
        fetchUsers();
      }
    } catch (error: any) {
      const errorMessage =
        error.response?.data?.error || "Failed to delete user";
      toast.error(errorMessage);
      setDeletingUser(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  // ==================== RENDER ====================
  const availableForAdd = getAvailablePermissions(givenPermissions);
  const activeFiltersCount =
    (searchTerm ? 1 : 0) + (selectedTeamFilter !== "All" ? 1 : 0);

  return (
    <div className="mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
      {/* Header */}
      <PageHeader
        title="User Management"
        badge={users.length > 0 ? users.length : undefined}
        badgeTone="emerald"
        description="Manage users, roles, teams, account status, and permissions."
        actions={
          <Button
            className="min-h-[44px] w-full cursor-pointer gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 sm:min-h-[36px] sm:w-auto"
            onClick={openCreateDialog}
          >
            <Plus className="h-4 w-4" />
            <span>Add New User</span>
          </Button>
        }
      />

      {/* Filters */}
      <FilterBar
        activeCount={activeFiltersCount}
        onClear={() => {
          setSearchTerm("");
          setSelectedTeamFilter("All");
        }}
      >
        <FilterField
          label="Search"
          className="basis-full sm:min-w-[220px] sm:flex-1"
        >
          <SearchInput
            placeholder="Search by name or email..."
            ariaLabel="Search users"
            value={searchTerm}
            onChange={setSearchTerm}
          />
        </FilterField>
        <FilterField label="Team" className="sm:w-[210px]">
          <Select
            value={selectedTeamFilter}
            onValueChange={setSelectedTeamFilter}
          >
            <SelectTrigger className="min-h-[44px] w-full cursor-pointer sm:min-h-[38px]">
              <SelectValue placeholder="Filter by Team" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All Teams</SelectItem>
              {availableTeams.map((team) => (
                <SelectItem key={team} value={team}>
                  {team}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterField>
      </FilterBar>

      {/* Users Surface */}
      <SurfaceCard className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-foreground">
            All Users{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              ({filteredUsers.length})
            </span>
          </h2>
        </div>

        {isLoading ? (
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
            title="Could not load users"
            message={fetchError}
            onRetry={() => void fetchUsers()}
          />
        ) : filteredUsers.length === 0 ? (
          <EmptyState
            icon={Users}
            title={
              activeFiltersCount > 0 ? "No matching users" : "No users found"
            }
            description={
              activeFiltersCount > 0
                ? "Try clearing your search or team filter."
                : "Add your first team member to get started."
            }
            action={
              activeFiltersCount > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearchTerm("");
                    setSelectedTeamFilter("All");
                  }}
                  className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                >
                  Clear filters
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={openCreateDialog}
                  className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
                >
                  <Plus className="h-4 w-4" />
                  Add New User
                </Button>
              )
            }
          />
        ) : (
          <>
            {/* Mobile / Portrait Tablet Card View (< lg) */}
            <div className="divide-y divide-border lg:hidden">
              {filteredUsers.map((user) => (
                <div
                  key={`m-user-${user.id}`}
                  onClick={() => handleUserClick(user)}
                  className="cursor-pointer space-y-3 bg-card p-3.5 transition-colors hover:bg-muted/30 motion-reduce:transition-none"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar
                        name={user.name}
                        avatar={user.avatar}
                        initials={user.avatarInitials}
                        size="lg"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {user.name}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {user.email}
                        </p>
                      </div>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${user.name}`}
                        className="h-11 w-11 cursor-pointer text-muted-foreground hover:text-foreground"
                        onClick={() => openEditDialog(user)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${user.name}`}
                        className="h-11 w-11 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        onClick={() => setDeletingUser(user)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge
                      className={
                        ROLE_COLORS[user.role] ||
                        "bg-muted text-muted-foreground"
                      }
                      variant="secondary"
                    >
                      {user.role}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={
                        user.isActive === "Active"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                      }
                    >
                      <span
                        className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${
                          user.isActive === "Active"
                            ? "bg-emerald-500"
                            : "bg-rose-500"
                        }`}
                      />
                      {user.isActive}
                    </Badge>
                    {user.team && (
                      <Badge variant="outline" className="text-muted-foreground">
                        {user.team}
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                    <span>{user.permissionsCount} permissions</span>
                    <span>
                      Joined {new Date(user.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table View (lg+) */}
            <div className="hidden lg:block">
              <TableShell>
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        User
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Role
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Team
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Status
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wide">
                        Joined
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
                    {filteredUsers.map((user) => (
                      <TableRow
                        key={user.id}
                        className="cursor-pointer transition-colors hover:bg-muted/40 motion-reduce:transition-none"
                        onClick={() => handleUserClick(user)}
                      >
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <UserAvatar
                              name={user.name}
                              avatar={user.avatar}
                              initials={user.avatarInitials}
                              size="lg"
                            />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-foreground">
                                {user.name}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {user.email}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            className={
                              ROLE_COLORS[user.role] ||
                              "bg-muted text-muted-foreground"
                            }
                            variant="secondary"
                          >
                            {user.role}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm text-foreground">
                          {user.team || "—"}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              user.isActive === "Active"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                                : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                            }
                          >
                            <span
                              className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${
                                user.isActive === "Active"
                                  ? "bg-emerald-500"
                                  : "bg-rose-500"
                              }`}
                            />
                            {user.isActive}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground tabular-nums">
                          {new Date(user.createdAt).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground tabular-nums">
                          {user.permissionsCount} permissions
                        </TableCell>
                        <TableCell
                          className="text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex justify-end gap-1">
                            <Button
                              className="h-9 w-9 cursor-pointer text-muted-foreground hover:text-foreground"
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit ${user.name}`}
                              onClick={() => openEditDialog(user)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete ${user.name}`}
                              className="h-9 w-9 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                              onClick={() => setDeletingUser(user)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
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

      {/* ====================== CREATE DIALOG ====================== */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-lg")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Create New User</DialogTitle>
            <DialogDescription>
              Enter user details and assign permissions
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label>Full Name*</Label>
                <Input
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  placeholder="John Doe"
                  disabled={isSubmitting}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Email Address*</Label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  placeholder="john@taskflow.com"
                  disabled={isSubmitting}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Password*</Label>
                <Input
                  type="password"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
                  placeholder="Create a strong password"
                  disabled={isSubmitting}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Role */}
                <div className="space-y-1.5">
                  <Label>Role</Label>
                  <Select
                    value={formData.roleId}
                    onValueChange={handleRoleChange}
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue placeholder="Select role" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((role) => (
                        <SelectItem key={role.id} value={role.id}>
                          {role.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Team */}
                <div className="space-y-1.5">
                  <Label>Team</Label>
                  <Select
                    value={formData.team}
                    onValueChange={(value) =>
                      setFormData({
                        ...formData,
                        team: value,
                      })
                    }
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue placeholder="Select team" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableTeams.map((team) => (
                        <SelectItem key={team} value={team}>
                          {team}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Account Status */}
                <div className="space-y-1.5">
                  <Label>Account Status</Label>
                  <Select
                    value={formData.isActive}
                    onValueChange={(value: "Active" | "Deactivated") =>
                      setFormData({
                        ...formData,
                        isActive: value,
                      })
                    }
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Deactivated">Deactivated</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Employment Type */}
                <div className="space-y-1.5">
                  <Label>Employment Type</Label>
                  <Select
                    value={formData.employmentType}
                    onValueChange={(
                      value: "Full-time" | "Contract" | "Remote",
                    ) =>
                      setFormData({
                        ...formData,
                        employmentType: value,
                      })
                    }
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue placeholder="Select employment type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Full-time">Full-time</SelectItem>
                      <SelectItem value="Contract">Contract</SelectItem>
                      <SelectItem value="Remote">Remote</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* ==================== PERMISSION MANAGEMENT ==================== */}
              <div className="space-y-4">
                <div>
                  <Label className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    Assigned Permissions ({givenPermissions.length})
                  </Label>
                  {givenPermissions.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {givenPermissions.map((perm) => (
                        <button
                          key={perm}
                          type="button"
                          onClick={() => handleRemovePermission(perm)}
                          title="Click to remove this permission"
                          className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 pl-3 pr-2 text-xs font-medium text-emerald-800 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-300 motion-reduce:transition-none"
                        >
                          {formatPermissionLabel(perm)}
                          <X className="h-3 w-3 shrink-0" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm italic text-muted-foreground">
                      No permissions assigned yet
                    </p>
                  )}
                </div>

                <div>
                  <Label className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <ShieldPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    Available Permissions
                  </Label>
                  {availableForAdd.length > 0 ? (
                    <Select
                      onValueChange={(val: Permission) =>
                        handleAddPermission(val)
                      }
                      disabled={isSubmitting}
                    >
                      <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                        <SelectValue placeholder="Click to add a permission..." />
                      </SelectTrigger>
                      <SelectContent>
                        {availableForAdd.map((perm) => (
                          <SelectItem key={perm} value={perm}>
                            {formatPermissionLabel(perm)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-sm italic text-muted-foreground">
                      All permissions already assigned
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-950/30">
                  <p className="text-xs text-blue-700 dark:text-blue-300">
                    <strong>How it works:</strong> Click on a permission badge
                    to <strong>remove</strong> it from this user. Use the
                    dropdown to <strong>add</strong> new permissions. This only
                    affects this specific user, not other users with the same
                    role.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              variant="outline"
              onClick={() => {
                setIsCreateDialogOpen(false);
                resetForm();
              }}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={handleCreateUser}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Creating...
                </>
              ) : (
                "Create User"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ====================== EDIT DIALOG ====================== */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-lg")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>
              Update user details and permissions
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  disabled={isSubmitting}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Email Address</Label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  disabled={isSubmitting}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Role */}
                <div className="space-y-1.5">
                  <Label>Role</Label>
                  <Select
                    value={formData.roleId}
                    onValueChange={handleRoleChange}
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((role) => (
                        <SelectItem key={role.id} value={role.id}>
                          {role.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Team */}
                <div className="space-y-1.5">
                  <Label>Team</Label>
                  <Select
                    value={formData.team}
                    onValueChange={(v) => setFormData({ ...formData, team: v })}
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue placeholder="Select team" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableTeams.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Account Status */}
                <div className="space-y-1.5">
                  <Label>Account Status</Label>
                  <Select
                    value={formData.isActive}
                    onValueChange={(value: "Active" | "Deactivated") =>
                      setFormData({
                        ...formData,
                        isActive: value,
                      })
                    }
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Deactivated">Deactivated</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Employment Type */}
                <div className="space-y-1.5">
                  <Label>Employment Type</Label>
                  <Select
                    value={formData.employmentType}
                    onValueChange={(
                      value: "Full-time" | "Contract" | "Remote",
                    ) =>
                      setFormData({
                        ...formData,
                        employmentType: value,
                      })
                    }
                    disabled={isSubmitting}
                  >
                    <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                      <SelectValue placeholder="Select employment type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Full-time">Full-time</SelectItem>
                      <SelectItem value="Contract">Contract</SelectItem>
                      <SelectItem value="Remote">Remote</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* ==================== PERMISSION MANAGEMENT ==================== */}
              <div className="space-y-4">
                <div>
                  <Label className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    Assigned Permissions ({givenPermissions.length})
                  </Label>
                  {givenPermissions.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {givenPermissions.map((perm) => (
                        <button
                          key={perm}
                          type="button"
                          onClick={() => handleRemovePermission(perm)}
                          title="Click to remove this permission from this user"
                          className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 pl-3 pr-2 text-xs font-medium text-emerald-800 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-300 motion-reduce:transition-none"
                        >
                          {formatPermissionLabel(perm)}
                          <X className="h-3 w-3 shrink-0" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm italic text-muted-foreground">
                      No permissions assigned
                    </p>
                  )}
                </div>

                <div>
                  <Label className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <ShieldPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    Available Permissions
                  </Label>
                  {availableForAdd.length > 0 ? (
                    <Select
                      onValueChange={(val: Permission) =>
                        handleAddPermission(val)
                      }
                      disabled={isSubmitting}
                    >
                      <SelectTrigger className="min-h-[44px] w-full sm:min-h-[38px]">
                        <SelectValue placeholder="Click to add a permission..." />
                      </SelectTrigger>
                      <SelectContent>
                        {availableForAdd.map((perm) => (
                          <SelectItem key={perm} value={perm}>
                            {formatPermissionLabel(perm)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-sm italic text-muted-foreground">
                      All permissions assigned
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-950/30">
                  <p className="text-xs text-blue-700 dark:text-blue-300">
                    <strong>How it works:</strong> Click on a green badge to{" "}
                    <strong>remove</strong> that permission from this user. Use
                    the dropdown to <strong>add</strong> new permissions.
                    Changes only affect this specific user.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              variant="outline"
              onClick={() => {
                setIsEditDialogOpen(false);
                resetForm();
              }}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={handleUpdateUser}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Saving...
                </>
              ) : (
                "Save Changes"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={!!deletingUser}
        onOpenChange={() => setDeletingUser(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete User</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <strong>{deletingUser?.name}</strong>? This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              disabled={isSubmitting}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteUser}
              className="min-h-[44px] cursor-pointer bg-destructive sm:min-h-[36px]"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Deleting...
                </>
              ) : (
                "Delete User"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <UserDetailDialog
        open={isDetailOpen}
        onClose={() => {
          setIsDetailOpen(false);
          setSelectedUser(null);
        }}
        user={selectedUser}
      />
    </div>
  );
};
