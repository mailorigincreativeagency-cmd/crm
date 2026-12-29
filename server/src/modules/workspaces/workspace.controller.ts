// src/modules/workspaces/workspace.controller.ts
import { Request, Response, NextFunction } from "express";
import { WorkspaceService } from "./workspace.service";
import { workspaceMembers } from "../../db/schema";
import { db } from "../../db/drizzle";
import { and, eq } from "drizzle-orm";
import { generateTokens } from "../../utils/jwt";
import { AuthService } from "../auth/auth.service";
import { getClientIp } from "../../utils/getIp";

const workspaceService = new WorkspaceService();
const authService = new AuthService();

export class WorkspaceController {
  /**
   * GET /api/workspaces
   * Get all workspaces owned by the current user
   */
  async getWorkspaces(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const workspaces = await workspaceService.getUserWorkspaces(userId);

      res.json({
        success: true,
        data: workspaces,
        count: workspaces.length,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * GET /api/workspaces/:id
   */
  async getWorkspaceById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const userId = req.user!.id;

      const [member] = await db
        .select({ id: workspaceMembers.id })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.userId, userId),
            eq(workspaceMembers.workspaceId, id),
          ),
        )
        .limit(1);

      if (!member) {
        return res.status(403).json({
          success: false,
          error: "You are not a member of this workspace",
        });
      }

      const workspace = await workspaceService.getWorkspaceById(id);

      res.json({
        success: true,
        data: workspace,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * POST /api/workspaces
   * Create a new workspace (user becomes owner)
   */
  async createWorkspace(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body;
      const ownerId = req.user!.id;
      const ipAddress = getClientIp(req);

      const workspace = await workspaceService.createWorkspace(
        input,
        ownerId,
        ipAddress,
      );

      res.status(201).json({
        success: true,
        message: "Workspace created successfully",
        data: workspace,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * PUT /api/workspaces/:id
   */
  async updateWorkspace(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const input = req.body;
      const userId = req.user!.id;
            const ipAddress = getClientIp(req);


      const workspace = await workspaceService.updateWorkspace(
        id,
        input,
        userId,
        ipAddress,
      );

      res.json({
        success: true,
        message: "Workspace updated successfully",
        data: workspace,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * DELETE /api/workspaces/:id
   */
  async deleteWorkspace(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const userId = req.user!.id;
            const ipAddress = getClientIp(req);

      const result = await workspaceService.deleteWorkspace(
        id,
        userId,
        ipAddress,
      );

      res.json({
        success: true,
        message: result.message,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * POST /api/workspaces/:id/switch
   */
  async switchWorkspace(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const userId = req.user!.id;

      const workspace = await workspaceService.getWorkspaceById(id);

      const [member] = await db
        .select()
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.userId, userId),
            eq(workspaceMembers.workspaceId, id),
          ),
        )
        .limit(1);

      if (!member) {
        return res.status(403).json({
          success: false,
          error: "You are not a member of this workspace",
        });
      }

      // ✅ Get user's permissions for THIS workspace
      const userWithPerms = await authService.getUserWithPermissions(
        userId,
        id,
      );

      // Generate new token with correct permissions
      const tokens = generateTokens({
        userId: userId,
        email: req.user!.email,
        workspaceId: workspace.id,
        roleId: member.roleId,
      });

      res.json({
        success: true,
        message: `Switched to "${workspace.name}"`,
        data: {
          id: workspace.id,
          name: workspace.name,
          accessToken: tokens.accessToken,
          permissions: userWithPerms.permissions, // ✅ Include fresh permissions
          role: userWithPerms.role, // ✅ Include role name
          roleId: member.roleId,
        },
      });
    } catch (error: any) {
      next(error);
    }
  }
}
