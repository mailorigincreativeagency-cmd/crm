import { Navigate, Outlet } from "react-router-dom";
import { useAuthStore, useIsHydrated } from "@/stores";
import Loading from "@/components/ui/Loading";

export default function PublicRoute({
  children,
}: {
  children?: React.ReactNode;
}) {
  const isHydrated = useIsHydrated();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  // Still wait for hydration to ensure we know the true auth status
  if (!isHydrated) {
    return <Loading />;
  }

  // If user is ALREADY logged in, send them to the dashboard
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  // Otherwise, let them see the landing/login page
  return children ? <>{children}</> : <Outlet />;
}
