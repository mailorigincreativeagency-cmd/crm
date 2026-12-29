import { v4 as uuidv4 } from "uuid";
import { and, count, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { cronLocks, emailLogs, emailOutbox, users, workspaceMembers } from "../../db/schema";
import { config } from "../../config/index";
import { personalizeSubject, stripHtmlForSnippet } from "./email.html";
import { formatCronError, sanitizeLogText } from "../../utils/cronLogger";
import { AppError } from "../../utils/AppError";

const ONE_HOUR_MS = 60 * 60 * 1000;
const STALE_LOCK_MS = 10 * 60 * 1000;
const CRON_LOCK_TTL_MS = 5 * 60 * 1000;
const BODY_RETENTION_DAYS = 30;
const RETRY_BACKOFF_MINUTES = [2, 10, 30, 120];
const SENT_UPDATE_RETRY_DELAYS_MS = [100, 300, 900];
const REDACTED_MARKER = "[REDACTED: sensitive auth email]";

export interface EmailAttachmentInput {
  name: string;
  content: string;
}

export interface EnqueueEmailInput {
  workspaceId?: string | null;
  senderId?: string | null;
  recipientUserId?: string | null;
  recipientEmail: string;
  recipientName?: string | null;
  kind: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
  attachments?: EmailAttachmentInput[];
  isEssential?: boolean;
  requireActiveMember?: boolean;
  jobId?: string | null;
  dedupeKey?: string | null;
  maxAttempts?: number;
  executor?: any;
}

export interface SensitiveEmailInput {
  workspaceId?: string | null;
  senderId?: string | null;
  recipientUserId?: string | null;
  recipientEmail: string;
  recipientName?: string | null;
  kind: "auth.password_reset" | "auth.email_verification" | "user.onboarding";
  subject: string;
  htmlBody: string;
  textBody?: string;
}

export interface OutboxJobStatus {
  jobId: string;
  totalQueued: number;
  pendingCount: number;
  processingCount: number;
  sentCount: number;
  failedCount: number;
  cancelledCount: number;
  overLimitCount: number;
  overLimitRecipients: string[];
  failures: { email: string; error: string }[];
  status: "queued" | "processing" | "completed" | "rate_limited";
  createdAt: string;
  completedAt?: string;
}

export type MailTransportSender = (payload: {
  to: { email: string; name?: string }[];
  subject: string;
  htmlContent: string;
  textContent?: string;
  attachments?: EmailAttachmentInput[];
}) => Promise<{ messageId?: string }>;

let customSenderForTesting: MailTransportSender | null = null;

/**
 * Sanitize text so it can always be inserted into a `latin1` / `cp1252` MySQL/MariaDB
 * column (such as live `email_logs`) without throwing ER_TRUNCATED_WRONG_VALUE_FOR_FIELD.
 * The real SMTP email and `email_outbox` keep the original UTF-8 text unchanged.
 */
export function toLatin1SafeLogText(
  value: string | null | undefined,
  maxLength: number,
): string {
  const normalized = String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\u20B9/g, "INR ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "*")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[\u200D\uFE0E\uFE0F]/g, "")
    .replace(/[^\x00-\xFF]/gu, "?")
    .replace(/\s{2,}/g, " ")
    .trim();

  return normalized.slice(0, maxLength);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPermanentSmtpError(err: any): boolean {
  const code = Number(err?.responseCode ?? err?.code);
  if (Number.isFinite(code) && code >= 500 && code < 600) {
    return true;
  }
  const msg = String(err?.message || "");
  return /\b5\d\d\b.*(user unknown|mailbox unavailable|does not exist|invalid|rejected|relay denied)/i.test(
    msg,
  );
}

function computeNextAttemptAt(attempts: number): Date {
  const idx = Math.min(Math.max(attempts - 1, 0), RETRY_BACKOFF_MINUTES.length - 1);
  return new Date(Date.now() + RETRY_BACKOFF_MINUTES[idx] * 60 * 1000);
}

function isDuplicateKeyError(err: any): boolean {
  return (
    err?.code === "ER_DUP_ENTRY" ||
    err?.cause?.code === "ER_DUP_ENTRY" ||
    err?.errno === 1062 ||
    err?.cause?.errno === 1062
  );
}

async function sendViaDefaultOrMock(
  payload: Parameters<MailTransportSender>[0],
): Promise<{ messageId?: string }> {
  if (customSenderForTesting) {
    return customSenderForTesting(payload);
  }
  // Lazy import avoids circular dependency with auth/email.service.ts
  const { EmailService } = await import("../auth/email.service");
  return new EmailService().sendRawMail(payload);
}

export class EmailOutboxService {
  static setSenderForTesting(sender: MailTransportSender | null): void {
    customSenderForTesting = sender;
  }

  /**
   * Global hourly send usage across ALL processes and cron runs.
   * Counts BOTH `sent` rows (in last 1h) AND currently `processing` rows (in last 1h).
   */
  async getHourlyUsage(executor: any = db): Promise<{
    used: number;
    limit: number;
    remaining: number;
  }> {
    const cutoff = new Date(Date.now() - ONE_HOUR_MS);
    const [row] = await executor
      .select({ total: count() })
      .from(emailOutbox)
      .where(
        or(
          and(eq(emailOutbox.status, "sent"), gte(emailOutbox.sentAt, cutoff)),
          and(
            eq(emailOutbox.status, "processing"),
            or(
              gte(emailOutbox.lockedAt, cutoff),
              and(isNull(emailOutbox.lockedAt), gte(emailOutbox.createdAt, cutoff)),
            ),
          ),
        ),
      );

    const used = Number(row?.total ?? 0);
    const limit = config.smtp.maxPerHour;
    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
    };
  }

  /**
   * Enforce: never email inactive users or users outside the target workspace.
   */
  async isRecipientEligible(
    params: {
      recipientUserId?: string | null;
      recipientEmail: string;
      workspaceId?: string | null;
      requireActiveMember: boolean;
    },
    executor: any = db,
  ): Promise<{ eligible: boolean; reason?: string }> {
    if (!params.requireActiveMember) {
      return { eligible: true };
    }

    const emailNormalized = params.recipientEmail.trim().toLowerCase();
    let userRow: { id: string; isActive: string } | undefined;

    if (params.recipientUserId) {
      const [found] = await executor
        .select({ id: users.id, isActive: users.isActive })
        .from(users)
        .where(eq(users.id, params.recipientUserId))
        .limit(1);
      userRow = found;
      if (!userRow) {
        return { eligible: false, reason: "Recipient user not found" };
      }
    } else {
      const [found] = await executor
        .select({ id: users.id, isActive: users.isActive })
        .from(users)
        .where(eq(users.email, emailNormalized))
        .limit(1);
      userRow = found;
      if (!userRow && params.workspaceId) {
        return { eligible: false, reason: "Recipient is not a workspace member" };
      }
    }

    if (userRow && userRow.isActive !== "Active") {
      return { eligible: false, reason: "Recipient account is inactive" };
    }

    if (params.workspaceId && userRow) {
      const [membership] = await executor
        .select({ id: workspaceMembers.id })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, params.workspaceId),
            eq(workspaceMembers.userId, userRow.id),
          ),
        )
        .limit(1);
      if (!membership) {
        return { eligible: false, reason: "Recipient is no longer in workspace" };
      }
    }

    return { eligible: true };
  }

  /**
   * Persist an email into `email_outbox` for server Cron delivery.
   * Never drops recipients silently when hourly quota is full — they stay `pending`.
   */
  async enqueue(input: EnqueueEmailInput): Promise<{
    queued: boolean;
    id?: string;
    reason?: "duplicate" | "recipient_ineligible";
    message?: string;
  }> {
    const targetDb = input.executor ?? db;
    const recipientEmail = input.recipientEmail.trim().toLowerCase();
    const requireActiveMember = input.requireActiveMember ?? true;

    const eligibility = await this.isRecipientEligible(
      {
        recipientUserId: input.recipientUserId,
        recipientEmail,
        workspaceId: input.workspaceId,
        requireActiveMember,
      },
      targetDb,
    );

    if (!eligibility.eligible) {
      return {
        queued: false,
        reason: "recipient_ineligible",
        message: eligibility.reason,
      };
    }

    const id = uuidv4();
    const cleanSubject = personalizeSubject(input.subject);
    const textBody = input.textBody?.trim()
      ? input.textBody
      : stripHtmlForSnippet(input.htmlBody);
    const attachmentsJson =
      input.attachments && input.attachments.length > 0
        ? JSON.stringify(input.attachments)
        : null;

    try {
      await targetDb.insert(emailOutbox).values({
        id,
        workspaceId: input.workspaceId || null,
        senderId: input.senderId || null,
        recipientUserId: input.recipientUserId || null,
        recipientEmail,
        recipientName: input.recipientName || null,
        kind: input.kind,
        isEssential: Boolean(input.isEssential),
        isRedacted: false,
        requireActiveMember,
        subject: cleanSubject,
        htmlBody: input.htmlBody,
        textBody,
        attachmentsJson,
        jobId: input.jobId || null,
        dedupeKey: input.dedupeKey || null,
        status: "pending",
        attempts: 0,
        maxAttempts: input.maxAttempts ?? 4,
        nextAttemptAt: sql`UTC_TIMESTAMP()`,
      });
    } catch (err: any) {
      if (input.dedupeKey && isDuplicateKeyError(err)) {
        return { queued: false, reason: "duplicate" };
      }
      throw err;
    }

    return { queued: true, id };
  }

  /**
   * Immediately sends sensitive auth/security emails (password reset, verification,
   * onboarding temp password) WITHOUT storing tokens, links, or temp passwords in DB.
   * Counts toward the global hourly limit (`processing` -> `sent`).
   */
  async sendSensitiveImmediate(input: SensitiveEmailInput): Promise<{
    sent: boolean;
    id: string;
    messageId?: string;
    rateLimited?: boolean;
  }> {
    const id = uuidv4();
    const recipientEmail = input.recipientEmail.trim().toLowerCase();
    const cleanSubject = personalizeSubject(input.subject);
    const now = new Date();

    const usage = await this.getHourlyUsage();
    if (usage.remaining <= 0) {
      await db.insert(emailOutbox).values({
        id,
        workspaceId: input.workspaceId || null,
        senderId: input.senderId || null,
        recipientUserId: input.recipientUserId || null,
        recipientEmail,
        recipientName: input.recipientName || null,
        kind: input.kind,
        isEssential: true,
        isRedacted: true,
        requireActiveMember: false,
        subject: cleanSubject,
        htmlBody: REDACTED_MARKER,
        textBody: REDACTED_MARKER,
        status: "failed",
        attempts: 1,
        maxAttempts: 1,
        lockedAt: now,
        lockedBy: "immediate",
        bodyClearedAt: now,
        lastError: `Hourly mail limit (${usage.limit}/hr) reached`,
      });
      const err = new AppError(
        `Hourly mail limit (${usage.limit}/hr) reached`,
        429,
        "MAIL_RATE_LIMIT",
      );
      throw err;
    }

    // Reserve hourly quota slot immediately as `processing` with redacted body
    await db.insert(emailOutbox).values({
      id,
      workspaceId: input.workspaceId || null,
      senderId: input.senderId || null,
      recipientUserId: input.recipientUserId || null,
      recipientEmail,
      recipientName: input.recipientName || null,
      kind: input.kind,
      isEssential: true,
      isRedacted: true,
      requireActiveMember: false,
      subject: cleanSubject,
      htmlBody: REDACTED_MARKER,
      textBody: REDACTED_MARKER,
      status: "processing",
      attempts: 1,
      maxAttempts: 1,
      lockedAt: now,
      lockedBy: "immediate",
      bodyClearedAt: now,
    });

    try {
      const info = await sendViaDefaultOrMock({
        to: [
          {
            email: recipientEmail,
            name: input.recipientName || undefined,
          },
        ],
        subject: cleanSubject,
        htmlContent: input.htmlBody,
        textContent:
          input.textBody?.trim() || stripHtmlForSnippet(input.htmlBody),
      });

      await db
        .update(emailOutbox)
        .set({
          status: "sent",
          sentAt: new Date(),
          lockedAt: null,
          lockedBy: null,
          providerMessageId: info?.messageId || null,
          lastError: null,
        })
        .where(eq(emailOutbox.id, id));

      return { sent: true, id, messageId: info?.messageId };
    } catch (error: any) {
      const safeError = sanitizeLogText(
        error?.message || "Failed to send sensitive email",
      );
      await db
        .update(emailOutbox)
        .set({
          status: "failed",
          lockedAt: null,
          lockedBy: null,
          lastError: safeError,
        })
        .where(eq(emailOutbox.id, id));

      throw new Error(safeError);
    }
  }

  /**
   * DB mutex so overlapping server cron runs never fight over the same job.
   */
  async acquireCronLock(jobName: string, workerId: string): Promise<boolean> {
    await db
      .insert(cronLocks)
      .values({
        jobName,
        lockedUntil: new Date("1970-01-02T00:00:00.000Z"),
        lockedBy: "",
      })
      .onDuplicateKeyUpdate({ set: { jobName } });

    const [result] = await db
      .update(cronLocks)
      .set({
        lockedUntil: sql`TIMESTAMPADD(SECOND, ${Math.floor(CRON_LOCK_TTL_MS / 1000)}, UTC_TIMESTAMP())`,
        lockedBy: workerId,
      })
      .where(
        and(
          eq(cronLocks.jobName, jobName),
          lte(cronLocks.lockedUntil, sql`UTC_TIMESTAMP()`),
        ),
      );

    return Number((result as any)?.affectedRows ?? 0) === 1;
  }

  async releaseCronLock(
    jobName: string,
    workerId: string,
    status: "ok" | "warn" | "error" | "skip",
    summary: Record<string, any>,
  ): Promise<void> {
    await db
      .update(cronLocks)
      .set({
        lockedUntil: new Date("1970-01-02T00:00:00.000Z"),
        lastRunAt: new Date(),
        lastStatus: status,
        lastSummary: summary,
      })
      .where(and(eq(cronLocks.jobName, jobName), eq(cronLocks.lockedBy, workerId)));
  }

  /**
   * Clear html_body, text_body, and attachments_json for `sent` emails older than 30 days.
   */
  async clearOldSentBodies(retentionDays = BODY_RETENTION_DAYS): Promise<number> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const [result] = await db
      .update(emailOutbox)
      .set({
        htmlBody: "",
        textBody: "",
        attachmentsJson: null,
        bodyClearedAt: new Date(),
      })
      .where(
        and(
          eq(emailOutbox.status, "sent"),
          lt(emailOutbox.sentAt, cutoff),
          isNull(emailOutbox.bodyClearedAt),
        ),
      );
    return Number((result as any)?.affectedRows ?? 0);
  }

  /**
   * Write an `email_logs` audit row using latin1-safe values for every string column.
   * Logging errors are swallowed and recorded cleanly so they can NEVER requeue or
   * resend an email that SMTP has already accepted (or hide a permanent failure).
   */
  private async writeEmailLogSafe(entry: {
    workspaceId: string;
    senderId: string;
    recipientEmail: string;
    subject: string;
    status: "sent" | "failed";
  }): Promise<void> {
    try {
      await db.insert(emailLogs).values({
        workspaceId: toLatin1SafeLogText(entry.workspaceId, 36),
        senderId: toLatin1SafeLogText(entry.senderId, 36),
        recipientEmail: toLatin1SafeLogText(entry.recipientEmail, 255),
        subject: toLatin1SafeLogText(entry.subject, 255),
        status: toLatin1SafeLogText(entry.status, 20),
      });
    } catch (logErr: any) {
      console.error(
        "[EMAIL_LOG_ERROR]",
        sanitizeLogText(formatCronError(logErr)),
      );
    }
  }

  /**
   * Persist `status = 'sent'` after SMTP accepts, retrying transient DB errors a few
   * times with short delays before giving up (never throwing back into SMTP retry logic).
   */
  private async markSentWithRetry(params: {
    id: string;
    attempts: number;
    messageId?: string | null;
    retryDelaysMs?: number[];
  }): Promise<boolean> {
    const delays = params.retryDelaysMs ?? SENT_UPDATE_RETRY_DELAYS_MS;
    const totalTries = delays.length + 1;

    for (let attempt = 1; attempt <= totalTries; attempt += 1) {
      try {
        await db
          .update(emailOutbox)
          .set({
            status: "sent",
            attempts: params.attempts,
            sentAt: new Date(),
            lockedAt: null,
            lockedBy: null,
            providerMessageId: params.messageId || null,
            lastError: null,
          })
          .where(eq(emailOutbox.id, params.id));
        return true;
      } catch (postSendErr: any) {
        console.error(
          `[EMAIL_OUTBOX_POST_SEND_ERROR] attempt=${attempt}/${totalTries}`,
          sanitizeLogText(formatCronError(postSendErr)),
        );
        if (attempt <= delays.length) {
          const waitMs = delays[attempt - 1];
          if (waitMs > 0) await sleep(waitMs);
        }
      }
    }

    return false;
  }

  /**
   * Process pending `email_outbox` rows sequentially with global DB hourly quota,
   * stale lock recovery, pre-send active/workspace re-checks, and exponential backoff.
   */
  async processPendingBatch(options?: {
    maxPerRun?: number;
    workerId?: string;
    skipLock?: boolean;
    sendDelayMs?: number;
  }): Promise<{
    locked: boolean;
    claimed: number;
    sent: number;
    failed: number;
    retried: number;
    cancelled: number;
    recoveredLocks: number;
    clearedBodies: number;
    quotaRemaining: number;
  }> {
    const maxPerRun = Math.max(1, Math.min(200, options?.maxPerRun ?? 25));
    const workerId = options?.workerId || `worker-${uuidv4().slice(0, 8)}`;
    const delayMs = options?.sendDelayMs ?? config.smtp.sendDelayMs;

    if (!options?.skipLock) {
      const acquired = await this.acquireCronLock("email_worker", workerId);
      if (!acquired) {
        return {
          locked: true,
          claimed: 0,
          sent: 0,
          failed: 0,
          retried: 0,
          cancelled: 0,
          recoveredLocks: 0,
          clearedBodies: 0,
          quotaRemaining: (await this.getHourlyUsage()).remaining,
        };
      }
    }

    let claimed = 0;
    let sent = 0;
    let failed = 0;
    let retried = 0;
    let cancelled = 0;
    let recoveredLocks = 0;
    let clearedBodies = 0;

    try {
      // 1. Recover stale processing locks (>10 min old, never re-queue redacted auth sends).
      //    Count every stale-lock recovery as an attempt so rows stop at max_attempts
      //    and become `failed` instead of resending forever.
      const staleCutoff = new Date(Date.now() - STALE_LOCK_MS);
      const staleCondition = and(
        eq(emailOutbox.status, "processing"),
        eq(emailOutbox.isRedacted, false),
        lt(emailOutbox.lockedAt, staleCutoff),
      );

      // First mark stale locks that would reach or exceed max_attempts as `failed`.
      const [exhaustedStale] = await db
        .update(emailOutbox)
        .set({
          status: "failed",
          attempts: sql`${emailOutbox.attempts} + 1`,
          lockedAt: null,
          lockedBy: null,
          lastError: "Recovered from stale processing lock (max attempts reached)",
        })
        .where(
          and(
            staleCondition,
            sql`${emailOutbox.attempts} + 1 >= ${emailOutbox.maxAttempts}`,
          ),
        );
      const exhaustedStaleCount = Number((exhaustedStale as any)?.affectedRows ?? 0);

      // Then requeue remaining stale locks with attempts incremented.
      const [recovered] = await db
        .update(emailOutbox)
        .set({
          status: "pending",
          attempts: sql`${emailOutbox.attempts} + 1`,
          lockedAt: null,
          lockedBy: null,
          nextAttemptAt: sql`UTC_TIMESTAMP()`,
          lastError: "Recovered from stale processing lock",
        })
        .where(
          and(
            staleCondition,
            sql`${emailOutbox.attempts} + 1 < ${emailOutbox.maxAttempts}`,
          ),
        );
      const requeuedStaleCount = Number((recovered as any)?.affectedRows ?? 0);
      recoveredLocks = exhaustedStaleCount + requeuedStaleCount;
      failed += exhaustedStaleCount;

      // 2. Check global DB hourly quota (counts BOTH sent AND currently processing)
      let quota = await this.getHourlyUsage();
      if (quota.remaining > 0) {
        const take = Math.min(maxPerRun, quota.remaining);
        const candidates = await db
          .select({ id: emailOutbox.id })
          .from(emailOutbox)
          .where(
            and(
              eq(emailOutbox.status, "pending"),
              lte(emailOutbox.nextAttemptAt, sql`UTC_TIMESTAMP()`),
            ),
          )
          .orderBy(emailOutbox.nextAttemptAt, emailOutbox.createdAt)
          .limit(take);

        const claimedIds: string[] = [];
        for (const row of candidates) {
          const [upd] = await db
            .update(emailOutbox)
            .set({
              status: "processing",
              lockedAt: new Date(),
              lockedBy: workerId,
            })
            .where(
              and(eq(emailOutbox.id, row.id), eq(emailOutbox.status, "pending")),
            );
          if (Number((upd as any)?.affectedRows ?? 0) === 1) {
            claimedIds.push(row.id);
          }
        }

        claimed = claimedIds.length;
        let lastSendFinishedAt = 0;

        for (const id of claimedIds) {
          const [item] = await db
            .select()
            .from(emailOutbox)
            .where(eq(emailOutbox.id, id))
            .limit(1);
          if (!item) continue;

          // 3. Re-verify recipient is still active & in workspace right before SMTP send
          const eligibility = await this.isRecipientEligible({
            recipientUserId: item.recipientUserId,
            recipientEmail: item.recipientEmail,
            workspaceId: item.workspaceId,
            requireActiveMember: item.requireActiveMember,
          });

          if (!eligibility.eligible) {
            await db
              .update(emailOutbox)
              .set({
                status: "cancelled",
                htmlBody: "",
                textBody: "",
                attachmentsJson: null,
                bodyClearedAt: new Date(),
                lockedAt: null,
                lockedBy: null,
                lastError: eligibility.reason || "Recipient ineligible",
              })
              .where(eq(emailOutbox.id, item.id));
            cancelled += 1;
            continue;
          }

          if (delayMs > 0 && lastSendFinishedAt > 0) {
            const elapsed = Date.now() - lastSendFinishedAt;
            if (elapsed < delayMs) {
              await sleep(delayMs - elapsed);
            }
          }

          const nextAttemptNum = item.attempts + 1;
          let attachments: EmailAttachmentInput[] | undefined;
          if (item.attachmentsJson) {
            try {
              const parsed = JSON.parse(item.attachmentsJson);
              if (Array.isArray(parsed)) attachments = parsed;
            } catch {
              attachments = undefined;
            }
          }

          let smtpAccepted = false;
          let info: { messageId?: string } | undefined;
          let smtpError: any = null;

          try {
            info = await sendViaDefaultOrMock({
              to: [
                {
                  email: item.recipientEmail,
                  name: item.recipientName || undefined,
                },
              ],
              subject: item.subject,
              htmlContent: item.htmlBody,
              textContent: item.textBody,
              attachments,
            });
            smtpAccepted = true;
          } catch (error: any) {
            smtpError = error;
          } finally {
            lastSendFinishedAt = Date.now();
          }

          if (smtpAccepted) {
            // Once SMTP has accepted the email, retry marking status='sent' a few times
            // with short delays. Never fall into the SMTP retry/requeue branch.
            await this.markSentWithRetry({
              id: item.id,
              attempts: nextAttemptNum,
              messageId: info?.messageId || null,
            });

            if (item.workspaceId && item.senderId) {
              await this.writeEmailLogSafe({
                workspaceId: item.workspaceId,
                senderId: item.senderId,
                recipientEmail: item.recipientEmail,
                subject: item.subject,
                status: "sent",
              });
            }

            sent += 1;
          } else {
            const safeError = sanitizeLogText(
              smtpError?.message || "SMTP delivery failed",
            );
            const permanent = isPermanentSmtpError(smtpError);
            const exhausted = permanent || nextAttemptNum >= item.maxAttempts;

            if (exhausted) {
              await db
                .update(emailOutbox)
                .set({
                  status: "failed",
                  attempts: nextAttemptNum,
                  lockedAt: null,
                  lockedBy: null,
                  lastError: safeError,
                })
                .where(eq(emailOutbox.id, item.id));

              if (item.workspaceId && item.senderId) {
                await this.writeEmailLogSafe({
                  workspaceId: item.workspaceId,
                  senderId: item.senderId,
                  recipientEmail: item.recipientEmail,
                  subject: item.subject,
                  status: "failed",
                });
              }

              failed += 1;
            } else {
              await db
                .update(emailOutbox)
                .set({
                  status: "pending",
                  attempts: nextAttemptNum,
                  nextAttemptAt: computeNextAttemptAt(nextAttemptNum),
                  lockedAt: null,
                  lockedBy: null,
                  lastError: safeError,
                })
                .where(eq(emailOutbox.id, item.id));
              retried += 1;
            }
          }
        }
      }

      // 4. Retention cleanup: clear sent bodies older than 30 days
      clearedBodies = await this.clearOldSentBodies();
      quota = await this.getHourlyUsage();

      const summary = {
        locked: false,
        claimed,
        sent,
        failed,
        retried,
        cancelled,
        recoveredLocks,
        clearedBodies,
        quotaRemaining: quota.remaining,
      };

      if (!options?.skipLock) {
        await this.releaseCronLock(
          "email_worker",
          workerId,
          failed > 0 ? "warn" : "ok",
          summary,
        );
      }

      return summary;
    } catch (err: any) {
      if (!options?.skipLock) {
        await this.releaseCronLock("email_worker", workerId, "error", {
          error: formatCronError(err),
        });
      }
      throw err;
    }
  }

  /**
   * Read job status directly from DB so Email Center polling survives Passenger restarts.
   */
  async getJobStatus(jobId: string): Promise<OutboxJobStatus | null> {
    const rows = await db
      .select({
        status: emailOutbox.status,
        recipientEmail: emailOutbox.recipientEmail,
        lastError: emailOutbox.lastError,
        createdAt: emailOutbox.createdAt,
        sentAt: emailOutbox.sentAt,
      })
      .from(emailOutbox)
      .where(eq(emailOutbox.jobId, jobId));

    if (rows.length === 0) return null;

    let pendingCount = 0;
    let processingCount = 0;
    let sentCount = 0;
    let failedCount = 0;
    let cancelledCount = 0;
    const failures: { email: string; error: string }[] = [];
    let earliest = rows[0].createdAt;
    let latestDone: Date | null = null;

    for (const r of rows) {
      if (r.createdAt < earliest) earliest = r.createdAt;
      if (r.status === "pending") pendingCount += 1;
      else if (r.status === "processing") processingCount += 1;
      else if (r.status === "sent") {
        sentCount += 1;
        if (r.sentAt && (!latestDone || r.sentAt > latestDone)) latestDone = r.sentAt;
      } else if (r.status === "failed") {
        failedCount += 1;
        failures.push({
          email: r.recipientEmail,
          error: r.lastError || "Failed to send",
        });
      } else if (r.status === "cancelled") {
        cancelledCount += 1;
      }
    }

    const active = pendingCount + processingCount;
    const status: OutboxJobStatus["status"] =
      processingCount > 0
        ? "processing"
        : pendingCount > 0
          ? "queued"
          : "completed";

    return {
      jobId,
      totalQueued: rows.length,
      pendingCount,
      processingCount,
      sentCount,
      failedCount,
      cancelledCount,
      overLimitCount: 0,
      overLimitRecipients: [],
      failures,
      status,
      createdAt: earliest.toISOString(),
      ...(active === 0 && latestDone
        ? { completedAt: latestDone.toISOString() }
        : {}),
    };
  }

  /**
   * Admin list (never returns html_body, text_body, or attachments_json).
   */
  async listForWorkspace(
    workspaceId: string,
    filters: { status?: string; limit?: number; offset?: number } = {},
  ) {
    const limit = Math.min(100, Math.max(1, filters.limit ?? 50));
    const offset = Math.max(0, filters.offset ?? 0);
    const conditions: any[] = [eq(emailOutbox.workspaceId, workspaceId)];

    const allowedStatuses = [
      "pending",
      "processing",
      "sent",
      "failed",
      "cancelled",
    ];
    if (filters.status && allowedStatuses.includes(filters.status)) {
      conditions.push(eq(emailOutbox.status, filters.status as any));
    }

    const [totalRow] = await db
      .select({ total: count() })
      .from(emailOutbox)
      .where(and(...conditions));

    const items = await db
      .select({
        id: emailOutbox.id,
        recipientEmail: emailOutbox.recipientEmail,
        recipientName: emailOutbox.recipientName,
        kind: emailOutbox.kind,
        subject: emailOutbox.subject,
        status: emailOutbox.status,
        isEssential: emailOutbox.isEssential,
        isRedacted: emailOutbox.isRedacted,
        attempts: emailOutbox.attempts,
        maxAttempts: emailOutbox.maxAttempts,
        nextAttemptAt: emailOutbox.nextAttemptAt,
        sentAt: emailOutbox.sentAt,
        bodyClearedAt: emailOutbox.bodyClearedAt,
        lastError: emailOutbox.lastError,
        createdAt: emailOutbox.createdAt,
        updatedAt: emailOutbox.updatedAt,
      })
      .from(emailOutbox)
      .where(and(...conditions))
      .orderBy(desc(emailOutbox.createdAt))
      .limit(limit)
      .offset(offset);

    const quota = await this.getHourlyUsage();
    return {
      items,
      total: Number(totalRow?.total ?? 0),
      quota,
    };
  }

  async retryItem(id: string, workspaceId: string) {
    const [existing] = await db
      .select({
        id: emailOutbox.id,
        status: emailOutbox.status,
        isRedacted: emailOutbox.isRedacted,
      })
      .from(emailOutbox)
      .where(and(eq(emailOutbox.id, id), eq(emailOutbox.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new AppError("Email outbox item not found", 404, "NOT_FOUND");
    }
    if (existing.isRedacted) {
      throw new AppError(
        "Sensitive auth emails cannot be retried from the outbox because tokens are never stored. Ask the user to request a new link.",
        400,
        "REDACTED_EMAIL",
      );
    }
    if (existing.status !== "failed") {
      throw new AppError("Only failed emails can be retried", 400, "INVALID_STATE");
    }

    await db
      .update(emailOutbox)
      .set({
        status: "pending",
        attempts: 0,
        nextAttemptAt: sql`UTC_TIMESTAMP()`,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      })
      .where(eq(emailOutbox.id, id));

    return { success: true, id };
  }

  async cancelItem(id: string, workspaceId: string) {
    const [existing] = await db
      .select({ id: emailOutbox.id, status: emailOutbox.status })
      .from(emailOutbox)
      .where(and(eq(emailOutbox.id, id), eq(emailOutbox.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new AppError("Email outbox item not found", 404, "NOT_FOUND");
    }
    if (!["pending", "failed"].includes(existing.status)) {
      throw new AppError(
        "Only pending or failed emails can be cancelled",
        400,
        "INVALID_STATE",
      );
    }

    await db
      .update(emailOutbox)
      .set({
        status: "cancelled",
        htmlBody: "",
        textBody: "",
        attachmentsJson: null,
        bodyClearedAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        lastError: "Cancelled by admin",
      })
      .where(eq(emailOutbox.id, id));

    return { success: true, id };
  }
}

export const emailOutboxService = new EmailOutboxService();
