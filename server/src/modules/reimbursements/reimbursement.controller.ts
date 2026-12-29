import { Request, Response, NextFunction } from "express";
import fs from "fs/promises";
import path from "path";

import { ReimbursementService } from "./reimbursement.service";
import type {
  CreateReimbursementInput,
  ReimbursementAttachmentInput,
} from "./reimbursement.service";
import { getClientIp } from "../../utils/getIp";
import {
  REIMBURSEMENT_FILE_API_PREFIX,
  getReimbursementsDir,
  isValidReimbursementFilename,
} from "./reimbursement.files";

const reimbursementService = new ReimbursementService();

const FORBIDDEN_CLIENT_FILE_FIELDS = [
  "qrCodeUrl",
  "qr_code_url",
  "storageKey",
  "storage_key",
  "attachments",
  "attachmentUrl",
  "attachment_url",
  "fileUrl",
  "file_url",
];

const cleanupUploadedFiles = async (files: ReimbursementMulterFiles) => {
  const all = [...(files.attachments ?? []), ...(files.qrCode ?? [])];
  for (const file of all) {
    if (file?.path) {
      await fs.unlink(file.path).catch(() => {});
    }
  }
};

type ReimbursementMulterFiles = {
  attachments?: Express.Multer.File[];
  qrCode?: Express.Multer.File[];
};

const getUploadedFiles = (req: Request): ReimbursementMulterFiles => {
  if (!req.files || Array.isArray(req.files)) {
    return {};
  }

  return req.files as ReimbursementMulterFiles;
};

const getStorageKey = (file: Express.Multer.File): string => {
  const uploadDir = getReimbursementsDir();
  const filename = path.basename(file.path);
  const resolved = path.resolve(file.path);

  if (
    !resolved.startsWith(uploadDir + path.sep) ||
    !isValidReimbursementFilename(filename)
  ) {
    throw new Error("Invalid uploaded file location.");
  }

  return `reimbursements/${filename}`;
};

const getProtectedFileUrl = (storageKey: string): string => {
  const filename = path.basename(storageKey);
  return `${REIMBURSEMENT_FILE_API_PREFIX}${filename}`;
};

const convertMulterFileToAttachment = (
  _req: Request,
  file: Express.Multer.File,
  attachmentType: ReimbursementAttachmentInput["attachmentType"] = "RECEIPT",
): ReimbursementAttachmentInput => {
  const storageKey = getStorageKey(file);

  return {
    name: file.originalname,
    storageKey,
    url: getProtectedFileUrl(storageKey),
    mimeType: file.mimetype,
    sizeBytes: file.size,
    attachmentType,
  };
};

const parseBankDetails = (
  value: unknown,
): CreateReimbursementInput["bankDetails"] => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value === "object") {
    return value as CreateReimbursementInput["bankDetails"];
  }

  if (typeof value !== "string") {
    throw new Error("Invalid bank details.");
  }

  try {
    const parsed = JSON.parse(value);

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Invalid bank details.");
    }

    return parsed as CreateReimbursementInput["bankDetails"];
  } catch {
    throw new Error("Invalid bank details.");
  }
};

const getStringBodyValue = (value: unknown): string | undefined => {
  return typeof value === "string" ? value : undefined;
};

export class ReimbursementController {
  // ============================================================
  // CLAIMS
  // ============================================================

