import crypto from "crypto";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import argon2 from "argon2";
import { Request, Response, NextFunction } from "express";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  taskAssignees,
  taskAttachments,
  tasks,
  users,
  workspaceMembers,
  workspaces,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { verifyAccessToken, verifyRefreshToken } from "../../utils/jwt";
import { AuthService } from "../auth/auth.service";
import { ActivityService } from "../activity/activity.service";
import { notificationService } from "../notifications/notification.service";
import {
  getAccessibleTask,
  isParentOwnerOrAdmin,
  type TaskAccessActor,
} from "./task.access";
import {
  INLINE_SAFE_MIMES,
  sanitizeOriginalFilename,
  validateUploadedAttachmentFile,
} from "./task-attachment.validator";

const authService = new AuthService();
const activityService = new ActivityService();

export const MAX_BYTES_PER_FILE = 25 * 1024 * 1024; // 25 MB
export const MAX_FILES_PER_TASK = 10;
export const MAX_BYTES_PER_TASK = 100 * 1024 * 1024; // 100 MB
export const DEFAULT_MAX_WORKSPACE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

export const ATTACHMENT_STORAGE_KEY_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,10}$/i;

export function getMaxWorkspaceAttachmentBytes(): number {
  const raw = process.env.TASK_ATTACHMENTS_MAX_WORKSPACE_BYTES;
  if (!raw) return DEFAULT_MAX_WORKSPACE_BYTES;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_WORKSPACE_BYTES;
  }
  return Math.floor(parsed);
}

export interface StorageConfigStatus {
  enabled: boolean;
  dir: string | null;
  tmpDir: string | null;
  disabledReason: string | null;
}

/**
 * Evaluates TASK_ATTACHMENTS_DIR safety dynamically (never crashes the app!).
 * In production, TASK_ATTACHMENTS_DIR is REQUIRED and MUST sit outside both
 * the app root (process.cwd()) and any public_html folder.
 */
export function getTaskAttachmentsStorageConfig(): StorageConfigStatus {
  const isProd = String(process.env.NODE_ENV || "").toLowerCase() === "production";
  const rawDir = String(process.env.TASK_ATTACHMENTS_DIR || "").trim();

  if (!rawDir) {
    if (isProd) {
      return {
        enabled: false,
        dir: null,
        tmpDir: null,
        disabledReason:
          "File uploads are temporarily unavailable: TASK_ATTACHMENTS_DIR is not configured on this server.",
      };
    }
    const devDir = path.resolve(process.cwd(), "uploads", "task-attachments");
    return {
      enabled: true,
      dir: devDir,
      tmpDir: path.join(devDir, "_tmp"),
      disabledReason: null,
    };
  }

  if (isProd && !path.isAbsolute(rawDir)) {
    return {
      enabled: false,
      dir: null,
      tmpDir: null,
      disabledReason:
        "File uploads are disabled: TASK_ATTACHMENTS_DIR must be an absolute path in production.",
    };
  }

  const resolved = path.resolve(rawDir);
  if (isProd) {
    const appRoot = path.resolve(process.cwd());
    const insideAppRoot =
      resolved.toLowerCase() === appRoot.toLowerCase() ||
      resolved.toLowerCase().startsWith(appRoot.toLowerCase() + path.sep);
    const insidePublicHtml = /(^|[\\/])public_html([\\/]|$)/i.test(resolved);
    if (insideAppRoot || insidePublicHtml) {
      return {
        enabled: false,
        dir: null,
        tmpDir: null,
        disabledReason:
          "File uploads are disabled: TASK_ATTACHMENTS_DIR must be outside the app directory and public_html.",
      };
    }
  }

  return {
    enabled: true,
    dir: resolved,
    tmpDir: path.join(resolved, "_tmp"),
    disabledReason: null,
  };
}

export function resolveSafeAttachmentPath(
  storageKey: string,
  overrideDir?: string,
): string | null {
  if (!ATTACHMENT_STORAGE_KEY_REGEX.test(storageKey)) return null;
  const dir = overrideDir || getTaskAttachmentsStorageConfig().dir;
  if (!dir) return null;
  const base = path.basename(storageKey);
  const full = path.resolve(dir, base);
  if (!full.startsWith(path.resolve(dir) + path.sep)) return null;
  return full;
}

