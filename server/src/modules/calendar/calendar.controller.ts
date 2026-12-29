// src/modules/calendar/calendar.controller.ts
import { Request, Response, NextFunction } from "express";
import { CalendarService } from "./calendar.service";
import { getClientIp } from "../../utils/getIp";

const calendarService = new CalendarService();

export class CalendarController {
  async getTasks(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const userPermissions = req.user!.permissions || [];
      const userTeamId = req.user?.teamId || null;

      const start =
        typeof req.query.start === "string" ? req.query.start : undefined;
      const end =
        typeof req.query.end === "string" ? req.query.end : undefined;

      const tasks = await calendarService.getCalendarTasks(
        workspaceId,
        userId,
        userPermissions,
        userTeamId,
        { start, end },
      );

      res.json({ success: true, data: tasks });
    } catch (error: any) {
      next(error);
    }
  }

  async moveTask(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const ipAddress = getClientIp(req);

      const { taskId, newDueDate } = req.body;

      if (!taskId || !newDueDate) {
        return res.status(400).json({
          success: false,
          error: "taskId and newDueDate are required",
        });
      }

      const result = await calendarService.moveTaskDueDate(
        taskId,
        newDueDate,
        {
          id: userId,
          workspaceId,
          permissions: req.user!.permissions || [],
          teamId: req.user?.teamId || null,
        },
        ipAddress,
      );

      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  async getAllEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const userPermissions = req.user!.permissions || [];
      const userTeamId = req.user?.teamId || null;

      const start =
        typeof req.query.start === "string" ? req.query.start : undefined;
      const end =
        typeof req.query.end === "string" ? req.query.end : undefined;

      const events = await calendarService.getAllCalendarEvents(
        workspaceId,
        userId,
        userPermissions,
        userTeamId,
        { start, end },
      );

      res.json({ success: true, data: events });
    } catch (error: any) {
      next(error);
    }
  }

  async getWorkSchedule(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const start =
        typeof req.query.start === "string" ? req.query.start : undefined;
      const end =
        typeof req.query.end === "string" ? req.query.end : undefined;
      const yearRaw = req.query.year ? Number(req.query.year) : undefined;
      const year =
        yearRaw && Number.isInteger(yearRaw) ? yearRaw : undefined;

      const data = await calendarService.getWorkSchedule(workspaceId, userId, {
        start,
        end,
        year,
      });

      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }
}
