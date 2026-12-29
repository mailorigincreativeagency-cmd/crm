import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { v4 as uuidv4 } from "uuid";
import argon2 from "argon2";
import { eq, inArray, sql } from "drizzle-orm";

process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.SMTP_HOST ||= "mail.example.test";
process.env.SMTP_PORT ||= "465";
process.env.SMTP_USER ||= "sender@example.test";
process.env.SMTP_PASS ||= "secret-pass";
process.env.MAIL_FROM_EMAIL ||= "noreply@example.test";

import { db } from "../src/db/drizzle";
import { config } from "../src/config/index";
import {
  workspaces,
  users,
  roles,
  workspaceMembers,
  emailLogs,
  emailOutbox,
  cronLocks,
} from "../src/db/schema";
import {
  EmailOutboxService,
  emailOutboxService,
  toLatin1SafeLogText,
} from "../src/modules/email/email-outbox.service";

const prefix = `el1_${crypto.randomBytes(4).toString("hex")}_`;
const latin1LogsTable = `${prefix}email_logs`;

const ids = {
  ws: uuidv4(),
  role: uuidv4(),
  sender: uuidv4(),
  recipient: uuidv4(),
};

let parkedPendingRows: Array<{ id: string; nextAttemptAt: Date }> = [];

/**
 * Redirect Drizzle's `db.insert(emailLogs).values(row)` into a real disposable
 * MySQL `latin1_swedish_ci` table so we never alter the existing `email_logs` table.
 */
function withRedirectedEmailLogs(
  handler: (row: {
    workspaceId: string;
    senderId: string;
    recipientEmail: string;
    subject: string;
    status?: string;
  }) => Promise<void>,
) {
  const originalInsert = db.insert.bind(db);
  (db as any).insert = (table: any) => {
    if (table === emailLogs) {
      return {
        values: async (row: any) => {
          await handler(row);
        },
      };
    }
    return originalInsert(table);
  };
  return () => {
    (db as any).insert = originalInsert;
  };
}

async function insertIntoLatin1EmailLogs(row: {
  workspaceId: string;
  senderId: string;
  recipientEmail: string;
  subject: string;
  status?: string;
}) {
  await db.execute(
    sql`INSERT INTO ${sql.raw(`\`${latin1LogsTable}\``)}
        (\`id\`, \`workspace_id\`, \`sender_id\`, \`recipient_email\`, \`subject\`, \`status\`)
        VALUES (${uuidv4()}, ${row.workspaceId}, ${row.senderId}, ${row.recipientEmail}, ${row.subject}, ${row.status ?? "sent"})`,
  );
}

before(async () => {
  parkedPendingRows = await db
    .select({ id: emailOutbox.id, nextAttemptAt: emailOutbox.nextAttemptAt })
    .from(emailOutbox)
    .where(eq(emailOutbox.status, "pending"));
  if (parkedPendingRows.length > 0) {
    const parkedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await db
      .update(emailOutbox)
      .set({ nextAttemptAt: parkedUntil })
      .where(inArray(emailOutbox.id, parkedPendingRows.map((r) => r.id)));
  }

  // Real MySQL latin1_swedish_ci table mirroring live `email_logs`
  await db.execute(
    sql.raw(`
      CREATE TABLE \`${latin1LogsTable}\` (
        \`id\` varchar(36) NOT NULL,
        \`workspace_id\` varchar(36) NOT NULL,
        \`sender_id\` varchar(36) NOT NULL,
        \`recipient_email\` varchar(255) NOT NULL,
        \`subject\` varchar(255) NOT NULL,
        \`status\` varchar(20) DEFAULT 'sent',
        \`sent_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_swedish_ci
    `),
  );

  await db.insert(workspaces).values({
    id: ids.ws,
    name: "Latin1 Log Test WS",
    timezone: "UTC",
  });
  await db.insert(roles).values({
    id: ids.role,
    name: `El1Role-${ids.role.slice(0, 6)}`,
    isSystem: false,
  });
  const pwHash = await argon2.hash("TestPass123!");
  await db.insert(users).values([
    {
      id: ids.sender,
      name: "Sender User",
      email: `el1-sender-${ids.sender.slice(0, 6)}@example.test`,
      password: pwHash,
      emailVerified: true,
      isActive: "Active",
    },
    {
      id: ids.recipient,
      name: "Recipient User",
      email: `el1-recip-${ids.recipient.slice(0, 6)}@example.test`,
      password: pwHash,
      emailVerified: true,
      isActive: "Active",
    },
  ]);
  await db.insert(workspaceMembers).values([
    { id: uuidv4(), workspaceId: ids.ws, userId: ids.sender, roleId: ids.role },
    { id: uuidv4(), workspaceId: ids.ws, userId: ids.recipient, roleId: ids.role },
  ]);
});

