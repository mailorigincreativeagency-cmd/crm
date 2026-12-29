import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import compression from "compression";
import authRoutes from "./modules/auth/auth.routes";
import { errorHandler } from "./middlewares/error.middleware";
import userRoutes from "./modules/users/user.routes";
import { authenticate } from "./middlewares/auth.middleware";
import roleRoutes from "./modules/roles/role.routes";
import activityRoutes from "./modules/activity/activity.routes";
import workspaceRoutes from "./modules/workspaces/workspace.routes";
import teamRoutes from "./modules/teams/team.routes";
import emailRoutes from "./modules/email/email.routes";
import emailOutboxRoutes from "./modules/email/email-outbox.routes";
import notificationRoutes from "./modules/notifications/notification.routes";
import announcementRoutes from "./modules/announcements/announcement.routes";
import { servePublicEmailAsset } from "./modules/email/email.assets";
import attendanceRoutes from "./modules/attendance/attendance.routes";
import attendanceSettingsRoutes from "./modules/attendance/attendance-setting.routes";
import leaveRoutes from "./modules/leaves/leave.routes";
import taskRoutes from "./modules/tasks/task.routes";
import eventRoutes from "./modules/events/user-event.routes";
import dashboardRoutes from "./modules/dashboard/dashboard.routes";
import kanbanRoutes from "./modules/kanban/kanban.routes";
import calendarRoutes from "./modules/calendar/calendar.routes";
import hrCalendarRoutes from "./modules/hr-calendar/hr-calendar.routes";
import hrDashboardRoutes from "./modules/hr-dashboard/hr-dashboard.routes";
import analyticsRoutes from "./modules/analytics/analytics.routes";
import leaveTypesRoutes from "./modules/leave-types/leave-types.routes";
import reimbursementRoutes from "./modules/reimbursements/reimbursement.routes";
import {
  authenticateReimbursementFileView,
  serveReimbursementFile,
} from "./modules/reimbursements/reimbursement.files";
import {
  authenticateTaskAttachmentView,
  taskAttachmentService,
} from "./modules/tasks/task-attachment.service";
import { AppError } from "./utils/AppError";
import cookieParser from "cookie-parser";
import { EmailService } from "./modules/auth/email.service";
import {
  anonymousIpLimiter,
  authenticatedUserLimiter,
} from "./middlewares/rateLimit.middleware";
import config from "./config/config";
import path from "path";
import {
  createMcpApiRouter,
  createMcpProtocolRouter,
} from "./modules/mcp/mcp.oauth.routes";
import { testConnection } from "./db/drizzle";
import { isTestRuntime } from "./utils/isTestRuntime";

const app = express();

// ==================== TRUST PROXY ====================
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
} else {
  app.set("trust proxy", "loopback");
}

// ==================== MCP OAUTH & PROTOCOL (BEFORE WEB CORS / PARSERS) ====================
// Bearer-only route-scoped CORS, small body parser, and dedicated OAuth/MCP limiters
// strictly for /.well-known/oauth-*, /oauth/*, and /mcp.
app.use(createMcpProtocolRouter());

// ==================== CORS - MUST BE FIRST ====================
const PRODUCTION_ALLOWED_ORIGINS = [
  "https://taskflow.origincreativeagency.com",
];
const DEV_ALLOWED_ORIGINS = ["http://localhost:5173"];

let warnedEmptyFrontendUrl = false;

export function normalizeOrigin(raw: string): string {
  let value = raw.trim();
  while (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value.replace(/\/+$/, "");
}

export function resetFrontendUrlWarningForTesting(): void {
  warnedEmptyFrontendUrl = false;
}

export function buildAllowedOrigins(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const isProduction = env.NODE_ENV === "production";
  const rawFrontendUrl = String(env.FRONTEND_URL ?? "").trim();

  if (isProduction && !rawFrontendUrl && !warnedEmptyFrontendUrl) {
    warnedEmptyFrontendUrl = true;
    console.warn(
      "[CORS_WARNING] FRONTEND_URL is empty or unset in production. Allowing default origin https://taskflow.origincreativeagency.com.",
    );
  }

  const parsedFromEnv = rawFrontendUrl
    ? rawFrontendUrl
        .split(",")
        .map((entry) => normalizeOrigin(entry))
        .filter(Boolean)
    : [];

  return Array.from(
    new Set([
      ...PRODUCTION_ALLOWED_ORIGINS,
      ...parsedFromEnv,
      ...(isProduction ? [] : DEV_ALLOWED_ORIGINS),
    ]),
  );
}

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const allowedOrigins = buildAllowedOrigins();
    const normalized = normalizeOrigin(origin);
    if (allowedOrigins.includes(normalized)) {
      callback(null, true);
    } else {
      console.warn(`CORS blocked origin: ${origin}`);
      callback(new AppError("Not allowed by CORS", 403, "CORS_FORBIDDEN"));
    }
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "Accept",
    "Origin",
    "x-workspace-id",
  ],
  exposedHeaders: ["X-Total-Count", "Content-Range"],
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));

