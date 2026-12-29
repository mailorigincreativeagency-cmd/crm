import { db } from "../../db/drizzle";
import {
  reimbursements,
  reimbursementExpenseTypes,
  reimbursementPaymentDetails,
  reimbursementAttachments,
  users,
  workspaceMembers,
} from "../../db/schema";
import { and, asc, desc, eq, inArray, isNotNull, like, or, count } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { ActivityService } from "../activity/activity.service";
import { EmailService } from "../email/email.service";
import { notificationService } from "../notifications/notification.service";
import {
  extractReimbursementFilename,
  isValidReimbursementStorageKey,
  toProtectedReimbursementFileUrl,
} from "./reimbursement.files";

// ============================================================
// TYPES
// ============================================================

export type ReimbursementStatus = "PENDING" | "APPROVED" | "REJECTED" | "PAID";

export type PaymentMethod = "BANK" | "UPI" | "QR";

export type ReimbursementAttachmentType =
  | "RECEIPT"
  | "INVOICE"
  | "PAYMENT_PROOF"
  | "QR_CODE"
  | "OTHER";

export interface ReimbursementAttachmentInput {
  name: string;
  storageKey: string;
  url?: string | null;
  mimeType: string;
  sizeBytes: number;
  attachmentType?: ReimbursementAttachmentType;
}

export interface CreateReimbursementInput {
  title: string;
  description: string;
  expenseTypeId: string;
  amount: string | number;
  currency: string;
  expenseDate: string;
  paymentMethod: PaymentMethod;

  upiId?: string | null;

  bankDetails?: {
    accountHolderName: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
  } | null;

  qrCodeUrl?: string | null;

  attachments?: ReimbursementAttachmentInput[];

  additionalNotes?: string | null;
}

export interface UpdateReimbursementStatusInput {
  status: "APPROVED" | "REJECTED";
  rejectionReason?: string | null;
}

export interface MarkReimbursementPaidInput {
  paymentReference: string;
  paymentNotes?: string | null;
}

export interface CreateExpenseTypeInput {
  name: string;
  description?: string | null;
}

export interface UpdateExpenseTypeInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
}

// ============================================================
// CONSTANTS
// ============================================================

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;

const ALLOWED_MIME_PREFIXES = ["image/"];

const ALLOWED_MIME_TYPES = ["application/pdf"];

const VALID_CURRENCIES = ["INR", "USD", "EUR"];

const VALID_PAYMENT_METHODS: PaymentMethod[] = ["BANK", "UPI", "QR"];

// ============================================================
// SERVICE
// ============================================================

const activityService = new ActivityService();
const emailService = new EmailService();

export class ReimbursementService {
  // ============================================================
  // COMMON HELPERS
  // ============================================================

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

  private paymentMethodLabel(method: PaymentMethod): string {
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

  private hasManagementAccess(permissions: string[]): boolean {
    return (
      permissions.includes("reimbursements.approve") ||
      permissions.includes("reimbursements.reject") ||
      permissions.includes("reimbursements.pay")
    );
  }

  private normalizeName(value: string): string {
    return value.trim().replace(/\s+/g, " ");
  }

  private normalizeEmail(value: string): string {
    return value.trim().toLowerCase();
  }

  private validateDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const parsed = new Date(`${value}T00:00:00Z`);

    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }

  private validateAmount(value: string | number): number {
    const amount = typeof value === "number" ? value : Number(value);

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Reimbursement amount must be greater than zero.");
    }

    if (amount > 999999999999.99) {
      throw new Error("Reimbursement amount is too large.");
    }

