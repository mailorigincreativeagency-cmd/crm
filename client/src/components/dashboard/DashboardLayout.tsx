import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { allDashboardRoutes, AppSidebar } from "./sidebar/AppSidebar";
import { Link, Outlet, useLocation } from "react-router-dom";
import { ThemeToggle } from "../ui/theme-toggle";
import { NotificationBell } from "./notifications/NotificationBell";

export default function DashboardLayout() {
  const location = useLocation();

  const getPageTitle = (pathname: string) => {
    const cleanPath = pathname.replace(/\/+$/, "") || "/";
    if (/^\/dashboard\/announcements\/[^/]+$/.test(cleanPath)) {
      return "Announcement";
    }
    if (cleanPath === "/dashboard") {
      return "Overview";
    }
    const match = allDashboardRoutes.find((route) => {
      if (route.url === "/") return false;
      return cleanPath === `/dashboard/${route.url}`;
    });
    return match ? match.title : "Page Not Found";
  };

  return (
    <SidebarProvider className="min-h-screen">
      <div className="flex w-full">
        <AppSidebar />

        {/* CRITICAL FIX HERE: Added min-w-0 to prevent the main panel from expanding wider than the remaining viewport width */}
        <main className="flex-1 flex flex-col min-w-0">
          {/* Top Navbar Header */}
          <div className="flex w-full flex-row items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4 sm:py-3 md:pr-8">
            <div className="flex min-w-0 flex-row items-center gap-2 sm:gap-3">
              <SidebarTrigger className="h-11 w-11 shrink-0 cursor-pointer md:h-8 md:w-8" />
              <h1 className="truncate text-base font-semibold sm:text-xl">
                {getPageTitle(location.pathname)}
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <ThemeToggle />
              <NotificationBell />
            </div>
          </div>

          {/* Main Page Content Body */}
          {/* CRITICAL FIX HERE: Added w-full to ensure your nested pages stay constrained */}
          <div className="w-full p-3 sm:p-5 md:p-6">
            <Outlet />
          </div>
        </main>
      </div>
    </SidebarProvider>
  );
}
