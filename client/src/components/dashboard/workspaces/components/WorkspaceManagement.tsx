// components/settings/WorkspaceManagement.tsx
import React, { useCallback, useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Plus,
  Pencil,
  Trash2,
  Building2,
  Users,
  Calendar,
  Loader2,
  CheckCircle2,
  ArrowRight,
  CheckSquare,
} from "lucide-react";
import { toast } from "sonner";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import { useNavigate } from "react-router-dom";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  FilterField,
  LoadingState,
  PageHeader,
  SearchInput,
  SurfaceCard,
  responsiveDialogClass,
} from "../../shared";

// Types
interface Workspace {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  taskCount: number;
  createdAt: string;
  isActive: boolean;
  ownerId: string;
  updatedAt?: string;
}

export const WorkspaceManagement: React.FC = () => {
  const navigate = useNavigate();
  const { user, updateUser } = useAuthStore();

  // ==================== STATE ====================
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [switchingWorkspace, setSwitchingWorkspace] = useState<string | null>(
    null,
  );

  // Current active workspace
  const currentWorkspaceId = user?.activeWorkspaceId;

  // Dialog states
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [deletingWorkspace, setDeletingWorkspace] = useState<Workspace | null>(
    null,
  );

  // Form states
  const [createForm, setCreateForm] = useState({ name: "", description: "" });
  const [createErrors, setCreateErrors] = useState<{ name?: string }>({});
  const [editForm, setEditForm] = useState({ name: "", description: "" });
  const [editErrors, setEditErrors] = useState<{ name?: string }>({});
  const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(
    null,
  );

  // ==================== DATA FETCHING ====================
  const fetchWorkspaces = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      const response = await apiClient.get("/workspaces");
      if (response.data.success) {
        setWorkspaces(response.data.data);
      } else {
        setFetchError("Could not load workspaces. Please try again.");
      }
    } catch (error: any) {
      const msg =
        error?.response?.data?.error ||
        "Could not load workspaces. Please try again.";
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWorkspaces();
  }, [fetchWorkspaces]);

  // ==================== FILTERING ====================
  const filteredWorkspaces = workspaces.filter((ws) =>
    ws.name.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  // ==================== FORM HELPERS ====================
  const resetCreateForm = () => {
    setCreateForm({ name: "", description: "" });
    setCreateErrors({});
  };

  const resetEditForm = () => {
    setEditForm({ name: "", description: "" });
    setEditErrors({});
    setEditingWorkspace(null);
  };

  const validateCreateForm = (): boolean => {
    const errors: { name?: string } = {};
    if (!createForm.name.trim()) {
      errors.name = "Workspace name is required";
    } else if (createForm.name.trim().length < 2) {
      errors.name = "Name must be at least 2 characters";
    } else if (createForm.name.trim().length > 100) {
      errors.name = "Name must be less than 100 characters";
    }
    setCreateErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const validateEditForm = (): boolean => {
    const errors: { name?: string } = {};
    if (!editForm.name.trim()) {
      errors.name = "Workspace name is required";
    } else if (editForm.name.trim().length < 2) {
      errors.name = "Name must be at least 2 characters";
    }
    setEditErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // ==================== CRUD OPERATIONS ====================
  const handleCreateWorkspace = async () => {
    if (!validateCreateForm()) return;

    setIsSubmitting(true);
    try {
      const response = await apiClient.post("/workspaces", {
        name: createForm.name.trim(),
        description: createForm.description.trim(),
      });

      if (response.data.success) {
        toast.success("Workspace created successfully!", {
          description: `"${createForm.name}" is ready to use.`,
        });
        setIsCreateDialogOpen(false);
        resetCreateForm();
        fetchWorkspaces();
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to create workspace");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditWorkspace = async () => {
    if (!editingWorkspace || !validateEditForm()) return;

    setIsSubmitting(true);
    try {
      await apiClient.put(`/workspaces/${editingWorkspace.id}`, {
        name: editForm.name.trim(),
        description: editForm.description.trim(),
      });

      toast.success("Workspace updated!");
      setIsEditDialogOpen(false);
      resetEditForm();
      fetchWorkspaces();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to update workspace");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!deletingWorkspace) return;

    // Prevent deleting current workspace
    if (deletingWorkspace.id === currentWorkspaceId) {
      toast.error("Cannot delete active workspace", {
        description: "Switch to another workspace first.",
      });
      setDeletingWorkspace(null);
      return;
    }

    setIsSubmitting(true);
    try {
      await apiClient.delete(`/workspaces/${deletingWorkspace.id}`);
      toast.success("Workspace deleted!");
      setDeletingWorkspace(null);
      fetchWorkspaces();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to delete workspace");
      setDeletingWorkspace(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  // const handleSwitchWorkspace = async (
  //   workspaceId: string,
  //   workspaceName: string,
  // ) => {
  //   const user = useAuthStore.getState().user;
  //   if (!user) return;

  //   // ✅ Update Zustand store
  //   useAuthStore.getState().updateUser({
  //     activeWorkspaceId: workspaceId,
  //     activeWorkspaceName: workspaceName,
  //   });

  //   toast.success(`Switched to "${workspaceName}"`);
  //   navigate("/dashboard");
  // };

  const handleSwitchWorkspace = async (
    workspaceId: string,
    workspaceName: string,
  ) => {
    const user = useAuthStore.getState().user;
    if (!user) return;

    setSwitchingWorkspace(workspaceId);
    try {
      const response = await apiClient.post(
        `/workspaces/${workspaceId}/switch`,
      );


      if (response.data.success) {
        const { id, name, accessToken, permissions, role } = response.data.data;

        useAuthStore
          .getState()
          .setAuth(
            {
              ...user,
              activeWorkspaceId: id,
              activeWorkspaceName: name,
              role: role,
              permissions: permissions,
            },
            accessToken,
          );

        toast.success(`Switched to "${name}"`);
        navigate("/dashboard");
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to switch workspace");
    } finally {
      setSwitchingWorkspace(null);
    }
  };

  const openEditDialog = (workspace: Workspace) => {
    setEditingWorkspace(workspace);
    setEditForm({
      name: workspace.name,
      description: workspace.description || "",
    });
    setIsEditDialogOpen(true);
  };

  // ==================== FORMAT HELPERS ====================
  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  // ==================== RENDER ====================
  return (
    <div className="mx-auto w-full min-w-0 space-y-4 overflow-x-hidden pb-6">
      {/* Header */}
      <PageHeader
        title="Workspaces"
        badge={workspaces.length > 0 ? workspaces.length : undefined}
        badgeTone="emerald"
        description="Manage all your workspaces — create, edit, delete, and switch between teams."
        actions={
          <Button
            className="min-h-[44px] w-full cursor-pointer gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 sm:min-h-[36px] sm:w-auto"
            onClick={() => setIsCreateDialogOpen(true)}
            disabled={isSubmitting}
          >
            <Plus className="h-4 w-4" />
            <span>New Workspace</span>
          </Button>
        }
      />

      {/* Search */}
      <FilterBar
        onClear={() => setSearchTerm("")}
        activeCount={searchTerm ? 1 : 0}
      >
        <FilterField label="Search" className="basis-full sm:max-w-md sm:flex-1">
          <SearchInput
            placeholder="Search workspaces by name..."
            ariaLabel="Search workspaces"
            value={searchTerm}
            onChange={setSearchTerm}
          />
        </FilterField>
      </FilterBar>

      {/* Workspaces Grid */}
      {isLoading ? (
        <SurfaceCard>
          <LoadingState variant="cards" rows={3} />
        </SurfaceCard>
      ) : fetchError ? (
        <SurfaceCard>
          <ErrorState
            title="Could not load workspaces"
            message={fetchError}
            onRetry={() => void fetchWorkspaces()}
          />
        </SurfaceCard>
      ) : filteredWorkspaces.length === 0 ? (
        <SurfaceCard>
          <EmptyState
            icon={Building2}
            title={
              searchTerm
                ? "No workspaces match your search"
                : "No workspaces yet"
            }
            description={
              searchTerm
                ? "Try a different search term or clear your filter."
                : "Create your first workspace to organize teams and tasks."
            }
            action={
              searchTerm ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSearchTerm("")}
                  className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
                >
                  Clear search
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={() => setIsCreateDialogOpen(true)}
                  className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
                >
                  <Plus className="h-4 w-4" />
                  Create Workspace
                </Button>
              )
            }
          />
        </SurfaceCard>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredWorkspaces.map((workspace) => {
            const isActive = workspace.id === currentWorkspaceId;
            const isSwitching = switchingWorkspace === workspace.id;

            return (
              <SurfaceCard
                key={workspace.id}
                className={`flex flex-col justify-between p-4 transition-all motion-reduce:transition-none sm:p-5 ${
                  isActive
                    ? "border-primary/60 bg-emerald-50/35 ring-1 ring-primary/30 dark:bg-emerald-950/15"
                    : "hover:border-primary/40 hover:shadow-md"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Building2 className="h-4 w-4" />
                      </div>
                      <h3 className="min-w-0 break-words pt-1 text-base font-semibold leading-snug text-foreground">
                        {workspace.name}
                      </h3>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {isActive && (
                        <Badge className="gap-1 rounded-full bg-emerald-100 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Current
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={
                          workspace.isActive
                            ? "rounded-full border-emerald-200 bg-emerald-50/60 text-[10px] text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : "rounded-full text-[10px] text-muted-foreground"
                        }
                      >
                        {workspace.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                  </div>

                  <p className="line-clamp-2 min-h-[2.5rem] text-sm text-muted-foreground">
                    {workspace.description || "No description provided."}
                  </p>

                  {/* Stats */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/70 pt-3 text-xs text-muted-foreground tabular-nums">
                    <div className="flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {workspace.memberCount}{" "}
                        {workspace.memberCount === 1 ? "member" : "members"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckSquare className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {workspace.taskCount}{" "}
                        {workspace.taskCount === 1 ? "task" : "tasks"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      <span>{formatDate(workspace.createdAt)}</span>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 space-y-2 border-t border-border/70 pt-3">
                  <div className="flex items-center gap-2">
                    {!isActive ? (
                      <Button
                        variant="default"
                        size="sm"
                        className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[36px]"
                        onClick={() =>
                          handleSwitchWorkspace(workspace.id, workspace.name)
                        }
                        disabled={isSwitching || isSubmitting}
                      >
                        {isSwitching ? (
                          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                        ) : (
                          <ArrowRight className="h-4 w-4" />
                        )}
                        Switch
                      </Button>
                    ) : (
                      <span className="flex-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        Active workspace
                      </span>
                    )}

                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={`Edit ${workspace.name}`}
                      title={`Edit ${workspace.name}`}
                      className="h-11 w-11 shrink-0 cursor-pointer sm:h-9 sm:w-9"
                      onClick={() => openEditDialog(workspace)}
                      disabled={isSubmitting}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>

                    {!isActive && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${workspace.name}`}
                        title={`Delete ${workspace.name}`}
                        className="h-11 w-11 shrink-0 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40 sm:h-9 sm:w-9"
                        onClick={() => setDeletingWorkspace(workspace)}
                        disabled={isSubmitting}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}

      {/* ====================== CREATE WORKSPACE DIALOG ====================== */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-md")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Create New Workspace</DialogTitle>
            <DialogDescription>
              Create a new workspace to organize your teams and projects
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-1.5">
              <Label htmlFor="create-name">Workspace Name*</Label>
              <Input
                id="create-name"
                value={createForm.name}
                onChange={(e) => {
                  setCreateForm({ ...createForm, name: e.target.value });
                  if (createErrors.name) setCreateErrors({});
                }}
                placeholder="e.g. Acme Corp"
                disabled={isSubmitting}
                className={`min-h-[44px] sm:min-h-[38px] ${
                  createErrors.name ? "border-rose-500" : ""
                }`}
                autoFocus
              />
              {createErrors.name && (
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  {createErrors.name}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-description">Description (Optional)</Label>
              <Textarea
                id="create-description"
                value={createForm.description}
                onChange={(e) =>
                  setCreateForm({ ...createForm, description: e.target.value })
                }
                placeholder="What is this workspace for?"
                rows={4}
                disabled={isSubmitting}
              />
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              variant="outline"
              onClick={() => {
                setIsCreateDialogOpen(false);
                resetCreateForm();
              }}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={handleCreateWorkspace}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Creating...
                </>
              ) : (
                "Create Workspace"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ====================== EDIT WORKSPACE DIALOG ====================== */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className={responsiveDialogClass("sm:max-w-md")}>
          <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle>Edit Workspace</DialogTitle>
            <DialogDescription>Update workspace details</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Workspace Name*</Label>
              <Input
                id="edit-name"
                value={editForm.name}
                onChange={(e) => {
                  setEditForm({ ...editForm, name: e.target.value });
                  if (editErrors.name) setEditErrors({});
                }}
                disabled={isSubmitting}
                className={`min-h-[44px] sm:min-h-[38px] ${
                  editErrors.name ? "border-rose-500" : ""
                }`}
              />
              {editErrors.name && (
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  {editErrors.name}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-description">Description</Label>
              <Textarea
                id="edit-description"
                value={editForm.description}
                onChange={(e) =>
                  setEditForm({ ...editForm, description: e.target.value })
                }
                rows={4}
                disabled={isSubmitting}
              />
            </div>
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t border-border bg-background px-4 py-3 sm:rounded-b-xl sm:px-6">
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              variant="outline"
              onClick={() => {
                setIsEditDialogOpen(false);
                resetEditForm();
              }}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
              onClick={handleEditWorkspace}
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
        open={!!deletingWorkspace}
        onOpenChange={() => setDeletingWorkspace(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Workspace</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <strong>{deletingWorkspace?.name}</strong>?
              <br />
              This action cannot be undone and all data inside this workspace
              will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isSubmitting}
              className="min-h-[44px] cursor-pointer sm:min-h-[36px]"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteWorkspace}
              className="min-h-[44px] cursor-pointer bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:min-h-[36px]"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Deleting...
                </>
              ) : (
                "Delete Workspace"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
