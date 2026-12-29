// components/dashboard/users/UserDetailDialog.tsx
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  Mail,
  Phone,
  Shield,
  Building2,
  Calendar,
  CheckCircle2,
  XCircle,
  Key,
  Clock,
  Users,
} from "lucide-react";
import { responsiveDialogClass } from "../../shared";

interface UserDetail {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  team?: string | null;
  department?: string;
  isActive: "Active" | "Deactivated";
  employmentType: "Full-time" | "Contract" | "Remote";
  emailVerified: boolean;
  avatar?: string | null;
  avatarInitials: string;
  permissions: string[];
  permissionsCount: number;
  workspaceId?: string;
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

interface UserDetailDialogProps {
  open: boolean;
  onClose: () => void;
  user: UserDetail | null;
}

const PERMISSION_LABELS: Record<string, string> = {
  dashboard_access: "Dashboard Access",
  my_tasks: "My Tasks",
  kanban_board: "Kanban Board",
  calendar: "Calendar",
  hr_dashboard: "HR Dashboard",
  attendance: "Attendance",
  leave_management: "Leave Management",
  leave_type_management: "Leave Type Management",
  hr_calendar: "HR Calendar",
  email_center: "Email Center",
  team_management: "Team Management",
  analytics: "Analytics",
  user_management: "User Management",
  workspaces: "Workspaces",
  role_management: "Role Management",
  activity_logs: "Activity Logs",
};

const PERMISSION_MODULES: Record<string, { label: string; color: string }> = {
  general: { label: "General", color: "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300" },
  tasks: { label: "Tasks", color: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300" },
  hr: { label: "HR", color: "bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300" },
  admin: { label: "Admin", color: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300" },
  teams: { label: "Teams", color: "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300" },
  communication: {
    label: "Communication",
    color: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
  analytics: { label: "Analytics", color: "bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300" },
};

function getModuleForPermission(permission: string): string {
  if (
    permission.startsWith("hr_") ||
    ["attendance", "leave_management", "leave_type_management"].includes(
      permission,
    )
  )
    return "hr";
  if (
    [
      "user_management",
      "workspaces",
      "role_management",
      "activity_logs",
    ].includes(permission)
  )
    return "admin";
  if (["my_tasks", "kanban_board", "calendar"].includes(permission))
    return "tasks";
  if (permission === "team_management") return "teams";
  if (permission === "email_center") return "communication";
  if (permission === "analytics") return "analytics";
  return "general";
}

function getRoleColor(role: string) {
  switch (role) {
    case "Admin":
      return "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300";
    case "HR":
      return "bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300";
    case "Manager":
      return "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300";
    default:
      return "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300";
  }
}

function getAvatarColor(role: string) {
  switch (role) {
    case "Admin":
      return "bg-red-500";
    case "HR":
      return "bg-purple-500";
    case "Manager":
      return "bg-blue-500";
    default:
      return "bg-green-500";
  }
}

export function UserDetailDialog({
  open,
  onClose,
  user,
}: UserDetailDialogProps) {
  if (!user) return null;

  console.log(user);
  // Group permissions by module
  const permissionGroups: Record<string, string[]> = {};
  user.permissions.forEach((perm) => {
    const module = getModuleForPermission(perm);
    if (!permissionGroups[module]) permissionGroups[module] = [];
    permissionGroups[module].push(perm);
  });

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className={responsiveDialogClass("sm:max-w-[550px]")}>
        <DialogHeader className="shrink-0 border-b border-border bg-background px-4 py-4 pr-12 text-left sm:px-6">
          <div className="flex items-center gap-3.5">
            <UserAvatar
              name={user.name}
              avatar={user.avatar}
              initials={user.avatarInitials}
              size="xl"
              fallbackClassName={`${getAvatarColor(user.role)} text-white text-xl font-bold`}
            />
            <div className="min-w-0">
              <DialogTitle className="truncate text-lg sm:text-xl">
                {user.name}
              </DialogTitle>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Badge className={getRoleColor(user.role)}>
                  <Shield className="mr-1 h-3 w-3" />
                  {user.role}
                </Badge>
                {user.isActive === "Active" ? (
                  <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <CheckCircle2 className="mr-1 h-3 w-3" /> Active
                  </Badge>
                ) : (
                  <Badge className="bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                    <XCircle className="mr-1 h-3 w-3" /> Deactivated
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
          {/* Contact Info */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Contact Information
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-3">
                <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Email</p>
                  <p className="truncate text-sm font-medium">{user.email}</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-3">
                <Phone className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Phone</p>
                  <p className="truncate text-sm font-medium">
                    {user.phone || "Not set"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <Separator />

          {/* Organization Info */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Organization
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-3">
                <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Team</p>
                  <p className="truncate text-sm font-medium">
                    {user.team || "Not assigned"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-3">
                <Calendar className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Joined</p>
                  <p className="text-sm font-medium tabular-nums">
                    {user.createdAt
                      ? new Date(user.createdAt).toLocaleDateString()
                      : "N/A"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-3">
                <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Last Login</p>
                  <p className="text-sm font-medium tabular-nums">
                    {user.lastLoginAt
                      ? new Date(user.lastLoginAt).toLocaleString()
                      : "Never"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-3">
                <Key className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Email Verified</p>
                  <p className="text-sm font-medium">
                    {user.emailVerified ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Yes
                      </span>
                    ) : (
                      <span className="text-rose-600 dark:text-rose-400">
                        No
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-lg bg-muted/40 p-3 sm:col-span-2">
                <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">
                    Employment Type
                  </p>
                  <p className="text-sm font-medium">
                    {user.employmentType || "Not Decided"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <Separator />

          {/* Permissions */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Permissions
              </h4>
              <Badge variant="secondary" className="tabular-nums">
                <Users className="mr-1 h-3 w-3" />
                {user.permissionsCount} permissions
              </Badge>
            </div>

            {Object.entries(permissionGroups).map(([module, perms]) => {
              const moduleInfo =
                PERMISSION_MODULES[module] || PERMISSION_MODULES.general;
              return (
                <div key={module} className="space-y-1.5">
                  <Badge className={moduleInfo.color + " text-xs"}>
                    {moduleInfo.label}
                  </Badge>
                  <div className="flex flex-wrap gap-1.5 pl-1">
                    {perms.map((perm) => (
                      <Badge
                        key={perm}
                        variant="outline"
                        className="bg-card text-xs"
                      >
                        {PERMISSION_LABELS[perm] || perm}
                      </Badge>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
