import { Router, Request, Response, NextFunction } from "express";
import {
  authenticate,
  requireInternalUser,
} from "../../middlewares/auth.middleware";
import { notificationService } from "./notification.service";

const router = Router();
router.use(authenticate, requireInternalUser);

router.get(
  "/summary",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const summary = await notificationService.getSummary(
        req.user!.workspaceId,
        req.user!.id,
      );
      res.setHeader("ETag", summary.etag);
      res.setHeader("Cache-Control", "private, no-cache");
      if (req.headers["if-none-match"] === summary.etag) {
        return res.status(304).end();
      }
      res.json({
        success: true,
        data: {
          unreadCount: summary.unreadCount,
          latestId: summary.latestId,
          latestAt: summary.latestAt,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const filter = req.query.filter ? String(req.query.filter) : undefined;
    const category = req.query.category ? String(req.query.category) : undefined;
    const type = req.query.type ? String(req.query.type) : undefined;
    const tab = req.query.tab ? String(req.query.tab) : undefined;
    const rawLimit = req.query.limit ? parseInt(String(req.query.limit), 10) : 30;
    const rawOffset = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;

    const result = await notificationService.listInbox(
      req.user!.workspaceId,
      req.user!.id,
      {
        filter,
        category,
        type,
        tab,
        limit: Number.isFinite(rawLimit) ? rawLimit : 30,
        offset: Number.isFinite(rawOffset) ? rawOffset : 0,
      },
    );

    res.json({
      success: true,
      data: result.items,
      total: result.total,
      counts: result.counts,
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/:id/read",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await notificationService.markRead(
        String(req.params.id),
        req.user!.workspaceId,
        req.user!.id,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id/unread",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await notificationService.markUnread(
        String(req.params.id),
        req.user!.workspaceId,
        req.user!.id,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/read-all",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tab =
        typeof req.body?.tab === "string" ? req.body.tab : undefined;
      const result = await notificationService.markAllRead(
        req.user!.workspaceId,
        req.user!.id,
        tab ? { tab } : undefined,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/preferences",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await notificationService.getPreferences(
        req.user!.workspaceId,
        req.user!.id,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/preferences",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await notificationService.updatePreferences(
        req.user!.workspaceId,
        req.user!.id,
        req.body || {},
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