beforeEach(async () => {
  EmailOutboxService.setSenderForTesting(null);
  config.smtp.maxPerHour = 100;
  config.smtp.sendDelayMs = 0;
  await db.delete(emailOutbox).where(eq(emailOutbox.workspaceId, ids.ws));
  await db.delete(cronLocks).where(eq(cronLocks.jobName, "email_worker"));
  await db.execute(sql.raw(`DELETE FROM \`${latin1LogsTable}\``));
});

after(async () => {
  EmailOutboxService.setSenderForTesting(null);
  await db.delete(emailOutbox).where(eq(emailOutbox.workspaceId, ids.ws));
  await db.delete(workspaceMembers).where(eq(workspaceMembers.workspaceId, ids.ws));
  await db.delete(users).where(inArray(users.id, [ids.sender, ids.recipient]));
  await db.delete(roles).where(eq(roles.id, ids.role));
  await db.delete(workspaces).where(eq(workspaces.id, ids.ws));
  await db.execute(sql.raw(`DROP TABLE IF EXISTS \`${latin1LogsTable}\``));

  if (parkedPendingRows.length > 0) {
    for (const row of parkedPendingRows) {
      await db
        .update(emailOutbox)
        .set({ nextAttemptAt: row.nextAttemptAt })
        .where(eq(emailOutbox.id, row.id));
    }
    parkedPendingRows = [];
  }

  await (db as any).$client?.end?.();
});