    return Number(amount.toFixed(2));
  }

  private validateCurrency(currency: string): string {
    const normalized = currency.trim().toUpperCase();

    if (!VALID_CURRENCIES.includes(normalized)) {
      throw new Error("Unsupported reimbursement currency.");
    }

    return normalized;
  }

  private validatePaymentMethod(method: string): PaymentMethod {
    if (!VALID_PAYMENT_METHODS.includes(method as PaymentMethod)) {
      throw new Error("Invalid reimbursement payment method.");
    }

    return method as PaymentMethod;
  }

  private validateAttachments(attachments: ReimbursementAttachmentInput[]) {
    if (!Array.isArray(attachments)) {
      throw new Error("Invalid reimbursement attachments.");
    }

    if (attachments.length > MAX_ATTACHMENTS) {
      throw new Error(`You can upload up to ${MAX_ATTACHMENTS} attachments.`);
    }

    for (const attachment of attachments) {
      if (!attachment || typeof attachment !== "object") {
        throw new Error("Invalid reimbursement attachment.");
      }

      if (!attachment.name?.trim()) {
        throw new Error("Attachment name is required.");
      }

      if (!attachment.storageKey?.trim()) {
        throw new Error("Attachment storage key is required.");
      }

      if (!attachment.mimeType?.trim()) {
        throw new Error("Attachment MIME type is required.");
      }

      if (
        !Number.isInteger(attachment.sizeBytes) ||
        attachment.sizeBytes <= 0
      ) {
        throw new Error(`Invalid file size for "${attachment.name}".`);
      }

      if (attachment.sizeBytes > MAX_ATTACHMENT_SIZE) {
        throw new Error(
          `"${attachment.name}" exceeds the 10 MB file size limit.`,
        );
      }

      const validMime =
        ALLOWED_MIME_PREFIXES.some((prefix) =>
          attachment.mimeType.startsWith(prefix),
        ) || ALLOWED_MIME_TYPES.includes(attachment.mimeType);

      if (!validMime) {
        throw new Error(`"${attachment.name}" is not a supported file type.`);
      }
    }
  }

  private generateClaimNumber(): string {
    const year = new Date().getFullYear();

    return `EXP-${year}-${uuidv4()
      .replace(/-/g, "")
      .slice(0, 8)
      .toUpperCase()}`;
  }

  private async logActivity(
    userId: string,
    workspaceId: string,
    action: string,
    actionTitle: string,
    entityType: string,
    entityId: string,
    details: Record<string, unknown>,
    ipAddress?: string,
  ) {
    try {
      await activityService.logActivity({
        userId,
        workspaceId,
        action,
        actionTitle,
        entityType,
        entityId,
        details,
        ipAddress,
      });
    } catch (error) {
      // Audit failure must not invalidate a successful business operation.
      console.error("Failed to write reimbursement activity log:", error);
    }
  }

  private async assertWorkspaceMembership(userId: string, workspaceId: string) {
    const [membership] = await db
      .select({
        id: workspaceMembers.id,
      })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.userId, userId),
          eq(workspaceMembers.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!membership) {
      throw new Error("You are not a member of this workspace.");
    }
  }

  private async getWorkspaceExpenseType(
    expenseTypeId: string,
    workspaceId: string,
    options?: {
      activeOnly?: boolean;
    },
  ) {
    const conditions = [
      eq(reimbursementExpenseTypes.id, expenseTypeId),
      eq(reimbursementExpenseTypes.workspaceId, workspaceId),
    ];

    if (options?.activeOnly) {
      conditions.push(eq(reimbursementExpenseTypes.isActive, true));
    }

    const [expenseType] = await db
      .select()
      .from(reimbursementExpenseTypes)
      .where(and(...conditions))
      .limit(1);

    if (!expenseType) {
      throw new Error(
        options?.activeOnly
          ? "Expense type not found or inactive."
          : "Expense type not found.",
      );
    }

    return expenseType;
  }

  // ============================================================
  // CLAIM LIST
  // ============================================================

  async getReimbursements(
    workspaceId: string,
    userId: string,
    permissions: string[],
    options?: {
      search?: string;
      status?: ReimbursementStatus;
    },
  ) {
    const conditions = [eq(reimbursements.workspaceId, workspaceId)];

    // Employees only see their own claims.
    // Users with administrative reimbursement permissions
    // can see the entire workspace.
    if (!this.hasManagementAccess(permissions)) {
      conditions.push(eq(reimbursements.employeeId, userId));
    }

    if (options?.status) {
      conditions.push(eq(reimbursements.status, options.status));
    }

    const search = options?.search?.trim();

    const query = db
      .select({
        id: reimbursements.id,
        claimNumber: reimbursements.claimNumber,

        employeeId: reimbursements.employeeId,
        employeeName: users.name,
        employeeEmail: users.email,
        employeeAvatar: users.avatar,

        expenseTypeId: reimbursementExpenseTypes.id,
        expenseTypeName: reimbursementExpenseTypes.name,

        title: reimbursements.title,
        description: reimbursements.description,
        amount: reimbursements.amount,
        currency: reimbursements.currency,
        expenseDate: reimbursements.expenseDate,
        submittedAt: reimbursements.submittedAt,
        paymentMethod: reimbursements.paymentMethod,
        additionalNotes: reimbursements.additionalNotes,

        status: reimbursements.status,

        rejectionReason: reimbursements.rejectionReason,

        approvedById: reimbursements.approvedById,
        approvedAt: reimbursements.approvedAt,

        paidById: reimbursements.paidById,
        paidAt: reimbursements.paidAt,

        paymentReference: reimbursements.paymentReference,
      })
      .from(reimbursements)
      .innerJoin(users, eq(reimbursements.employeeId, users.id))
      .innerJoin(
        reimbursementExpenseTypes,
        eq(reimbursements.expenseTypeId, reimbursementExpenseTypes.id),
      );

    if (search) {
      const pattern = `%${search}%`;

      conditions.push(
        or(
          like(reimbursements.claimNumber, pattern),
          like(reimbursements.title, pattern),
          like(users.name, pattern),
          like(users.email, pattern),
          like(reimbursementExpenseTypes.name, pattern),
        )!,
      );
    }

    const rows = await query
      .where(and(...conditions))
      .orderBy(desc(reimbursements.submittedAt));

    return rows.map((row) => ({
      id: row.id,
      claimNumber: row.claimNumber,

      employee: {
        id: row.employeeId,
        name: row.employeeName,
        email: row.employeeEmail,
        avatar: row.employeeAvatar,
      },

      title: row.title,
      description: row.description,

      expenseType: {
        id: row.expenseTypeId,
        name: row.expenseTypeName,
      },

      amount: Number(row.amount),
      currency: row.currency,

      expenseDate: row.expenseDate,
      submittedAt: row.submittedAt,

      paymentMethod: row.paymentMethod,

      additionalNotes: row.additionalNotes,

      status: row.status,

      rejectionReason: row.rejectionReason,

      approvedBy: row.approvedById
        ? {
            id: row.approvedById,
            name: "—",
          }
        : null,

      approvedAt: row.approvedAt,

      paidBy: row.paidById
        ? {
            id: row.paidById,
            name: "—",
          }
        : null,

      paidAt: row.paidAt,

      paymentReference: row.paymentReference,

      // List endpoint doesn't need attachment payloads.
      attachments: [],
    }));
  }

  // ============================================================
  // CLAIM DETAIL
  // ============================================================

  async getReimbursementById(
    reimbursementId: string,
    workspaceId: string,
    userId: string,
    permissions: string[],
  ) {
    const conditions = [
      eq(reimbursements.id, reimbursementId),
      eq(reimbursements.workspaceId, workspaceId),
    ];

    if (!this.hasManagementAccess(permissions)) {
      conditions.push(eq(reimbursements.employeeId, userId));
    }

    const [claim] = await db
      .select({
        id: reimbursements.id,
        claimNumber: reimbursements.claimNumber,

        employeeId: reimbursements.employeeId,
        employeeName: users.name,
        employeeEmail: users.email,
        employeeAvatar: users.avatar,

        expenseTypeId: reimbursementExpenseTypes.id,
        expenseTypeName: reimbursementExpenseTypes.name,

        title: reimbursements.title,
        description: reimbursements.description,

        amount: reimbursements.amount,
        currency: reimbursements.currency,

        expenseDate: reimbursements.expenseDate,
        submittedAt: reimbursements.submittedAt,

        paymentMethod: reimbursements.paymentMethod,

        additionalNotes: reimbursements.additionalNotes,

        status: reimbursements.status,

        approvedById: reimbursements.approvedById,
        approvedAt: reimbursements.approvedAt,

        rejectedById: reimbursements.rejectedById,
        rejectedAt: reimbursements.rejectedAt,

        rejectionReason: reimbursements.rejectionReason,

        paidById: reimbursements.paidById,
        paidAt: reimbursements.paidAt,

        paymentReference: reimbursements.paymentReference,
        paymentNotes: reimbursements.paymentNotes,
      })
      .from(reimbursements)
      .innerJoin(users, eq(reimbursements.employeeId, users.id))
      .innerJoin(
        reimbursementExpenseTypes,
        eq(reimbursements.expenseTypeId, reimbursementExpenseTypes.id),
      )
      .where(and(...conditions))
      .limit(1);

    if (!claim) {
      throw new Error("Reimbursement claim not found.");
    }

    // ----------------------------------------------------------
    // Payment details
    // ----------------------------------------------------------

    const [paymentDetails] = await db
      .select()
      .from(reimbursementPaymentDetails)
      .where(eq(reimbursementPaymentDetails.reimbursementId, reimbursementId))
      .limit(1);

    // ----------------------------------------------------------
    // Attachments
    // ----------------------------------------------------------

    const attachments = await db
      .select()
      .from(reimbursementAttachments)
      .where(eq(reimbursementAttachments.reimbursementId, reimbursementId))
      .orderBy(asc(reimbursementAttachments.createdAt));

    // ----------------------------------------------------------
    // Approval / rejection / payment users
    // ----------------------------------------------------------

    const actorIds = [
      claim.approvedById,
      claim.rejectedById,
      claim.paidById,
    ].filter((id): id is string => Boolean(id));

    const actorRows =
      actorIds.length > 0
        ? await db
            .select({
              id: users.id,
              name: users.name,
            })
            .from(users)
            .where(inArray(users.id, actorIds))
        : [];

    const actorMap = new Map(actorRows.map((actor) => [actor.id, actor]));

    const firstQrAttachment = attachments.find(
      (attachment) => attachment.attachmentType === "QR_CODE",
    );

    return {
      id: claim.id,
      claimNumber: claim.claimNumber,

      employee: {
        id: claim.employeeId,
        name: claim.employeeName,
        email: claim.employeeEmail,
        avatar: claim.employeeAvatar,
      },

      title: claim.title,
      description: claim.description,

      expenseType: {
        id: claim.expenseTypeId,
        name: claim.expenseTypeName,
      },

      amount: Number(claim.amount),
      currency: claim.currency,

      expenseDate: claim.expenseDate,
      submittedAt: claim.submittedAt,

      paymentMethod: claim.paymentMethod,

      upiId: paymentDetails?.upiId ?? null,

      bankDetails:
        claim.paymentMethod === "BANK" && paymentDetails
          ? {
              accountHolderName: paymentDetails.accountHolderName || "",
              bankName: paymentDetails.bankName || "",
              accountNumber: paymentDetails.accountNumber || "",
              ifsc: paymentDetails.ifsc || "",
            }
          : null,

      qrCodeUrl:
        toProtectedReimbursementFileUrl(paymentDetails?.qrCodeUrl) ??
        toProtectedReimbursementFileUrl(firstQrAttachment?.storageKey) ??
        toProtectedReimbursementFileUrl(firstQrAttachment?.url) ??
        null,

      attachments: attachments.map((attachment) => ({
        id: attachment.id,
        name: attachment.name,
        url:
          toProtectedReimbursementFileUrl(attachment.storageKey) ??
          toProtectedReimbursementFileUrl(attachment.url) ??
          "",
        type: attachment.mimeType,
        size: attachment.sizeBytes,
        attachmentType: attachment.attachmentType,
      })),

      additionalNotes: claim.additionalNotes,

      status: claim.status,

      rejectionReason: claim.rejectionReason,

      approvedBy: claim.approvedById
        ? (actorMap.get(claim.approvedById) ?? null)
        : null,

      approvedAt: claim.approvedAt,

      rejectedBy: claim.rejectedById
        ? (actorMap.get(claim.rejectedById) ?? null)
        : null,

      rejectedAt: claim.rejectedAt,

      paidBy: claim.paidById ? (actorMap.get(claim.paidById) ?? null) : null,

      paidAt: claim.paidAt,

      paymentReference: claim.paymentReference,

      paymentNotes: claim.paymentNotes,
    };
  }

  // ============================================================
  // CREATE CLAIM
  // ============================================================

  async createReimbursement(
    employeeId: string,
    workspaceId: string,
    input: CreateReimbursementInput,
    ipAddress?: string,
  ) {
    await this.assertWorkspaceMembership(employeeId, workspaceId);

    const title =
      typeof input.title === "string" ? input.title.trim() : "";

    const description =
      typeof input.description === "string"
        ? input.description.trim()
        : "";

    if (!title) {
      throw new Error("Reimbursement title is required.");
    }

    if (!description) {
      throw new Error("Reimbursement description is required.");
    }

    if (!input.expenseDate) {
      throw new Error("Expense date is required.");
    }

    if (!this.validateDate(input.expenseDate)) {
      throw new Error("Invalid expense date. Expected YYYY-MM-DD.");
    }

    const amount = this.validateAmount(input.amount);

    const currency = this.validateCurrency(input.currency);

    const paymentMethod = this.validatePaymentMethod(input.paymentMethod);

    const expenseType = await this.getWorkspaceExpenseType(
      input.expenseTypeId,
      workspaceId,
      { activeOnly: true },
    );

    const attachments =
      input.attachments === undefined || input.attachments === null
        ? []
        : input.attachments;

    this.validateAttachments(attachments);

    // ----------------------------------------------------------
    // Payment method validation
    // ----------------------------------------------------------

    const upiId =
      typeof input.upiId === "string"
        ? input.upiId.trim() || null
        : null;

    const bankDetails = input.bankDetails;

    if (paymentMethod === "UPI" && !upiId) {
      throw new Error("UPI ID is required for UPI reimbursement.");
    }

    if (paymentMethod === "BANK") {
      if (!bankDetails) {
        throw new Error("Bank details are required for bank reimbursement.");
      }

      if (
        !bankDetails.accountHolderName?.trim() ||
        !bankDetails.bankName?.trim() ||
        !bankDetails.accountNumber?.trim() ||
        !bankDetails.ifsc?.trim()
      ) {
        throw new Error("All bank account details are required.");
      }
    }

    const qrCodeUrl =
      typeof input.qrCodeUrl === "string"
        ? input.qrCodeUrl.trim() || null
        : null;

    if (paymentMethod === "QR" && !qrCodeUrl) {
      throw new Error("An image containing the UPI QR code is required.");
    }

    // Defense-in-depth: reject any storageKey or qrCodeUrl that escapes reimbursements/
    // or already belongs to another claim/user (prevents attaching someone else's file).
    if (attachments.length > 0) {
      const storageKeys = attachments.map((a) => {
        const key = a.storageKey?.trim();
        if (!key || !isValidReimbursementStorageKey(key)) {
          throw new Error("Invalid attachment storage key.");
        }
        return key;
      });
      const existingKeys = await db
        .select({ storageKey: reimbursementAttachments.storageKey })
        .from(reimbursementAttachments)
        .where(inArray(reimbursementAttachments.storageKey, storageKeys))
        .limit(1);
      if (existingKeys.length > 0) {
        throw new Error(
          "Attachment already belongs to an existing reimbursement claim.",
        );
      }
    }

    if (paymentMethod === "QR" && qrCodeUrl) {
      const qrFilename = extractReimbursementFilename(qrCodeUrl);
      if (!qrFilename) {
        throw new Error("Invalid QR code file reference.");
      }
      const existingQrAtt = await db
        .select({ id: reimbursementAttachments.id })
        .from(reimbursementAttachments)
        .where(
          inArray(reimbursementAttachments.storageKey, [
            `reimbursements/${qrFilename}`,
            qrFilename,
          ]),
        )
        .limit(1);
      if (existingQrAtt.length > 0) {
        throw new Error(
          "QR code file already belongs to an existing reimbursement claim.",
        );
      }
      const existingQrRows = await db
        .select({ qrCodeUrl: reimbursementPaymentDetails.qrCodeUrl })
        .from(reimbursementPaymentDetails)
        .where(isNotNull(reimbursementPaymentDetails.qrCodeUrl));
      if (
        existingQrRows.some(
          (row) => extractReimbursementFilename(row.qrCodeUrl) === qrFilename,
        )
      ) {
        throw new Error(
          "QR code file already belongs to an existing reimbursement claim.",
        );
      }
    }

    const claimNumber = this.generateClaimNumber();

    const reimbursementId = uuidv4();

    await db.transaction(async (tx) => {
      await tx.insert(reimbursements).values({
        id: reimbursementId,

        workspaceId,

        employeeId,

        claimNumber,

        expenseTypeId: expenseType.id,

        title,

        description,

        amount: amount.toFixed(2),

        currency,

        expenseDate: input.expenseDate,

        paymentMethod,

        additionalNotes:
          typeof input.additionalNotes === "string"
            ? input.additionalNotes.trim() || null
            : null,

        status: "PENDING",
      });

      // Always create a payment details row.
      // Only the fields relevant to the selected method
      // are populated.
      await tx.insert(reimbursementPaymentDetails).values({
        id: uuidv4(),

        reimbursementId,

        upiId: paymentMethod === "UPI" ? upiId : null,

        accountHolderName:
          paymentMethod === "BANK"
            ? bankDetails?.accountHolderName.trim()
            : null,

        bankName:
          paymentMethod === "BANK"
            ? bankDetails?.bankName.trim()
            : null,

        accountNumber:
          paymentMethod === "BANK"
            ? bankDetails?.accountNumber.trim()
            : null,

        ifsc:
          paymentMethod === "BANK"
            ? bankDetails?.ifsc.trim().toUpperCase()
            : null,

        qrCodeUrl:
          paymentMethod === "QR" ? qrCodeUrl : null,
      });

      if (attachments.length > 0) {
        await tx.insert(reimbursementAttachments).values(
          attachments.map((attachment) => ({
            id: uuidv4(),

            reimbursementId,

            uploadedById: employeeId,

            name: attachment.name.trim(),

            storageKey: attachment.storageKey.trim(),

            url: attachment.url?.trim() || null,

            mimeType: attachment.mimeType,

            sizeBytes: attachment.sizeBytes,

            attachmentType:
              attachment.attachmentType ?? "RECEIPT",
          })),
        );
      }
    });

    await this.logActivity(
      employeeId,
      workspaceId,
      "Reimbursement",
      `submitted reimbursement claim "${title}"`,
      "reimbursement",
      reimbursementId,
      {
        claimNumber,
        amount,
        currency,
        expenseType: expenseType.name,
        paymentMethod,
      },
      ipAddress,
    );

    // return this.getReimbursementById(
    //   reimbursementId,
    //   workspaceId,
    //   employeeId,
    //   ["reimbursements.view"],
    // );

    const createdClaim = await this.getReimbursementById(
      reimbursementId,
      workspaceId,
      employeeId,
      ["reimbursements.view"],
    );

    void this.dispatchReimbursementSubmittedNotifications(
      workspaceId,
      employeeId,
      createdClaim,
    ).catch((error) => {
      console.error(
        "Failed to dispatch reimbursement submission notifications:",
        error,
      );
    });

    return createdClaim;
  }

  private async dispatchReimbursementSubmittedNotifications(
    workspaceId: string,
    employeeId: string,
    claim: Awaited<ReturnType<ReimbursementService["getReimbursementById"]>>,
  ) {
    const amountLabel = this.formatAmount(claim.amount, claim.currency);
    const methodLabel = this.paymentMethodLabel(claim.paymentMethod);

    await notificationService.dispatch({
      workspaceId,
      recipientIds: [claim.employee.id],
      actorId: employeeId,
      type: "reimbursement.submitted",
      priority: "normal",
      title: `Expense claim ${claim.claimNumber} submitted`,
      body: `"${claim.title}" (${claim.expenseType.name}) · ${amountLabel} · Expense date: ${claim.expenseDate} · Payment: ${methodLabel}. Pending review.`,
      entityType: "reimbursement",
      entityId: claim.id,
      linkUrl: `/dashboard/claim-reimbursement?claimId=${claim.id}`,
      dedupeKeyPrefix: `reimb:submitted:${claim.id}`,
      ctaLabel: "View Claim",
    });

    const payRecipients = await emailService.getUsersWithWorkspacePermission(
      workspaceId,
      "reimbursements.pay",
    );
    const reviewerIds = payRecipients
      .filter((recipient) => recipient.id !== claim.employee.id)
      .map((recipient) => recipient.id);

    if (reviewerIds.length > 0) {
      await notificationService.dispatch({
        workspaceId,
        recipientIds: reviewerIds,
        actorId: employeeId,
        type: "reimbursement.requested",
        priority: "high",
        title: `New expense claim ${claim.claimNumber}`,
        body: `${claim.employee.name} submitted "${claim.title}" (${claim.expenseType.name}) for ${amountLabel} · Expense date: ${claim.expenseDate} · Payment: ${methodLabel}.`,
        entityType: "reimbursement",
        entityId: claim.id,
        linkUrl: `/dashboard/reimbursment-management?claimId=${claim.id}`,
        dedupeKeyPrefix: `reimb:requested:${claim.id}`,
        ctaLabel: "Review Claim",
      });
    }
  }

  // ============================================================
  // APPROVE / REJECT CLAIM
  // ============================================================

  async updateReimbursementStatus(
    reimbursementId: string,
    workspaceId: string,
    actorId: string,
    input: UpdateReimbursementStatusInput,
    ipAddress?: string,
  ) {
    const [claim] = await db
      .select({
        id: reimbursements.id,
        title: reimbursements.title,
        employeeId: reimbursements.employeeId,
        status: reimbursements.status,
        claimNumber: reimbursements.claimNumber,
      })
      .from(reimbursements)
      .where(
        and(
          eq(reimbursements.id, reimbursementId),
          eq(reimbursements.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!claim) {
      throw new Error("Reimbursement claim not found.");
    }

    if (claim.status !== "PENDING") {
      throw new Error(
        `Only pending claims can be ${
          input.status === "APPROVED" ? "approved" : "rejected"
        }.`,
      );
    }

    if (input.status === "REJECTED" && !input.rejectionReason?.trim()) {
      throw new Error("A rejection reason is required.");
    }

    const now = new Date();

    if (input.status === "APPROVED") {
      await db
        .update(reimbursements)
        .set({
          status: "APPROVED",

          approvedById: actorId,
          approvedAt: now,

          rejectedById: null,
          rejectedAt: null,
          rejectionReason: null,
        })
        .where(
          and(
            eq(reimbursements.id, reimbursementId),
            eq(reimbursements.workspaceId, workspaceId),
            eq(reimbursements.status, "PENDING"),
          ),
        );

      await this.logActivity(
        actorId,
        workspaceId,
        "Reimbursement",
        `approved reimbursement claim "${claim.title}"`,
        "reimbursement",
        reimbursementId,
        {
          claimNumber: claim.claimNumber,
          previousStatus: "PENDING",
          newStatus: "APPROVED",
          employeeId: claim.employeeId,
        },
        ipAddress,
      );
    } else {
      const reason = input.rejectionReason!.trim();

      await db
        .update(reimbursements)
        .set({
          status: "REJECTED",

          rejectedById: actorId,
          rejectedAt: now,

          rejectionReason: reason,

          approvedById: null,
          approvedAt: null,
        })
        .where(
          and(
            eq(reimbursements.id, reimbursementId),
            eq(reimbursements.workspaceId, workspaceId),
            eq(reimbursements.status, "PENDING"),
          ),
        );

      await this.logActivity(
        actorId,
        workspaceId,
        "Reimbursement",
        `rejected reimbursement claim "${claim.title}"`,
        "reimbursement",
        reimbursementId,
        {
          claimNumber: claim.claimNumber,
          previousStatus: "PENDING",
          newStatus: "REJECTED",
          rejectionReason: reason,
          employeeId: claim.employeeId,
        },
        ipAddress,
      );
    }

    // return this.getReimbursementById(reimbursementId, workspaceId, actorId, [
    //   "reimbursements.view",
    //   "reimbursements.approve",
    //   "reimbursements.reject",
    // ]);

    const updatedClaim = await this.getReimbursementById(
      reimbursementId,
      workspaceId,
      actorId,
      [
        "reimbursements.view",
        "reimbursements.approve",
        "reimbursements.reject",
      ],
    );

    const amountLabel = this.formatAmount(
      updatedClaim.amount,
      updatedClaim.currency,
    );
    const isApproved = updatedClaim.status === "APPROVED";
    const actorName = isApproved
      ? updatedClaim.approvedBy?.name
      : updatedClaim.rejectedBy?.name;
    const body = isApproved
      ? `"${updatedClaim.title}" (${amountLabel}) was approved${actorName ? ` by ${actorName}` : ""}. Next step: payment processing.`
      : `"${updatedClaim.title}" (${amountLabel}) was rejected${actorName ? ` by ${actorName}` : ""}. Reason: ${updatedClaim.rejectionReason || "No rejection reason was provided."}`;

    void notificationService
      .dispatch({
        workspaceId,
        recipientIds: [updatedClaim.employee.id],
        actorId,
        type: isApproved ? "reimbursement.approved" : "reimbursement.rejected",
        priority: isApproved ? "normal" : "high",
        title: `Expense claim ${updatedClaim.claimNumber} ${isApproved ? "approved" : "rejected"}`,
        body,
        entityType: "reimbursement",
        entityId: updatedClaim.id,
        linkUrl: `/dashboard/claim-reimbursement?claimId=${updatedClaim.id}`,
        dedupeKeyPrefix: `reimb:${isApproved ? "approved" : "rejected"}:${updatedClaim.id}`,
        ctaLabel: "View Claim",
      })
      .catch((error) => {
        console.error(
          "Failed to dispatch reimbursement status notification:",
          error,
        );
      });

    return updatedClaim;
  }

  // ============================================================
  // MARK AS PAID
  // ============================================================

  async markReimbursementAsPaid(
    reimbursementId: string,
    workspaceId: string,
    paidById: string,
    input: MarkReimbursementPaidInput,
    ipAddress?: string,
  ) {
    const paymentReference = input.paymentReference?.trim();

    if (!paymentReference) {
      throw new Error("Payment reference is required.");
    }

    const [claim] = await db
      .select({
        id: reimbursements.id,
        title: reimbursements.title,
        employeeId: reimbursements.employeeId,
        status: reimbursements.status,
        claimNumber: reimbursements.claimNumber,
        amount: reimbursements.amount,
        currency: reimbursements.currency,
      })
      .from(reimbursements)
      .where(
        and(
          eq(reimbursements.id, reimbursementId),
          eq(reimbursements.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!claim) {
      throw new Error("Reimbursement claim not found.");
    }

    if (claim.status !== "APPROVED") {
      throw new Error(
        "Only approved reimbursement claims can be marked as paid.",
      );
    }

    const now = new Date();

    await db
      .update(reimbursements)
      .set({
        status: "PAID",

        paidById,

        paidAt: now,

        paymentReference,

        paymentNotes: input.paymentNotes?.trim() || null,
      })
      .where(
        and(
          eq(reimbursements.id, reimbursementId),
          eq(reimbursements.workspaceId, workspaceId),
          eq(reimbursements.status, "APPROVED"),
        ),
      );

    await this.logActivity(
      paidById,
      workspaceId,
      "Reimbursement",
      `marked reimbursement claim "${claim.title}" as paid`,
      "reimbursement",
      reimbursementId,
      {
        claimNumber: claim.claimNumber,
        previousStatus: "APPROVED",
        newStatus: "PAID",
        amount: Number(claim.amount),
        currency: claim.currency,
        paymentReference,
        employeeId: claim.employeeId,
      },
      ipAddress,
    );

    // return this.getReimbursementById(reimbursementId, workspaceId, paidById, [
    //   "reimbursements.view",
    //   "reimbursements.pay",
    // ]);

    const updatedClaim = await this.getReimbursementById(
      reimbursementId,
      workspaceId,
      paidById,
      ["reimbursements.view", "reimbursements.pay"],
    );

    const amountLabel = this.formatAmount(
      updatedClaim.amount,
      updatedClaim.currency,
    );
    const payerName = updatedClaim.paidBy?.name;
    const notesSuffix = updatedClaim.paymentNotes
      ? ` Notes: ${updatedClaim.paymentNotes}`
      : "";

    void notificationService
      .dispatch({
        workspaceId,
        recipientIds: [updatedClaim.employee.id],
        actorId: paidById,
        type: "reimbursement.paid",
        priority: "normal",
        title: `Expense claim ${updatedClaim.claimNumber} paid`,
        body: `Payment of ${amountLabel} for "${updatedClaim.title}" was recorded${payerName ? ` by ${payerName}` : ""}. Reference: ${updatedClaim.paymentReference || "—"}.${notesSuffix}`,
        entityType: "reimbursement",
        entityId: updatedClaim.id,
        linkUrl: `/dashboard/claim-reimbursement?claimId=${updatedClaim.id}`,
        dedupeKeyPrefix: `reimb:paid:${updatedClaim.id}`,
        ctaLabel: "View Claim",
      })
      .catch((error) => {
        console.error(
          "Failed to dispatch reimbursement payment notification:",
          error,
        );
      });

    return updatedClaim;
  }

  // ============================================================
  // EXPENSE TYPE LIST
  // ============================================================

  async getExpenseTypes(
    workspaceId: string,
    options?: {
      activeOnly?: boolean;
    },
  ) {
    const conditions = [eq(reimbursementExpenseTypes.workspaceId, workspaceId)];

    if (options?.activeOnly) {
      conditions.push(eq(reimbursementExpenseTypes.isActive, true));
    }

    return db
      .select({
        id: reimbursementExpenseTypes.id,
        name: reimbursementExpenseTypes.name,
        description: reimbursementExpenseTypes.description,
        isActive: reimbursementExpenseTypes.isActive,
        createdAt: reimbursementExpenseTypes.createdAt,
        updatedAt: reimbursementExpenseTypes.updatedAt,
      })
      .from(reimbursementExpenseTypes)
      .where(and(...conditions))
      .orderBy(asc(reimbursementExpenseTypes.name));
  }

  // ============================================================
  // CREATE EXPENSE TYPE
  // ============================================================

  async createExpenseType(
    workspaceId: string,
    createdById: string,
    input: CreateExpenseTypeInput,
    ipAddress?: string,
  ) {
    const name = this.normalizeName(input.name);

    if (!name) {
      throw new Error("Expense type name is required.");
    }

    if (name.length > 100) {
      throw new Error("Expense type name cannot exceed 100 characters.");
    }

    const description = input.description?.trim() || null;

    const [existing] = await db
      .select({
        id: reimbursementExpenseTypes.id,
      })
      .from(reimbursementExpenseTypes)
      .where(
        and(
          eq(reimbursementExpenseTypes.workspaceId, workspaceId),
          eq(reimbursementExpenseTypes.name, name),
        ),
      )
      .limit(1);

    if (existing) {
      throw new Error("An expense type with this name already exists.");
    }

    const id = uuidv4();

    await db.insert(reimbursementExpenseTypes).values({
      id,

      workspaceId,

      name,

      description,
    });

    await this.logActivity(
      createdById,
      workspaceId,
      "Reimbursement",
      `created reimbursement expense type "${name}"`,
      "reimbursement_expense_type",
      id,
      {
        name,
        description,
      },
      ipAddress,
    );

    return this.getExpenseTypeById(id, workspaceId);
  }

  // ============================================================
  // GET EXPENSE TYPE BY ID
  // ============================================================

  async getExpenseTypeById(expenseTypeId: string, workspaceId: string) {
    const [expenseType] = await db
      .select({
        id: reimbursementExpenseTypes.id,
        workspaceId: reimbursementExpenseTypes.workspaceId,
        name: reimbursementExpenseTypes.name,
        description: reimbursementExpenseTypes.description,
        isActive: reimbursementExpenseTypes.isActive,
        createdAt: reimbursementExpenseTypes.createdAt,
        updatedAt: reimbursementExpenseTypes.updatedAt,
      })
      .from(reimbursementExpenseTypes)
      .where(
        and(
          eq(reimbursementExpenseTypes.id, expenseTypeId),
          eq(reimbursementExpenseTypes.workspaceId, workspaceId),
        ),
      )
      .limit(1);

    if (!expenseType) {
      throw new Error("Expense type not found.");
    }

    return expenseType;
  }

  // ============================================================
  // UPDATE EXPENSE TYPE
  // ============================================================

  async updateExpenseType(
    expenseTypeId: string,
    workspaceId: string,
    updatedById: string,
    input: UpdateExpenseTypeInput,
    ipAddress?: string,
  ) {
    const existing = await this.getExpenseTypeById(expenseTypeId, workspaceId);

    const updateData: {
      name?: string;
      description?: string | null;
      isActive?: boolean;
    } = {};

    if (input.name !== undefined) {
      const name = this.normalizeName(input.name);

      if (!name) {
        throw new Error("Expense type name is required.");
      }

      if (name.length > 100) {
        throw new Error("Expense type name cannot exceed 100 characters.");
      }

      const [duplicate] = await db
        .select({
          id: reimbursementExpenseTypes.id,
        })
        .from(reimbursementExpenseTypes)
        .where(
          and(
            eq(reimbursementExpenseTypes.workspaceId, workspaceId),
            eq(reimbursementExpenseTypes.name, name),
          ),
        )
        .limit(1);

      if (duplicate && duplicate.id !== expenseTypeId) {
        throw new Error("An expense type with this name already exists.");
      }

      updateData.name = name;
    }

    if (input.description !== undefined) {
      updateData.description = input.description?.trim() || null;
    }

    if (input.isActive !== undefined) {
      updateData.isActive = Boolean(input.isActive);
    }

    if (Object.keys(updateData).length === 0) {
      return existing;
    }

    await db
      .update(reimbursementExpenseTypes)
      .set(updateData)
      .where(
        and(
          eq(reimbursementExpenseTypes.id, expenseTypeId),
          eq(reimbursementExpenseTypes.workspaceId, workspaceId),
        ),
      );

    await this.logActivity(
      updatedById,
      workspaceId,
      "Reimbursement",
      `updated reimbursement expense type "${updateData.name ?? existing.name}"`,
      "reimbursement_expense_type",
      expenseTypeId,
      {
        changes: updateData,
      },
      ipAddress,
    );

    return this.getExpenseTypeById(expenseTypeId, workspaceId);
  }

  // ============================================================
  // DELETE EXPENSE TYPE
  // ============================================================

  async deleteExpenseType(
    expenseTypeId: string,
    workspaceId: string,
    deletedById: string,
    ipAddress?: string,
  ) {
    const existing = await this.getExpenseTypeById(expenseTypeId, workspaceId);

    // Don't delete a type that is referenced by
    // reimbursement claims.
    const [usage] = await db
      .select({
        total: count(reimbursements.id),
      })
      .from(reimbursements)
      .where(
        and(
          eq(reimbursements.expenseTypeId, expenseTypeId),
          eq(reimbursements.workspaceId, workspaceId),
        ),
      );

    if (Number(usage?.total ?? 0) > 0) {
      throw new Error(
        "This expense type is already used by reimbursement claims. Deactivate it instead of deleting it.",
      );
    }

    await db
      .delete(reimbursementExpenseTypes)
      .where(
        and(
          eq(reimbursementExpenseTypes.id, expenseTypeId),
          eq(reimbursementExpenseTypes.workspaceId, workspaceId),
        ),
      );

    await this.logActivity(
      deletedById,
      workspaceId,
      "Reimbursement",
      `deleted reimbursement expense type "${existing.name}"`,
      "reimbursement_expense_type",
      expenseTypeId,
      {
        name: existing.name,
      },
      ipAddress,
    );

    return {
      id: expenseTypeId,
      name: existing.name,
    };
  }
}
