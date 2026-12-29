import { Router, Request, Response, NextFunction } from "express";
import { authenticate, requirePermission } from "../../middlewares/auth.middleware";
import { announcementService } from "./announcement.service";
import { getClientIp } from "../../utils/getIp";

const router = Router();
router.use(authenticate);

// Manager-only endpoints (Admin & HR via existing `hr_dashboard` permission)
router.get(
  "/options",
  requirePermission("hr_dashboard"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await announcementService.getComposerOptions(req.user!.workspaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/preview-recipients",
  requirePermission("hr_dashboard"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await announcementService.previewRecipients(
        req.user!.workspaceId,
        req.body?.audienceType,
        req.body?.targetIds || [],
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/",
  requirePermission("hr_dashboard"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const status = req.query.status ? String(req.query.status) : undefined;
      const rawLimit = req.query.limit ? parseInt(String(req.query.limit), 10) : 30;
      const rawOffset = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;
      const data = await announcementService.list(req.user!.workspaceId, {
        status,
        limit: Number.isFinite(rawLimit) ? rawLimit : 30,
        offset: Number.isFinite(rawOffset) ? rawOffset : 0,
      });
      res.json({ success: true, data: data.items, total: data.total });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  requirePermission("hr_dashboard"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await announcementService.create(
        req.user!.workspaceId,
        req.user!.id,
        req.body || {},
        getClientIp(req),
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/:id",
  requirePermission("hr_dashboard"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await announcementService.updateScheduled(
        String(req.params.id),
        req.user!.workspaceId,
        req.user!.id,
        req.body || {},
        getClientIp(req),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/cancel",
  requirePermission("hr_dashboard"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await announcementService.cancelScheduled(
        String(req.params.id),
        req.user!.workspaceId,
        req.user!.id,
        getClientIp(req),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// Recipient-safe read-only endpoint: accessible to Admin/HR (`hr_dashboard`)
// OR any active workspace member who received a notification for this announcement.
router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const canManage = (req.user?.permissions || []).includes("hr_dashboard");
    const data = await announcementService.getByIdForViewer(
      String(req.params.id),
      req.user!.workspaceId,
      req.user!.id,
      canManage,
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
