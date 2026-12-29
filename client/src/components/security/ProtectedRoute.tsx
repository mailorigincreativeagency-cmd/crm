import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore, useIsHydrated } from "@/stores";
import Loading from "@/components/ui/Loading";
import { toast } from "sonner";
import { savePendingRedirect } from "@/components/dashboard/notifications/notificationLink";

interface ProtectedRouteProps {
  requiredPermission?: string;
  requiredPermissions?: string[];
  requireAll?: boolean;
  children?: React.ReactNode;
}

export default function ProtectedRoute({
  requiredPermission,
  requiredPermissions,
  requireAll = false,
  children,
}: ProtectedRouteProps) {
  const location = useLocation();
  const isHydrated = useIsHydrated();
  const user = useAuthStore((state) => state.user);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const permissions = user?.permissions ?? [];

  const hasPermission = (permission: string) =>
    permissions.includes(permission);

  const isDenied =
    isHydrated &&
    isAuthenticated &&
    !!user &&
    ((!!requiredPermission && !hasPermission(requiredPermission)) ||
      (!!requiredPermissions &&
        !requireAll &&
        !requiredPermissions.some((p) => hasPermission(p))) ||
      (!!requiredPermissions &&
        requireAll &&
        !requiredPermissions.every((p) => hasPermission(p))));

  const deniedDescription = requiredPermission
    ? "You don't have permission to access this page."
    : requireAll
      ? "You need all required permissions."
      : "You don't have the required permissions.";

  useEffect(() => {
    if (isDenied) {
      toast.error("Access Denied", { description: deniedDescription });
    }
  }, [isDenied, deniedDescription, location.pathname]);

  if (!isHydrated) {
    return <Loading />;
  }

  if (!isAuthenticated || !user) {
    savePendingRedirect(`${location.pathname}${location.search}`);
    return <Navigate to="/" state={{ from: location }} replace />;
  }

  if (isDenied) {
    return <Navigate to="/dashboard" replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}
