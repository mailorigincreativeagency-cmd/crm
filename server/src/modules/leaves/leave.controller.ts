// src/modules/leaves/leave.controller.ts
import { Request, Response, NextFunction } from "express";
import { LeaveService } from "./leave.service";
import { getClientIp } from "../../utils/getIp";

const leaveService = new LeaveService();

export class LeaveController {
  async getLeaves(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const { status, leaveType, department, search } = req.query;
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const leaves = await leaveService.getLeaves(workspaceId, userId, {
        status: status as string,
        leaveType: leaveType as string,
        department: department as string,
        search: search as string,
      });

      res.json({ success: true, data: leaves, count: leaves.length });
    } catch (error: any) {
      next(error);
    }
  }

  async getStats(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const stats = await leaveService.getLeaveStats(workspaceId);
      res.json({ success: true, data: stats });
    } catch (error: any) {
      next(error);
    }
  }

  async createLeave(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const callerId = req.user!.id;
      const permissions = req.user!.permissions || [];
      const input = { ...req.body };
      const ipAddress = getClientIp(req);

      const targetUserId = input.userId || callerId;
      if (
        targetUserId !== callerId &&
        !permissions.includes("leave_management")
      ) {
        return res.status(403).json({
          success: false,
          error: "You can only submit leave requests for yourself",
        });
      }
      input.userId = targetUserId;

      const result = await leaveService.createLeave(
        input,
        workspaceId,
        ipAddress,
      );
      res.status(201).json(result);
    } catch (error: any) {
      next(error);
    }
  }

  async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const leaveId = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const approvedById = req.user!.id;
      const ipAddress = getClientIp(req);
      const { status } = req.body;

      if (!status) {
        return res
          .status(400)
          .json({ success: false, error: "status is required" });
      }

      const result = await leaveService.updateLeaveStatus(
        leaveId,
        {
          status,
          approvedById,
        },
        workspaceId,
        ipAddress,
      );
      res.json(result);
    } catch (error: any) {
      next(error);
    }
  }

  async deleteLeave(req: Request, res: Response, next: NextFunction) {
    try {
      const leaveId = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const callerId = req.user!.id;
      const permissions = req.user!.permissions || [];
      const ipAddress = getClientIp(req);

      const result = await leaveService.deleteLeave(
        leaveId,
        workspaceId,
        callerId,
        permissions,
        ipAddress,
      );
      res.json(result);
    } catch (error: any) {
      next(error);
    }
  }

  // Add these methods to your existing LeaveController class

  async getBalance(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const balance = await leaveService.getLeaveBalance(workspaceId, userId);
      res.json({ success: true, data: balance });
    } catch (error: any) {
      next(error);
    }
  }

  async getMyLeaves(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const myLeaves = await leaveService.getMyLeaves(workspaceId, userId);
      res.json({ success: true, data: myLeaves });
    } catch (error: any) {
      next(error);
    }
  }
}
