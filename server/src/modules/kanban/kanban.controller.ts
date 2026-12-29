// src/modules/kanban/kanban.controller.ts
import { Request, Response, NextFunction } from "express";
import { KanbanService } from "./kanban.service";
import { getClientIp } from "../../utils/getIp";

const kanbanService = new KanbanService();

export class KanbanController {
  async getBoard(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const userPermissions = req.user!.permissions || [];
      const userTeamId = req.user?.teamId || null;
      const search = req.query.search as string;
      const priority = req.query.priority as string;
      const teamId = req.query.teamId as string;
      const assigneeId = req.query.assigneeId as string;
      const status = req.query.status as string;
      const team = req.query.team as string;
      const paginated = req.query.paginated === "1" || req.query.paginated === "true";
      const perColumnRaw = req.query.perColumn;
      const offsetRaw = req.query.offset;
      const limitRaw = req.query.limit;

      // Single-column "Load more" mode
      if (status && (offsetRaw !== undefined || limitRaw !== undefined)) {
        const result = await kanbanService.getColumnTasks(
          workspaceId,
          userId,
          userPermissions,
          userTeamId,
          {
            team,
            teamId,
            status,
            search,
            priority,
            assigneeId,
            offset: offsetRaw ? Number(offsetRaw) : 0,
            limit: limitRaw ? Number(limitRaw) : 25,
          },
        );
        return res.json({ success: true, data: result });
      }

      if (paginated || perColumnRaw !== undefined) {
        const lazyTeams =
          req.query.lazyTeams === "1" || req.query.lazyTeams === "true";
        const statusesRaw =
          typeof req.query.statuses === "string"
            ? req.query.statuses
            : undefined;
        const statuses = statusesRaw
          ? statusesRaw
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;

        const result = await kanbanService.getBoardPaginated(
          workspaceId,
          userId,
          userPermissions,
          userTeamId,
          {
            search,
            priority,
            teamId,
            assigneeId,
            perColumn: perColumnRaw ? Number(perColumnRaw) : 25,
            lazyTeams,
            statuses,
          },
        );
        return res.json({
          success: true,
          data: result.board,
          meta: result.meta,
        });
      }

      const board = await kanbanService.getBoard(
        workspaceId,
        userId,
        userPermissions,
        userTeamId,
        { search, priority, teamId, assigneeId },
      );

      res.json({ success: true, data: board });
    } catch (error: any) {
      next(error);
    }
  }

  async moveTask(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const { taskId, newStatus } = req.body;
      const ipAddress = getClientIp(req);

      if (!taskId || !newStatus) {
        return res.status(400).json({
          success: false,
          error: "taskId and newStatus are required",
        });
      }

      const result = await kanbanService.moveTask(
        taskId,
        newStatus,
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
}
