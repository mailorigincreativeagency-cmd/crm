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

export type ReimbursementEmailStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "PAID";

export type ReimbursementEmailPaymentMethod = "BANK" | "UPI" | "QR";

export interface ReimbursementEmailClaim {
  claimNumber: string;
  title: string;
  amount: number;
  currency: string;
  expenseDate: string;
  expenseType: {
    id: string;
    name: string;
  };
  paymentMethod: ReimbursementEmailPaymentMethod;
  employee: {
    id: string;
    name: string;
    email: string;
  };
  status: ReimbursementEmailStatus;
  rejectionReason?: string | null;
  approvedBy?: { id: string; name: string } | null;
  approvedAt?: string | Date | null;
  rejectedBy?: { id: string; name: string } | null;
  rejectedAt?: string | Date | null;
  paidBy?: { id: string; name: string } | null;
  paidAt?: string | Date | null;
  paymentReference?: string | null;
  paymentNotes?: string | null;
}

const mailService = new MailService();

export class EmailService {
  // ==================== COMMON HELPERS ====================

  private escapeHtml(value: unknown): string {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  private formatAmount(amount: number, currency: string): string {
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency,
        maximumFractionDigits: 2,
      }).format(amount);
    } catch {
      return `${currency} ${Number(amount || 0).toFixed(2)}`;
    }
  }

  private formatDate(value?: string | Date | null): string {
    if (!value) return "—";

    const date =
      value instanceof Date
        ? value
        : new Date(`${String(value).slice(0, 10)}T00:00:00`);

    if (Number.isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  private formatDateTime(value?: string | Date | null): string {
    if (!value) return "—";

    const date = value instanceof Date ? value : new Date(value);

    if (Number.isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  private paymentMethodLabel(method: ReimbursementEmailPaymentMethod): string {
    switch (method) {
      case "BANK":
        return "Bank Account";
      case "QR":
        return "UPI QR Code";
      case "UPI":
      default:
        return "UPI ID";
    }
  }

  private buildDetailsTable(claim: ReimbursementEmailClaim): string {
    return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:20px 0;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
        <tr>
          <td style="padding:12px 14px;color:#64748b;font-size:13px;border-bottom:1px solid #e5e7eb;width:42%;">Claim Number</td>
          <td style="padding:12px 14px;color:#0f172a;font-size:13px;font-weight:600;border-bottom:1px solid #e5e7eb;">${this.escapeHtml(claim.claimNumber)}</td>
        </tr>
        <tr>
          <td style="padding:12px 14px;color:#64748b;font-size:13px;border-bottom:1px solid #e5e7eb;">Expense</td>
          <td style="padding:12px 14px;color:#0f172a;font-size:13px;font-weight:600;border-bottom:1px solid #e5e7eb;">${this.escapeHtml(claim.title)}</td>
        </tr>
        <tr>
          <td style="padding:12px 14px;color:#64748b;font-size:13px;border-bottom:1px solid #e5e7eb;">Expense Type</td>
          <td style="padding:12px 14px;color:#0f172a;font-size:13px;border-bottom:1px solid #e5e7eb;">${this.escapeHtml(claim.expenseType.name)}</td>
        </tr>
        <tr>
          <td style="padding:12px 14px;color:#64748b;font-size:13px;border-bottom:1px solid #e5e7eb;">Amount</td>
          <td style="padding:12px 14px;color:#0f172a;font-size:13px;font-weight:700;border-bottom:1px solid #e5e7eb;">${this.escapeHtml(this.formatAmount(claim.amount, claim.currency))}</td>
        </tr>
        <tr>
          <td style="padding:12px 14px;color:#64748b;font-size:13px;border-bottom:1px solid #e5e7eb;">Expense Date</td>
          <td style="padding:12px 14px;color:#0f172a;font-size:13px;border-bottom:1px solid #e5e7eb;">${this.escapeHtml(this.formatDate(claim.expenseDate))}</td>
        </tr>
        <tr>
          <td style="padding:12px 14px;color:#64748b;font-size:13px;">Payment Method</td>
          <td style="padding:12px 14px;color:#0f172a;font-size:13px;">${this.escapeHtml(this.paymentMethodLabel(claim.paymentMethod))}</td>
        </tr>
      </table>
    `;
  }

  private buildEmailShell(title: string, content: string): string {
    return `
      <div style="margin:0;background:#f8fafc;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
        <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
          <div style="padding:24px 28px;background:#0f172a;color:#ffffff;">
            <div style="font-size:18px;font-weight:700;">Reimbursement</div>
            <div style="margin-top:4px;font-size:12px;opacity:.75;">Taskflow expense management</div>
          </div>
          <div style="padding:28px;">
            <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">${this.escapeHtml(title)}</h1>
            ${content}
          </div>
          <div style="padding:18px 28px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:12px;line-height:1.6;">
            This is an automated reimbursement notification from Taskflow. Please do not reply to this email.
          </div>
        </div>
      </div>
    `;
  }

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

  // ==================== REIMBURSEMENT EMAILS ====================

  /**
   * Sent after a reimbursement claim is successfully created.
   *
   * 1. Employee receives submission confirmation.
   * 2. Active workspace members with reimbursements.pay receive a new
   *    expense claim notification.
   *
   * Email failures are intentionally non-blocking for the reimbursement
   * business operation.
   */
  async sendReimbursementClaimSubmitted(data: {
    workspaceId: string;
    senderId: string;
    claim: ReimbursementEmailClaim;
  }) {
    const { workspaceId, senderId, claim } = data;

    const detailsTable = this.buildDetailsTable(claim);

    const employeeSubject = `Expense claim ${claim.claimNumber} submitted`;
    const employeeBody = this.buildEmailShell(
      "Expense claim submitted successfully",
      `
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Hi ${this.escapeHtml(claim.employee.name)},
        </p>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Your expense claim has been submitted successfully and is now pending review.
        </p>
        ${detailsTable}
        <div style="margin-top:18px;padding:14px 16px;background:#f1f5f9;border-radius:10px;font-size:13px;line-height:1.6;color:#475569;">
          Current status: <strong style="color:#0f172a;">Pending</strong>
        </div>
      `,
    );

    const employeeEmailSent = await this.sendTransactionalEmail({
      workspaceId,
      senderId,
      recipientUserId: claim.employee.id,
      recipientEmail: claim.employee.email,
      recipientName: claim.employee.name,
      subject: employeeSubject,
      body: employeeBody,
      kind: "reimbursement.submitted",
    });

    let adminRecipients: Awaited<
      ReturnType<typeof this.getUsersWithWorkspacePermission>
    > = [];

    try {
      const payRecipients = await this.getUsersWithWorkspacePermission(
        workspaceId,
        "reimbursements.pay",
      );

      adminRecipients = payRecipients.filter(
        (recipient) => recipient.id !== claim.employee.id,
      );
    } catch (error) {
      console.error(
        "Failed to resolve reimbursement notification recipients:",
        error,
      );
    }

    const adminSubject = `New expense claim ${claim.claimNumber} requires attention`;
    const adminBody = this.buildEmailShell(
      "New expense claim submitted",
      `
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          A new reimbursement claim has been submitted by <strong>${this.escapeHtml(claim.employee.name)}</strong>.
        </p>
        ${detailsTable}
        <div style="margin-top:18px;padding:14px 16px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:13px;line-height:1.6;color:#92400e;">
          Review the claim in the Reimbursement Management section. This notification is sent to workspace members with <strong>reimbursements.pay</strong> permission.
        </div>
      `,
    );

    let adminSentCount = 0;

    for (const recipient of adminRecipients) {
      const sent = await this.sendTransactionalEmail({
        workspaceId,
        senderId,
        recipientUserId: recipient.id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        subject: adminSubject,
        body: adminBody,
        kind: "reimbursement.requested",
      });

      if (sent) adminSentCount += 1;
    }

    return {
      employeeEmailSent,
      adminRecipients: adminRecipients.length,
      adminEmailsSent: adminSentCount,
    };
  }

  /**
   * Sent to the employee after a reimbursement status changes.
   * Supported notification states: APPROVED, REJECTED and PAID.
   */
  async sendReimbursementStatusUpdated(data: {
    workspaceId: string;
    senderId: string;
    claim: ReimbursementEmailClaim;
  }) {
    const { workspaceId, senderId, claim } = data;

    if (claim.status === "PENDING") {
      return {
        sent: false,
        reason: "Submission confirmation is handled separately.",
      };
    }

    const detailsTable = this.buildDetailsTable(claim);

    let subject = "";
    let title = "";
    let content = "";

    if (claim.status === "APPROVED") {
      subject = `Expense claim ${claim.claimNumber} approved`;
      title = "Expense claim approved";

      content = `
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Hi ${this.escapeHtml(claim.employee.name)},
        </p>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Your expense claim has been approved.
        </p>
        ${detailsTable}
        <div style="margin-top:18px;padding:14px 16px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;font-size:13px;line-height:1.6;color:#1e40af;">
          ${claim.approvedBy ? `Approved by <strong>${this.escapeHtml(claim.approvedBy.name)}</strong>` : "Your claim has been approved."}
          ${claim.approvedAt ? ` on ${this.escapeHtml(this.formatDateTime(claim.approvedAt))}.` : "."}
          The next step is reimbursement payment processing.
        </div>
      `;
    } else if (claim.status === "REJECTED") {
      subject = `Expense claim ${claim.claimNumber} rejected`;
      title = "Expense claim rejected";

      content = `
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Hi ${this.escapeHtml(claim.employee.name)},
        </p>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Your expense claim has been rejected.
        </p>
        ${detailsTable}
        <div style="margin-top:18px;padding:14px 16px;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;color:#991b1b;font-size:13px;line-height:1.7;">
          <strong>Reason:</strong><br />
          ${this.escapeHtml(claim.rejectionReason || "No rejection reason was provided.")}
        </div>
        ${claim.rejectedBy ? `<p style="margin:14px 0 0;font-size:12px;color:#64748b;">Rejected by ${this.escapeHtml(claim.rejectedBy.name)}${claim.rejectedAt ? ` on ${this.escapeHtml(this.formatDateTime(claim.rejectedAt))}` : ""}.</p>` : ""}
      `;
    } else {
      subject = `Expense claim ${claim.claimNumber} paid`;
      title = "Reimbursement payment completed";

      content = `
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Hi ${this.escapeHtml(claim.employee.name)},
        </p>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#334155;">
          Your reimbursement payment has been recorded successfully.
        </p>
        ${detailsTable}
        <div style="margin-top:18px;padding:14px 16px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;color:#065f46;font-size:13px;line-height:1.7;">
          <div><strong>Payment reference:</strong> ${this.escapeHtml(claim.paymentReference || "—")}</div>
          <div style="margin-top:4px;"><strong>Paid on:</strong> ${this.escapeHtml(this.formatDateTime(claim.paidAt))}</div>
          ${claim.paidBy ? `<div style="margin-top:4px;"><strong>Recorded by:</strong> ${this.escapeHtml(claim.paidBy.name)}</div>` : ""}
          ${claim.paymentNotes ? `<div style="margin-top:8px;"><strong>Payment notes:</strong><br />${this.escapeHtml(claim.paymentNotes)}</div>` : ""}
        </div>
      `;
    }

    const body = this.buildEmailShell(title, content);

    const sent = await this.sendTransactionalEmail({
      workspaceId,
      senderId,
      recipientUserId: claim.employee.id,
      recipientEmail: claim.employee.email,
      recipientName: claim.employee.name,
      subject,
      body,
      kind: `reimbursement.${claim.status.toLowerCase()}`,
    });

    return { sent };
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
