import crypto from "crypto";
import fs from "fs";
import path from "path";
import multer from "multer";
import { Request, Response, NextFunction } from "express";
import { getClientIp } from "../../utils/getIp";
import {
  MAX_BYTES_PER_FILE,
  MAX_FILES_PER_TASK,
  getTaskAttachmentsStorageConfig,
  safeUnlink,
  taskAttachmentService,
} from "./task-attachment.service";

function createUploadMiddleware() {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      const cfg = getTaskAttachmentsStorageConfig();
      if (!cfg.enabled || !cfg.tmpDir) {
        return cb(
          new Error(cfg.disabledReason || "File uploads are currently disabled."),
          "",
        );
      }
      try {
        fs.mkdirSync(cfg.tmpDir, { recursive: true });
        cb(null, cfg.tmpDir);
      } catch (err: any) {
        cb(err, "");
      }
    },
    filename: (req, file, cb) => {
      const ext = path
        .extname(file.originalname || "")
        .replace(/[^.a-zA-Z0-9]/g, "")
        .slice(0, 12);
      const name = `tmp-${crypto.randomUUID()}${ext}`;
      const cfg = getTaskAttachmentsStorageConfig();
      if (cfg.tmpDir) {
        const list: string[] = (req as any)._attachmentTmpPaths || [];
        list.push(path.join(cfg.tmpDir, name));
        (req as any)._attachmentTmpPaths = list;
      }
      cb(null, name);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: MAX_BYTES_PER_FILE,
      files: MAX_FILES_PER_TASK,
    },
  }).array("files", MAX_FILES_PER_TASK);
}

const rawMulterUpload = createUploadMiddleware();

function getActor(req: Request) {
  return {
    id: req.user!.id,
    workspaceId: req.user!.workspaceId,
    permissions: req.user!.permissions || [],
    teamId: req.user?.teamId ?? null,
  };
}

export class TaskAttachmentController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await taskAttachmentService.listAttachments(
        String(req.params.id),
        getActor(req),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  /**
   * Streams multipart upload straight to disk temp folder, checks permissions &
   * production storage config FIRST, and guarantees cleanup on aborted/failed requests.
   */
  upload(req: Request, res: Response, next: NextFunction) {
    const taskId = String(req.params.id);
    const actor = getActor(req);

    // 1. Fast pre-flight: block disabled storage & unauthorized users BEFORE writing bytes
    taskAttachmentService
      .assertCanStartUpload(taskId, actor)
      .then(() => {
        let finished = false;
        const trackedFiles: string[] = [];

        const cleanupAborted = () => {
          if (finished) return;
          const uploaded = (req.files as Express.Multer.File[] | undefined) || [];
          const started: string[] = (req as any)._attachmentTmpPaths || [];
          const allPaths = Array.from(
            new Set([...trackedFiles, ...started, ...uploaded.map((f) => f.path)]),
          );
          if (allPaths.length > 0) {
            void Promise.allSettled(allPaths.map((p) => safeUnlink(p)));
          }
        };

        req.on("aborted", cleanupAborted);
        res.on("close", () => {
          if (!res.writableEnded) cleanupAborted();
        });

        rawMulterUpload(req, res, (multerErr: any) => {
          const uploaded = (req.files as Express.Multer.File[] | undefined) || [];
          for (const f of uploaded) trackedFiles.push(f.path);

          if (multerErr) {
            finished = true;
            void Promise.allSettled(trackedFiles.map((p) => safeUnlink(p)));
            if (multerErr.code === "LIMIT_FILE_SIZE") {
              return res.status(413).json({
                success: false,
                error: "Each file must be 25 MB or smaller.",
                code: "FILE_TOO_LARGE",
              });
            }
            if (multerErr.code === "LIMIT_FILE_COUNT") {
              return res.status(400).json({
                success: false,
                error: `You can upload at most ${MAX_FILES_PER_TASK} files per task.`,
                code: "TASK_FILE_COUNT_LIMIT",
              });
            }
            return res.status(400).json({
              success: false,
              error: multerErr.message || "Failed to process uploaded file.",
              code: "UPLOAD_ERROR",
            });
          }

          if (req.aborted || res.writableEnded) {
            finished = true;
            void Promise.allSettled(trackedFiles.map((p) => safeUnlink(p)));
            return;
          }

          taskAttachmentService
            .addAttachments(taskId, actor, uploaded, getClientIp(req))
            .then((data) => {
              finished = true;
              res.status(201).json({ success: true, data });
            })
            .catch((err) => {
              finished = true;
              next(err);
            });
        });
      })
      .catch(next);
  }

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await taskAttachmentService.deleteAttachment(
        String(req.params.attachmentId),
        getActor(req),
        getClientIp(req),
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async serveFile(req: Request, res: Response) {
    return taskAttachmentService.serveAttachmentFile(req, res);
  }
}

export const taskAttachmentController = new TaskAttachmentController();
