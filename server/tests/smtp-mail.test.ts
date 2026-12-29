import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

// Set isolated SMTP env vars BEFORE importing config/service (no DB required)
const TEST_SMTP_PASS = "ULTRA_SECRET_SMTP_PASSWORD_987654";
process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_REFRESH_SECRET ||= "test-jwt-refresh-secret";
process.env.DATABASE_URL ||= "mysql://test:test@localhost:3306/test_db";
process.env.SMTP_HOST = "mail.example.test";
process.env.SMTP_PORT = "465";
process.env.SMTP_SECURE = "true";
process.env.SMTP_USER = "sender@example.test";
process.env.SMTP_PASS = TEST_SMTP_PASS;
process.env.MAIL_FROM_EMAIL = "noreply@example.test";
process.env.MAIL_FROM_NAME = "Origin CRM Test";
process.env.MAIL_SEND_DELAY_MS = "40";
process.env.MAIL_MAX_PER_HOUR = "3";

import { EmailService } from "../src/modules/auth/email.service";
import { config } from "../src/config/index";

function waitForQueue(timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (EmailService.isQueueIdle()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error("Timed out waiting for email queue to drain"));
        return;
      }
      setTimeout(check, 10);
    };
    check();
  });
}

describe("SMTP Mailer (Nodemailer)", () => {
  beforeEach(() => {
    EmailService.resetQueueForTesting();
    config.smtp.sendDelayMs = 40;
    config.smtp.maxPerHour = 3;
    config.smtp.pass = TEST_SMTP_PASS;
  });

  afterEach(() => {
    EmailService.resetQueueForTesting();
    EmailService.setTransporterForTesting(null);
  });

  test("enforces TLS certificate verification and pooled single connection", () => {
    const opts = EmailService.buildTransportOptions();
    assert.equal(opts.host, "mail.example.test");
    assert.equal(opts.port, 465);
    assert.equal(opts.secure, true);
    assert.equal(opts.pool, true);
    assert.equal(opts.maxConnections, 1);
    assert.equal(opts.tls.rejectUnauthorized, true);
  });

  test("never logs SMTP password or raw attachment base64 on send or error", async () => {
    const logs: string[] = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = (...args: any[]) => logs.push(args.map((a) => JSON.stringify(a)).join(" "));
    console.error = (...args: any[]) => logs.push(args.map((a) => JSON.stringify(a)).join(" "));

    try {
      const capturedMail: any[] = [];
      EmailService.setTransporterForTesting({
        sendMail: async (opts: any) => {
          capturedMail.push(opts);
          if (opts.to[0]?.address === "fail@example.test") {
            throw new Error(`SMTP rejected recipient`);
          }
          return { messageId: "msg-ok-1" };
        },
        close: () => {},
      } as any);

      const svc = new EmailService();
      const fakeAttachmentB64 = "SGVsbG8gV29ybGQhIFNlY3JldEF0dGFjaG1lbnRQYXlsb2Fk";
      await svc.sendCustomEmail(
        "ok@example.test",
        "Test Subject",
        "<p>Hello</p>",
        "Ok User",
        [{ name: "test.txt", content: `data:text/plain;base64,${fakeAttachmentB64}` }],
      );

      assert.equal(capturedMail.length, 1);
      assert.deepEqual(capturedMail[0].attachments, [
        { filename: "test.txt", content: fakeAttachmentB64, encoding: "base64" },
      ]);

      await assert.rejects(
        () => svc.sendCustomEmail("fail@example.test", "Fail Subject", "<p>Hi</p>"),
        /SMTP rejected recipient/,
      );

      const joined = logs.join("\n");
      assert.equal(joined.includes(TEST_SMTP_PASS), false, "SMTP_PASS must never be logged");
      assert.equal(joined.includes(fakeAttachmentB64), false, "Attachment base64 must never be logged");
    } finally {
      console.log = origLog;
      console.error = origErr;
    }
  });

  test("queues background sends non-blockingly, throttles sequentially, and continues after per-recipient errors", async () => {
    const timestamps: number[] = [];
    const attempted: string[] = [];
    const failed: string[] = [];

    EmailService.setTransporterForTesting({
      sendMail: async (opts: any) => {
        const addr = typeof opts.to[0] === "string" ? opts.to[0] : opts.to[0].address;
        attempted.push(addr);
        timestamps.push(Date.now());
        if (addr === "bad@example.test") {
          throw new Error("550 User unknown");
        }
        return { messageId: `msg-${addr}` };
      },
      close: () => {},
    } as any);

    const svc = new EmailService();
    const start = Date.now();
    const recipients = ["a@example.test", "bad@example.test", "c@example.test"];
    const results = recipients.map((email) =>
      svc.enqueueBackgroundTask(
        email,
        () => svc.sendCustomEmail(email, "Subj", "<p>Body</p>"),
        { onError: () => { failed.push(email); } },
      ),
    );
    const enqueueElapsedMs = Date.now() - start;

    assert.equal(results.every((r) => r.queued), true);
    assert.ok(enqueueElapsedMs < 35, `Expected immediate non-blocking enqueue, took ${enqueueElapsedMs}ms`);

    await waitForQueue();

    assert.deepEqual(attempted, recipients);
    assert.deepEqual(failed, ["bad@example.test"]);
    assert.ok(timestamps[1] - timestamps[0] >= 30, "Expected throttle delay between 1st and 2nd send");
    assert.ok(timestamps[2] - timestamps[1] >= 30, "Expected throttle delay between 2nd and 3rd send");
  });

  test("never uses real SMTP host from .env and blocks unmocked transporter in tests", async () => {
    assert.equal(config.smtp.host, "mail.example.test");
    EmailService.setTransporterForTesting(null);
    await assert.rejects(
      () => EmailService.verifySmtpConnection(),
      /Blocked real SMTP connection during automated test run/i,
    );
  });

  test("enforces MAIL_MAX_PER_HOUR and reports over-limit recipients instead of silently dropping them", async () => {
    config.smtp.sendDelayMs = 0;
    config.smtp.maxPerHour = 2;

    const sent: string[] = [];
    const rateLimited: string[] = [];

    EmailService.setTransporterForTesting({
      sendMail: async (opts: any) => {
        const addr = typeof opts.to[0] === "string" ? opts.to[0] : opts.to[0].address;
        sent.push(addr);
        return { messageId: `msg-${addr}` };
      },
      close: () => {},
    } as any);

    const svc = new EmailService();
    const r1 = svc.enqueueBackgroundTask("u1@example.test", () => svc.sendCustomEmail("u1@example.test", "S", "B"), {
      onRateLimit: () => { rateLimited.push("u1@example.test"); },
    });
    const r2 = svc.enqueueBackgroundTask("u2@example.test", () => svc.sendCustomEmail("u2@example.test", "S", "B"), {
      onRateLimit: () => { rateLimited.push("u2@example.test"); },
    });
    const r3 = svc.enqueueBackgroundTask("u3@example.test", () => svc.sendCustomEmail("u3@example.test", "S", "B"), {
      onRateLimit: () => { rateLimited.push("u3@example.test"); },
    });

    assert.equal(r1.queued, true);
    assert.equal(r2.queued, true);
    assert.equal(r3.queued, false);
    assert.equal(r3.reason, "rate_limited");
    assert.equal(EmailService.getRemainingHourlyQuota(), 0);

    await waitForQueue();

    assert.deepEqual(sent, ["u1@example.test", "u2@example.test"]);
    assert.deepEqual(rateLimited, ["u3@example.test"]);
  });
});
