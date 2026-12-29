/**
 * Standalone CLI Cron Runner for server Cron Jobs (Node 24).
 *
 * Usage (server Cron Jobs):
 *   /home/<user>/nodevenv/<app-dir>/24/bin/node /home/<user>/<app-dir>/scripts/cron-runner.js --job=email_worker
 *   /home/<user>/nodevenv/<app-dir>/24/bin/node /home/<user>/<app-dir>/scripts/cron-runner.js --job=announcements_worker
 *   /home/<user>/nodevenv/<app-dir>/24/bin/node /home/<user>/<app-dir>/scripts/cron-runner.js --job=missed_punch_in_reminders
 *   /home/<user>/nodevenv/<app-dir>/24/bin/node /home/<user>/<app-dir>/scripts/cron-runner.js --job=event_reminders
 *   /home/<user>/nodevenv/<app-dir>/24/bin/node /home/<user>/<app-dir>/scripts/cron-runner.js --job=self_test
 *   /home/<user>/nodevenv/<app-dir>/24/bin/node /home/<user>/<app-dir>/scripts/cron-runner.js --job=cleanup
 */
import { loadAppEnv, resolveAppRoot } from "../utils/loadEnv";
import { writeCronLog, formatCronError } from "../utils/cronLogger";

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (const raw of argv) {
    if (!raw.startsWith("--")) continue;
    const eqIdx = raw.indexOf("=");
    if (eqIdx === -1) {
      args[raw.slice(2)] = "true";
    } else {
      args[raw.slice(2, eqIdx)] = raw.slice(eqIdx + 1);
    }
  }
  return args;
}

