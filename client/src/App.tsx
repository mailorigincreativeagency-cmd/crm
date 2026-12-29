// App.tsx
import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Loading from "./components/ui/Loading";

// Loader components
import DashboardOverviewLoader from "./components/loaders/DashboardOverviewLoader";
import MyTasksLoader from "./components/loaders/MyTasksLoader";
import KanbanBoardLoader from "./components/loaders/KanbanBoardLoader";
import CalendarLoader from "./components/loaders/CalendarLoader";
import AnalyticsLoader from "./components/loaders/AnalyticsLoader";
import EmailCenterLoader from "./components/loaders/EmailCenterLoader";
import TeamsLoader from "./components/loaders/TeamsLoader";
import UserManagementLoader from "./components/loaders/UserManagementLoader";
import ActivityLogLoader from "./components/loaders/ActivityLogLoader";
import ProtectedRoute from "./components/security/ProtectedRoute";
import { RoleManagementPage } from "./components/dashboard/role_management/RoleManagementPage";
import SettingsLoader from "./components/loaders/SettingsLoader";
import PublicRoute from "./components/security/PublicRoute";

// =========================================
// Lazy Loaded Page Components
// =========================================

// Public Auth Pages
const SigninPage = lazy(() => import("./pages/SigninPage"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const OAuthConsentPage = lazy(() => import("./pages/OAuthConsentPage"));

// Dashboard Layout
const DashboardLayout = lazy(
  () => import("./components/dashboard/DashboardLayout"),
);

// Application Section
const DashboardOverview = lazy(
  () => import("./components/dashboard/overview/DashboardOverview"),
);
const Mytasks = lazy(() => import("./components/dashboard/mytask/Mytasks"));
const KanbanBoard = lazy(
  () => import("./components/dashboard/kanban/KanbanBoard"),
);
const CrmCalendar = lazy(
  () => import("./components/dashboard/calendar/Calendar"),
);
const AnalyticsReport = lazy(
  () => import("./components/dashboard/analytics/Analytics"),
);
const Notifications = lazy(
  () => import("./components/dashboard/notifications/Notification"),
);
const EmailOutboxPage = lazy(
  () => import("./components/dashboard/admin/EmailOutboxPage"),
);
const EmailCenter = lazy(
  () => import("./components/dashboard/email_center/Email_Center"),
);
const Teams = lazy(() => import("./components/dashboard/teams/Teams"));

// CRM Section
const LeadsPage = lazy(() => import("./components/dashboard/crm/LeadsPage"));
const LeadDetailPage = lazy(
  () => import("./components/dashboard/crm/LeadDetailPage"),
);
const CompaniesPage = lazy(
  () => import("./components/dashboard/crm/CompaniesPage"),
);
const CompanyDetailPage = lazy(
  () => import("./components/dashboard/crm/CompanyDetailPage"),
);
const ContactsPage = lazy(
  () => import("./components/dashboard/crm/ContactsPage"),
);
const ContactDetailPage = lazy(
  () => import("./components/dashboard/crm/ContactDetailPage"),
);
const PipelinePage = lazy(
  () => import("./components/dashboard/crm/PipelinePage"),
);
const DealDetailPage = lazy(
  () => import("./components/dashboard/crm/DealDetailPage"),
);
const CrmSetupPage = lazy(
  () => import("./components/dashboard/crm/CrmSetupPage"),
);

// Admin Section
const UserManagementPage = lazy(
  () => import("./components/dashboard/user_management/User_Management"),
);
const ActivityLogsPage = lazy(
  () => import("./components/dashboard/activity_logs/ActivityLogsPage"),
);

// Settings & 404
const Settings = lazy(() => import("./components/dashboard/setting/Settings"));
const NotFound = lazy(() => import("./components/dashboard/NotFound"));

// =========================================
// App Component
// =========================================

export default function App() {
  return (
    <Routes>
      {/* ========================================= */}
      {/* Public Routes (No Auth Required)          */}
      {/* ========================================= */}
      <Route element={<PublicRoute />}>
        <Route path="/" element={<Navigate to="/signin" replace />} />
        <Route
          path="/signin"
          element={
            <Suspense fallback={<Loading />}>
              <SigninPage />
            </Suspense>
          }
        />
        <Route path="/signup" element={<Navigate to="/signin" replace />} />
        <Route
          path="/verify-email"
          element={
            <Suspense fallback={<Loading />}>
              <VerifyEmail />
            </Suspense>
          }
        />
        <Route
          path="/reset-password"
          element={
            <Suspense fallback={<Loading />}>
              <ResetPassword />
            </Suspense>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <Suspense fallback={<Loading />}>
              <ForgotPassword />
            </Suspense>
          }
        />
      </Route>

      {/* ========================================= */}
      {/* Protected Dashboard Routes               */}
      {/* ========================================= */}
      <Route element={<ProtectedRoute />}>
        {/* OAuth 2.1 consent screen for MCP AI app connections (MCP stays disabled) */}
        <Route
          path="/oauth/consent"
          element={
            <Suspense fallback={<Loading />}>
              <OAuthConsentPage />
            </Suspense>
          }
        />

        <Route
          path="/dashboard"
          element={
            <Suspense fallback={<Loading />}>
              <DashboardLayout />
            </Suspense>
          }
        >
          {/* Overview */}
          <Route
            element={<ProtectedRoute requiredPermission="dashboard_access" />}
          >
            <Route
              index
              element={
                <Suspense fallback={<DashboardOverviewLoader />}>
                  <DashboardOverview />
                </Suspense>
              }
            />
          </Route>

          {/* Application Section */}
          <Route element={<ProtectedRoute requiredPermission="my_tasks" />}>
            <Route
              path="tasks"
              element={
                <Suspense fallback={<MyTasksLoader />}>
                  <Mytasks />
                </Suspense>
              }
            />
          </Route>

          <Route element={<ProtectedRoute requiredPermission="kanban_board" />}>
            <Route
              path="kanban"
              element={
                <Suspense fallback={<KanbanBoardLoader />}>
                  <KanbanBoard />
                </Suspense>
              }
            />
          </Route>

          <Route element={<ProtectedRoute requiredPermission="calendar" />}>
            <Route
              path="calendar"
              element={
                <Suspense fallback={<CalendarLoader />}>
                  <CrmCalendar />
                </Suspense>
              }
            />
          </Route>

          <Route element={<ProtectedRoute requiredPermission="analytics" />}>
            <Route
              path="analytics"
              element={
                <Suspense fallback={<AnalyticsLoader />}>
                  <AnalyticsReport />
                </Suspense>
              }
            />
          </Route>

          <Route
            path="notifications"
            element={
              <Suspense fallback={<Loading />}>
                <Notifications />
              </Suspense>
            }
          />

          <Route element={<ProtectedRoute requiredPermission="email_center" />}>
            <Route
              path="email-center"
              element={
                <Suspense fallback={<EmailCenterLoader />}>
                  <EmailCenter />
                </Suspense>
              }
            />
          </Route>

          <Route
            element={<ProtectedRoute requiredPermission="team_management" />}
          >
            <Route
              path="teams"
              element={
                <Suspense fallback={<TeamsLoader />}>
                  <Teams />
                </Suspense>
              }
            />
          </Route>

          {/* CRM Section */}
          <Route element={<ProtectedRoute requiredPermission="crm_leads" />}>
            <Route
              path="leads"
              element={
                <Suspense fallback={<Loading />}>
                  <LeadsPage />
                </Suspense>
              }
            />
            <Route
              path="leads/:id"
              element={
                <Suspense fallback={<Loading />}>
                  <LeadDetailPage />
                </Suspense>
              }
            />
          </Route>

          <Route element={<ProtectedRoute requiredPermission="crm_companies" />}>
            <Route
              path="companies"
              element={
                <Suspense fallback={<Loading />}>
                  <CompaniesPage />
                </Suspense>
              }
            />
            <Route
              path="companies/:id"
              element={
                <Suspense fallback={<Loading />}>
                  <CompanyDetailPage />
                </Suspense>
              }
            />
          </Route>

          <Route element={<ProtectedRoute requiredPermission="crm_contacts" />}>
            <Route
              path="contacts"
              element={
                <Suspense fallback={<Loading />}>
                  <ContactsPage />
                </Suspense>
              }
            />
            <Route
              path="contacts/:id"
              element={
                <Suspense fallback={<Loading />}>
                  <ContactDetailPage />
                </Suspense>
              }
            />
          </Route>

          <Route element={<ProtectedRoute requiredPermission="crm_deals" />}>
            <Route
              path="pipeline"
              element={
                <Suspense fallback={<Loading />}>
                  <PipelinePage />
                </Suspense>
              }
            />
            <Route
              path="deals/:id"
              element={
                <Suspense fallback={<Loading />}>
                  <DealDetailPage />
                </Suspense>
              }
            />
          </Route>

          {/* Admin Section */}
          <Route
            element={<ProtectedRoute requiredPermission="user_management" />}
          >
            <Route
              path="user-management"
              element={
                <Suspense fallback={<UserManagementLoader />}>
                  <UserManagementPage />
                </Suspense>
              }
            />
          </Route>

          <Route
            element={<ProtectedRoute requiredPermission="role_management" />}
          >
            <Route
              path="role-management"
              element={
                <Suspense fallback={<UserManagementLoader />}>
                  <RoleManagementPage />
                </Suspense>
              }
            />
          </Route>

          <Route
            element={<ProtectedRoute requiredPermission="activity_logs" />}
          >
            <Route
              path="activity"
              element={
                <Suspense fallback={<ActivityLogLoader />}>
                  <ActivityLogsPage />
                </Suspense>
              }
            />
          </Route>

          <Route
            element={<ProtectedRoute requiredPermission="role_management" />}
          >
            <Route
              path="setup"
              element={
                <Suspense fallback={<Loading />}>
                  <CrmSetupPage />
                </Suspense>
              }
            />
          </Route>

          <Route
            element={<ProtectedRoute requiredPermission="user_management" />}
          >
            <Route
              path="email-queue"
              element={
                <Suspense fallback={<UserManagementLoader />}>
                  <EmailOutboxPage />
                </Suspense>
              }
            />
          </Route>

          {/* Settings */}
          <Route
            path="settings"
            element={
              <Suspense fallback={<SettingsLoader />}>
                <Settings />
              </Suspense>
            }
          />

          {/* Dashboard 404 */}
          <Route
            path="*"
            element={
              <Suspense fallback={<Loading />}>
                <NotFound />
              </Suspense>
            }
          />
        </Route>
      </Route>

      {/* Global 404 */}
      <Route
        path="*"
        element={
          <Suspense fallback={<Loading />}>
            <NotFound />
          </Suspense>
        }
      />
    </Routes>
  );
}
