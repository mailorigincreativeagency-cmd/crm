import { Router, Request, Response, NextFunction } from "express";
import {
  authenticate,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";
import { emailOutboxService } from "./email-outbox.service";

const router = Router();

router.use(authenticate, requireInternalUser);
router.use(requirePermission("user_management"));

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const workspaceId = req.user!.workspaceId;
    const status = req.query.status ? String(req.query.status) : undefined;
    const rawLimit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
    const rawOffset = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;

    const result = await emailOutboxService.listForWorkspace(workspaceId, {
      status,
      limit: Number.isFinite(rawLimit) ? rawLimit : 50,
      offset: Number.isFinite(rawOffset) ? rawOffset : 0,
    });

    res.json({
      success: true,
      data: result.items,
      total: result.total,
      quota: result.quota,
    });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/:id/retry",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await emailOutboxService.retryItem(
        String(req.params.id),
        req.user!.workspaceId,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:id/cancel",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await emailOutboxService.cancelItem(
        String(req.params.id),
        req.user!.workspaceId,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

export default router;
