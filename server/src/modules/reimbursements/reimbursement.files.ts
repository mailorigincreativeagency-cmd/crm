import fs from "fs/promises";
import path from "path";
import argon2 from "argon2";
import { Request, Response, NextFunction } from "express";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  users,
  workspaceMembers,
  reimbursements,
  reimbursementAttachments,
  reimbursementPaymentDetails,
} from "../../db/schema";
import { verifyAccessToken, verifyRefreshToken } from "../../utils/jwt";
import { AuthService } from "../auth/auth.service";

const authService = new AuthService();

export const REIMBURSEMENT_FILE_API_PREFIX = "/api/reimbursements/files/";
export const LEGACY_REIMBURSEMENT_UPLOAD_PREFIX = "/uploads/reimbursements/";

const SAFE_FILENAME_REGEX = /^[A-Za-z0-9._-]{1,200}$/;

const INLINE_SAFE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const EXT_MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

export function getReimbursementsDir(): string {
  return path.resolve(
    process.env.REIMBURSEMENTS_DIR ||
      path.join(process.cwd(), "uploads", "reimbursements"),
  );
}

export function isValidReimbursementFilename(filename: string): boolean {
  if (!filename || typeof filename !== "string") return false;
  if (filename.startsWith(".") || filename.includes("..")) return false;
  if (
    filename.includes("/") ||
    filename.includes("\\") ||
    filename.includes("\0")
  ) {
    return false;
  }
  return SAFE_FILENAME_REGEX.test(filename);
}

export function resolveSafeReimbursementPath(filename: string): string | null {
  if (!isValidReimbursementFilename(filename)) return null;
  const dir = getReimbursementsDir();
  const safeBase = path.basename(filename);
  const fullPath = path.resolve(dir, safeBase);
  if (!fullPath.startsWith(dir + path.sep)) return null;
  return fullPath;
}

/**
 * Extracts a validated filename from any supported reimbursement file reference:
 * - /api/reimbursements/files/<filename> (or full http(s) URL)
 * - /uploads/reimbursements/<filename> (or full http(s) URL)
 * - storageKey: reimbursements/<filename>
 */
export function extractReimbursementFilename(
  rawValue?: string | null,
): string | null {
  if (!rawValue || typeof rawValue !== "string") return null;
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split("?")[0].split("#")[0];
  }

  let candidate: string | null = null;
  if (pathname.startsWith(REIMBURSEMENT_FILE_API_PREFIX)) {
    candidate = pathname.slice(REIMBURSEMENT_FILE_API_PREFIX.length);
  } else if (pathname.startsWith(LEGACY_REIMBURSEMENT_UPLOAD_PREFIX)) {
    candidate = pathname.slice(LEGACY_REIMBURSEMENT_UPLOAD_PREFIX.length);
  } else if (pathname.startsWith("reimbursements/")) {
    candidate = pathname.slice("reimbursements/".length);
  } else {
    return null;
  }

  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    return null;
  }

  return isValidReimbursementFilename(candidate) ? candidate : null;
}

export function toProtectedReimbursementFileUrl(
  rawValue?: string | null,
): string | null {
  const filename = extractReimbursementFilename(rawValue);
  if (!filename) return null;
  return `${REIMBURSEMENT_FILE_API_PREFIX}${filename}`;
}

export function isValidReimbursementStorageKey(storageKey: string): boolean {
  if (!storageKey || typeof storageKey !== "string") return false;
  const normalized = storageKey.trim().replace(/\\/g, "/");
  if (!normalized.startsWith("reimbursements/")) return false;
  const filename = normalized.slice("reimbursements/".length);
  return isValidReimbursementFilename(filename);
}

/**
 * Dedicated authentication middleware strictly for reimbursement file viewing
 * (both GET /api/reimbursements/files/:filename and legacy GET /uploads/reimbursements/:filename).
 * Cannot authorize any other endpoint.
 *
 * Accepts either:
 * 1. Authorization: Bearer <accessToken> (valid signature, not expired, Active user)
 * 2. HttpOnly refreshToken cookie (valid signature, not expired, non-null DB hash,
 *    argon2 match, Active user)
 */
export async function authenticateReimbursementFileView(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const authHeader = req.headers.authorization;
    let viewerId: string | null = null;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      if (!token) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      const decoded = verifyAccessToken(token);
      const [user] = await db
        .select({ id: users.id, isActive: users.isActive })
        .from(users)
        .where(eq(users.id, decoded.userId))
        .limit(1);

      if (!user || user.isActive !== "Active") {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      viewerId = user.id;
    } else if (req.cookies?.refreshToken) {
      const cookieToken = String(req.cookies.refreshToken);
      const decoded = verifyRefreshToken(cookieToken);
      const [user] = await db
        .select({
          id: users.id,
          isActive: users.isActive,
          refreshToken: users.refreshToken,
        })
        .from(users)
        .where(eq(users.id, decoded.userId))
        .limit(1);

      if (!user || user.isActive !== "Active" || !user.refreshToken) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const matches = await argon2.verify(user.refreshToken, cookieToken);
      if (!matches) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      viewerId = user.id;
    }

    if (!viewerId) {
      return res.status(401).json({ success: false, error: "Unauthorized" });
    }

    (req as any).reimbursementFileViewerId = viewerId;
    next();
  } catch {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
}

