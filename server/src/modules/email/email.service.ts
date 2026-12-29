import { db } from "../../db/drizzle";
import {
  emailTemplates,
  users,
  workspaceMembers,
  emailLogs,
  teams,
  permissions,
  rolePermissions,
  userPermissions,
} from "../../db/schema";
import { eq, and, desc, count, gte, inArray } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import {
  EmailService as MailService,
  type EmailJobStatus,
} from "../auth/email.service";
import { emailOutboxService } from "./email-outbox.service";
import {
  compileEmailHtml,
  normalizeBodyFormat,
  sanitizeTemplateBodyForStorage,
  DEFAULT_EMAIL_VARIABLES_SAMPLE,
  type EmailBodyFormat,
  type EmailTemplateVariables,
} from "./email.html";
import { config } from "../../config/index";
import { getWorkspaceTimezone } from "../../utils/workspace";
import {
  getWorkspaceDateString,
  formatToWorkspaceTime,
} from "../../utils/timezone";

export interface CreateTemplateInput {
  name: string;
  subject: string;
  body: string;
  bodyFormat?: EmailBodyFormat;
  category?: string;
}

export interface UpdateTemplateInput {
  name?: string;
  subject?: string;
  body?: string;
  bodyFormat?: EmailBodyFormat;
  category?: string;
}

const mailService = new MailService();

export class EmailService {
  // ==================== COMMON HELPERS ====================

  private async sendTransactionalEmail(data: {
    workspaceId: string;
    senderId: string;
    recipientUserId?: string | null;
    recipientEmail: string;
    recipientName?: string | null;
    subject: string;
    body: string;
    kind?: string;
  }) {
    const result = await emailOutboxService.enqueue({
      workspaceId: data.workspaceId,
      senderId: data.senderId,
      recipientUserId: data.recipientUserId || null,
      recipientEmail: data.recipientEmail,
      recipientName: data.recipientName || undefined,
      kind: data.kind || "reimbursement.notification",
      subject: data.subject,
      htmlBody: data.body,
      requireActiveMember: true,
    });

    return result.queued;
  }

  // ==================== PERMISSION RECIPIENTS ====================