// ==================== HTTP COMPRESSION (safe filter) ====================
// Gzip/deflate JSON and text responses >= 1 KB, while strictly skipping
// binary downloads, images, media, Range streaming, and pre-compressed payloads.
const SKIP_COMPRESSION_PATH =
  /\/file(?:\?|$)|^\/api\/reimbursements\/files\/|^\/uploads\/|^\/api\/users\/avatar\/|^\/api\/email-assets\//i;
const SKIP_COMPRESSION_CONTENT_TYPE =
  /^(?:image|video|audio|font)\/|^application\/(?:pdf|zip|gzip|x-gzip|x-7z-compressed|x-rar-compressed|octet-stream)/i;

function shouldCompress(req: Request, res: Response): boolean {
  if (req.headers["x-no-compression"] || req.headers["range"]) {
    return false;
  }
  const urlPath = req.originalUrl || req.url || "";
  if (SKIP_COMPRESSION_PATH.test(urlPath)) {
    return false;
  }
  const disposition = String(res.getHeader("Content-Disposition") || "");
  if (/^\s*attachment\b/i.test(disposition)) {
    return false;
  }
  const contentType = String(res.getHeader("Content-Type") || "");
  if (contentType && SKIP_COMPRESSION_CONTENT_TYPE.test(contentType)) {
    return false;
  }
  return compression.filter(req, res);
}

app.use(
  compression({
    threshold: 1024,
    filter: shouldCompress,
  }),
);

// ==================== BODY PARSERS ====================
app.use(cookieParser());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// ==================== RATE LIMITER (after CORS) ====================
// Skip OPTIONS preflights & /health; limit verified users per userId (300/min)
// and anonymous/invalid-token requests strictly per IP (60/min).
app.use(authenticatedUserLimiter);
app.use(anonymousIpLimiter);

// Reimbursement receipts, proofs, and QR codes are strictly private:
// served only to authenticated same-workspace users with reimbursement view access.
// Both the primary API route and the legacy /uploads/reimbursements/:filename route
// use the exact same auth + workspace + permission checks (no public static access).
app.get(
  "/api/reimbursements/files/:filename",
  authenticateReimbursementFileView,
  serveReimbursementFile,
);
app.get(
  "/uploads/reimbursements/:filename",
  authenticateReimbursementFileView,
  serveReimbursementFile,
);

// Task attachments are strictly private: served only to authenticated same-workspace
// users who can view the owning task/sub-task (supports Bearer or verified refreshToken cookie
// for inline <img>/<audio>/<video> streaming with HTTP Range support).
app.get(
  "/api/tasks/attachments/:attachmentId/file",
  authenticateTaskAttachmentView,
  (req, res) => void taskAttachmentService.serveAttachmentFile(req, res),
);

// Public read-only endpoint strictly for Email Center images tracked in email_assets
// (isolated from private uploads so Gmail/Outlook can load images without auth cookies).
app.get("/api/email-assets/:filename", servePublicEmailAsset);

// ==================== ROUTES ====================
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/activities", activityRoutes);
app.use("/api/workspaces", workspaceRoutes);
app.use("/api/teams", teamRoutes);
app.use("/api/email", emailRoutes);
app.use("/api/admin/email-outbox", emailOutboxRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/announcements", announcementRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/attendance/settings", attendanceSettingsRoutes);
app.use("/api/leaves", leaveRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/kanban", kanbanRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/hr-calendar", hrCalendarRoutes);
app.use("/api/hr-dashboard", hrDashboardRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/leave-types", leaveTypesRoutes);
app.use("/api/reimbursements", reimbursementRoutes);
app.use("/api/mcp", createMcpApiRouter());

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/", (req, res) => {
  res.send("Working");
});

// Error handler (must be last)
app.use(errorHandler);

// app.listen(config.port, () => {
//   console.log(`Server running on port ${config.port}`);
// });

async function startServer() {
  await testConnection();

  const httpServer = app.listen(config.port, () => {
    console.log(`Server running on port ${config.port}`);
  });

  const handleShutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    await EmailService.shutdown();
    httpServer.close(() => {
      process.exit(0);
    });
  };

  process.once("SIGTERM", () => void handleShutdown("SIGTERM"));
  process.once("SIGINT", () => void handleShutdown("SIGINT"));
}

export { app, startServer };

// Start automatically unless running inside an automated test runner.
// Do NOT guard with `require.main === module`: Phusion Passenger loads server.js
// indirectly via its loader, where require.main !== module.
if (!isTestRuntime()) {
  void startServer();
}
