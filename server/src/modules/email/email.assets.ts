import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import multer from "multer";
import { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { emailAssets } from "../../db/schema";
import { config } from "../../config/index";

export const MAX_EMAIL_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const EMAIL_ASSET_ROUTE_PREFIX = "/api/email-assets/";
export const EMAIL_ASSET_FILENAME_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/i;

export function getEmailImagesDir(): string {
  return path.resolve(
    process.env.EMAIL_IMAGES_DIR ||
      path.join(process.cwd(), "uploads", "email-images"),
  );
}

export function getPublicEmailAssetBaseUrl(): string {
  const base =
    process.env.PUBLIC_EMAIL_ASSET_BASE_URL || config.backendUrl || "";
  return base.replace(/\/+$/, "");
}

export function isLocalAssetBaseUrl(baseUrl: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\:\:1)(:\d+)?(\/|$)/i.test(
    baseUrl,
  );
}

export interface DetectedEmailImageType {
  ext: "jpg" | "png" | "webp" | "gif";
  contentType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
}

/**
 * Inspect file magic bytes (never trust client MIME type or filename extension).
 * Allows JPEG, PNG, WebP, and GIF only. Explicitly rejects SVG, HTML, PDF, etc.
 */
export function detectEmailImageType(
  buffer: Buffer,
): DetectedEmailImageType | null {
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

  // GIF: "GIF87a" or "GIF89a"
  const header6 = buffer.toString("ascii", 0, 6);
  if (header6 === "GIF87a" || header6 === "GIF89a") {
    return { ext: "gif", contentType: "image/gif" };
  }

  return null;
}

export function getEmailAssetContentType(
  filename: string,
): "image/jpeg" | "image/png" | "image/webp" | "image/gif" | null {
  if (!EMAIL_ASSET_FILENAME_REGEX.test(filename)) return null;
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".jpg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return null;
}

export function resolveSafeEmailAssetPath(filename: string): string | null {
  if (!EMAIL_ASSET_FILENAME_REGEX.test(filename)) return null;
  const dir = getEmailImagesDir();
  const safeBase = path.basename(filename);
  const fullPath = path.resolve(dir, safeBase);
  if (!fullPath.startsWith(dir + path.sep)) return null;
  return fullPath;
}

export class EmailAssetValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function saveEmailImageBuffer(params: {
  buffer: Buffer;
  originalName: string;
  workspaceId: string;
  uploadedById: string;
}): Promise<{
  id: string;
  filename: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  warning?: string;
}> {
  const { buffer, originalName, workspaceId, uploadedById } = params;

  if (!buffer || buffer.length === 0) {
    throw new EmailAssetValidationError("Image file is empty.", 400);
  }
  if (buffer.length > MAX_EMAIL_IMAGE_BYTES) {
    throw new EmailAssetValidationError(
      "Email images must be 5 MB or smaller.",
      413,
    );
  }

  const detected = detectEmailImageType(buffer);
  if (!detected) {
    throw new EmailAssetValidationError(
      "Only valid JPG, PNG, WebP, or GIF images are allowed. SVG and other formats are rejected.",
      400,
    );
  }

  const id = crypto.randomUUID();
  const filename = `${id}.${detected.ext}`;
  const dir = getEmailImagesDir();
  await fs.mkdir(dir, { recursive: true });

  const fullPath = resolveSafeEmailAssetPath(filename);
  if (!fullPath) {
    throw new Error("Failed to resolve safe email asset path.");
  }

  const safeOriginalName = path
    .basename(String(originalName || filename))
    .slice(0, 255);

  await fs.writeFile(fullPath, buffer, { flag: "wx" });

  try {
    await db.insert(emailAssets).values({
      id,
      workspaceId,
      uploadedById,
      filename,
      originalName: safeOriginalName,
      mimeType: detected.contentType,
      sizeBytes: buffer.length,
    });
  } catch (err) {
    await fs.unlink(fullPath).catch(() => {});
    throw err;
  }

  const baseUrl = getPublicEmailAssetBaseUrl();
  const url = `${baseUrl}${EMAIL_ASSET_ROUTE_PREFIX}${filename}`;
  const warning = isLocalAssetBaseUrl(baseUrl)
    ? "PUBLIC_EMAIL_ASSET_BASE_URL / BACKEND_URL points to localhost. Gmail and Outlook require a publicly reachable HTTPS URL to display this image."
    : undefined;

  return {
    id,
    filename,
    url,
    mimeType: detected.contentType,
    sizeBytes: buffer.length,
    warning,
  };
}

const emailImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_EMAIL_IMAGE_BYTES,
    files: 1,
  },
});

export function handleEmailImageUpload(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  emailImageUpload.single("image")(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        error: "Email images must be 5 MB or smaller.",
      });
    }
    return res.status(400).json({
      success: false,
      error: err?.message || "Invalid image upload.",
    });
  });
}

/**
 * Public read-only handler for GET /api/email-assets/:filename.
 * Gmail and Outlook fetch images without user cookies or JWT headers.
 * Strictly isolated to EMAIL_IMAGES_DIR + DB-tracked random UUID filenames.
 * Never accesses private uploads (reimbursements or avatars).
 */
export async function servePublicEmailAsset(req: Request, res: Response) {
  try {
    const filename = String(req.params.filename || "");
    if (!EMAIL_ASSET_FILENAME_REGEX.test(filename)) {
      return res.status(404).end();
    }

    const [asset] = await db
      .select({
        filename: emailAssets.filename,
        mimeType: emailAssets.mimeType,
      })
      .from(emailAssets)
      .where(eq(emailAssets.filename, filename))
      .limit(1);

    if (!asset) {
      return res.status(404).end();
    }

    const fullPath = resolveSafeEmailAssetPath(asset.filename);
    if (!fullPath) {
      return res.status(404).end();
    }

    const contentType = getEmailAssetContentType(asset.filename) || asset.mimeType;

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");

    const fileBuffer = await fs.readFile(fullPath);
    return res.status(200).send(fileBuffer);
  } catch (err: any) {
    if (err?.code === "ENOENT") {
      return res.status(404).end();
    }
    console.error("Failed to serve email asset:", err?.message || err);
    return res.status(500).end();
  }
}