export async function safeUnlink(filePath?: string | null): Promise<void> {
  if (!filePath) return;
  try {
    await fsp.unlink(filePath);
  } catch (err: any) {
    if (err?.code !== "ENOENT") {
      console.warn("Failed to delete attachment file:", err?.message || err);
    }
  }
}

export async function safeUnlinkStorageKeys(
  storageKeys: string[],
  overrideDir?: string,
): Promise<void> {
  if (storageKeys.length === 0) return;
  await Promise.allSettled(
    storageKeys.map((key) => {
      const p = resolveSafeAttachmentPath(key, overrideDir);
      return safeUnlink(p);
    }),
  );
}

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function sanitizeHeaderFilename(name: string): string {
  const base = path.basename(String(name || "file").replace(/\\/g, "/"));
  const asciiFallback =
    base.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;\r\n]/g, "_").slice(0, 180) ||
    "file";
  const encoded = encodeURIComponent(base).replace(/['()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return { asciiFallback, encoded } as any;
}

function buildContentDisposition(
  disposition: "inline" | "attachment",
  originalName: string,
): string {
  const { asciiFallback, encoded } = sanitizeHeaderFilename(originalName) as any;
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Dedicated authentication middleware strictly for viewing/downloading task attachments
 * (GET /api/tasks/attachments/:attachmentId/file).
 * Supports Bearer token OR verified non-revoked HttpOnly refreshToken cookie so
 * <img>, <audio>, and <video> previews can stream directly (with HTTP Range support).
 * Cannot authorize any other endpoint.
 */
export async function authenticateTaskAttachmentView(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const authHeader = req.headers.authorization;
    let viewerId: string | null = null;
    let headerWorkspaceId: string | null = null;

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
      const wsHdr = req.headers["x-workspace-id"];
      if (typeof wsHdr === "string" && wsHdr.trim()) {
        headerWorkspaceId = wsHdr.trim();
      }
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

    (req as any).taskAttachmentViewerId = viewerId;
    (req as any).taskAttachmentHeaderWorkspaceId = headerWorkspaceId;
    next();
  } catch {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
}

export class TaskAttachmentService {
  /**
   * Check whether actor can upload files to the given task/sub-task.
   * - Top-level task: creator, assignee (legacy or task_assignees), or Admin.
   * - Sub-task: same as existing sub-task edit rule — sub-task creator,
   *   sub-task assignee, parent creator, parent assignee, or Admin.
   * - Team Manager who is none of the above is strictly view-only.
   */
  private async evaluateUploadPermission(
    task: typeof tasks.$inferSelect,
    actor: TaskAccessActor,
    txClient: any = db,
  ): Promise<{ canUpload: boolean; parentCreatorId: string | null }> {
    const isAdmin = actor.permissions.includes("user_management");
    const isCreator = task.createdById === actor.id;
    let isAssignee = task.assigneeId === actor.id;

    if (!isAssignee) {
      const [extra] = await txClient
        .select({ id: taskAssignees.id })
        .from(taskAssignees)
        .where(
          and(
            eq(taskAssignees.taskId, task.id),
            eq(taskAssignees.userId, actor.id),
          ),
        )
        .limit(1);
      isAssignee = Boolean(extra);
    }

    let parentCreatorId: string | null = null;
    let isParentOwner = false;

    if (task.parentTaskId) {
      const [parentRow] = await txClient
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.id, task.parentTaskId),
            eq(tasks.workspaceId, actor.workspaceId),
          ),
        )
        .limit(1);
      if (parentRow) {
        parentCreatorId = parentRow.createdById;
        const parentCheck = await isParentOwnerOrAdmin(parentRow, actor, txClient);
        isParentOwner = parentCheck.isParentCreator || parentCheck.isParentAssignee;
      }
    }

    return {
      canUpload: isAdmin || isCreator || isAssignee || isParentOwner,
      parentCreatorId,
    };
  }

  private canDeleteAttachment(
    row: { uploadedById: string | null },
    task: typeof tasks.$inferSelect,
    parentCreatorId: string | null,
    actor: TaskAccessActor,
  ): boolean {
    const isAdmin = actor.permissions.includes("user_management");
    const isUploader = Boolean(row.uploadedById && row.uploadedById === actor.id);
    const isTaskCreator = task.createdById === actor.id;
    const isParentCreator = Boolean(task.parentTaskId && parentCreatorId === actor.id);
    return isAdmin || isUploader || isTaskCreator || isParentCreator;
  }

  /**
   * Fetch task in workspace and verify access:
   * - Standard task visibility (Admin, Team Manager of task team, creator, assignee)
   * - Plus, for sub-tasks: parent creator & parent assignees (same as sub-task edit rule).
   * Returns 404 if missing or wrong workspace, 403 otherwise.
   */
  private async getTaskForAttachmentAccess(
    taskId: string,
    actor: TaskAccessActor,
  ): Promise<{
    task: typeof tasks.$inferSelect;
    canUpload: boolean;
    parentCreatorId: string | null;
  }> {
    const [task] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, actor.workspaceId)))
      .limit(1);

    if (!task) {
      throw new AppError("Task not found", 404, "TASK_NOT_FOUND");
    }

    const { canUpload, parentCreatorId } = await this.evaluateUploadPermission(
      task,
      actor,
    );

    if (canUpload) {
      return { task, canUpload: true, parentCreatorId };
    }

    // Otherwise require standard view access (e.g., Team Manager view-only)
    await getAccessibleTask(taskId, actor);
    return { task, canUpload: false, parentCreatorId };
  }

  async listAttachments(taskId: string, actor: TaskAccessActor) {
    const { task, canUpload, parentCreatorId } =
      await this.getTaskForAttachmentAccess(taskId, actor);
    const storageCfg = getTaskAttachmentsStorageConfig();
    const maxWorkspaceBytes = getMaxWorkspaceAttachmentBytes();

    const [rows, [wsUsage]] = await Promise.all([
      db
        .select({
          id: taskAttachments.id,
          taskId: taskAttachments.taskId,
          uploadedById: taskAttachments.uploadedById,
          uploaderName: users.name,
          uploaderAvatar: users.avatar,
          originalName: taskAttachments.originalName,
          mimeType: taskAttachments.mimeType,
          extension: taskAttachments.extension,
          sizeBytes: taskAttachments.sizeBytes,
          createdAt: taskAttachments.createdAt,
        })
        .from(taskAttachments)
        .leftJoin(users, eq(taskAttachments.uploadedById, users.id))
        .where(
          and(
            eq(taskAttachments.workspaceId, actor.workspaceId),
            eq(taskAttachments.taskId, taskId),
          ),
        )
        .orderBy(asc(taskAttachments.createdAt)),
      db
        .select({
          total: sql<number>`COALESCE(SUM(${taskAttachments.sizeBytes}), 0)`,
        })
        .from(taskAttachments)
        .where(eq(taskAttachments.workspaceId, actor.workspaceId)),
    ]);

    const totalBytes = rows.reduce((sum, r) => sum + Number(r.sizeBytes || 0), 0);
    const workspaceBytesUsed = Number(wsUsage?.total ?? 0);

    return {
      items: rows.map((r) => ({
        id: r.id,
        taskId: r.taskId,
        originalName: r.originalName,
        mimeType: r.mimeType,
        extension: r.extension,
        sizeBytes: Number(r.sizeBytes),
        uploadedById: r.uploadedById,
        uploaderName: r.uploaderName || "Deleted user",
        uploaderAvatar: r.uploaderAvatar || null,
        isImage: r.mimeType.startsWith("image/"),
        isInlinePreviewable: INLINE_SAFE_MIMES.has(r.mimeType),
        url: `/api/tasks/attachments/${r.id}/file`,
        downloadUrl: `/api/tasks/attachments/${r.id}/file?download=1`,
        canDelete: this.canDeleteAttachment(r, task, parentCreatorId, actor),
        createdAt: r.createdAt,
      })),
      count: rows.length,
      totalBytes,
      limits: {
        maxFilesPerTask: MAX_FILES_PER_TASK,
        maxBytesPerFile: MAX_BYTES_PER_FILE,
        maxBytesPerTask: MAX_BYTES_PER_TASK,
        maxWorkspaceBytes,
        workspaceBytesUsed,
      },
      canUpload,
      uploadsEnabled: storageCfg.enabled,
      uploadsDisabledReason: storageCfg.disabledReason,
    };
  }

  /**
   * Verify upload permission BEFORE multer writes files to disk (fast reject for
   * unauthorized users and disabled production storage).
   */
  async assertCanStartUpload(taskId: string, actor: TaskAccessActor): Promise<void> {
    const storageCfg = getTaskAttachmentsStorageConfig();
    if (!storageCfg.enabled) {
      throw new AppError(
        storageCfg.disabledReason || "File uploads are currently disabled.",
        503,
        "ATTACHMENTS_DISABLED",
      );
    }

    const { canUpload } = await this.getTaskForAttachmentAccess(taskId, actor);
    if (!canUpload) {
      throw new AppError(
        "Only task assignees, the creator, or an Admin can upload files to this task.",
        403,
        "FORBIDDEN",
      );
    }
  }

  /**
   * Validate, enforce concurrency-safe limits (10 files, 25 MB/file, 100 MB/task,
   * workspace cap default 2 GB), move validated files from _tmp to final UUID names,
   * log latin1-safe activity, and dispatch task.attachment_added notification.
   * Always cleans up temp & moved files on any error.
   */
  async addAttachments(
    taskId: string,
    actor: TaskAccessActor,
    files: Express.Multer.File[],
    ipAddress?: string,
  ) {
    const storageCfg = getTaskAttachmentsStorageConfig();
    const tempPaths = files.map((f) => f.path);

    if (!storageCfg.enabled || !storageCfg.dir) {
      await Promise.allSettled(tempPaths.map((p) => safeUnlink(p)));
      throw new AppError(
        storageCfg.disabledReason || "File uploads are currently disabled.",
        503,
        "ATTACHMENTS_DISABLED",
      );
    }

    if (!files || files.length === 0) {
      throw new AppError("Please select at least one file to upload.", 400, "NO_FILES");
    }

    const movedPaths: string[] = [];

    try {
      // Pre-check permissions before validating content (allows parent creator/assignee on sub-tasks)
      const { task, canUpload } = await this.getTaskForAttachmentAccess(taskId, actor);
      if (!canUpload) {
        throw new AppError(
          "Only task assignees, the creator, or an Admin can upload files to this task.",
          403,
          "FORBIDDEN",
        );
      }

      // 1. Validate every file's extension AND real content (magic bytes / container)
      const validated: {
        tempPath: string;
        originalName: string;
        sizeBytes: number;
        extension: string;
        mimeType: string;
        storageKey: string;
        finalPath: string;
      }[] = [];

      let incomingBytes = 0;
      for (const file of files) {
        const cleanName = sanitizeOriginalFilename(file.originalname);
        if (file.size > MAX_BYTES_PER_FILE) {
          throw new AppError(
            `"${cleanName}" exceeds the 25 MB per-file limit.`,
            413,
            "FILE_TOO_LARGE",
          );
        }
        const check = await validateUploadedAttachmentFile(file.path, cleanName);
        if (!check.ok) {
          throw new AppError(`"${cleanName}": ${check.error}`, 400, "INVALID_FILE_TYPE");
        }
        const storageKey = `${crypto.randomUUID()}.${check.type.extension}`;
        const finalPath = resolveSafeAttachmentPath(storageKey, storageCfg.dir);
        if (!finalPath) {
          throw new AppError("Invalid storage path.", 500, "STORAGE_ERROR");
        }
        incomingBytes += file.size;
        validated.push({
          tempPath: file.path,
          originalName: cleanName,
          sizeBytes: file.size,
          extension: check.type.extension,
          mimeType: check.type.mimeType,
          storageKey,
          finalPath,
        });
      }

      const maxWorkspaceBytes = getMaxWorkspaceAttachmentBytes();
      const insertedRecords: {
        id: string;
        originalName: string;
        mimeType: string;
        extension: string;
        sizeBytes: number;
        storageKey: string;
      }[] = [];
      let notifyRecipientIds: string[] = [];
      let taskTitle = task.title;
      let isSubtask = Boolean(task.parentTaskId);

      // 2. Enforce concurrency-safe limits inside DB transaction:
      //    lock workspace FIRST, then task (consistent order avoids deadlocks).
      await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM workspaces WHERE id = ${actor.workspaceId} FOR UPDATE`,
        );
        const [taskLockRes] = (await tx.execute(
          sql`SELECT id, title, created_by_id, assignee_id, parent_task_id FROM tasks WHERE id = ${taskId} AND workspace_id = ${actor.workspaceId} FOR UPDATE`,
        )) as any;
        const lockedTask = Array.isArray(taskLockRes) ? taskLockRes[0] : taskLockRes;
        if (!lockedTask) {
          throw new AppError("Task not found", 404, "NOT_FOUND");
        }
        taskTitle = lockedTask.title;
        isSubtask = Boolean(lockedTask.parent_task_id);

        const [taskUsageRes] = (await tx.execute(
          sql`SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM task_attachments WHERE workspace_id = ${actor.workspaceId} AND task_id = ${taskId}`,
        )) as any;
        const taskUsageRow = Array.isArray(taskUsageRes) ? taskUsageRes[0] : taskUsageRes;
        const existingCount = Number(taskUsageRow?.cnt ?? 0);
        const existingTaskBytes = Number(taskUsageRow?.total_bytes ?? 0);

        if (existingCount + validated.length > MAX_FILES_PER_TASK) {
          throw new AppError(
            `This task can have at most ${MAX_FILES_PER_TASK} attachments (${existingCount} already uploaded).`,
            400,
            "TASK_FILE_COUNT_LIMIT",
          );
        }

        if (existingTaskBytes + incomingBytes > MAX_BYTES_PER_TASK) {
          throw new AppError(
            `This upload would exceed the 100 MB per-task limit (${formatBytesHuman(existingTaskBytes)} already used).`,
            413,
            "TASK_STORAGE_LIMIT",
          );
        }

        const [wsUsageRes] = (await tx.execute(
          sql`SELECT COALESCE(SUM(size_bytes), 0) AS total_bytes FROM task_attachments WHERE workspace_id = ${actor.workspaceId}`,
        )) as any;
        const wsUsageRow = Array.isArray(wsUsageRes) ? wsUsageRes[0] : wsUsageRes;
        const existingWsBytes = Number(wsUsageRow?.total_bytes ?? 0);

        if (existingWsBytes + incomingBytes > maxWorkspaceBytes) {
          throw new AppError(
            `Workspace attachment storage is full (${formatBytesHuman(existingWsBytes)} of ${formatBytesHuman(maxWorkspaceBytes)} used). Delete old files or ask an admin to increase storage.`,
            507,
            "WORKSPACE_STORAGE_FULL",
          );
        }

        // Move files atomically from _tmp to final UUID paths (same filesystem)
        await fsp.mkdir(storageCfg.dir!, { recursive: true });
        for (const item of validated) {
          await fsp.rename(item.tempPath, item.finalPath);
          movedPaths.push(item.finalPath);
        }

        // Insert DB rows
        for (const item of validated) {
          const id = uuidv4();
          await tx.insert(taskAttachments).values({
            id,
            workspaceId: actor.workspaceId,
            taskId,
            uploadedById: actor.id,
            originalName: item.originalName,
            storageKey: item.storageKey,
            mimeType: item.mimeType,
            extension: item.extension,
            sizeBytes: item.sizeBytes,
          });
          insertedRecords.push({
            id,
            originalName: item.originalName,
            mimeType: item.mimeType,
            extension: item.extension,
            sizeBytes: item.sizeBytes,
            storageKey: item.storageKey,
          });
        }

        // Log latin1-safe activity: pure ASCII action & action_title;
        // real UTF-8 filenames (Hindi/emoji/accents) go strictly inside JSON details!
        const fileCount = insertedRecords.length;
        await activityService.logActivity(
          {
            userId: actor.id,
            workspaceId: actor.workspaceId,
            action: "Attachment added",
            actionTitle: isSubtask
              ? `added ${fileCount} attachment${fileCount === 1 ? "" : "s"} to a sub-task`
              : `added ${fileCount} attachment${fileCount === 1 ? "" : "s"} to a task`,
            entityType: "task",
            entityId: taskId,
            details: {
              source: "tasks",
              taskTitle,
              attachments: insertedRecords.map((r) => ({
                id: r.id,
                name: r.originalName,
                sizeBytes: r.sizeBytes,
                mimeType: r.mimeType,
              })),
            },
            ipAddress,
          },
          tx,
        );

        // Collect notification recipients (creator + assignees, excluding uploader)
        const extraAssignees = await tx
          .select({ userId: taskAssignees.userId })
          .from(taskAssignees)
          .where(eq(taskAssignees.taskId, taskId));
        const rSet = new Set<string>();
        if (lockedTask.created_by_id) rSet.add(String(lockedTask.created_by_id));
        if (lockedTask.assignee_id) rSet.add(String(lockedTask.assignee_id));
        for (const a of extraAssignees) rSet.add(a.userId);
        rSet.delete(actor.id);
        notifyRecipientIds = Array.from(rSet);
      });

      // 3. Fire-and-forget notification (bell + digest via task.attachment_added)
      if (notifyRecipientIds.length > 0) {
        const namesLabel =
          insertedRecords.length === 1
            ? insertedRecords[0].originalName
            : `${insertedRecords.length} files`;
        void notificationService
          .dispatch({
            workspaceId: actor.workspaceId,
            recipientIds: notifyRecipientIds,
            actorId: actor.id,
            type: "task.attachment_added",
            title: isSubtask
              ? `New attachment on sub-task: ${taskTitle}`
              : `New attachment on task: ${taskTitle}`,
            body: `Uploaded ${namesLabel} (${formatBytesHuman(incomingBytes)})`,
            entityType: "task",
            entityId: taskId,
            linkUrl: `/dashboard/tasks?taskId=${taskId}`,
            dedupeKeyPrefix: `task_attachment:${insertedRecords[0].id}`,
          })
          .catch((err) =>
            console.warn("Attachment notification failed:", err?.message || err),
          );
      }

      return this.listAttachments(taskId, actor);
    } catch (err) {
      // Guaranteed cleanup of every temp AND moved file on any failure
      await Promise.allSettled([
        ...tempPaths.map((p) => safeUnlink(p)),
        ...movedPaths.map((p) => safeUnlink(p)),
      ]);
      throw err;
    }
  }

  async deleteAttachment(
    attachmentId: string,
    actor: TaskAccessActor,
    ipAddress?: string,
  ) {
    const [att] = await db
      .select()
      .from(taskAttachments)
      .where(
        and(
          eq(taskAttachments.id, attachmentId),
          eq(taskAttachments.workspaceId, actor.workspaceId),
        ),
      )
      .limit(1);

    if (!att) {
      throw new AppError("Attachment not found", 404, "NOT_FOUND");
    }

    const { task, parentCreatorId } = await this.getTaskForAttachmentAccess(
      att.taskId,
      actor,
    );

    if (!this.canDeleteAttachment(att, task, parentCreatorId, actor)) {
      throw new AppError(
        "Only the uploader, task creator, parent task creator, or Admin can delete this attachment.",
        403,
        "FORBIDDEN",
      );
    }

    await db.transaction(async (tx) => {
      await tx
        .delete(taskAttachments)
        .where(
          and(
            eq(taskAttachments.id, attachmentId),
            eq(taskAttachments.workspaceId, actor.workspaceId),
          ),
        );

      // Latin1-safe activity: pure ASCII action & action_title; UTF-8 filename in JSON details only
      await activityService.logActivity(
        {
          userId: actor.id,
          workspaceId: actor.workspaceId,
          action: "Attachment removed",
          actionTitle: task.parentTaskId
            ? "removed an attachment from a sub-task"
            : "removed an attachment from a task",
          entityType: "task",
          entityId: task.id,
          details: {
            source: "tasks",
            taskTitle: task.title,
            attachment: {
              id: att.id,
              name: att.originalName,
              sizeBytes: Number(att.sizeBytes),
              mimeType: att.mimeType,
            },
          },
          ipAddress,
        },
        tx,
      );
    });

    // No notification for deletes (per user decision).
    // Delete disk file ONLY after DB transaction commits.
    await safeUnlinkStorageKeys([att.storageKey]);

    return { success: true, taskId: task.id };
  }

  /**
   * Streams a task attachment to an authenticated viewer who passes
   * exact task visibility in the attachment's workspace.
   * Supports HTTP 206 Range requests for audio/video playback & seeking.
   */
  async serveAttachmentFile(req: Request, res: Response) {
    try {
      const viewerId = (req as any).taskAttachmentViewerId as string | undefined;
      const headerWsId = (req as any).taskAttachmentHeaderWorkspaceId as
        | string
        | null
        | undefined;
      if (!viewerId) {
        return res.status(401).json({ success: false, error: "Unauthorized" });
      }

      const attachmentId = String(req.params.attachmentId || "").trim();
      if (!attachmentId) {
        return res.status(404).json({ success: false, error: "File not found." });
      }

      const [att] = await db
        .select()
        .from(taskAttachments)
        .where(eq(taskAttachments.id, attachmentId))
        .limit(1);

      if (!att) {
        return res.status(404).json({ success: false, error: "File not found." });
      }

      if (headerWsId && headerWsId !== att.workspaceId) {
        return res.status(404).json({ success: false, error: "File not found." });
      }

      // Viewer MUST belong to the attachment's workspace
      const [membership] = await db
        .select({ id: workspaceMembers.id, teamId: workspaceMembers.teamId })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.userId, viewerId),
            eq(workspaceMembers.workspaceId, att.workspaceId),
          ),
        )
        .limit(1);

      if (!membership) {
        return res.status(403).json({ success: false, error: "Forbidden" });
      }

      const userWithPerms = await authService.getUserWithPermissions(
        viewerId,
        att.workspaceId,
      );

      // Enforce exact task visibility (plus parent creator/assignee for sub-tasks)
      await this.getTaskForAttachmentAccess(att.taskId, {
        id: viewerId,
        workspaceId: att.workspaceId,
        permissions: userWithPerms.permissions || [],
        teamId: membership.teamId,
      });

      const fullPath = resolveSafeAttachmentPath(att.storageKey);
      if (!fullPath) {
        return res.status(404).json({ success: false, error: "File not found." });
      }

      const stat = await fsp.stat(fullPath);
      const fileSize = stat.size;

      const forceDownload =
        req.query.download === "1" || req.query.download === "true";
      const allowInline = !forceDownload && INLINE_SAFE_MIMES.has(att.mimeType);
      const responseMime = allowInline ? att.mimeType : "application/octet-stream";

      res.setHeader("Content-Type", responseMime);
      res.setHeader(
        "Content-Disposition",
        buildContentDisposition(allowInline ? "inline" : "attachment", att.originalName),
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      if (allowInline && att.mimeType === "application/pdf") {
        // Keep PDF viewer working while blocking scripts
        res.setHeader("Content-Security-Policy", "default-src 'none'; object-src 'self'");
      } else {
        res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      }
      res.setHeader("Accept-Ranges", "bytes");

      const rangeHeader = req.headers.range;
      if (allowInline && rangeHeader && typeof rangeHeader === "string") {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? Number(match[1]) : 0;
          const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
          if (
            Number.isNaN(start) ||
            Number.isNaN(end) ||
            start < 0 ||
            start >= fileSize ||
            end < start
          ) {
            res.setHeader("Content-Range", `bytes */${fileSize}`);
            return res.status(416).end();
          }
          res.status(206);
          res.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
          res.setHeader("Content-Length", String(end - start + 1));
          const stream = fs.createReadStream(fullPath, { start, end });
          stream.on("error", () => {
            if (!res.headersSent) res.status(500).end();
            else res.end();
          });
          return stream.pipe(res);
        }
      }

      res.status(200);
      res.setHeader("Content-Length", String(fileSize));
      const stream = fs.createReadStream(fullPath);
      stream.on("error", () => {
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      return stream.pipe(res);
    } catch (err: any) {
      if (err instanceof AppError) {
        return res.status(err.statusCode).json({ success: false, error: err.message });
      }
      if (err?.code === "ENOENT") {
        return res.status(404).json({ success: false, error: "File not found." });
      }
      console.error("Failed to serve task attachment:", err?.message || err);
      return res.status(500).json({ success: false, error: "Failed to load file." });
    }
  }
}

export const taskAttachmentService = new TaskAttachmentService();

// Need uuid import — helper below avoids adding duplicate top-level line
function uuidv4(): string {
  return crypto.randomUUID();
}
