// src/modules/activity/activity.controller.ts
import { Request, Response, NextFunction } from "express";
import { ActivityService } from "./activity.service";
import { getWorkspaceTimezone } from "../../utils/workspace";

const activityService = new ActivityService();

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export class ActivityController {
  async getActivities(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const { search, eventType, action, userId, source, dateFrom, dateTo, limit, offset, page } =
        req.query;

      const actor = {
        id: req.user!.id,
        workspaceId,
        permissions: req.user!.permissions ?? [],
        teamId: req.user!.teamId ?? null,
      };

      const rawLimit = limit !== undefined ? parseInt(String(limit), 10) : DEFAULT_PAGE_SIZE;
      const pageSize = Number.isFinite(rawLimit)
        ? Math.min(MAX_PAGE_SIZE, Math.max(1, rawLimit))
        : DEFAULT_PAGE_SIZE;

      const rawPage = page !== undefined ? parseInt(String(page), 10) : NaN;
      const rawOffset = offset !== undefined ? parseInt(String(offset), 10) : NaN;

      const resolvedOffset = Number.isFinite(rawOffset)
        ? Math.max(0, rawOffset)
        : Number.isFinite(rawPage) && rawPage >= 1
          ? (rawPage - 1) * pageSize
          : 0;

      const currentPage = Math.floor(resolvedOffset / pageSize) + 1;

      const filterParams = {
        search: typeof search === "string" ? search : undefined,
        action:
          typeof action === "string"
            ? action
            : typeof eventType === "string"
              ? eventType
              : undefined,
        userId: typeof userId === "string" ? userId : undefined,
        source: typeof source === "string" ? source : undefined,
        dateFrom: typeof dateFrom === "string" ? dateFrom : undefined,
        dateTo: typeof dateTo === "string" ? dateTo : undefined,
      };

      const [logs, total, timezone] = await Promise.all([
        activityService.getActivityLogs(
          workspaceId,
          { ...filterParams, limit: pageSize, offset: resolvedOffset },
          actor,
        ),
        activityService.getActivityCount(workspaceId, filterParams, actor),
        getWorkspaceTimezone(workspaceId),
      ]);

      const totalPages = Math.max(1, Math.ceil(total / pageSize));

      res.json({
        success: true,
        data: logs,
        total,
        timezone,
        pagination: {
          page: currentPage,
          pageSize,
          total,
          totalPages,
          hasNextPage: resolvedOffset + logs.length < total,
          hasPrevPage: resolvedOffset > 0,
        },
      });
    } catch (error: any) {
      next(error);
    }
  }

  async getFilterOptions(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const actor = {
        id: req.user!.id,
        workspaceId,
        permissions: req.user!.permissions ?? [],
        teamId: req.user?.teamId ?? null,
      };

      const options = await activityService.getFilterOptions(workspaceId, actor);
      res.json({ success: true, data: options });
    } catch (error: any) {
      next(error);
    }
  }
}
