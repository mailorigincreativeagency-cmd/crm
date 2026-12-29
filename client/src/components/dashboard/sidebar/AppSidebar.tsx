// src/components/dashboard/sidebar/AppSidebar.tsx
import {
  Bell,
  Building2,
  CalendarDays,
  ChartColumnBig,
  ChevronUp,
  Contact,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Logs,
  Mail,
  NotebookText,
  Settings,
  ShieldCheck,
  UserCog,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuthStore, useIsHydrated, useNotificationStore } from "@/stores";
import { useCrmConfig } from "@/hooks/useCrmConfig";
import { cn } from "@/lib/utils";

interface NavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  permission?: string;
  showUnreadBadge?: boolean;
}

// =========================================
// Menu Items Definition (permissions unchanged)
// =========================================

const CrmNav: NavItem[] = [
  {
    title: "Leads",
    url: "leads",
    icon: UserPlus,
    permission: "crm_leads",
  },
  {
    title: "Pipeline",
    url: "pipeline",
    icon: KanbanSquare,
    permission: "crm_deals",
  },
  {
    title: "Companies",
    url: "companies",
    icon: Building2,
    permission: "crm_companies",
  },
  {
    title: "Contacts",
    url: "contacts",
    icon: Contact,
    permission: "crm_contacts",
  },
];

const WorkspaceNav: NavItem[] = [
  {
    title: "Overview",
    url: "/",
    icon: LayoutDashboard,
    permission: "dashboard_access",
  },
  {
    title: "My Tasks",
    url: "tasks",
    icon: NotebookText,
    permission: "my_tasks",
  },
  {
    title: "Kanban board",
    url: "kanban",
    icon: KanbanSquare,
    permission: "kanban_board",
  },
  {
    title: "Calendar",
    url: "calendar",
    icon: CalendarDays,
    permission: "calendar",
  },
  {
    // Accessible to all signed-in users (matches App.tsx route)
    title: "Notifications",
    url: "notifications",
    icon: Bell,
    showUnreadBadge: true,
  },
];

const TeamNav: NavItem[] = [
  {
    title: "Email Center",
    url: "email-center",
    icon: Mail,
    permission: "email_center",
  },
  {
    title: "Teams",
    url: "teams",
    icon: Users,
    permission: "team_management",
  },
];

const Admin: NavItem[] = [
  {
    title: "Analytics",
    url: "analytics",
    icon: ChartColumnBig,
    permission: "analytics",
  },
  {
    title: "User Management",
    url: "user-management",
    icon: UserCog,
    permission: "user_management",
  },
  {
    title: "Role Management",
    url: "role-management",
    icon: ShieldCheck,
    permission: "role_management",
  },
  {
    title: "Activity Logs",
    url: "activity",
    icon: Logs,
    permission: "activity_logs",
  },
  {
    title: "CRM Setup",
    url: "setup",
    icon: Settings,
    permission: "role_management",
  },
  {
    title: "Email Queue",
    url: "email-queue",
    icon: Mail,
    permission: "user_management",
  },
];

const general = [
  {
    title: "Notifications",
    url: "notifications",
    permission: "settings",
  },
  {
    title: "Settings",
    url: "settings",
    permission: "settings",
  },
];

// Export all routes for DashboardLayout header
export const allDashboardRoutes = [
  ...CrmNav,
  ...WorkspaceNav,
  ...TeamNav,
  ...Admin,
  ...general,
];

function isRouteActive(pathname: string, url: string): boolean {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (url === "/") {
    return clean === "/dashboard";
  }
  const target = `/dashboard/${url}`;
  return clean === target || clean.startsWith(`${target}/`);
}

// =========================================
// AppSidebar Component
// =========================================

