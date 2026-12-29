import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import multer from "multer";
import argon2 from "argon2";
import { Request, Response, NextFunction } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { users, workspaceMembers } from "../../db/schema";
import { verifyAccessToken, verifyRefreshToken } from "../../utils/jwt";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export const AVATAR_ROUTE_PREFIX = "/api/users/avatar/";

export const AVATAR_FILENAME_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

export function getAvatarsDir(): string {
  return path.resolve(
    process.env.AVATARS_DIR || path.join(process.cwd(), "uploads", "avatars"),
  );
}

export interface DetectedImageType {
  ext: "jpg" | "png" | "webp";
  contentType: "image/jpeg" | "image/png" | "image/webp";
}

/**
 * Inspect file content magic bytes (never trust client MIME type or filename).
 * Allows only JPEG, PNG, and WebP. Explicitly rejects SVG, HTML, PDF, GIF, etc.
 */
export function detectImageType(buffer: Buffer): DetectedImageType | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: "png", contentType: "image/png" };
  }

  // WebP: "RIFF" at 0..3 and "WEBP" at 8..11
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { ext: "webp", contentType: "image/webp" };
  }

  return null;
}

export function getContentTypeForFilename(
  filename: string,
): "image/jpeg" | "image/png" | "image/webp" | null {
  if (!AVATAR_FILENAME_REGEX.test(filename)) return null;
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".jpg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return null;
}

export function extractManagedAvatarFilename(
  avatarUrl?: string | null,
): string | null {
  if (!avatarUrl || !avatarUrl.startsWith(AVATAR_ROUTE_PREFIX)) return null;
  const filename = avatarUrl.slice(AVATAR_ROUTE_PREFIX.length);
  if (!AVATAR_FILENAME_REGEX.test(filename)) return null;
  return filename;
}

export function resolveSafeAvatarPath(filename: string): string | null {
  if (!AVATAR_FILENAME_REGEX.test(filename)) return null;
  const avatarsDir = getAvatarsDir();
  const safeBase = path.basename(filename);
  const fullPath = path.resolve(avatarsDir, safeBase);
  if (!fullPath.startsWith(avatarsDir + path.sep)) return null;
  return fullPath;
}

export async function saveAvatarBuffer(buffer: Buffer): Promise<{
  filename: string;
  avatarUrl: string;
  contentType: string;
}> {
  if (!buffer || buffer.length === 0) {
    throw new AvatarValidationError("Image file is empty.", 400);
  }
  if (buffer.length > MAX_AVATAR_BYTES) {
    throw new AvatarValidationError("Profile picture must be 2 MB or smaller.", 413);
  }

  const detected = detectImageType(buffer);
  if (!detected) {
    throw new AvatarValidationError(
      "Only valid JPG, PNG, or WebP images are allowed. SVG and other formats are rejected.",
      400,
    );
  }

  const filename = `${crypto.randomUUID()}.${detected.ext}`;
  const avatarsDir = getAvatarsDir();
  await fs.mkdir(avatarsDir, { recursive: true });

  const fullPath = resolveSafeAvatarPath(filename);
  if (!fullPath) {
    throw new Error("Failed to resolve safe avatar path.");
  }

  await fs.writeFile(fullPath, buffer, { flag: "wx" });

  return {
    filename,
    avatarUrl: `${AVATAR_ROUTE_PREFIX}${filename}`,
    contentType: detected.contentType,
  };
}

export async function deleteAvatarFile(avatarUrl?: string | null): Promise<void> {
  const filename = extractManagedAvatarFilename(avatarUrl);
  if (!filename) return;
  const fullPath = resolveSafeAvatarPath(filename);
  if (!fullPath) return;
  try {
    await fs.unlink(fullPath);
  } catch (err: any) {
    if (err?.code !== "ENOENT") {
      console.error("Failed to remove old avatar file:", err?.message || err);
    }
  }
}

export class AvatarValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AVATAR_BYTES,
    files: 1,
  },
});

export function handleAvatarUpload(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  avatarUpload.single("avatar")(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        error: "Profile picture must be 2 MB or smaller.",
      });
    }
    return res.status(400).json({
      success: false,
      error: err?.message || "Invalid file upload.",
    });
  });
}

/**
 * Dedicated authentication middleware strictly for GET /api/users/avatar/:filename.
 * Cannot authorize any other endpoint.
 *
 * Accepts either:
 * 1. Authorization: Bearer <accessToken> (checked for valid signature, expiry, Active status)
 * 2. HttpOnly SameSite=Lax refreshToken cookie (checked for valid signature, expiry,
 *    non-null DB hash, Active status, and argon2 match so expired, revoked, logged-out,
 *    or password-reset tokens are rejected).
 */
export async function authenticateAvatarView(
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
        .select({
          id: users.id,
          isActive: users.isActive,
          userType: users.userType,
        })
        .from(users)
        .where(eq(users.id, decoded.userId))
        .limit(1);

      if (!user || user.isActive !== "Active") {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      if (user.userType !== "INTERNAL") {
        return res.status(403).json({
          success: false,
          error: "Forbidden",
          code: "INTERNAL_ONLY",
        });
      }
      viewerId = user.id;
    } else if (req.cookies?.refreshToken) {
      const cookieToken = String(req.cookies.refreshToken);
      const decoded = verifyRefreshToken(cookieToken);
      const [user] = await db
        .select({
          id: users.id,
          isActive: users.isActive,
          userType: users.userType,
          refreshToken: users.refreshToken,
        })
        .from(users)
        .where(eq(users.id, decoded.userId))
        .limit(1);

      if (!user || user.isActive !== "Active" || !user.refreshToken) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }
      if (user.userType !== "INTERNAL") {
        return res.status(403).json({
          success: false,
          error: "Forbidden",
          code: "INTERNAL_ONLY",
        });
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

    (req as any).avatarViewerId = viewerId;
    next();
  } catch {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
}

/**
 * Only the owner or another member who shares at least one workspace with the owner
 * may view an avatar image. Never allows cross-company viewing.
 */
export async function canViewAvatarFile(
  viewerId: string,
  filename: string,
): Promise<boolean> {
  if (!AVATAR_FILENAME_REGEX.test(filename)) return false;

  const avatarUrl = `${AVATAR_ROUTE_PREFIX}${filename}`;
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.avatar, avatarUrl))
    .limit(1);

  if (!owner) return false;
  if (owner.id === viewerId) return true;

  const viewerWorkspaces = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, viewerId));

  if (viewerWorkspaces.length === 0) return false;

  const workspaceIds = viewerWorkspaces.map((w) => w.workspaceId);
  const [shared] = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.userId, owner.id),
        inArray(workspaceMembers.workspaceId, workspaceIds),
      ),
    )
    .limit(1);

  return !!shared;
}
