// src/modules/analytics/analytics.controller.ts
import { Request, Response, NextFunction } from "express";
import { AnalyticsService } from "./analytics.service";

const analyticsService = new AnalyticsService();

export class AnalyticsController {
  async getKPI(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      };
      const { dateFrom, dateTo, memberId, teamId, status, priority } =
        req.query;

      const data = await analyticsService.getKPIData(
        actor.workspaceId,
        dateFrom as string,
        dateTo as string,
        memberId as string,
        teamId as string,
        status as string,
        priority as string,
        actor,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  async getCharts(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      };
      const { dateFrom, dateTo, memberId, teamId, status, priority } =
        req.query;

      const data = await analyticsService.getChartData(
        actor.workspaceId,
        dateFrom as string,
        dateTo as string,
        memberId as string,
        teamId as string,
        status as string,
        priority as string,
        actor,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  async getTeamPerformance(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      };
      const { dateFrom, dateTo, memberId, teamId } = req.query;

      const data = await analyticsService.getTeamPerformance(
        actor.workspaceId,
        dateFrom as string,
        dateTo as string,
        memberId as string,
        teamId as string,
        actor,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  async getTaskDetails(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      };
      const { dateFrom, dateTo, memberId, teamId, status, priority } =
        req.query;

      const data = await analyticsService.getTaskDetails(
        actor.workspaceId,
        dateFrom as string,
        dateTo as string,
        memberId as string,
        teamId as string,
        status as string,
        priority as string,
        actor,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  // Add these methods to AnalyticsController:

  async getTeamWorkload(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      };
      const { dateFrom, dateTo } = req.query;
      const data = await analyticsService.getTeamWorkload(
        actor.workspaceId,
        dateFrom as string,
        dateTo as string,
        actor,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  async getTeamCompletionRate(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      };
      const { dateFrom, dateTo } = req.query;
      const data = await analyticsService.getTeamCompletionRate(
        actor.workspaceId,
        dateFrom as string,
        dateTo as string,
        actor,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  async getPriorityTrends(req: Request, res: Response, next: NextFunction) {
    try {
      const actor = {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      };
      const { dateFrom, dateTo } = req.query;
      const data = await analyticsService.getPriorityTrends(
        actor.workspaceId,
        dateFrom as string,
        dateTo as string,
        actor,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }
}
