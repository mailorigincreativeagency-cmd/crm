// src/modules/teams/team.controller.ts
import { Request, Response, NextFunction } from "express";
import { TeamService } from "./team.service";

const teamService = new TeamService();

export class TeamController {
  
  async getTeams(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const userPermissions = req.user!.permissions || [];
      const { search } = req.query;

      const teams = await teamService.getWorkspaceTeams(
        workspaceId,
        userId,
        userPermissions,
        search as string,
      );

      res.json({ success: true, data: teams });
    } catch (error) {
      next(error);
    }
  }

  async getTeamById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const permissions = req.user!.permissions || [];
      const canSeeAllTeams =
        permissions.includes("user_management") ||
        permissions.includes("hr_dashboard");

      if (!canSeeAllTeams && req.user!.teamId !== id) {
        return res.status(403).json({
          success: false,
          error: "You don't have permission to view this team",
        });
      }

      const team = await teamService.getTeamById(id, workspaceId);
      res.json({ success: true, data: team });
    } catch (error: any) {
      next(error);
    }
  }

  async createTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const input = req.body;
      const team = await teamService.createTeam(input, workspaceId);
      res.status(201).json({ success: true, data: team });
    } catch (error: any) {
      next(error);
    }
  }

  async updateTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const input = req.body;
      const team = await teamService.updateTeam(id, input, workspaceId);
      res.json({ success: true, data: team });
    } catch (error: any) {
      next(error);
    }
  }

  async deleteTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const result = await teamService.deleteTeam(id, workspaceId);
      res.json({ success: true, message: result.message });
    } catch (error: any) {
      next(error);
    }
  }

  async addTeamMember(req: Request, res: Response, next: NextFunction) {
    try {
      const teamId = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const { userId } = req.body;
      const team = await teamService.addTeamMember(teamId, userId, workspaceId);
      res.json({ success: true, data: team });
    } catch (error: any) {
      next(error);
    }
  }

  async removeTeamMember(req: Request, res: Response, next: NextFunction) {
    try {
      const teamId = req.params.id as string;
      const userId = req.params.userId as string;
      const workspaceId = req.user!.workspaceId;
      const team = await teamService.removeTeamMember(
        teamId,
        userId,
        workspaceId,
      );
      res.json({ success: true, data: team });
    } catch (error: any) {
      next(error);
    }
  }

  async getAvailableUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const users = await teamService.getAvailableUsers(workspaceId);
      res.json({ success: true, data: users });
    } catch (error: any) {
      next(error);
    }
  }
}