describe("email_logs latin1 safety and no-duplicate-send guarantees", () => {
  test("sanitizes non-latin1 characters across all email_logs string columns", () => {
    const out = toLatin1SafeLogText("Bonus ₹1,500 🎉 — नमस्ते “team” ’26\r\nOK", 255);
    assert.ok(out.includes("INR 1,500"), `Expected ₹ -> INR, got: ${out}`);
    assert.ok(!/[^\x00-\xFF]/.test(out), `Expected strictly latin1-safe output, got: ${out}`);
    assert.ok(!/[\r\n]/.test(out));
    assert.ok(out.includes('"team"'));
    assert.ok(out.includes("'26"));
    // Respects max length
    assert.equal(toLatin1SafeLogText("a".repeat(300), 255).length, 255);
    assert.equal(toLatin1SafeLogText("sent 🎉", 20).length <= 20, true);
  });

  test("latin1 email_logs accepts ₹ + emoji + Hindi subject while SMTP receives unchanged email (no resend)", async () => {
    const rawSubject = "Budget ₹1,500 approved 🎉 — नमस्ते";
    const sentSubjects: string[] = [];
    const sentBodies: string[] = [];

    EmailOutboxService.setSenderForTesting(async (payload) => {
      sentSubjects.push(payload.subject);
      sentBodies.push(payload.htmlContent);
      return { messageId: "msg-latin1-ok" };
    });

    const enq = await emailOutboxService.enqueue({
      workspaceId: ids.ws,
      senderId: ids.sender,
      recipientUserId: ids.recipient,
      recipientEmail: `el1-recip-${ids.recipient.slice(0, 6)}@example.test`,
      kind: "company.announcement.important",
      subject: rawSubject,
      htmlBody: `<p>${rawSubject}</p>`,
    });
    assert.equal(enq.queued, true);

    const restore = withRedirectedEmailLogs(insertIntoLatin1EmailLogs);
    try {
      const firstRun = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(firstRun.sent, 1);
      assert.equal(firstRun.retried, 0);
      assert.equal(firstRun.failed, 0);

      // Second run must NOT resend
      const secondRun = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(secondRun.claimed, 0);
      assert.equal(secondRun.sent, 0);
    } finally {
      restore();
    }

    // Real email kept ₹, emoji, and Hindi unchanged
    assert.deepEqual(sentSubjects, [rawSubject]);
    assert.deepEqual(sentBodies, [`<p>${rawSubject}</p>`]);

    // Outbox status is sent (not pending)
    const [outboxRow] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, enq.id!));
    assert.equal(outboxRow.status, "sent");
    assert.equal(outboxRow.subject, rawSubject);

    // Log row actually persisted into real latin1 table with sanitized subject
    const [logRows] = (await db.execute(
      sql.raw(`SELECT recipient_email, subject, status FROM \`${latin1LogsTable}\``),
    )) as any;
    assert.equal(logRows.length, 1);
    assert.equal(logRows[0].status, "sent");
    assert.ok(logRows[0].subject.includes("INR 1,500"));
    assert.ok(!/[^\x00-\xFF]/.test(logRows[0].subject));
  });

  test("even if email_logs throws after SMTP accepts, email is NEVER requeued or resent", async () => {
    const rawSubject = "Payment ₹2,000 🎉";
    let smtpCalls = 0;

    EmailOutboxService.setSenderForTesting(async (payload) => {
      smtpCalls += 1;
      assert.equal(payload.subject, rawSubject);
      return { messageId: "msg-log-throw" };
    });

    const enq = await emailOutboxService.enqueue({
      workspaceId: ids.ws,
      senderId: ids.sender,
      recipientUserId: ids.recipient,
      recipientEmail: `el1-recip-${ids.recipient.slice(0, 6)}@example.test`,
      kind: "reimbursement.paid",
      subject: rawSubject,
      htmlBody: `<p>${rawSubject}</p>`,
    });

    const restore = withRedirectedEmailLogs(async () => {
      const err: any = new Error("Simulated email_logs write failure");
      err.code = "ER_TRUNCATED_WRONG_VALUE_FOR_FIELD";
      throw err;
    });
    try {
      const firstRun = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(firstRun.sent, 1);
      assert.equal(firstRun.retried, 0);
      assert.equal(firstRun.failed, 0);

      // Even if backoff elapsed and cron ran again, SMTP must NEVER be called twice
      await db
        .update(emailOutbox)
        .set({ nextAttemptAt: new Date(Date.now() - 60_000) })
        .where(eq(emailOutbox.id, enq.id!));
      const secondRun = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(secondRun.claimed, 0);
      assert.equal(secondRun.sent, 0);
      assert.equal(smtpCalls, 1, "SMTP must be called exactly ONCE");
    } finally {
      restore();
    }

    const [outboxRow] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, enq.id!));
    assert.equal(outboxRow.status, "sent");
  });

  test("even if email_logs throws on permanent 5xx failure, outbox stays failed (never requeued)", async () => {
    let smtpCalls = 0;
    EmailOutboxService.setSenderForTesting(async () => {
      smtpCalls += 1;
      const err: any = new Error("550 User unknown");
      err.responseCode = 550;
      throw err;
    });

    const enq = await emailOutboxService.enqueue({
      workspaceId: ids.ws,
      senderId: ids.sender,
      recipientUserId: ids.recipient,
      recipientEmail: `el1-recip-${ids.recipient.slice(0, 6)}@example.test`,
      kind: "company.announcement.important",
      subject: "Hard fail ₹500 🎉",
      htmlBody: "<p>Fail</p>",
    });

    const restore = withRedirectedEmailLogs(async () => {
      throw new Error("Simulated email_logs failure on exhausted path");
    });
    try {
      const firstRun = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(firstRun.failed, 1);
      assert.equal(firstRun.retried, 0);

      const secondRun = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(secondRun.claimed, 0);
      assert.equal(smtpCalls, 1);
    } finally {
      restore();
    }

    const [outboxRow] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, enq.id!));
    assert.equal(outboxRow.status, "failed");
  });

  test("non-latin1 characters in recipient_email and status also sanitize safely for latin1 email_logs", async () => {
    const restore = withRedirectedEmailLogs(insertIntoLatin1EmailLogs);
    try {
      // Simulate direct call via processPendingBatch with non-latin1 recipient display edge case
      EmailOutboxService.setSenderForTesting(async () => ({ messageId: "msg-rcpt" }));
      const enq = await emailOutboxService.enqueue({
        workspaceId: ids.ws,
        senderId: ids.sender,
        recipientUserId: ids.recipient,
        recipientEmail: `el1-न-${ids.recipient.slice(0, 6)}@example.test`,
        kind: "company.announcement.important",
        subject: "Subject ₹999 🎉",
        htmlBody: "<p>Hi</p>",
      });
      assert.equal(enq.queued, true);

      const run = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(run.sent, 1);
      assert.equal(run.retried, 0);

      const [logRows] = (await db.execute(
        sql.raw(`SELECT recipient_email, subject, status FROM \`${latin1LogsTable}\``),
      )) as any;
      assert.equal(logRows.length, 1);
      assert.ok(!/[^\x00-\xFF]/.test(logRows[0].recipient_email));
      assert.ok(!/[^\x00-\xFF]/.test(logRows[0].subject));
      assert.ok(!/[^\x00-\xFF]/.test(logRows[0].status));
    } finally {
      restore();
    }
  });

  test("retries transient status='sent' DB failure after SMTP accepts (exactly 1 SMTP send)", async () => {
    let smtpCalls = 0;
    let sentUpdateCalls = 0;

    EmailOutboxService.setSenderForTesting(async () => {
      smtpCalls += 1;
      return { messageId: "msg-transient-ok" };
    });

    const enq = await emailOutboxService.enqueue({
      workspaceId: ids.ws,
      senderId: ids.sender,
      recipientUserId: ids.recipient,
      recipientEmail: `el1-recip-${ids.recipient.slice(0, 6)}@example.test`,
      kind: "company.announcement.important",
      subject: "Transient DB drop test",
      htmlBody: "<p>Hello</p>",
    });

    const origUpdate = db.update.bind(db);
    (db as any).update = (table: any) => {
      const builder = origUpdate(table);
      if (table === emailOutbox) {
        const origSet = builder.set.bind(builder);
        (builder as any).set = (values: any) => {
          if (values && values.status === "sent") {
            sentUpdateCalls += 1;
            if (sentUpdateCalls <= 2) {
              return {
                where: async () => {
                  throw new Error(`Transient DB error #${sentUpdateCalls}`);
                },
              };
            }
          }
          return origSet(values);
        };
      }
      return builder;
    };

    try {
      const run = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(run.sent, 1);
      assert.equal(sentUpdateCalls, 3, "Must retry status='sent' update until 3rd try succeeds");
      assert.equal(smtpCalls, 1, "SMTP must only be called once");
    } finally {
      (db as any).update = origUpdate;
    }

    const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, enq.id!));
    assert.equal(row.status, "sent");
    assert.equal(row.attempts, 1);
    assert.equal(row.providerMessageId, "msg-transient-ok");

    // Aging locked_at / running again never resends
    const nextRun = await emailOutboxService.processPendingBatch({ skipLock: true });
    assert.equal(nextRun.claimed, 0);
    assert.equal(smtpCalls, 1);
  });

  test("always-failing status='sent' update stops at max_attempts via stale-lock recovery (marks failed)", async () => {
    let smtpCalls = 0;
    let sentUpdateCalls = 0;

    EmailOutboxService.setSenderForTesting(async () => {
      smtpCalls += 1;
      return { messageId: `msg-perm-db-${smtpCalls}` };
    });

    const enq = await emailOutboxService.enqueue({
      workspaceId: ids.ws,
      senderId: ids.sender,
      recipientUserId: ids.recipient,
      recipientEmail: `el1-recip-${ids.recipient.slice(0, 6)}@example.test`,
      kind: "company.announcement.important",
      subject: "Always failing sent update",
      htmlBody: "<p>Hello</p>",
      maxAttempts: 3,
    });

    const origUpdate = db.update.bind(db);
    (db as any).update = (table: any) => {
      const builder = origUpdate(table);
      if (table === emailOutbox) {
        const origSet = builder.set.bind(builder);
        (builder as any).set = (values: any) => {
          if (values && values.status === "sent") {
            sentUpdateCalls += 1;
            return {
              where: async () => {
                throw new Error("Simulated permanent status='sent' DB failure");
              },
            };
          }
          return origSet(values);
        };
      }
      return builder;
    };

    try {
      // Attempt 1 (initial send -> 4 failed status='sent' tries -> left processing w/ attempts=0)
      const r1 = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(r1.sent, 1);
      assert.equal(sentUpdateCalls, 4, "1 initial + 3 retries = 4 tries on status='sent'");

      // Stale recovery #1 -> attempts becomes 1 (<3) -> requeued & claimed in same run -> Attempt 2
      await db
        .update(emailOutbox)
        .set({ lockedAt: sql`TIMESTAMPADD(MINUTE, -12, UTC_TIMESTAMP())` })
        .where(eq(emailOutbox.id, enq.id!));
      const r2 = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(r2.recoveredLocks, 1);
      assert.equal(r2.claimed, 1);
      assert.equal(sentUpdateCalls, 8);

      // Stale recovery #2 -> attempts becomes 2 (<3) -> requeued & claimed in same run -> Attempt 3
      await db
        .update(emailOutbox)
        .set({ lockedAt: sql`TIMESTAMPADD(MINUTE, -12, UTC_TIMESTAMP())` })
        .where(eq(emailOutbox.id, enq.id!));
      const r3 = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(r3.recoveredLocks, 1);
      assert.equal(r3.claimed, 1);
      assert.equal(sentUpdateCalls, 12);

      // Stale recovery #3 -> attempts becomes 3 (>= maxAttempts=3) -> marked FAILED, NOT requeued!
      await db
        .update(emailOutbox)
        .set({ lockedAt: sql`TIMESTAMPADD(MINUTE, -12, UTC_TIMESTAMP())` })
        .where(eq(emailOutbox.id, enq.id!));
      const r4 = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(r4.recoveredLocks, 1);
      assert.equal(r4.failed, 1);
      assert.equal(r4.claimed, 0);
      assert.equal(smtpCalls, 3, "Must stop strictly at max_attempts=3 instead of resending forever");

      // Extra cron run does nothing
      const r5 = await emailOutboxService.processPendingBatch({ skipLock: true });
      assert.equal(r5.claimed, 0);
      assert.equal(r5.recoveredLocks, 0);
      assert.equal(smtpCalls, 3);
    } finally {
      (db as any).update = origUpdate;
    }

    const [finalRow] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, enq.id!));
    assert.equal(finalRow.status, "failed");
    assert.equal(finalRow.attempts, 3);
    assert.match(finalRow.lastError || "", /max attempts reached/i);
  });

  test("stale-lock recovery never requeues or modifies redacted auth emails", async () => {
    const redactedId = uuidv4();
    await db.insert(emailOutbox).values({
      id: redactedId,
      workspaceId: ids.ws,
      recipientUserId: ids.recipient,
      recipientEmail: `el1-recip-${ids.recipient.slice(0, 6)}@example.test`,
      kind: "auth.password_reset",
      subject: "Reset password",
      htmlBody: "[REDACTED]",
      textBody: "[REDACTED]",
      isEssential: true,
      isRedacted: true,
      requireActiveMember: false,
      status: "processing",
      attempts: 1,
      maxAttempts: 3,
      lockedAt: sql`TIMESTAMPADD(MINUTE, -30, UTC_TIMESTAMP())`,
      lockedBy: "immediate",
    });

    const r = await emailOutboxService.processPendingBatch({ skipLock: true });
    assert.equal(r.recoveredLocks, 0);
    assert.equal(r.claimed, 0);

    const [row] = await db.select().from(emailOutbox).where(eq(emailOutbox.id, redactedId));
    assert.equal(row.status, "processing");
    assert.equal(row.attempts, 1);
  });
});
