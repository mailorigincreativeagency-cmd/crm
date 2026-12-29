// src/modules/email/email.controller.ts
import { Request, Response, NextFunction } from "express";
import { EmailService } from "./email.service";
import {
  EmailAssetValidationError,
  saveEmailImageBuffer,
} from "./email.assets";

const emailService = new EmailService();

export class EmailController {
  // Templates
  async getTemplates(req: Request, res: Response, next: NextFunction) {
    try {
      const { category } = req.query;
      const templates = await emailService.getTemplates(
        undefined,
        category as string,
      );
      res.json({ success: true, data: templates });
    } catch (error: any) {
      next(error);
    }
  }

  async getTemplateById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const template = await emailService.getTemplateById(id);
      res.json({ success: true, data: template });
    } catch (error: any) {
      next(error);
    }
  }

  async createTemplate(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body;
      const createdById = req.user!.id;
      const template = await emailService.createTemplate(input, createdById);
      res.status(201).json({ success: true, data: template });
    } catch (error: any) {
      next(error);
    }
  }

  async updateTemplate(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const input = req.body;
      const template = await emailService.updateTemplate(id, input);
      res.json({ success: true, data: template });
    } catch (error: any) {
      next(error);
    }
  }

  async deleteTemplate(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const result = await emailService.deleteTemplate(id);
      res.json({ success: true, message: result.message });
    } catch (error: any) {
      next(error);
    }
  }

  // Recipients
  async getRecipients(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const search = req.query.search as string;
      const recipients = await emailService.getRecipients(workspaceId, search);
      res.json({ success: true, data: recipients });
    } catch (error: any) {
      next(error);
    }
  }

  // Stats
  async getStats(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const stats = await emailService.getEmailStats(workspaceId);
      res.json({ success: true, data: stats });
    } catch (error: any) {
      next(error);
    }
  }

  async sendEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        recipients,
        subject,
        body,
        bodyFormat,
        preheader,
        isBulk,
        templateId,
        attachments,
      } = req.body;
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;

      if (!recipients || recipients.length === 0) {
        return res
          .status(400)
          .json({ success: false, error: "No recipients provided" });
      }

      if (!subject) {
        return res
          .status(400)
          .json({ success: false, error: "Subject is required" });
      }

      if (!body) {
        return res
          .status(400)
          .json({ success: false, error: "Email body is required" });
      }

      const result = await emailService.sendEmail({
        recipients,
        subject,
        body,
        bodyFormat,
        preheader,
        isBulk,
        templateId,
        workspaceId,
        userId,
        attachments,
      });

      const statusCode = result.queuedCount > 0 ? 202 : 429;
      res.status(statusCode).json({
        success: result.success,
        message: result.message,
        error: result.success ? undefined : result.message,
        data: result,
      });
    } catch (error: any) {
      next(error);
    }
  }

  async previewEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const { subject, body, bodyFormat, preheader } = req.body || {};
      const preview = emailService.previewEmail({
        subject: typeof subject === "string" ? subject : "",
        body: typeof body === "string" ? body : "",
        bodyFormat,
        preheader: typeof preheader === "string" ? preheader : undefined,
      });
      res.json({ success: true, data: preview });
    } catch (error: any) {
      next(error);
    }
  }

  async sendTestEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const { subject, body, bodyFormat, preheader, attachments } =
        req.body || {};
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const userEmail = req.user!.email;

      if (!subject || !String(subject).trim()) {
        return res
          .status(400)
          .json({ success: false, error: "Subject is required" });
      }
      if (!body || !String(body).trim()) {
        return res
          .status(400)
          .json({ success: false, error: "Email body is required" });
      }

      // Always send strictly to req.user.email (ignore any recipient override in body)
      const result = await emailService.sendTestEmail({
        workspaceId,
        userId,
        userEmail,
        subject: String(subject),
        body: String(body),
        bodyFormat,
        preheader: typeof preheader === "string" ? preheader : undefined,
        attachments,
      });

      const statusCode = result.queuedCount > 0 ? 202 : 429;
      res.status(statusCode).json({
        success: result.success,
        message: result.message,
        error: result.success ? undefined : result.message,
        data: result,
      });
    } catch (error: any) {
      next(error);
    }
  }

  async uploadImage(req: Request, res: Response, next: NextFunction) {
    try {
      const file = req.file;
      if (!file) {
        return res
          .status(400)
          .json({ success: false, error: "No image file provided." });
      }

      const saved = await saveEmailImageBuffer({
        buffer: file.buffer,
        originalName: file.originalname,
        workspaceId: req.user!.workspaceId,
        uploadedById: req.user!.id,
      });

      res.status(201).json({ success: true, data: saved });
    } catch (error: any) {
      if (error instanceof EmailAssetValidationError) {
        return res
          .status(error.statusCode)
          .json({ success: false, error: error.message });
      }
      next(error);
    }
  }

  async getJobStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const jobId = String(req.params.jobId);
      const job = await emailService.getJobStatus(jobId);
      if (!job) {
        return res
          .status(404)
          .json({ success: false, error: "Email job not found" });
      }
      res.json({ success: true, data: job });
    } catch (error: any) {
      next(error);
    }
  }
}