export function AppSidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();

  const isHydrated = useIsHydrated();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const unreadCount = useNotificationStore((state) => state.unreadCount);
  const resetNotifications = useNotificationStore((state) => state.reset);
  const { terminology } = useCrmConfig();

  const crmTitleFor = (url: string, fallback: string) => {
    if (url === "leads") return terminology.leads;
    if (url === "pipeline") return terminology.pipeline;
    if (url === "companies") return terminology.companies;
    if (url === "contacts") return terminology.contacts;
    return fallback;
  };

  const userName = user?.name || "";
  const userEmail = user?.email || "";
  const userInitials = user?.avatarInitials || "";
  const userRole = user?.role || "";
  const workspaceName = user?.activeWorkspaceName || "";

  const userPermissions = user?.permissions ?? [];
  const hasPermission = (permission: string) =>
    userPermissions.includes(permission);

  const filterByPermission = (items: NavItem[]) =>
    user
      ? items.filter((item) => !item.permission || hasPermission(item.permission))
      : items.filter((item) => !item.permission);

  const groups = [
    {
      key: "crm",
      label: "CRM",
      items: filterByPermission(CrmNav).map((item) => ({
        ...item,
        title: crmTitleFor(item.url, item.title),
      })),
    },
    { key: "workspace", label: "Workspace", items: filterByPermission(WorkspaceNav) },
    { key: "team", label: "Communication & Teams", items: filterByPermission(TeamNav) },
    { key: "admin", label: "Administration", items: filterByPermission(Admin) },
  ].filter((g) => g.items.length > 0);

  const handleNavClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  const handleLogout = async () => {
    try {
      if (isMobile) setOpenMobile(false);
      await logout();
      resetNotifications();
      toast.success("Logged out successfully");
      navigate("/");
    } catch {
      toast.error("Failed to logout");
    }
  };

  const getAvatarColor = () => {
    if (userRole === "Admin") return "bg-red-500";
    if (userRole === "Manager") return "bg-blue-500";
    return "bg-emerald-600";
  };

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  // Loading State
  if (!isHydrated) {
    return (
      <Sidebar className="h-full border-r border-sidebar-border">
        <SidebarHeader className="border-b border-sidebar-border/60 px-3 py-3">
          <div className="flex flex-row items-center gap-2">
            <Skeleton className="size-8 rounded-lg" />
            <Skeleton className="h-5 w-24" />
          </div>
        </SidebarHeader>
        <SidebarContent className="px-2 py-3">
          {[1, 2, 3].map((i) => (
            <SidebarGroup key={i} className="px-1 py-1.5">
              <SidebarGroupLabel>
                <Skeleton className="h-3 w-20" />
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {[1, 2, 3].map((j) => (
                    <SidebarMenuItem key={j}>
                      <div className="flex items-center gap-2.5 px-2.5 py-2">
                        <Skeleton className="size-4 rounded" />
                        <Skeleton className="h-4 w-28" />
                      </div>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border/60 p-2">
          <div className="flex items-center gap-2.5 p-2">
            <Skeleton className="size-8 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3 w-32" />
            </div>
          </div>
        </SidebarFooter>
      </Sidebar>
    );
  }

  const displayName = userName || "User";
  const displayEmail = userEmail || "";
  const displayInitials = userInitials || "U";
  const displayRole = userRole || "";

  return (
    <Sidebar className="h-full border-r border-sidebar-border">
      {/* Header */}
      <SidebarHeader className="border-b border-sidebar-border/70 px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/dashboard"
            onClick={handleNavClick}
            className="flex min-w-0 items-center gap-2.5 rounded-lg p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background/80 ring-1 ring-border/70">
              <img
                src="/logo.png"
                alt="Origin CRM logo"
                className="h-6 w-6 object-contain"
              />
            </div>
            <div className="min-w-0">
              <span className="pacifico-regular block text-lg leading-none tracking-wider text-sidebar-foreground">
                Origin CRM
              </span>
              {workspaceName && (
                <span className="mt-1 block truncate text-[11px] font-medium text-muted-foreground">
                  {workspaceName}
                </span>
              )}
            </div>
          </Link>

          {isMobile && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close navigation menu"
              onClick={() => setOpenMobile(false)}
              className="h-11 w-11 shrink-0 cursor-pointer rounded-full text-muted-foreground hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </Button>
          )}
        </div>
      </SidebarHeader>

      {/* Grouped Navigation */}
      <SidebarContent className="gap-0 px-2 py-2.5">
        {groups.map((group, groupIdx) => (
          <div key={group.key}>
            {groupIdx > 0 && (
              <SidebarSeparator className="mx-2 my-2 bg-sidebar-border/70" />
            )}
            <SidebarGroup className="px-1 py-1">
              <SidebarGroupLabel className="mb-1 h-auto px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {group.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-0.5">
                  {group.items.map((item) => {
                    const active = isRouteActive(location.pathname, item.url);
                    const to = `/dashboard${item.url === "/" ? "" : `/${item.url}`}`;
                    const Icon = item.icon;
                    const showBadge =
                      Boolean(item.showUnreadBadge) && unreadCount > 0;

                    return (
                      <SidebarMenuItem key={item.url} className="relative">
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-1.5 left-0 top-1.5 z-10 w-[3px] rounded-r-full bg-emerald-500"
                          />
                        )}
                        <SidebarMenuButton
                          asChild
                          isActive={active}
                          className={cn(
                            "min-h-[44px] rounded-lg px-2.5 py-2 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring motion-reduce:transition-none md:min-h-[36px] md:py-1.5",
                            active
                              ? "bg-emerald-50 font-semibold text-emerald-800 hover:bg-emerald-100/80 hover:text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                              : "font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                          )}
                        >
                          <Link
                            to={to}
                            onClick={handleNavClick}
                            aria-current={active ? "page" : undefined}
                            className="flex w-full items-center gap-2.5"
                          >
                            <Icon
                              className={cn(
                                "h-4 w-4 shrink-0",
                                active
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-muted-foreground",
                              )}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1 truncate">
                              {item.title}
                            </span>
                            {showBadge && (
                              <span
                                aria-label={`${unreadCount} unread notifications`}
                                className={cn(
                                  "ml-auto inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-bold leading-none tabular-nums",
                                  active
                                    ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950"
                                    : "bg-rose-600 text-white",
                                )}
                              >
                                {badgeText}
                              </span>
                            )}
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </div>
        ))}
      </SidebarContent>

      {/* Footer User Menu */}
      <SidebarFooter className="border-t border-sidebar-border/70 p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton className="h-auto min-h-[48px] cursor-pointer rounded-lg px-2.5 py-2 transition-colors hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground motion-reduce:transition-none">
                  <UserAvatar
                    name={displayName}
                    avatar={user?.avatar}
                    initials={displayInitials}
                    size="xs"
                    fallbackClassName={`${getAvatarColor()} text-white font-medium`}
                  />
                  <div className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm font-semibold leading-tight text-sidebar-foreground">
                      {displayName}
                    </p>
                    {displayEmail && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {displayEmail}
                      </p>
                    )}
                  </div>
                  <ChevronUp className="ml-auto size-4 shrink-0 text-muted-foreground" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>

              <DropdownMenuContent
                side="top"
                align="start"
                className="mb-2 w-60 max-w-[calc(100vw-2rem)]"
              >
                <div className="mb-1 border-b border-border px-2.5 py-2 text-xs text-muted-foreground">
                  <p className="truncate font-semibold text-foreground">
                    {displayName}
                  </p>
                  <p className="truncate">{displayEmail}</p>
                  {displayRole && (
                    <span className="mt-1.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {displayRole}
                    </span>
                  )}
                </div>
                <DropdownMenuItem asChild className="min-h-[40px]">
                  <Link
                    to="/dashboard/settings"
                    onClick={handleNavClick}
                    className="flex w-full cursor-pointer items-center gap-2"
                  >
                    <Settings className="size-4" />
                    <span>Settings</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-[40px] cursor-pointer text-destructive focus:text-destructive"
                  onClick={handleLogout}
                >
                  <div className="flex w-full items-center gap-2">
                    <LogOut className="size-4" />
                    <span>Log out</span>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
