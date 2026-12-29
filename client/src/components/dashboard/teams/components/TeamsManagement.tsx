import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Users,
  UserPlus,
  X,
  Loader2,
  Lock,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ListTodo,
} from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/api/client";
import { toast } from "sonner";
import { useAuthStore } from "@/stores";
import {
  PageHeader,
  FilterBar,
  FilterField,
  SearchInput,
  SurfaceCard,
  LoadingState,
  EmptyState,
  ErrorState,
  responsiveDialogClass,
} from "@/components/dashboard/shared";

interface TeamMember {
  id: string;
  name: string;
  initials: string;
  avatar?: string | null;
  email: string;
}

interface TeamTaskLoad {
  total: number;
  completed: number;
  open: number;
  overdue: number;
}

interface Team {
  id: string;
  name: string;
  description: string;
  members: TeamMember[];
  memberCount: number;
  taskLoad?: TeamTaskLoad;
  createdAt: string;
  color?: string;
}

export const TeamsManagement: React.FC = () => {
  const { user } = useAuthStore();
  const userPermissions = user?.permissions || [];
  const isAdmin = userPermissions.includes("user_management");
  const isHR = userPermissions.includes("hr_dashboard");
  const canManageAllTeams = isAdmin || isHR;
  const isTeamManager = userPermissions.includes("team_management");

  const [teams, setTeams] = useState<Team[]>([]);
  const [availableUsers, setAvailableUsers] = useState<TeamMember[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [deletingTeam, setDeletingTeam] = useState<Team | null>(null);
  const [teamForMembers, setTeamForMembers] = useState<Team | null>(null);

  const [formData, setFormData] = useState({ name: "", description: "" });
  const [formErrors, setFormErrors] = useState<{ name?: string }>({});
  const [memberSearchTerm, setMemberSearchTerm] = useState("");

  const fetchTeams = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await apiClient.get("/teams");
      if (response.data?.success) {
        setTeams(response.data.data || []);
      } else {
        setError("Failed to load teams.");
      }
    } catch (err) {
      console.error("Failed to fetch teams:", err);
      setError("Could not load teams. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchAvailableUsers = useCallback(async () => {
    try {
      const response = await apiClient.get("/teams/available-users");
      if (response.data?.success) {
        setAvailableUsers(
          (response.data.data || []).map((u: any) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            avatar: u.avatar || null,
            initials: u.name
              .split(" ")
              .map((n: string) => n[0])
              .join("")
              .toUpperCase()
              .slice(0, 2),
          })),
        );
      }
    } catch (err) {
      console.error("Failed to fetch users:", err);
    }
  }, []);

  useEffect(() => {
    void fetchTeams();
    void fetchAvailableUsers();
  }, [fetchTeams, fetchAvailableUsers]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([fetchTeams(), fetchAvailableUsers()]);
    setTimeout(() => setIsRefreshing(false), 450);
  };

  const filteredTeams = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description || "").toLowerCase().includes(q),
    );
  }, [teams, searchTerm]);

  const totals = useMemo(() => {
    const members = teams.reduce(
      (sum, t) => sum + (t.memberCount || t.members?.length || 0),
      0,
    );
    const openTasks = teams.reduce(
      (sum, t) => sum + Number(t.taskLoad?.open || 0),
      0,
    );
    const overdueTasks = teams.reduce(
      (sum, t) => sum + Number(t.taskLoad?.overdue || 0),
      0,
    );
    return { members, openTasks, overdueTasks };
  }, [teams]);

  const canEditTeam = (team: Team) =>
    canManageAllTeams ||
    (isTeamManager && team.members?.some((m) => m.id === user?.id));
  const canDeleteTeam = () => canManageAllTeams;
  const canManageMembers = () => canManageAllTeams || isTeamManager;

  const resetForm = () => {
    setFormData({ name: "", description: "" });
    setFormErrors({});
    setEditingTeam(null);
  };

  const validateForm = (): boolean => {
    const errors: { name?: string } = {};
    if (!formData.name.trim()) errors.name = "Team name is required";
    else if (formData.name.trim().length < 2)
      errors.name = "Name must be at least 2 characters";
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCreateTeam = async () => {
    if (!validateForm()) return;
    setIsSubmitting(true);
    try {
      const response = await apiClient.post("/teams", {
        name: formData.name.trim(),
        description: formData.description.trim(),
      });
      if (response.data?.success) {
        toast.success("Team created successfully!");
        setIsCreateDialogOpen(false);
        resetForm();
        void fetchTeams();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to create team");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditTeam = async () => {
    if (!editingTeam || !validateForm()) return;
    setIsSubmitting(true);
    try {
      await apiClient.put(`/teams/${editingTeam.id}`, {
        name: formData.name.trim(),
        description: formData.description.trim(),
      });
      toast.success("Team updated!");
      setEditingTeam(null);
      resetForm();
      void fetchTeams();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to update team");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteTeam = async () => {
    if (!deletingTeam) return;
    setIsSubmitting(true);
    try {
      await apiClient.delete(`/teams/${deletingTeam.id}`);
      toast.success("Team deleted!");
      setDeletingTeam(null);
      void fetchTeams();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete team");
      setDeletingTeam(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenEdit = (team: Team) => {
    setEditingTeam(team);
    setFormData({ name: team.name, description: team.description || "" });
    setFormErrors({});
  };

  const filteredAvailableUsers = useMemo(() => {
    if (!teamForMembers) return [];
    const q = memberSearchTerm.trim().toLowerCase();
    return availableUsers
      .filter((u) => !teamForMembers.members.some((m) => m.id === u.id))
      .filter(
        (u) =>
          !q ||
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q),
      );
  }, [availableUsers, teamForMembers, memberSearchTerm]);

  const syncUpdatedTeam = async (targetTeamId: string) => {
    const res = await apiClient.get("/teams");
    if (res.data?.success) {
      const nextTeams: Team[] = res.data.data || [];
      setTeams(nextTeams);
      const updated = nextTeams.find((t) => t.id === targetTeamId);
      if (updated) setTeamForMembers(updated);
    }
  };

  const handleAddMember = async (member: TeamMember) => {
    if (!teamForMembers) return;
    try {
      await apiClient.post(`/teams/${teamForMembers.id}/members`, {
        userId: member.id,
      });
      toast.success(`${member.name} added to team!`);
      await syncUpdatedTeam(teamForMembers.id);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to add member");
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!teamForMembers) return;
    try {
      await apiClient.delete(
        `/teams/${teamForMembers.id}/members/${memberId}`,
      );
      toast.success("Member removed from team!");
      await syncUpdatedTeam(teamForMembers.id);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to remove member");
    }
  };

  return (
    <div className="min-w-0 flex-1 space-y-5 p-3 sm:p-5 lg:p-6">
      <PageHeader
        title="Teams"
        description={
          canManageAllTeams
            ? "Organize teams, manage members, and monitor live task load"
            : "View your team, members, and task load"
        }
        badge={`${teams.length} team${teams.length === 1 ? "" : "s"}`}
        badgeTone="neutral"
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
            {canManageAllTeams && (
              <Button
                type="button"
                size="sm"
                onClick={() => setIsCreateDialogOpen(true)}
                className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[38px]"
              >
                <Plus className="h-4 w-4" />
                <span>Create Team</span>
              </Button>
            )}
          </>
        }
      />

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SurfaceCard padding="md" className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Total Teams
            </p>
            <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
              {teams.length}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <Users className="h-5 w-5" />
          </div>
        </SurfaceCard>

        <SurfaceCard padding="md" className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Assigned Members
            </p>
            <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
              {totals.members}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <UserPlus className="h-5 w-5" />
          </div>
        </SurfaceCard>

        <SurfaceCard padding="md" className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Open Top-Level Tasks
            </p>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-foreground">
                {totals.openTasks}
              </span>
              {totals.overdueTasks > 0 && (
                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {totals.overdueTasks} overdue
                </span>
              )}
            </div>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <ListTodo className="h-5 w-5" />
          </div>
        </SurfaceCard>
      </div>

      {/* Filter Bar */}
      <FilterBar
        onClear={() => setSearchTerm("")}
        activeCount={searchTerm.trim() ? 1 : 0}
      >
        <FilterField label="Search" className="sm:max-w-sm sm:flex-1">
          <SearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search teams by name or description..."
            ariaLabel="Search teams"
          />
        </FilterField>
      </FilterBar>

      {/* Teams Grid */}
      {isLoading ? (
        <SurfaceCard>
          <LoadingState variant="cards" rows={3} />
        </SurfaceCard>
      ) : error ? (
        <SurfaceCard>
          <ErrorState
            title="Could not load teams"
            message={error}
            onRetry={() => void fetchTeams()}
          />
        </SurfaceCard>
      ) : filteredTeams.length === 0 ? (
        <SurfaceCard>
          <EmptyState
            icon={Users}
            title={
              searchTerm ? "No teams match your search" : "No teams created yet"
            }
            description={
              searchTerm
                ? "Try a different search keyword."
                : canManageAllTeams
                  ? "Create your first team to organize members and track workload."
                  : "You haven't been assigned to a team yet."
            }
            action={
              !searchTerm && canManageAllTeams ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsCreateDialogOpen(true)}
                  className="min-h-[44px] cursor-pointer gap-1.5 sm:min-h-[36px]"
                >
                  <Plus className="h-4 w-4" />
                  Create Team
                </Button>
              ) : undefined
            }
          />
        </SurfaceCard>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {filteredTeams.map((team) => {
            const accent = team.color || "#6366f1";
            const load = team.taskLoad || {
              total: 0,
              completed: 0,
              open: 0,
              overdue: 0,
            };
            const completionPct =
              load.total > 0
                ? Math.round((load.completed / load.total) * 100)
                : 0;
            const memberCount = team.memberCount || team.members?.length || 0;

            return (
              <SurfaceCard
                key={team.id}
                padding="md"
                className="flex flex-col justify-between gap-4 transition-shadow hover:shadow-md motion-reduce:transition-none"
                style={{ borderLeftWidth: "4px", borderLeftColor: accent }}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-foreground">
                        {team.name}
                      </h2>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {team.description || "No description provided."}
                      </p>
                    </div>
                    <Badge
                      variant="secondary"
                      className="shrink-0 text-[11px] tabular-nums"
                    >
                      {memberCount} member{memberCount === 1 ? "" : "s"}
                    </Badge>
                  </div>

                  {/* Member Avatar Stack */}
                  {team.members && team.members.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <div className="flex -space-x-2">
                        {team.members.slice(0, 5).map((member) => (
                          <UserAvatar
                            key={member.id}
                            name={member.name}
                            avatar={member.avatar}
                            initials={member.initials}
                            size="md"
                            className="ring-2 ring-card"
                          />
                        ))}
                        {team.members.length > 5 && (
                          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-medium text-foreground ring-2 ring-card tabular-nums">
                            +{team.members.length - 5}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs italic text-muted-foreground">
                      No members assigned yet
                    </p>
                  )}

                  {/* Real Task Load Block */}
                  <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-muted-foreground">
                        Top-level task load
                      </span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {completionPct}% done
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full transition-all duration-500 motion-reduce:transition-none"
                        style={{
                          width: `${completionPct}%`,
                          backgroundColor: accent,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums">
                      <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300">
                        <ListTodo className="h-3 w-3" />
                        {load.open} open
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          load.overdue > 0
                            ? "font-semibold text-rose-600 dark:text-rose-400"
                            : "text-muted-foreground"
                        }`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {load.overdue} overdue
                      </span>
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        {load.completed} done
                      </span>
                    </div>
                  </div>
                </div>

                {/* Actions (always visible, 44px on mobile) */}
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  {canManageMembers() && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setMemberSearchTerm("");
                        setTeamForMembers(team);
                      }}
                      className="min-h-[44px] flex-1 cursor-pointer gap-1.5 sm:min-h-[36px]"
                    >
                      <UserPlus className="h-4 w-4" />
                      <span>Members</span>
                    </Button>
                  )}

                  {canEditTeam(team) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${team.name}`}
                      onClick={() => handleOpenEdit(team)}
                      className="h-11 w-11 cursor-pointer text-muted-foreground hover:text-foreground sm:h-9 sm:w-9"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}

                  {canDeleteTeam() && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${team.name}`}
                      onClick={() => setDeletingTeam(team)}
                      className="h-11 w-11 cursor-pointer text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40 sm:h-9 sm:w-9"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}

                  {!canManageMembers() && !canEditTeam(team) && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Lock className="h-3.5 w-3.5" />
                      <span>View only</span>
                    </div>
                  )}
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      )}

      {/* Create / Edit Team Dialog */}
      <Dialog
        open={isCreateDialogOpen || !!editingTeam}
        onOpenChange={(open) => {
          if (!open) {
            setIsCreateDialogOpen(false);
            setEditingTeam(null);
            resetForm();
          }
        }}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-md")}>
          <DialogHeader className="shrink-0 border-b border-border px-5 py-4">
            <DialogTitle>
              {editingTeam ? "Edit Team" : "Create New Team"}
            </DialogTitle>
            <DialogDescription>
              {editingTeam
                ? "Update team details below."
                : "Create a new team and assign members afterwards."}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="team-name">Team Name *</Label>
              <Input
                id="team-name"
                value={formData.name}
                onChange={(e) => {
                  setFormData({ ...formData, name: e.target.value });
                  if (formErrors.name) setFormErrors({});
                }}
                placeholder="e.g. Product Design"
                disabled={isSubmitting}
                className={`min-h-[44px] sm:min-h-[38px] ${
                  formErrors.name ? "border-rose-500" : ""
                }`}
                autoFocus
              />
              {formErrors.name && (
                <p className="text-xs text-rose-500">{formErrors.name}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="team-desc">Description</Label>
              <Textarea
                id="team-desc"
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                placeholder="What does this team focus on?"
                rows={3}
                disabled={isSubmitting}
              />
            </div>
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-muted/20 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsCreateDialogOpen(false);
                setEditingTeam(null);
                resetForm();
              }}
              disabled={isSubmitting}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() =>
                void (editingTeam ? handleEditTeam() : handleCreateTeam())
              }
              disabled={isSubmitting}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Saving...
                </>
              ) : editingTeam ? (
                "Save Changes"
              ) : (
                "Create Team"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={!!deletingTeam}
        onOpenChange={(open) => {
          if (!open) setDeletingTeam(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Team</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{" "}
              <strong>{deletingTeam?.name}</strong>? This action cannot be
              undone and all members will be removed from this team.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isSubmitting}
              className="min-h-[44px] sm:min-h-[38px]"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteTeam()}
              className="min-h-[44px] bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:min-h-[38px]"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />
                  Deleting...
                </>
              ) : (
                "Delete Team"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Manage Members Dialog */}
      <Dialog
        open={!!teamForMembers}
        onOpenChange={(open) => {
          if (!open) setTeamForMembers(null);
        }}
      >
        <DialogContent className={responsiveDialogClass("sm:max-w-2xl")}>
          <DialogHeader className="shrink-0 border-b border-border px-5 py-4">
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              {teamForMembers?.name}
            </DialogTitle>
            <DialogDescription>
              {teamForMembers?.members?.length || 0} member
              {(teamForMembers?.members?.length || 0) === 1 ? "" : "s"} · Manage
              team membership
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Current Members
              </h3>
              {teamForMembers?.members?.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                  No members yet
                </p>
              ) : (
                <div className="space-y-2">
                  {teamForMembers?.members.map((member) => (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          name={member.name}
                          avatar={member.avatar}
                          initials={member.initials}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {member.name}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {member.email}
                          </p>
                        </div>
                      </div>
                      {canManageMembers() && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${member.name}`}
                          className="h-11 w-11 shrink-0 cursor-pointer text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 sm:h-8 sm:w-8"
                          onClick={() => void handleRemoveMember(member.id)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canManageMembers() && (
              <div className="space-y-3 border-t border-border pt-5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Add Members
                </h3>
                <SearchInput
                  value={memberSearchTerm}
                  onChange={setMemberSearchTerm}
                  placeholder="Search employees..."
                  ariaLabel="Search employees to add"
                />
                <div className="space-y-2">
                  {filteredAvailableUsers.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                      No more employees available to add
                    </p>
                  ) : (
                    filteredAvailableUsers.map((candidate) => (
                      <div
                        key={candidate.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5 hover:bg-muted/40"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar
                            name={candidate.name}
                            avatar={candidate.avatar}
                            initials={candidate.initials}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {candidate.name}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {candidate.email}
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleAddMember(candidate)}
                          className="min-h-[44px] shrink-0 cursor-pointer gap-1.5 sm:min-h-[34px]"
                        >
                          <UserPlus className="h-4 w-4" />
                          <span>Add</span>
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 border-t border-border bg-muted/20 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setTeamForMembers(null)}
              className="min-h-[44px] cursor-pointer sm:min-h-[38px]"
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
