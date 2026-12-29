import fs from "fs";
import path from "path";
import { resolveAppRoot } from "./loadEnv";

const DEFAULT_MAX_LOG_BYTES = 1024 * 1024; // 1 MB
const DEFAULT_MAX_BACKUPS = 3; // cron.log.1 .. cron.log.3 (~4 MB cap)

/**
 * Strip tokens, passwords, query strings containing secrets, and bearer headers
 * so cron logs and `email_outbox.last_error` never leak sensitive data.
 */
export function sanitizeLogText(raw: unknown, maxLen = 400): string {
  let text = String(raw ?? "");
  text = text
    // Strip URL query strings on auth/reset/verify links
    .replace(/(https?:\/\/[^\s"'<>]+)\?[^\s"'<>]*/gi, "$1?[redacted]")
    // Strip Bearer tokens
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [redacted]")
    // Strip common key=value secrets
    .replace(
      /(token|password|pass|secret|api[_-]?key|authorization)\s*[:=]\s*[^\s,;'"&]+/gi,
      "$1=[redacted]",
    )
    // Collapse newlines so each cron log entry is a single clean line
    .replace(/\r?\n/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (text.length > maxLen) {
    text = `${text.slice(0, maxLen - 3)}...`;
  }
  return text;
}

/**
 * Format an error (including Drizzle-wrapped MySQL/MariaDB errors) with its DB
 * error code and message, while stripping SQL parameters, passwords, and tokens.
 */
export function formatCronError(err: any): string {
  const code = err?.code || err?.cause?.code || err?.originalError?.code;
  const errno = err?.errno ?? err?.cause?.errno;
  let message =
    err?.cause?.sqlMessage ||
    err?.sqlMessage ||
    err?.cause?.message ||
    err?.message ||
    "Unknown cron error";

  // Never include Drizzle's `params: ...` dump (may contain emails/tokens/HTML)
  message = String(message).replace(/\bparams:\s*[\s\S]*$/i, "").trim();

  const parts: string[] = [];
  if (code) parts.push(`code=${sanitizeLogText(code, 64)}`);
  if (errno !== undefined && errno !== null) parts.push(`errno=${Number(errno)}`);
  parts.push(`msg=${sanitizeLogText(message, 300)}`);
  return parts.join(" ");
}

export interface CronLogOptions {
  logDir?: string;
  fileName?: string;
  maxBytes?: number;
  maxBackups?: number;
  echo?: boolean;
}

export function resolveCronLogPath(options?: CronLogOptions): string {
  const dir =
    options?.logDir ||
    process.env.CRON_LOG_DIR?.trim() ||
    path.join(resolveAppRoot(), "logs", "cron");
  const fileName = options?.fileName || "cron.log";
  return path.join(dir, fileName);
}

export function rotateLogIfNeeded(
  filePath: string,
  maxBytes = DEFAULT_MAX_LOG_BYTES,
  maxBackups = DEFAULT_MAX_BACKUPS,
): void {
  if (!fs.existsSync(filePath)) return;
  const stat = fs.statSync(filePath);
  if (stat.size < maxBytes) return;

  // Drop oldest backup, shift .N-1 -> .N, move current -> .1
  const oldest = `${filePath}.${maxBackups}`;
  if (fs.existsSync(oldest)) {
    fs.unlinkSync(oldest);
  }
  for (let i = maxBackups - 1; i >= 1; i -= 1) {
    const src = `${filePath}.${i}`;
    const dst = `${filePath}.${i + 1}`;
    if (fs.existsSync(src)) {
      fs.renameSync(src, dst);
    }
  }
  fs.renameSync(filePath, `${filePath}.1`);
}

export function writeCronLog(
  job: string,
  level: "ok" | "warn" | "error" | "skip",
  message: string,
  options?: CronLogOptions,
): string {
  const timestamp = new Date().toISOString();
  const cleanMsg = sanitizeLogText(message);
  const line = `[${timestamp}] [${job}] [${level}] ${cleanMsg}`;

  const filePath = resolveCronLogPath(options);
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    rotateLogIfNeeded(
      filePath,
      options?.maxBytes ?? DEFAULT_MAX_LOG_BYTES,
      options?.maxBackups ?? DEFAULT_MAX_BACKUPS,
    );
    fs.appendFileSync(filePath, `${line}\n`, "utf8");
  } catch (err: any) {
    // Still surface to stderr if log dir is not writable
    process.stderr.write(
      `[${timestamp}] [cron_logger] [error] Failed to write ${filePath}: ${sanitizeLogText(err?.message)}\n`,
    );
  }

  if (options?.echo !== false) {
    if (level === "error") {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  }

  return line;
}
