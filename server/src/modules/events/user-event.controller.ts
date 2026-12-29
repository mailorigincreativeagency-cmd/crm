import { Request, Response, NextFunction } from "express";
import { userEventService } from "./user-event.service";

export class UserEventController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const search =
        typeof req.query.search === "string" ? req.query.search : undefined;
      const from =
        typeof req.query.from === "string" ? req.query.from : undefined;
      const to = typeof req.query.to === "string" ? req.query.to : undefined;

      const data = await userEventService.listEvents(workspaceId, userId, {
        search,
        from,
        to,
      });
      res.json({ success: true, data, count: data.length });
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await userEventService.getEventById(
        String(req.params.id),
        req.user!.workspaceId,
        req.user!.id,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userEventService.createEvent(
        req.body || {},
        req.user!.workspaceId,
        req.user!.id,
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userEventService.updateEvent(
        String(req.params.id),
        req.body || {},
        req.user!.workspaceId,
        req.user!.id,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  async move(req: Request, res: Response, next: NextFunction) {
    try {
      const eventDate = String(req.body?.eventDate || "").trim();
      const result = await userEventService.moveEventDate(
        String(req.params.id),
        eventDate,
        req.user!.workspaceId,
        req.user!.id,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await userEventService.deleteEvent(
        String(req.params.id),
        req.user!.workspaceId,
        req.user!.id,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
}
