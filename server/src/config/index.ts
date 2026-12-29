// src/config/index.ts
import { loadAppEnv } from "../utils/loadEnv";
import { isTestRuntime } from "../utils/isTestRuntime";

const envLoad = loadAppEnv();
if (!envLoad.ok) {
  throw new Error(
    `Missing required environment variable(s): ${envLoad.missing.join(", ")}`,
  );
}

const runningTests = isTestRuntime();

export const config = {
  port: process.env.PORT || 3000,
  nodeEnv: process.env.NODE_ENV || "development",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  backendUrl: process.env.BACKEND_URL || "http://localhost:3000",

  jwt: {
    secret: process.env.JWT_SECRET!,
    refreshSecret: process.env.JWT_REFRESH_SECRET!,
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || "15d",
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || "15d",
  },

  smtp: runningTests
    ? {
        host: "mail.example.test",
        port: 465,
        secure: true,
        user: "test@example.test",
        pass: "test-smtp-pass-disabled",
        fromEmail: "noreply@example.test",
        fromName: "Origin CRM Test",
        sendDelayMs: 0,
        maxPerHour: 100,
      }
    : {
        host: process.env.SMTP_HOST || "",
        port: Number(process.env.SMTP_PORT || 465),
        secure:
          process.env.SMTP_SECURE !== undefined
            ? process.env.SMTP_SECURE.toLowerCase() === "true"
            : Number(process.env.SMTP_PORT || 465) === 465,
        user: process.env.SMTP_USER || "",
        pass: process.env.SMTP_PASS || "",
        fromEmail: process.env.MAIL_FROM_EMAIL || "",
        fromName: process.env.MAIL_FROM_NAME || "Origin CRM",
        sendDelayMs:
          process.env.MAIL_SEND_DELAY_MS !== undefined &&
          Number.isFinite(Number(process.env.MAIL_SEND_DELAY_MS))
            ? Math.max(0, Number(process.env.MAIL_SEND_DELAY_MS))
            : 1200,
        maxPerHour:
          process.env.MAIL_MAX_PER_HOUR !== undefined &&
          Number.isFinite(Number(process.env.MAIL_MAX_PER_HOUR))
            ? Math.max(1, Math.floor(Number(process.env.MAIL_MAX_PER_HOUR)))
            : 100,
      },

  cron: {
    logDir: process.env.CRON_LOG_DIR || "",
  },

  cookies: {
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    httpOnly: true,
    maxAge: 15 * 24 * 60 * 60 * 1000,
  },

  rateLimit: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
  },
};
