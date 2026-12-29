// src/modules/tasks/task.controller.ts
import { Request, Response, NextFunction } from "express";
import { TaskService } from "./task.service";
import { MAX_COMMENT_LENGTH } from "./comment-mentions";
import { getClientIp } from "../../utils/getIp";

const taskService = new TaskService();

export class TaskController {
  async getTasks(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const userPermissions = req.user!.permissions || [];
      const userTeamId = req.user?.teamId || null;

      const {
        search,
        teamId,
        priority,
        status,
        assigneeId,
        due,
        sortBy,
        sortDir,
        page,
        pageSize,
        paginated,
      } = req.query;

      const usePagination =
        paginated === "1" ||
        paginated === "true" ||
        page !== undefined ||
        pageSize !== undefined ||
        sortBy !== undefined ||
        sortDir !== undefined ||
        due !== undefined ||
        assigneeId !== undefined;

      if (usePagination) {
        const result = await taskService.getTasksPaginated(
          workspaceId,
          userId,
          userPermissions,
          userTeamId,
          {
            search: search as string,
            teamId: teamId as string,
            priority: priority as string,
            status: status as string,
            assigneeId: assigneeId as string,
            due: due as string,
            sortBy: sortBy as string,
            sortDir: sortDir as string,
            page: page ? Number(page) : 1,
            pageSize: pageSize ? Number(pageSize) : 25,
          },
        );
        return res.json({
          success: true,
          data: result.data,
          count: result.data.length,
          pagination: result.pagination,
        });
      }

      const tasks = await taskService.getTasks(
        workspaceId,
        userId,
        userPermissions,
        userTeamId,
        {
          search: search as string,
          teamId: teamId as string,
          priority: priority as string,
          status: status as string,
        },
      );

      res.json({ success: true, data: tasks, count: tasks.length });
    } catch (error: any) {
      next(error);
    }
  }

  async getTaskById(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = String(req.params.id);
      const task = await taskService.getTaskById(taskId, {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      });
      res.json({ success: true, data: task });
    } catch (error: any) {
      next(error);
    }
  }

  async createTask(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const createdById = req.user!.id;
      const userPermissions = req.user!.permissions || [];
      const ipAddress = getClientIp(req);

      const input = req.body;
      const result = await taskService.createTask(
        input,
        workspaceId,
        createdById,
        userPermissions,
        ipAddress,
      );
      res.status(201).json(result);
    } catch (error: any) {
      next(error);
    }
  }

  async updateTask(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = req.params.id as string;
      const workspaceId = req.user!.workspaceId;

      const userId = req.user!.id;
      const userPermissions = req.user!.permissions || [];
      const input = req.body;
      const ipAddress = getClientIp(req);

      const result = await taskService.updateTask(
        taskId,
        input,
        userId,
        userPermissions,
        workspaceId,
        req.user?.teamId || null,
        ipAddress,
      );
      res.json(result);
    } catch (error: any) {
      next(error);
    }
  }

  async deleteTask(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = req.params.id as string;
      const userId = req.user!.id;
      const workspaceId = req.user!.workspaceId;
      const ipAddress = getClientIp(req);

      const userPermissions = req.user!.permissions || [];
      const result = await taskService.deleteTask(
        taskId,
        userId,
        userPermissions,
        workspaceId,
        req.user?.teamId || null,
        ipAddress,
      );
      res.json(result);
    } catch (error: any) {
      next(error);
    }
  }

  async getTeams(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const teams = await taskService.getTeams(workspaceId);
      res.json({ success: true, data: teams });
    } catch (error: any) {
      next(error);
    }
  }

  async getAssignableMembers(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const members = await taskService.getAssignableMembers(workspaceId);
      res.json({ success: true, data: members });
    } catch (error: any) {
      next(error);
    }
  }

  async createSubtask(req: Request, res: Response, next: NextFunction) {
    try {
      const parentTaskId = String(req.params.id);
      const result = await taskService.createSubtask(
        parentTaskId,
        req.body || {},
        {
          id: req.user!.id,
          workspaceId: req.user!.workspaceId,
          permissions: req.user!.permissions || [],
          teamId: req.user?.teamId || null,
        },
        getClientIp(req),
      );
      res.status(201).json(result);
    } catch (error: any) {
      next(error);
    }
  }

  async getDeletePreview(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = String(req.params.id);
      const data = await taskService.getDeletePreview(taskId, {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      });
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  async getTaskActivity(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = req.params.id as string;
      const rawLimit = req.query.limit
        ? parseInt(String(req.query.limit), 10)
        : 25;
      const rawOffset = req.query.offset
        ? parseInt(String(req.query.offset), 10)
        : 0;
      const limit = Number.isFinite(rawLimit)
        ? Math.min(100, Math.max(1, rawLimit))
        : 25;
      const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

      const result = await taskService.getTaskActivity(
        taskId,
        {
          id: req.user!.id,
          workspaceId: req.user!.workspaceId,
          permissions: req.user!.permissions || [],
          teamId: req.user?.teamId || null,
        },
        {
          limit,
          offset,
          search:
            typeof req.query.search === "string"
              ? req.query.search
              : undefined,
          action:
            typeof req.query.action === "string"
              ? req.query.action
              : undefined,
          userId:
            typeof req.query.userId === "string"
              ? req.query.userId
              : undefined,
          dateFrom:
            typeof req.query.dateFrom === "string"
              ? req.query.dateFrom
              : undefined,
          dateTo:
            typeof req.query.dateTo === "string"
              ? req.query.dateTo
              : undefined,
          includeFilters: req.query.includeFilters === "1",
        },
      );

      res.json({
        success: true,
        data: result.items,
        total: result.total,
        ...(result.filterOptions ? { filterOptions: result.filterOptions } : {}),
        ...(result.timezone ? { timezone: result.timezone } : {}),
      });
    } catch (error: any) {
      next(error);
    }
  }

  async getTaskComments(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = req.params.id as string;
      const comments = await taskService.getTaskComments(taskId, {
        id: req.user!.id,
        workspaceId: req.user!.workspaceId,
        permissions: req.user!.permissions || [],
        teamId: req.user?.teamId || null,
      });
      res.json({ success: true, data: comments });
    } catch (error: any) {
      next(error);
    }
  }

  async getCommentMentionSuggestions(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = req.params.id as string;
      const triggerRaw = String(req.query.trigger || "@");
      const trigger: "@" | "#" = triggerRaw === "#" ? "#" : "@";
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const result = await taskService.getCommentMentionSuggestions(
        taskId,
        {
          id: req.user!.id,
          workspaceId: req.user!.workspaceId,
          permissions: req.user!.permissions || [],
          teamId: req.user?.teamId || null,
        },
        trigger,
        q,
      );
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  }

  async createTaskComment(req: Request, res: Response, next: NextFunction) {
    try {
      const taskId = req.params.id as string;
      const userId = req.user!.id;
      const workspaceId = req.user!.workspaceId;
      const ipAddress = getClientIp(req);
      const { content } = req.body ?? {};

      if (typeof content !== "string" || content.trim() === "") {
        return res
          .status(400)
          .json({ success: false, error: "Comment content is required" });
      }
      if (content.trim().length > MAX_COMMENT_LENGTH) {
        return res.status(400).json({
          success: false,
          error: `Comment cannot exceed ${MAX_COMMENT_LENGTH} characters`,
        });
      }

      const comment = await taskService.createComment(
        taskId,
        {
          id: userId,
          workspaceId,
          permissions: req.user!.permissions || [],
          teamId: req.user?.teamId || null,
        },
        content.trim(),
        ipAddress,
      );
      res.status(201).json({ success: true, data: comment });
    } catch (error: any) {
      next(error);
    }
  }
}
