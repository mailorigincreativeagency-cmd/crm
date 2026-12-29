import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { config } from "../../config/index";
import { sanitizeLogText } from "../../utils/cronLogger";
import { isTestRuntime } from "../../utils/isTestRuntime";
import { emailOutboxService } from "../email/email-outbox.service";

const ONE_HOUR_MS = 60 * 60 * 1000;

interface QueueItem {
  recipientEmail: string;
  run: () => Promise<void>;
  onError?: (error: any) => Promise<void> | void;
  jobId?: string;
}

export interface EmailJobStatus {
  jobId: string;
  totalQueued: number;
  sentCount: number;
  failedCount: number;
  overLimitCount: number;
  overLimitRecipients: string[];
  failures: { email: string; error: string }[];
  status: "queued" | "processing" | "completed" | "rate_limited";
  createdAt: string;
  completedAt?: string;
}

let sharedTransporter: Transporter | null = null;
let sentTimestamps: number[] = [];
const queue: QueueItem[] = [];
const jobStatuses = new Map<string, EmailJobStatus>();
const MAX_STORED_JOBS = 100;
let isDraining = false;
let isShuttingDown = false;
let inFlightCount = 0;
let lastSendFinishedAt = 0;

function pruneTimestamps(now = Date.now()): void {
  const cutoff = now - ONE_HOUR_MS;
  while (sentTimestamps.length > 0 && sentTimestamps[0] <= cutoff) {
    sentTimestamps.shift();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function storeJobStatus(job: EmailJobStatus): void {
  jobStatuses.set(job.jobId, job);
  if (jobStatuses.size > MAX_STORED_JOBS) {
    const oldestKey = jobStatuses.keys().next().value;
    if (oldestKey) jobStatuses.delete(oldestKey);
  }
}

function getTransporter(): Transporter {
  if (!sharedTransporter) {
    if (isTestRuntime()) {
      throw new Error(
        "Blocked real SMTP connection during automated test run. Use EmailService.setTransporterForTesting().",
      );
    }
    sharedTransporter = nodemailer.createTransport(
      EmailService.buildTransportOptions(),
    );
  }
  return sharedTransporter;
}

async function drainQueue(): Promise<void> {
  if (isDraining) return;
  isDraining = true;

  try {
    while (queue.length > 0 && !isShuttingDown) {
      const item = queue.shift()!;
      inFlightCount += 1;
      const delayMs = config.smtp.sendDelayMs;

      try {
        if (delayMs > 0 && lastSendFinishedAt > 0) {
          const elapsed = Date.now() - lastSendFinishedAt;
          if (elapsed < delayMs) {
            await sleep(delayMs - elapsed);
          }
        }

        if (isShuttingDown) {
          queue.unshift(item);
          break;
        }

        const job = item.jobId ? jobStatuses.get(item.jobId) : undefined;
        if (job && job.status === "queued") {
          job.status = "processing";
        }

        sentTimestamps.push(Date.now());
        try {
          await item.run();
          if (job) {
            job.sentCount += 1;
          }
        } catch (error: any) {
          const message = error?.message || "Failed to send email";
          if (job) {
            job.failedCount += 1;
            job.failures.push({ email: item.recipientEmail, error: message });
          }
          if (item.onError) {
            try {
              await item.onError(error);
            } catch (cbErr: any) {
              console.error(
                "❌ Email failure handler error:",
                cbErr?.message || cbErr,
              );
            }
          }
        } finally {
          lastSendFinishedAt = Date.now();
          if (job && job.sentCount + job.failedCount >= job.totalQueued) {
            job.status = "completed";
            job.completedAt = new Date().toISOString();
          }
        }
      } finally {
        inFlightCount -= 1;
      }
    }
  } finally {
    isDraining = false;
  }
}

export class EmailService {
  private sender: { address: string; name: string };

  constructor() {
    this.sender = {
      address: config.smtp.fromEmail,
      name: config.smtp.fromName,
    };
  }

  static buildTransportOptions() {
    return {
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      pool: true,
      maxConnections: 1,
      maxMessages: 25,
      auth: {
        user: config.smtp.user,
        pass: config.smtp.pass,
      },
      tls: {
        rejectUnauthorized: true,
      },
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    };
  }

  static async verifySmtpConnection(): Promise<void> {
    await getTransporter().verify();
  }

  static setTransporterForTesting(transporter: Transporter | null): void {
    sharedTransporter = transporter;
  }

  static resetQueueForTesting(): void {
    queue.length = 0;
    sentTimestamps = [];
    jobStatuses.clear();
    inFlightCount = 0;
    lastSendFinishedAt = 0;
    isShuttingDown = false;
  }

  static getRemainingHourlyQuota(): number {
    pruneTimestamps();
    return Math.max(
      0,
      config.smtp.maxPerHour - sentTimestamps.length - queue.length - inFlightCount,
    );
  }

  static getQueueDepth(): number {
    return queue.length + inFlightCount;
  }

  static isQueueIdle(): boolean {
    return queue.length === 0 && inFlightCount === 0 && !isDraining;
  }

  static getJobStatus(jobId: string): EmailJobStatus | null {
    return jobStatuses.get(jobId) ?? null;
  }

  static createJobStatus(job: EmailJobStatus): void {
    storeJobStatus(job);
  }

  static async shutdown(): Promise<void> {
    isShuttingDown = true;
    if (queue.length > 0) {
      const pending = queue.map((item) => item.recipientEmail);
      console.warn(
        `⚠️ Shutting down mailer with ${pending.length} unsent queued email(s):`,
        pending.join(", "),
      );
    }
    if (sharedTransporter && typeof sharedTransporter.close === "function") {
      sharedTransporter.close();
    }
    sharedTransporter = null;
  }

  /**
   * Queue an email send task to run sequentially in the background, respecting
   * MAIL_SEND_DELAY_MS and MAIL_MAX_PER_HOUR. Never silently drops recipients.
   */
  enqueueBackgroundTask(
    recipientEmail: string,
    run: () => Promise<void>,
    options?: {
      jobId?: string;
      onRateLimit?: () => Promise<void> | void;
      onError?: (error: any) => Promise<void> | void;
    },
  ): { queued: boolean; reason?: "rate_limited" } {
    const remaining = EmailService.getRemainingHourlyQuota();
    if (remaining <= 0) {
      console.error(
        `[MAIL_RATE_LIMIT] Recipient NOT queued (hourly limit MAIL_MAX_PER_HOUR=${config.smtp.maxPerHour} reached): ${recipientEmail}`,
      );
      if (options?.onRateLimit) {
        void Promise.resolve(options.onRateLimit()).catch((err) => {
          console.error(
            "❌ Email rate-limit handler error:",
            err?.message || err,
          );
        });
      }
      return { queued: false, reason: "rate_limited" };
    }

    queue.push({
      recipientEmail,
      run,
      jobId: options?.jobId,
      onError: options?.onError,
    });

    setImmediate(() => {
      void drainQueue();
    });

    return { queued: true };
  }

  async sendRawMail(data: {
    to: { email: string; name?: string }[];
    subject: string;
    htmlContent: string;
    textContent?: string;
    attachments?: { name: string; content: string }[];
  }): Promise<{ messageId?: string }> {
    const mailOptions: SendMailOptions = {
      from: {
        name: this.sender.name,
        address: this.sender.address,
      },
      to: data.to.map((recipient) =>
        recipient.name
          ? { name: recipient.name, address: recipient.email }
          : recipient.email,
      ),
      subject: data.subject,
      html: data.htmlContent,
      ...(data.textContent ? { text: data.textContent } : {}),
    };

    if (data.attachments && data.attachments.length > 0) {
      mailOptions.attachments = data.attachments.map((att) => {
        const rawContent =
          att.content.startsWith("data:") && att.content.includes(",")
            ? att.content.split(",", 2)[1]
            : att.content;
        return {
          filename: att.name,
          content: rawContent,
          encoding: "base64",
        };
      });
    }

    try {
      const info = await getTransporter().sendMail(mailOptions);
      const recipients = data.to.map((r) => r.email).join(", ");
      console.log(
        `✅ SMTP email sent to ${recipients} (messageId=${info?.messageId || "n/a"})`,
      );
      return { messageId: info?.messageId };
    } catch (error: any) {
      const recipients = data.to.map((r) => r.email).join(", ");
      const safeMessage = sanitizeLogText(
        error?.message || "Unknown SMTP error",
      );
      console.error("[MAIL_ERROR]", {
        recipients,
        subject: data.subject,
        code: error?.code,
        responseCode: error?.responseCode,
        message: safeMessage,
      });
      const wrapped: any = new Error(safeMessage);
      wrapped.code = error?.code;
      wrapped.responseCode = error?.responseCode;
      throw wrapped;
    }
  }

  private async sendEmail(data: {
    sender: { address: string; name: string };
    to: { email: string; name?: string }[];
    subject: string;
    htmlContent: string;
    textContent?: string;
    attachment?: { name: string; content: string }[];
  }): Promise<void> {
    await this.sendRawMail({
      to: data.to,
      subject: data.subject,
      htmlContent: data.htmlContent,
      textContent: data.textContent,
      attachments: data.attachment,
    });
  }

  async sendVerificationEmail(
    email: string,
    name: string,
    verificationToken: string,
    meta?: { userId?: string | null; workspaceId?: string | null },
  ): Promise<void> {
    const verificationLink = `${config.frontendUrl}/verify-email?token=${verificationToken}`;

    await emailOutboxService.sendSensitiveImmediate({
      workspaceId: meta?.workspaceId || null,
      recipientUserId: meta?.userId || null,
      recipientEmail: email,
      recipientName: name,
      kind: "auth.email_verification",
      subject: "Verify your email - Taskflow",
      htmlBody: `
        <h1>Welcome, ${name}!</h1>
        <p>Click the link below to verify your email:</p>
        <a href="${verificationLink}">Verify Email</a>
        <p>This link will expire in 24 hours.</p>
      `,
    });
    console.log(`✅ Verification email sent to ${email}`);
  }

  async sendPasswordResetEmail(
    email: string,
    name: string,
    resetToken: string,
    meta?: { userId?: string | null; workspaceId?: string | null },
  ): Promise<void> {
    const resetLink = `${config.frontendUrl}/reset-password?token=${resetToken}`;

    await emailOutboxService.sendSensitiveImmediate({
      workspaceId: meta?.workspaceId || null,
      recipientUserId: meta?.userId || null,
      recipientEmail: email,
      recipientName: name,
      kind: "auth.password_reset",
      subject: "Reset your password - Taskflow",
      htmlBody: `
        <h1>Reset Your Password</h1>
        <p>Hi ${name},</p>
        <p>Click the link below to reset your password:</p>
        <a href="${resetLink}">Reset Password</a>
        <p>This link will expire in 1 hour.</p>
      `,
    });
    console.log(`✅ Password reset email sent to ${email}`);
  }

  buildWelcomeEmail(name: string): { subject: string; htmlBody: string } {
    const loginLink = `${config.frontendUrl}/login`;
    return {
      subject: "Welcome to Taskflow! 🎉",
      htmlBody: `
        <h1>Welcome to Taskflow, ${name}!</h1>
        <p>Your email has been verified successfully.</p>
        <a href="${loginLink}">Go to Dashboard</a>
      `,
    };
  }

  async sendWelcomeEmail(email: string, name: string): Promise<void> {
    const tpl = this.buildWelcomeEmail(name);
    await emailOutboxService.enqueue({
      recipientEmail: email,
      recipientName: name,
      kind: "auth.welcome",
      subject: tpl.subject,
      htmlBody: tpl.htmlBody,
      isEssential: false,
      requireActiveMember: false,
    });
    console.log(`✅ Welcome email queued for ${email}`);
  }

  /**
   * Send onboarding email when admin creates a new user
   */
  async sendOnboardingEmail(
    email: string,
    name: string,
    tempPassword: string,
    workspaceName: string,
    meta?: { workspaceId?: string | null; senderId?: string | null; userId?: string | null },
  ): Promise<void> {
    const loginLink = `${config.frontendUrl}/login`;

    const htmlBody = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          body { 
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; 
            line-height: 1.6; 
            color: #333333; 
            margin: 0; 
            padding: 0; 
            background-color: #f9fafb;
          }
          .container { 
            max-width: 600px; 
            margin: 0 auto; 
            padding: 20px; 
          }
          .header { 
            text-align: center; 
            padding: 30px 20px; 
            background: linear-gradient(135deg, #6366f1, #8b5cf6);
            border-radius: 12px 12px 0 0;
          }
          .header h1 { 
            color: #ffffff; 
            margin: 0; 
            font-size: 28px; 
            font-weight: 700;
          }
          .header p {
            color: #e0e7ff;
            margin: 8px 0 0 0;
            font-size: 16px;
          }
          .content { 
            background: #ffffff; 
            padding: 30px; 
            border-radius: 0 0 12px 12px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.1);
          }
          .welcome-text {
            font-size: 18px;
            color: #1f2937;
            margin-bottom: 20px;
          }
          .credentials-box {
            background: #f0fdf4;
            border: 1px solid #86efac;
            border-radius: 8px;
            padding: 20px;
            margin: 20px 0;
          }
          .credentials-box h3 {
            color: #166534;
            margin: 0 0 12px 0;
            font-size: 16px;
          }
          .credential-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 8px 0;
            border-bottom: 1px dashed #bbf7d0;
          }
          .credential-item:last-child {
            border-bottom: none;
          }
          .credential-label {
            font-weight: 600;
            color: #15803d;
            font-size: 14px;
          }
          .credential-value {
            font-family: 'Courier New', monospace;
            font-size: 14px;
            color: #166534;
            background: #ffffff;
            padding: 4px 12px;
            border-radius: 4px;
            border: 1px solid #86efac;
          }
          .cta-button {
            display: inline-block;
            background: linear-gradient(135deg, #6366f1, #8b5cf6);
            color: #ffffff !important;
            text-decoration: none;
            padding: 14px 36px;
            border-radius: 8px;
            font-size: 16px;
            font-weight: 600;
            margin: 20px 0;
            text-align: center;
          }
          .steps {
            background: #f8fafc;
            border-radius: 8px;
            padding: 20px;
            margin: 20px 0;
          }
          .steps h3 {
            color: #1e293b;
            margin: 0 0 12px 0;
            font-size: 16px;
          }
          .step-item {
            display: flex;
            align-items: flex-start;
            gap: 12px;
            margin-bottom: 10px;
          }
          .step-number {
            background: #6366f1;
            color: #ffffff;
            width: 24px;
            height: 24px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 12px;
            font-weight: 700;
            flex-shrink: 0;
          }
          .step-text {
            font-size: 14px;
            color: #475569;
          }
          .warning-box {
            background: #fffbeb;
            border-left: 4px solid #f59e0b;
            padding: 12px 16px;
            margin: 20px 0;
            border-radius: 4px;
          }
          .warning-box p {
            color: #92400e;
            font-size: 14px;
            margin: 0;
          }
          .footer {
            margin-top: 30px;
            padding-top: 20px;
            border-top: 1px solid #e5e7eb;
            text-align: center;
          }
          .footer p {
            font-size: 12px;
            color: #6b7280;
            margin: 4px 0;
          }
          .footer a {
            color: #6366f1;
            text-decoration: none;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>🚀 Welcome to Taskflow!</h1>
            <p>You've been onboarded to ${workspaceName}</p>
          </div>
          
          <div class="content">
            <p class="welcome-text">
              Hi <strong>${name}</strong>,
            </p>
            <p>
              Great news! You've been added to the <strong>${workspaceName}</strong> workspace on Taskflow. 
              Your account has been created and you can start collaborating with your team right away.
            </p>

            <div class="credentials-box">
              <h3>🔐 Your Account Credentials</h3>
              <div class="credential-item">
                <span class="credential-label">Email</span>
                <span class="credential-value">${email}</span>
              </div>
              <div class="credential-item">
                <span class="credential-label">Temporary Password</span>
                <span class="credential-value">${tempPassword}</span>
              </div>
            </div>

            <div class="warning-box">
              <p>⏰ <strong>Security Notice:</strong> This is a temporary password. Please change it immediately after your first login to keep your account secure.</p>
            </div>

            <div style="text-align: center;">
              <a href="${loginLink}" class="cta-button">
                Sign In to Taskflow
              </a>
            </div>

            <div class="steps">
              <h3>📋 Getting Started</h3>
              <div class="step-item">
                <div class="step-number">1</div>
                <div class="step-text">Click the <strong>"Sign In to Taskflow"</strong> button above</div>
              </div>
              <div class="step-item">
                <div class="step-number">2</div>
                <div class="step-text">Enter your email and temporary password</div>
              </div>
              <div class="step-item">
                <div class="step-number">3</div>
                <div class="step-text">Go to <strong>Settings</strong> and change your password</div>
              </div>
              <div class="step-item">
                <div class="step-number">4</div>
                <div class="step-text">Explore your workspace and start collaborating!</div>
              </div>
            </div>

            <p style="color: #6b7280; font-size: 14px;">
              If you have any questions or need assistance, please contact your workspace administrator or reach out to our support team.
            </p>

            <div class="footer">
              <p>© ${new Date().getFullYear()} Taskflow. All rights reserved.</p>
              <p>This email was sent because an administrator created an account for you on Taskflow.</p>
            </div>
          </div>
        </div>
      </body>
      </html>
    `;

    // Temp password MUST never be stored in email_outbox — send immediately & redacted
    await emailOutboxService.sendSensitiveImmediate({
      workspaceId: meta?.workspaceId || null,
      senderId: meta?.senderId || null,
      recipientUserId: meta?.userId || null,
      recipientEmail: email,
      recipientName: name,
      kind: "user.onboarding",
      subject: `🎉 Welcome to Taskflow - You've been onboarded to ${workspaceName}!`,
      htmlBody,
    });
  }

  /**
   * Send a custom email (for Email Center and other uses)
   */
  async sendCustomEmail(
    to: string,
    subject: string,
    htmlContent: string,
    recipientName?: string,
    attachments?: { name: string; content: string }[],
    textContent?: string,
  ): Promise<void> {
    const emailData: any = {
      sender: this.sender,
      to: [{ email: to, name: recipientName || to.split("@")[0] }],
      subject: subject,
      htmlContent: htmlContent,
      ...(textContent ? { textContent } : {}),
    };

    if (attachments && attachments.length > 0) {
      emailData.attachment = attachments.map((att) => ({
        name: att.name,
        content: att.content,
      }));
      console.log("📎 Attachment count:", attachments.length);
    }

    await this.sendEmail(emailData);
  }

  // src/modules/auth/email.service.ts

  /**
   * Send task assignment email
   */
  async sendTaskAssignmentEmail(
    email: string,
    name: string,
    taskTitle: string,
    taskDescription: string,
    assignedByName: string,
    dueDate: string,
    workspaceName: string,
    meta?: {
      workspaceId?: string | null;
      senderId?: string | null;
      recipientUserId?: string | null;
      taskId?: string | null;
    },
  ): Promise<void> {
    const dashboardLink = `${config.frontendUrl}/dashboard/tasks`;

    const htmlBody = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; background-color: #f9fafb; }
          .container { max-width: 550px; margin: 0 auto; padding: 20px; }
          .header { text-align: center; padding: 25px 20px; background: linear-gradient(135deg, #6366f1, #8b5cf6); border-radius: 12px 12px 0 0; }
          .header h1 { color: #fff; margin: 0; font-size: 24px; font-weight: 700; }
          .header p { color: #e0e7ff; margin: 6px 0 0 0; font-size: 14px; }
          .content { background: #fff; padding: 25px; border-radius: 0 0 12px 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
          .task-box { background: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; padding: 16px; margin: 16px 0; }
          .task-box h3 { color: #166534; margin: 0 0 10px 0; font-size: 16px; }
          .task-detail { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed #bbf7d0; font-size: 13px; }
          .task-detail:last-child { border-bottom: none; }
          .task-label { font-weight: 600; color: #15803d; }
          .task-value { color: #166534; }
          .cta-button { display: inline-block; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff !important; text-decoration: none; padding: 12px 30px; border-radius: 8px; font-size: 15px; font-weight: 600; margin: 16px 0; text-align: center; }
          .footer { margin-top: 20px; padding-top: 15px; border-top: 1px solid #e5e7eb; text-align: center; font-size: 12px; color: #6b7280; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>📋 New Task Assigned</h1>
            <p>${workspaceName} - Taskflow</p>
          </div>
          <div class="content">
            <p>Hi <strong>${name}</strong>,</p>
            <p><strong>${assignedByName}</strong> has assigned you a new task in <strong>${workspaceName}</strong>.</p>
            
            <div class="task-box">
              <h3>📌 ${taskTitle}</h3>
              <div class="task-detail">
                <span class="task-label">Description</span>
                <span class="task-value">${taskDescription || "No description provided"}</span>
              </div>
              <div class="task-detail">
                <span class="task-label">Due Date</span>
                <span class="task-value">${dueDate || "Not set"}</span>
              </div>
              <div class="task-detail">
                <span class="task-label">Assigned By</span>
                <span class="task-value">${assignedByName}</span>
              </div>
            </div>
            
            <p style="color: #6b7280; font-size: 14px;">Please review this task at your earliest convenience and update the status as you progress.</p>
            
            <div style="text-align: center;">
              <a href="${dashboardLink}" class="cta-button">View My Tasks</a>
            </div>
          </div>
          <div class="footer">
            <p>© ${new Date().getFullYear()} Taskflow. All rights reserved.</p>
            <p>You received this email because a task was assigned to you on Taskflow.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    await emailOutboxService.enqueue({
      workspaceId: meta?.workspaceId || null,
      senderId: meta?.senderId || null,
      recipientUserId: meta?.recipientUserId || null,
      recipientEmail: email,
      recipientName: name,
      kind: "task.assigned",
      subject: `📋 New Task Assigned: ${taskTitle}`,
      htmlBody,
      requireActiveMember: true,
    });
    console.log(`✅ Task assignment email queued for ${email}`);
  }

  /**
   * Send notification when system auto-closes an attendance record
   */
  async sendSystemClosedEmail(
    email: string,
    name: string,
    date: string,
    workspaceName: string,
    meta?: { workspaceId?: string | null; recipientUserId?: string | null },
  ): Promise<void> {
    const htmlBody = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333333; margin: 0; padding: 0; background-color: #f9fafb; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { text-align: center; padding: 30px 20px; background: linear-gradient(135deg, #f59e0b, #d97706); border-radius: 12px 12px 0 0; }
          .header h1 { color: #ffffff; margin: 0; font-size: 24px; font-weight: 700; }
          .header p { color: #fef3c7; margin: 8px 0 0 0; font-size: 16px; }
          .content { background: #ffffff; padding: 30px; border-radius: 0 0 12px 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
          .notice-box { background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; padding: 20px; margin: 20px 0; border-left: 5px solid #f59e0b; }
          .notice-box h3 { color: #92400e; margin: 0 0 12px 0; font-size: 16px; }
          .detail-item { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px dashed #fde68a; gap:5px;}
          .detail-item:last-child { border-bottom: none; }
          .detail-label { font-weight: 600; color: #b45309; font-size: 14px; }
          .detail-value { font-weight: 500; color: #78350f; font-size: 14px; }
          .cta-button { display: inline-block; background: #f59e0b; color: #ffffff !important; text-decoration: none; padding: 14px 36px; border-radius: 8px; font-size: 16px; font-weight: 600; margin: 20px 0; text-align: center; }
          .footer { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; text-align: center; }
          .footer p { font-size: 12px; color: #6b7280; margin: 4px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>⚠️ Attendance Notice</h1>
            <p>${workspaceName}</p>
          </div>
          
          <div class="content">
            <p>Hi <strong>${name}</strong>,</p>
            <p>Our system noticed that you didn't punch out for your shift on <strong>${date}</strong>. To keep our records accurate, the system has automatically closed this session.</p>

            <div class="notice-box">
              <h3>📝 Session Summary</h3>
              <div class="detail-item">
                <span class="detail-label">Date</span>
                <span class="detail-value">${date}</span>
              </div>
              <div class="detail-item">
                <span class="detail-label">Status</span>
                <span class="detail-value">SYSTEM_CLOSED</span>
              </div>
              <div class="detail-item">
                <span class="detail-label">Action Taken</span>
                <span class="detail-value">Auto-closed by System</span>
              </div>
            </div>

            <p style="font-size: 14px; color: #4b5563;">
              <strong>Note:</strong> Since the session was closed by the system, your total hours for this day may not be calculated correctly.
            </p>

            <p style="color: #6b7280; font-size: 14px; margin-top: 20px;">
              If you believe this is a mistake or you need to adjust your punch-out time, please reach out to your <strong>Workspace Manager</strong> to manually update the record.
            </p>

          <div class="footer">
            <p>© ${new Date().getFullYear()} Taskflow. All rights reserved.</p>
            <p>This is an automated security and attendance notification.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    await emailOutboxService.enqueue({
      workspaceId: meta?.workspaceId || null,
      recipientUserId: meta?.recipientUserId || null,
      recipientEmail: email,
      recipientName: name,
      kind: "attendance.system_closed",
      subject: `⚠️ Notice: Missing Punch-out for ${date}`,
      htmlBody,
      requireActiveMember: true,
    });
    console.log(`✅ System Closed email queued for ${email}`);
  }

  /**
   * Send notification to the designated approver (Manager/HR/Admin)
   */
  async sendLeaveRequestAlert(
    approverEmail: string,
    approverName: string,
    employeeName: string,
    leaveType: string,
    startDate: string,
    endDate: string,
    reason: string,
    workspaceName: string,
    meta?: {
      workspaceId?: string | null;
      senderId?: string | null;
      recipientUserId?: string | null;
      leaveId?: string | null;
    },
  ): Promise<void> {
    const dashboardLink = `${config.frontendUrl}/dashboard/leave-management`;

    const htmlBody = `
      <div style="font-family: sans-serif; line-height: 1.5; color: #333; max-width: 600px; border: 1px solid #eee; padding: 20px; border-radius: 10px;">
        <h2 style="color: #6366f1;">New Leave Request</h2>
        <p>Hi <strong>${approverName}</strong>,</p>
        <p><strong>${employeeName}</strong> has submitted a new leave request in the <strong>${workspaceName}</strong> workspace.</p>
        
        <div style="background-color: #f9fafb; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <p style="margin: 5px 0;"><strong>Type:</strong> ${leaveType}</p>
          <p style="margin: 5px 0;"><strong>Dates:</strong> ${startDate} to ${endDate}</p>
          <p style="margin: 5px 0;"><strong>Reason:</strong> ${reason || "Not specified"}</p>
        </div>

        <div style="text-align: center; margin-top: 30px;">
          <a href="${dashboardLink}" style="background: #6366f1; color: white; padding: 12px 25px; text-decoration: none; border-radius: 6px; font-weight: bold;">Review Request</a>
        </div>
        
        <p style="font-size: 12px; color: #6b7280; margin-top: 30px; border-top: 1px solid #eee; padding-top: 10px;">
          This is an automated notification from Taskflow Leave Management.
        </p>
      </div>
    `;

    await emailOutboxService.enqueue({
      workspaceId: meta?.workspaceId || null,
      senderId: meta?.senderId || null,
      recipientUserId: meta?.recipientUserId || null,
      recipientEmail: approverEmail,
      recipientName: approverName,
      kind: "leave.requested",
      subject: `🕒 New Leave Request: ${employeeName}`,
      htmlBody,
      requireActiveMember: true,
    });
  }
}