interface ReimbursementFileOwner {
  reimbursementId: string;
  workspaceId: string;
  employeeId: string;
  mimeType: string | null;
  originalName: string;
}

async function findReimbursementFileOwner(
  filename: string,
): Promise<ReimbursementFileOwner | null> {
  // 1. Primary lookup: reimbursement_attachments by storageKey
  const [attachmentRow] = await db
    .select({
      reimbursementId: reimbursements.id,
      workspaceId: reimbursements.workspaceId,
      employeeId: reimbursements.employeeId,
      mimeType: reimbursementAttachments.mimeType,
      originalName: reimbursementAttachments.name,
    })
    .from(reimbursementAttachments)
    .innerJoin(
      reimbursements,
      eq(reimbursementAttachments.reimbursementId, reimbursements.id),
    )
    .where(
      inArray(reimbursementAttachments.storageKey, [
        `reimbursements/${filename}`,
        filename,
      ]),
    )
    .limit(1);

  if (attachmentRow) {
    return attachmentRow;
  }

  // 2. Fallback lookup: standalone QR code stored only in reimbursement_payment_details.qr_code_url
  // Exact parsed filename match (safe against SQL LIKE wildcard characters such as '_' or '%')
  const qrRows = await db
    .select({
      reimbursementId: reimbursements.id,
      workspaceId: reimbursements.workspaceId,
      employeeId: reimbursements.employeeId,
      qrCodeUrl: reimbursementPaymentDetails.qrCodeUrl,
    })
    .from(reimbursementPaymentDetails)
    .innerJoin(
      reimbursements,
      eq(reimbursementPaymentDetails.reimbursementId, reimbursements.id),
    )
    .where(isNotNull(reimbursementPaymentDetails.qrCodeUrl));

  const matchedQr = qrRows.find(
    (row) => extractReimbursementFilename(row.qrCodeUrl) === filename,
  );

  if (matchedQr) {
    const ext = path.extname(filename).toLowerCase();
    return {
      reimbursementId: matchedQr.reimbursementId,
      workspaceId: matchedQr.workspaceId,
      employeeId: matchedQr.employeeId,
      mimeType: EXT_MIME_MAP[ext] ?? null,
      originalName: filename,
    };
  }

  return null;
}

async function canViewReimbursementFile(
  viewerId: string,
  owner: ReimbursementFileOwner,
): Promise<boolean> {
  // Viewer MUST belong to the exact workspace of the reimbursement
  const [membership] = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.userId, viewerId),
        eq(workspaceMembers.workspaceId, owner.workspaceId),
      ),
    )
    .limit(1);

  if (!membership) {
    return false;
  }

  // Resolve effective permissions strictly in the claim's workspace
  const userWithPerms = await authService.getUserWithPermissions(
    viewerId,
    owner.workspaceId,
  );
  const perms = userWithPerms.permissions ?? [];

  if (!perms.includes("reimbursements.view")) {
    return false;
  }

  const isOwner = owner.employeeId === viewerId;
  const hasManagementAccess =
    perms.includes("reimbursements.approve") ||
    perms.includes("reimbursements.reject") ||
    perms.includes("reimbursements.pay");

  return isOwner || hasManagementAccess;
}

function sanitizeHeaderFilename(name: string): string {
  return path
    .basename(String(name || "file"))
    .replace(/[\r\n"]/g, "_")
    .slice(0, 180);
}

/**
 * Authenticated handler serving reimbursement receipts, proofs, and QR codes.
 * Enforces same-workspace membership + owner or management reimbursement permissions.
 */
export async function serveReimbursementFile(req: Request, res: Response) {
  try {
    const viewerId = (req as any).reimbursementFileViewerId as
      | string
      | undefined;
    if (!viewerId) {
      return res.status(401).json({ success: false, error: "Unauthorized" });
    }

    const rawFilename = String(req.params.filename || "");
    if (!isValidReimbursementFilename(rawFilename)) {
      return res.status(404).json({ success: false, error: "File not found." });
    }

    const owner = await findReimbursementFileOwner(rawFilename);
    if (!owner) {
      // Never serve untracked or orphaned files from disk
      return res.status(404).json({ success: false, error: "File not found." });
    }

    const allowed = await canViewReimbursementFile(viewerId, owner);
    if (!allowed) {
      return res.status(403).json({ success: false, error: "Forbidden" });
    }

    const fullPath = resolveSafeReimbursementPath(rawFilename);
    if (!fullPath) {
      return res.status(404).json({ success: false, error: "File not found." });
    }

    const fileBuffer = await fs.readFile(fullPath);

    const ext = path.extname(rawFilename).toLowerCase();
    const detectedMime =
      owner.mimeType && INLINE_SAFE_MIME_TYPES.has(owner.mimeType)
        ? owner.mimeType
        : EXT_MIME_MAP[ext] ?? null;

    const safeName = sanitizeHeaderFilename(owner.originalName || rawFilename);
    if (detectedMime) {
      res.setHeader("Content-Type", detectedMime);
      res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    } else {
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeName}"`,
      );
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");

    return res.status(200).send(fileBuffer);
  } catch (err: any) {
    if (err?.code === "ENOENT") {
      return res.status(404).json({ success: false, error: "File not found." });
    }
    console.error("Failed to serve reimbursement file:", err?.message || err);
    return res
      .status(500)
      .json({ success: false, error: "Failed to load file." });
  }
}