async function main() {
  const startedAt = Date.now();
  const args = parseArgs(process.argv.slice(2));
  const job = args.job || "email_worker";
  const appRoot = resolveAppRoot();

  // 1. Load env from .env + server .htaccess SetEnv before importing DB/config
  const envResult = loadAppEnv({
    appRoot,
    envFile: args.dotenv,
  });

  if (!envResult.ok) {
    writeCronLog(
      job,
      "error",
      `Missing required env var(s): ${envResult.missing.join(", ")} (sources=${envResult.loadedSources.join(",") || "none"})`,
    );
    process.exitCode = 1;
    return;
  }

  // Guard simulated-time flags so they can NEVER run in production
  const simulateNowRaw = args["simulate-now"];
  const ignoreHourFlag = args["ignore-hour"] === "true";
  const ignoreWindowFlag = args["ignore-window"] === "true";
  if (simulateNowRaw !== undefined || ignoreHourFlag || ignoreWindowFlag) {
    const isProd = String(process.env.NODE_ENV || "").toLowerCase() === "production";
    if (isProd) {
      writeCronLog(
        job,
        "error",
        "Simulated time flags (--simulate-now / --ignore-hour / --ignore-window) are strictly disabled when NODE_ENV=production",
      );
      process.exitCode = 1;
      return;
    }
    if (
      job !== "task_reminders" &&
      job !== "daily_digest" &&
      job !== "missed_punch_in_reminders" &&
      job !== "event_reminders"
    ) {
      writeCronLog(
        job,
        "error",
        "Simulated time flags are only allowed for task_reminders, daily_digest, missed_punch_in_reminders, and event_reminders",
      );
      process.exitCode = 1;
      return;
    }
  }

  let simulatedNow: Date | undefined;
  if (simulateNowRaw !== undefined) {
    const parsed = new Date(simulateNowRaw);
    if (Number.isNaN(parsed.getTime())) {
      writeCronLog(
        job,
        "error",
        `Invalid --simulate-now ISO timestamp: ${simulateNowRaw}`,
      );
      process.exitCode = 1;
      return;
    }
    simulatedNow = parsed;
  }

  // Dynamic imports AFTER env is loaded so config/db pick up server SetEnv vars
  const { db } = await import("../db/drizzle");
  const { sql } = await import("drizzle-orm");
  const { emailOutboxService } = await import(
    "../modules/email/email-outbox.service"
  );
  const { notificationService } = await import(
    "../modules/notifications/notification.service"
  );
  const { announcementService } = await import(
    "../modules/announcements/announcement.service"
  );
  const { missedPunchInService } = await import(
    "../modules/attendance/missed-punch-in.service"
  );
  const { userEventService } = await import(
    "../modules/events/user-event.service"
  );
  const { EmailService } = await import("../modules/auth/email.service");

  try {
    if (job === "self_test") {
      // Verify DB connectivity + UTC session timezone + required tables
      const [[tzRow]] = (await db.execute(
        sql`SELECT @@session.time_zone AS session_tz, UTC_TIMESTAMP() AS utc_now`,
      )) as any;

      const [tableRows] = (await db.execute(
        sql`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('email_outbox', 'cron_locks')`,
      )) as any;
      const foundTables = new Set(
        (tableRows || []).map((r: any) => r.TABLE_NAME || r.table_name),
      );
      const missingTables = ["email_outbox", "cron_locks"].filter(
        (t) => !foundTables.has(t),
      );
      if (missingTables.length > 0) {
        throw new Error(
          `Missing DB table(s): ${missingTables.join(", ")} — run 0012_email_outbox_and_cron.sql first`,
        );
      }

      // Verify SMTP TLS/auth handshake without sending any email
      await EmailService.verifySmtpConnection();

      const quota = await emailOutboxService.getHourlyUsage();
      const durationMs = Date.now() - startedAt;
      writeCronLog(
        job,
        "ok",
        `sources=${envResult.loadedSources.join(",") || "process.env"} db=ok tz=${tzRow?.session_tz || "unknown"} tables=ok smtp=ok quota_used=${quota.used}/${quota.limit} duration_ms=${durationMs}`,
      );
      return;
    }

    if (job === "cleanup") {
      const clearedBodies = await emailOutboxService.clearOldSentBodies();
      const clearedNotifications =
        await notificationService.clearOldReadNotifications();
      const durationMs = Date.now() - startedAt;
      writeCronLog(
        job,
        "ok",
        `cleared_sent_bodies=${clearedBodies} cleared_read_notifications=${clearedNotifications} duration_ms=${durationMs}`,
      );
      return;
    }

    if (job === "task_reminders") {
      const result = await notificationService.runTaskReminders({
        ...(simulatedNow ? { now: simulatedNow } : {}),
        ...(ignoreHourFlag ? { ignoreHour: true } : {}),
      });
      const durationMs = Date.now() - startedAt;
      if (result.locked) {
        writeCronLog(job, "skip", `lock_busy duration_ms=${durationMs}`);
        return;
      }
      const simTag = simulatedNow
        ? ` simulated_now=${simulatedNow.toISOString()}`
        : ignoreHourFlag
          ? " ignore_hour=true"
          : "";
      writeCronLog(
        job,
        "ok",
        `checked=${result.checkedTasks} created=${result.created} emails_queued=${result.emailsQueued}${simTag} duration_ms=${durationMs}`,
      );
      return;
    }

    if (job === "daily_digest") {
      const result = await notificationService.runDailyDigest({
        ...(simulatedNow ? { now: simulatedNow } : {}),
        ...(ignoreHourFlag ? { ignoreHour: true } : {}),
      });
      const durationMs = Date.now() - startedAt;
      if (result.locked) {
        writeCronLog(job, "skip", `lock_busy duration_ms=${durationMs}`);
        return;
      }
      const simTag = simulatedNow
        ? ` simulated_now=${simulatedNow.toISOString()}`
        : ignoreHourFlag
          ? " ignore_hour=true"
          : "";
      writeCronLog(
        job,
        "ok",
        `digests_queued=${result.digestsQueued} items_bundled=${result.itemsBundled}${simTag} duration_ms=${durationMs}`,
      );
      return;
    }

    if (job === "missed_punch_in_reminders") {
      const result = await missedPunchInService.runMissedPunchInReminders({
        ...(simulatedNow ? { now: simulatedNow } : {}),
        ...(ignoreWindowFlag ? { ignoreWindow: true } : {}),
      });
      const durationMs = Date.now() - startedAt;
      if (result.locked) {
        writeCronLog(job, "skip", `lock_busy duration_ms=${durationMs}`);
        return;
      }
      const simTag = simulatedNow
        ? ` simulated_now=${simulatedNow.toISOString()}`
        : ignoreWindowFlag
          ? " ignore_window=true"
          : "";
      writeCronLog(
        job,
        "ok",
        `ws=${result.workspacesChecked} eligible=${result.eligible} created=${result.inAppCreated} emails_queued=${result.emailsQueued} dupes=${result.skippedDuplicates} skip_disabled=${result.skippedDisabled} skip_window=${result.skippedWindow} skip_off=${result.skippedWeeklyOff} skip_holiday=${result.skippedHoliday}${simTag} duration_ms=${durationMs}`,
      );
      return;
    }

    if (job === "event_reminders") {
      const result = await userEventService.runEventReminders({
        ...(simulatedNow ? { now: simulatedNow } : {}),
      });
      const durationMs = Date.now() - startedAt;
      if (result.locked) {
        writeCronLog(job, "skip", `lock_busy duration_ms=${durationMs}`);
        return;
      }
      const simTag = simulatedNow
        ? ` simulated_now=${simulatedNow.toISOString()}`
        : "";
      writeCronLog(
        job,
        "ok",
        `checked=${result.checked} sent=${result.sent} created=${result.inAppCreated} emails_queued=${result.emailsQueued}${simTag} duration_ms=${durationMs}`,
      );
      return;
    }

    if (job === "announcements_worker") {
      const maxPerRun = args["max-per-run"]
        ? Math.max(1, parseInt(args["max-per-run"], 10) || 10)
        : 10;
      const result = await announcementService.processDueAnnouncements({ maxPerRun });
      const durationMs = Date.now() - startedAt;

      if (result.locked) {
        writeCronLog(job, "skip", `lock_busy duration_ms=${durationMs}`);
        return;
      }

      const level = result.failed > 0 ? "warn" : "ok";
      writeCronLog(
        job,
        level,
        `claimed=${result.claimed} sent=${result.sent} retried_stuck=${result.retriedStuck} failed=${result.failed} duration_ms=${durationMs}`,
      );
      return;
    }

    if (job === "email_worker") {
      const maxPerRun = args["max-per-run"]
        ? Math.max(1, parseInt(args["max-per-run"], 10) || 25)
        : 25;
      const result = await emailOutboxService.processPendingBatch({ maxPerRun });
      const durationMs = Date.now() - startedAt;

      if (result.locked) {
        writeCronLog(job, "skip", `lock_busy duration_ms=${durationMs}`);
        return;
      }

      const level = result.failed > 0 ? "warn" : "ok";
      writeCronLog(
        job,
        level,
        `claimed=${result.claimed} sent=${result.sent} retried=${result.retried} failed=${result.failed} cancelled=${result.cancelled} recovered=${result.recoveredLocks} cleared=${result.clearedBodies} quota_remaining=${result.quotaRemaining} duration_ms=${durationMs}`,
      );
      return;
    }

    writeCronLog(
      job,
      "error",
      `Unknown job "${job}". Valid jobs: email_worker, announcements_worker, missed_punch_in_reminders, event_reminders, task_reminders, daily_digest, self_test, cleanup`,
    );
    process.exitCode = 1;
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    writeCronLog(
      job,
      "error",
      `${formatCronError(err)} duration_ms=${durationMs}`,
    );
    process.exitCode = 1;
  } finally {
    await EmailService.shutdown().catch(() => {});
    await (db as any).$client?.end?.().catch(() => {});
  }
}

void main();