  /**
   * Resolve effective workspace permissions using:
   * 1. Role permissions
   * 2. User-level permission overrides
   *
   * Only active workspace members are returned.
   */
  async getUsersWithWorkspacePermission(
    workspaceId: string,
    permissionName: string,
  ) {
    const members = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        roleId: workspaceMembers.roleId,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(users.isActive, "Active"),
        ),
      );

    if (members.length === 0) return [];

    const roleIds = [...new Set(members.map((member) => member.roleId))];
    const userIds = members.map((member) => member.id);

    const rolePermissionRows = await db
      .select({
        roleId: rolePermissions.roleId,
        permissionName: permissions.name,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(inArray(rolePermissions.roleId, roleIds));

    const overrideRows = await db
      .select({
        userId: userPermissions.userId,
        permissionName: permissions.name,
        granted: userPermissions.granted,
      })
      .from(userPermissions)
      .innerJoin(permissions, eq(userPermissions.permissionId, permissions.id))
      .where(inArray(userPermissions.userId, userIds));

    const rolePermissionsMap = new Map<string, Set<string>>();

    for (const row of rolePermissionRows) {
      const set = rolePermissionsMap.get(row.roleId) ?? new Set<string>();
      set.add(row.permissionName);
      rolePermissionsMap.set(row.roleId, set);
    }

    const overridesMap = new Map<string, Map<string, boolean>>();

    for (const row of overrideRows) {
      const map = overridesMap.get(row.userId) ?? new Map<string, boolean>();
      map.set(row.permissionName, row.granted === true);
      overridesMap.set(row.userId, map);
    }

    return members.filter((member) => {
      const roleGranted =
        rolePermissionsMap.get(member.roleId)?.has(permissionName) ?? false;

      const override = overridesMap.get(member.id)?.get(permissionName);

      if (override !== undefined) {
        return override;
      }

      return roleGranted;
    });
  }

  // ==================== TEMPLATES ====================

  async getTemplates(workspaceId?: string, category?: string) {
    return db
      .select()
      .from(emailTemplates)
      .where(
        category && category !== "all"
          ? eq(emailTemplates.category, category)
          : undefined,
      )
      .orderBy(desc(emailTemplates.createdAt));
  }

  async getTemplateById(templateId: string) {
    const [template] = await db
      .select()
      .from(emailTemplates)
      .where(eq(emailTemplates.id, templateId))
      .limit(1);

    if (!template) throw new Error("Template not found");
    return template;
  }

  async createTemplate(input: CreateTemplateInput, createdById: string) {
    const { name, subject, body, category } = input;
    const bodyFormat = normalizeBodyFormat(input.bodyFormat);
    const { body: sanitizedBody } = sanitizeTemplateBodyForStorage(
      body,
      bodyFormat,
    );
    const templateId = uuidv4();

    await db.insert(emailTemplates).values({
      id: templateId,
      name,
      subject,
      body: sanitizedBody,
      bodyFormat,
      category: category || "General",
      isSystem: false,
      createdById,
    });

    return this.getTemplateById(templateId);
  }

  async updateTemplate(templateId: string, input: UpdateTemplateInput) {
    const [template] = await db
      .select()
      .from(emailTemplates)
      .where(eq(emailTemplates.id, templateId))
      .limit(1);

    if (!template) throw new Error("Template not found");
    if (template.isSystem) throw new Error("Cannot edit system templates");

    const nextFormat =
      input.bodyFormat !== undefined
        ? normalizeBodyFormat(input.bodyFormat)
        : normalizeBodyFormat(template.bodyFormat);

    const updateData: any = {};
    if (input.name !== undefined && input.name !== "") updateData.name = input.name;
    if (input.subject !== undefined && input.subject !== "")
      updateData.subject = input.subject;
    if (input.bodyFormat !== undefined) updateData.bodyFormat = nextFormat;
    if (input.body !== undefined) {
      updateData.body = sanitizeTemplateBodyForStorage(
        input.body,
        nextFormat,
      ).body;
    }
    if (input.category !== undefined && input.category !== "")
      updateData.category = input.category;

    await db
      .update(emailTemplates)
      .set(updateData)
      .where(eq(emailTemplates.id, templateId));

    return this.getTemplateById(templateId);
  }

  async deleteTemplate(templateId: string) {
    const [template] = await db
      .select()
      .from(emailTemplates)
      .where(eq(emailTemplates.id, templateId))
      .limit(1);

    if (!template) throw new Error("Template not found");
    if (template.isSystem) throw new Error("Cannot delete system templates");

    await db.delete(emailTemplates).where(eq(emailTemplates.id, templateId));

    return { success: true, message: "Template deleted" };
  }

  // ==================== RECIPIENTS ====================

  async getRecipients(workspaceId: string, search?: string) {
    return db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        team: teams.name,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .leftJoin(teams, eq(workspaceMembers.teamId, teams.id))
      .where(
        search
          ? and(
              eq(workspaceMembers.workspaceId, workspaceId),
              eq(users.isActive, "Active"),
            )
          : and(
              eq(workspaceMembers.workspaceId, workspaceId),
              eq(users.isActive, "Active"),
            ),
      );
  }

  // ==================== EMAIL STATS ====================

  async getEmailStats(workspaceId: string) {
    const now = new Date();
    const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [totalSent] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(eq(emailLogs.workspaceId, workspaceId));

    const [thisMonthSent] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.workspaceId, workspaceId),
          gte(emailLogs.sentAt, firstDayOfMonth),
        ),
      );

    const [delivered] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.workspaceId, workspaceId),
          eq(emailLogs.status, "delivered"),
        ),
      );

    const [bounced] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.workspaceId, workspaceId),
          eq(emailLogs.status, "bounced"),
        ),
      );

    const [scheduled] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.workspaceId, workspaceId),
          eq(emailLogs.status, "scheduled"),
        ),
      );

    const [thisMonthDelivered] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.workspaceId, workspaceId),
          eq(emailLogs.status, "delivered"),
          gte(emailLogs.sentAt, firstDayOfMonth),
        ),
      );

    const [thisMonthBounced] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.workspaceId, workspaceId),
          eq(emailLogs.status, "bounced"),
          gte(emailLogs.sentAt, firstDayOfMonth),
        ),
      );

    const [thisMonthScheduled] = await db
      .select({ count: count() })
      .from(emailLogs)
      .where(
        and(
          eq(emailLogs.workspaceId, workspaceId),
          eq(emailLogs.status, "scheduled"),
          gte(emailLogs.sentAt, firstDayOfMonth),
        ),
      );

    return {
      totalSent: totalSent?.count || 0,
      scheduled: scheduled?.count || 0,
      delivered: delivered?.count || 0,
      bounced: bounced?.count || 0,
      thisMonth: {
        totalSent: thisMonthSent?.count || 0,
        scheduled: thisMonthScheduled?.count || 0,
        delivered: thisMonthDelivered?.count || 0,
        bounced: thisMonthBounced?.count || 0,
      },
    };
  }

  // ==================== PREVIEW & SEND TEST ====================

  previewEmail(data: {
    subject: string;
    body: string;
    bodyFormat?: EmailBodyFormat;
    preheader?: string;
    variables?: EmailTemplateVariables;
  }) {
    return compileEmailHtml({
      subject: data.subject || "",
      body: data.body || "",
      bodyFormat: normalizeBodyFormat(data.bodyFormat),
      preheader: data.preheader,
      variables: {
        ...DEFAULT_EMAIL_VARIABLES_SAMPLE,
        ...(data.variables || {}),
      },
    });
  }

  async sendTestEmail(data: {
    workspaceId: string;
    userId: string;
    userEmail: string;
    subject: string;
    body: string;
    bodyFormat?: EmailBodyFormat;
    preheader?: string;
    attachments?: { name: string; content: string }[];
  }) {
    const recipientEmail = String(data.userEmail || "").trim();
    if (!recipientEmail) {
      throw new Error("Current user has no email address");
    }

    const bodyFormat = normalizeBodyFormat(data.bodyFormat);
    const timeZone = await getWorkspaceTimezone(data.workspaceId);
    const now = new Date();
    const startDate = getWorkspaceDateString(timeZone, now);
    const endDate = getWorkspaceDateString(
      timeZone,
      new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    );
    const meetingTime = formatToWorkspaceTime(now, timeZone);

    const [member] = await db
      .select({
        name: users.name,
        email: users.email,
        team: teams.name,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .leftJoin(
        teams,
        and(
          eq(workspaceMembers.teamId, teams.id),
          eq(teams.workspaceId, data.workspaceId),
        ),
      )
      .where(
        and(
          eq(workspaceMembers.workspaceId, data.workspaceId),
          eq(users.id, data.userId),
        ),
      )
      .limit(1);

    const recipientName = member?.name || recipientEmail.split("@")[0];
    const variables: EmailTemplateVariables = {
      "{{employee_name}}": recipientName,
      "{{email}}": recipientEmail,
      "{{team}}": member?.team || "N/A",
      "{{department}}": member?.team || "N/A",
      "{{start_date}}": startDate,
      "{{end_date}}": endDate,
      "{{meeting_time}}": meetingTime,
      "{{manager_name}}": "Manager",
    };

    const compiled = compileEmailHtml({
      subject: `[TEST] ${data.subject}`,
      body: data.body,
      bodyFormat,
      preheader: data.preheader,
      variables,
    });

    const jobId = uuidv4();
    const enqueueRes = await emailOutboxService.enqueue({
      workspaceId: data.workspaceId,
      senderId: data.userId,
      recipientUserId: data.userId,
      recipientEmail,
      recipientName,
      kind: "email_center.test",
      subject: compiled.subject,
      htmlBody: compiled.html,
      textBody: compiled.text,
      attachments: data.attachments,
      jobId,
      requireActiveMember: true,
    });

    if (!enqueueRes.queued) {
      return {
        success: false,
        jobId,
        recipient: recipientEmail,
        queuedCount: 0,
        overLimitCount: 0,
        warnings: compiled.warnings,
        message: enqueueRes.message || `Could not queue test email for ${recipientEmail}.`,
      };
    }

    return {
      success: true,
      jobId,
      recipient: recipientEmail,
      queuedCount: 1,
      overLimitCount: 0,
      warnings: compiled.warnings,
      message: `Test email queued for ${recipientEmail} (sent on the next cron cycle).`,
    };
  }

  // ==================== SEND EMAIL ====================

  async getJobStatus(jobId: string): Promise<EmailJobStatus | null> {
    const dbStatus = await emailOutboxService.getJobStatus(jobId);
    if (dbStatus) {
      return {
        jobId: dbStatus.jobId,
        totalQueued: dbStatus.totalQueued,
        sentCount: dbStatus.sentCount,
        failedCount: dbStatus.failedCount,
        overLimitCount: dbStatus.overLimitCount,
        overLimitRecipients: dbStatus.overLimitRecipients,
        failures: dbStatus.failures,
        status: dbStatus.status,
        createdAt: dbStatus.createdAt,
        ...(dbStatus.completedAt ? { completedAt: dbStatus.completedAt } : {}),
      };
    }
    return MailService.getJobStatus(jobId);
  }

  async sendEmail(data: {
    recipients: string[];
    subject: string;
    body: string;
    bodyFormat?: EmailBodyFormat;
    preheader?: string;
    isBulk?: boolean;
    templateId?: string;
    workspaceId: string;
    userId: string;
    attachments?: { name: string; content: string }[];
  }) {
    const {
      recipients,
      subject,
      body,
      preheader,
      attachments,
      workspaceId,
      userId,
    } = data;
    const bodyFormat = normalizeBodyFormat(data.bodyFormat);

    const uniqueRecipients = [
      ...new Set(
        (recipients || [])
          .map((email) => String(email || "").trim())
          .filter(Boolean),
      ),
    ];

    if (uniqueRecipients.length === 0) {
      throw new Error("No recipients provided");
    }

    const timeZone = await getWorkspaceTimezone(workspaceId);
    const now = new Date();

    const startDate = getWorkspaceDateString(timeZone, now);
    const endDate = getWorkspaceDateString(
      timeZone,
      new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    );
    const meetingTime = formatToWorkspaceTime(now, timeZone);

    // Fetch recipient personalization data up front
    const memberRows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        team: teams.name,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(users.id, workspaceMembers.userId))
      .leftJoin(
        teams,
        and(
          eq(workspaceMembers.teamId, teams.id),
          eq(teams.workspaceId, workspaceId),
        ),
      )
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          inArray(users.email, uniqueRecipients),
        ),
      );

    const memberByEmail = new Map<
      string,
      { id: string; name: string; email: string; team: string | null }
    >();
    for (const row of memberRows) {
      memberByEmail.set(row.email.toLowerCase(), row);
    }

    const personalize = (recipientEmail: string) => {
      const recipient = memberByEmail.get(recipientEmail.toLowerCase());
      const variables: EmailTemplateVariables | undefined = recipient
        ? {
            "{{employee_name}}": recipient.name || recipientEmail.split("@")[0],
            "{{email}}": recipient.email,
            "{{team}}": recipient.team || "N/A",
            "{{department}}": recipient.team || "N/A",
            "{{start_date}}": startDate,
            "{{end_date}}": endDate,
            "{{meeting_time}}": meetingTime,
            "{{manager_name}}": "Manager",
          }
        : undefined;

      const compiled = compileEmailHtml({
        subject,
        body,
        bodyFormat,
        preheader,
        variables,
      });

      return {
        recipientName: recipient?.name,
        personalizedSubject: compiled.subject,
        personalizedBody: compiled.html,
        personalizedText: compiled.text,
        warnings: compiled.warnings,
      };
    };

    const jobId = uuidv4();
    const queued: string[] = [];
    const skippedIneligible: string[] = [];
    let collectedWarnings: string[] = [];

    for (const recipientEmail of uniqueRecipients) {
      const recipient = memberByEmail.get(recipientEmail.toLowerCase());
      const {
        recipientName,
        personalizedSubject,
        personalizedBody,
        personalizedText,
        warnings,
      } = personalize(recipientEmail);

      if (warnings.length > 0 && collectedWarnings.length === 0) {
        collectedWarnings = warnings;
      }

      const enqueueRes = await emailOutboxService.enqueue({
        workspaceId,
        senderId: userId,
        recipientUserId: recipient?.id || null,
        recipientEmail,
        recipientName,
        kind: data.isBulk ? "email_center.bulk" : "email_center.single",
        subject: personalizedSubject,
        htmlBody: personalizedBody,
        textBody: personalizedText,
        attachments,
        jobId,
        requireActiveMember: true,
      });

      if (enqueueRes.queued) {
        queued.push(recipientEmail);
      } else {
        skippedIneligible.push(recipientEmail);
      }
    }

    const quota = await emailOutboxService.getHourlyUsage();
    const estimatedSeconds =
      queued.length > 1
        ? Math.ceil(((queued.length - 1) * config.smtp.sendDelayMs) / 1000)
        : 0;

    if (queued.length === 0) {
      return {
        success: false,
        jobId,
        message: `No eligible active workspace recipients were queued (${skippedIneligible.length} skipped).`,
        queuedCount: 0,
        sentCount: 0,
        overLimitCount: 0,
        overLimitRecipients: [],
        skippedRecipients: skippedIneligible,
        hourlyLimit: config.smtp.maxPerHour,
        delayMs: config.smtp.sendDelayMs,
        estimatedSeconds: 0,
      };
    }

    const message =
      skippedIneligible.length > 0
        ? `Queued ${queued.length} email(s) in email_outbox for cron delivery. ${skippedIneligible.length} inactive or non-workspace recipient(s) were skipped.`
        : quota.remaining < queued.length
          ? `Queued ${queued.length} email(s) in email_outbox. Remaining hourly quota is ${quota.remaining}/${quota.limit}; excess emails will stay pending for the next hour.`
          : `Queued ${queued.length} email(s) in email_outbox for cron delivery.`;

    console.log(
      `📧 Email job ${jobId}: queued=${queued.length}, skipped=${skippedIneligible.length}, quotaRemaining=${quota.remaining}`,
    );

    return {
      success: true,
      jobId,
      message,
      queuedCount: queued.length,
      sentCount: 0,
      overLimitCount: 0,
      overLimitRecipients: [],
      skippedRecipients: skippedIneligible,
      hourlyLimit: config.smtp.maxPerHour,
      delayMs: config.smtp.sendDelayMs,
      estimatedSeconds,
      warnings: collectedWarnings,
    };
  }
}