  /**
   * GET /api/reimbursements
   *
   * Employees:
   *   - receive their own claims
   *
   * Managers/Admins:
   *   - receive workspace claims
   */
  async getReimbursements(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;

      const userId = req.user!.id;

      const permissions = req.user!.permissions ?? [];

      const search =
        typeof req.query.search === "string" ? req.query.search : undefined;

      const status =
        typeof req.query.status === "string"
          ? (req.query.status as "PENDING" | "APPROVED" | "REJECTED" | "PAID")
          : undefined;

      const reimbursements = await reimbursementService.getReimbursements(
        workspaceId,
        userId,
        permissions,
        {
          search,
          status,
        },
      );

      res.json({
        success: true,
        data: reimbursements,
        count: reimbursements.length,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/reimbursements/:id
   */
  async getReimbursementById(req: Request, res: Response, next: NextFunction) {
    try {
      const rawId = req.params.id;

      if (Array.isArray(rawId)) {
        return res.status(400).json({
          success: false,
          error: "Invalid reimbursement ID.",
        });
      }

      const reimbursementId = rawId;

      const workspaceId = req.user!.workspaceId;

      const userId = req.user!.id;

      const permissions = req.user!.permissions ?? [];

      const reimbursement = await reimbursementService.getReimbursementById(
        reimbursementId,
        workspaceId,
        userId,
        permissions,
      );

      res.json({
        success: true,
        data: reimbursement,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/reimbursements
   *
   * Multipart/form-data fields are parsed by Multer.
   * Normal fields are available through req.body and uploaded files
   * are available through req.files.
   */
  async createReimbursement(req: Request, res: Response, next: NextFunction) {
    const files = getUploadedFiles(req);
    try {
      const workspaceId = req.user!.workspaceId;

      const employeeId = req.user!.id;

      const ipAddress = getClientIp(req);

      // Security: never allow clients to inject qrCodeUrl, storageKey, or attachment URLs
      // via body fields (prevents attaching another user's uploaded file to gain access).
      if (req.body && typeof req.body === "object") {
        const forbiddenKey = FORBIDDEN_CLIENT_FILE_FIELDS.find((key) =>
          Object.prototype.hasOwnProperty.call(req.body, key),
        );
        if (forbiddenKey) {
          await cleanupUploadedFiles(files);
          return res.status(400).json({
            success: false,
            error: `Client-supplied field "${forbiddenKey}" is not allowed. Upload files using multipart fields only.`,
          });
        }
      }

      const attachmentFiles = files.attachments ?? [];

      const qrCodeFile = files.qrCode?.[0] ?? null;
      

      // ----------------------------------------------------------
      // Normal multipart/form-data fields
      // ----------------------------------------------------------

      const title = getStringBodyValue(req.body?.title) ?? "";

      const description = getStringBodyValue(req.body?.description) ?? "";

      const expenseTypeId = getStringBodyValue(req.body?.expenseTypeId) ?? "";

      const amount = getStringBodyValue(req.body?.amount) ?? "";

      const currency = getStringBodyValue(req.body?.currency) ?? "";

      const expenseDate = getStringBodyValue(req.body?.expenseDate) ?? "";

      const paymentMethod = getStringBodyValue(req.body?.paymentMethod) ?? "";

      const upiId = getStringBodyValue(req.body?.upiId)?.trim() || null;

      const additionalNotes =
        getStringBodyValue(req.body?.additionalNotes)?.trim() || null;

      // ----------------------------------------------------------
      // Bank details
      // ----------------------------------------------------------

      const bankDetails = parseBankDetails(req.body?.bankDetails);

      // ----------------------------------------------------------
      // Convert regular attachment files
      // into service-level attachment objects.
      // ----------------------------------------------------------

      const attachments: ReimbursementAttachmentInput[] = attachmentFiles.map(
        (file) => convertMulterFileToAttachment(req, file, "RECEIPT"),
      );

      // ----------------------------------------------------------
      // QR code handling
      //
      // Preferred request format:
      //   qrCode=<file>
      //
      // Backward-compatible format:
      //   the employee uploads the QR image inside attachments.
      // ----------------------------------------------------------

      let qrCodeUrl: string | null = null;

      if (qrCodeFile) {
        const qrStorageKey = getStorageKey(qrCodeFile);

        qrCodeUrl = getProtectedFileUrl(qrStorageKey);
      }

      if (paymentMethod === "QR" && !qrCodeUrl) {
        const qrAttachmentIndex = attachments.findIndex((attachment) =>
          attachment.mimeType.startsWith("image/"),
        );

        if (qrAttachmentIndex !== -1) {
          attachments[qrAttachmentIndex] = {
            ...attachments[qrAttachmentIndex],
            attachmentType: "QR_CODE",
          };

          qrCodeUrl = attachments[qrAttachmentIndex].url ?? null;
        }
      }

      const input: CreateReimbursementInput = {
        title,
        description,
        expenseTypeId,
        amount,
        currency,
        expenseDate,
        paymentMethod:
          paymentMethod as CreateReimbursementInput["paymentMethod"],
        upiId,
        bankDetails,
        qrCodeUrl,
        additionalNotes,
        attachments,
      };
      

      const reimbursement = await reimbursementService.createReimbursement(
        employeeId,
        workspaceId,
        input,
        ipAddress,
      );

      res.status(201).json({
        success: true,
        message: "Reimbursement claim submitted successfully.",
        data: reimbursement,
      });
    } catch (error) {
      await cleanupUploadedFiles(files);
      next(error);
    }
  }

  /**
   * PATCH /api/reimbursements/:id/status
   *
   * APPROVED:
   *   requires reimbursements.approve
   *
   * REJECTED:
   *   requires reimbursements.reject
   */
  async updateReimbursementStatus(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const rawId = req.params.id;

      if (Array.isArray(rawId)) {
        return res.status(400).json({
          success: false,
          error: "Invalid reimbursement ID.",
        });
      }

      const reimbursementId = rawId;

      const workspaceId = req.user!.workspaceId;

      const actorId = req.user!.id;

      const input = {
        status: req.body.status,
        rejectionReason: req.body.rejectionReason ?? null,
      };

      if (input.status !== "APPROVED" && input.status !== "REJECTED") {
        return res.status(400).json({
          success: false,
          error: "Invalid reimbursement status.",
        });
      }

      const ipAddress = getClientIp(req);

      const reimbursement =
        await reimbursementService.updateReimbursementStatus(
          reimbursementId,
          workspaceId,
          actorId,
          input,
          ipAddress,
        );

      res.json({
        success: true,
        message:
          input.status === "APPROVED"
            ? "Reimbursement claim approved successfully."
            : "Reimbursement claim rejected successfully.",
        data: reimbursement,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/reimbursements/:id/pay
   */
  async markReimbursementAsPaid(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const rawId = req.params.id;

      if (Array.isArray(rawId)) {
        return res.status(400).json({
          success: false,
          error: "Invalid reimbursement ID.",
        });
      }

      const reimbursementId = rawId;

      const workspaceId = req.user!.workspaceId;

      const paidById = req.user!.id;

      const ipAddress = getClientIp(req);

      const input = {
        paymentReference: req.body.paymentReference,
        paymentNotes: req.body.paymentNotes ?? null,
      };

      const reimbursement = await reimbursementService.markReimbursementAsPaid(
        reimbursementId,
        workspaceId,
        paidById,
        input,
        ipAddress,
      );

      res.json({
        success: true,
        message: "Reimbursement payment recorded successfully.",
        data: reimbursement,
      });
    } catch (error) {
      next(error);
    }
  }

  // ============================================================
  // EXPENSE TYPES
  // ============================================================

  /**
   * GET /api/reimbursements/expense-types
   *
   * ?activeOnly=true
   */
  async getExpenseTypes(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;

      const activeOnly = req.query.activeOnly === "true";

      const expenseTypes = await reimbursementService.getExpenseTypes(
        workspaceId,
        {
          activeOnly,
        },
      );

      res.json({
        success: true,
        data: expenseTypes,
        count: expenseTypes.length,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/reimbursements/expense-types
   */
  async createExpenseType(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;

      const createdById = req.user!.id;

      const ipAddress = getClientIp(req);

      const expenseType = await reimbursementService.createExpenseType(
        workspaceId,
        createdById,
        {
          name: req.body.name,
          description: req.body.description ?? null,
        },
        ipAddress,
      );

      res.status(201).json({
        success: true,
        message: "Reimbursement expense type created successfully.",
        data: expenseType,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/reimbursements/expense-types/:id
   */
  async getExpenseTypeById(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;

      const rawId = req.params.id;

      if (Array.isArray(rawId)) {
        return res.status(400).json({
          success: false,
          error: "Invalid expense type ID",
        });
      }

      const expenseTypeId = rawId;

      const expenseType = await reimbursementService.getExpenseTypeById(
        expenseTypeId,
        workspaceId,
      );

      res.json({
        success: true,
        data: expenseType,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/reimbursements/expense-types/:id
   */
  async updateExpenseType(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;

      const updatedById = req.user!.id;

      const rawId = req.params.id;

      if (Array.isArray(rawId)) {
        return res.status(400).json({
          success: false,
          error: "Invalid expense type ID",
        });
      }

      const expenseTypeId = rawId;

      const ipAddress = getClientIp(req);

      const expenseType = await reimbursementService.updateExpenseType(
        expenseTypeId,
        workspaceId,
        updatedById,
        {
          name: req.body.name,
          description: req.body.description,
          isActive: req.body.isActive,
        },
        ipAddress,
      );

      res.json({
        success: true,
        message: "Reimbursement expense type updated successfully.",
        data: expenseType,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/reimbursements/expense-types/:id
   */
  async deleteExpenseType(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;

      const deletedById = req.user!.id;

      const rawId = req.params.id;

      if (Array.isArray(rawId)) {
        return res.status(400).json({
          success: false,
          error: "Invalid expense type ID",
        });
      }

      const expenseTypeId = rawId;

      const ipAddress = getClientIp(req);

      const result = await reimbursementService.deleteExpenseType(
        expenseTypeId,
        workspaceId,
        deletedById,
        ipAddress,
      );

      res.json({
        success: true,
        message: "Reimbursement expense type deleted successfully.",
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}
