// src/modules/attendance/attendance.controller.ts
import { Request, Response, NextFunction } from "express";
import { AttendanceService } from "./attendance.service";
import { getClientIp } from "../../utils/getIp";

const attendanceService = new AttendanceService();

export class AttendanceController {
  /**
   * GET /api/attendance?date=YYYY-MM-DD
   * Get attendance sheet for a date
   */
  async getAttendance(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      // Default to today (YYYY-MM-DD) if no date provided
      const date =
        (req.query.date as string) || new Date().toISOString().split("T")[0];

      const attendanceSheet = await attendanceService.getAttendanceByDate(
        workspaceId,
        date,
      );

      res.json({
        success: true,
        data: attendanceSheet,
        date,
        count: attendanceSheet.length,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * GET /api/attendance/stats?date=YYYY-MM-DD
   */
  async getStats(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const date =
        (req.query.date as string) || new Date().toISOString().split("T")[0];

      const stats = await attendanceService.getAttendanceStats(
        workspaceId,
        date,
      );

      res.json({ success: true, data: stats, date });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * POST /api/attendance
   * Mark attendance manually (Admin/HR feature)
   */
  async markAttendance(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const markedById = req.user!.id;
      const ipAddress = getClientIp(req);

      // Destructure custom times from request body
      const { userId, date, status, notes, checkInTime, checkOutTime } =
        req.body;

      if (!userId || !date || !status) {
        return res.status(400).json({
          success: false,
          error: "userId, date, and status are required",
        });
      }

      const result = await attendanceService.markAttendance(
        workspaceId,
        userId,
        date,
        status,
        markedById,
        notes,
        checkInTime,
        checkOutTime,
        ipAddress,
      );

      res.json({
        success: true,
        message: `Attendance marked as ${status}`,
        data: result,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * POST /api/attendance/bulk
   */
  async bulkMarkAttendance(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const markedById = req.user!.id;
      const ipAddress = getClientIp(req);

      const { date, status, userIds } = req.body;

      if (!date || !status || !userIds || userIds.length === 0) {
        return res.status(400).json({
          success: false,
          error: "date, status, and userIds are required",
        });
      }

      const result = await attendanceService.bulkMarkAttendance(
        workspaceId,
        date,
        status,
        userIds,
        markedById,
        ipAddress,
      );

      res.json({
        success: true,
        message: `Marked ${result.count} users as ${status}`,
        data: result,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * GET /api/attendance/monthly?month=5&year=2026
   */
  async getMonthlyStats(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const month =
        parseInt(req.query.month as string) || new Date().getMonth() + 1;
      const year =
        parseInt(req.query.year as string) || new Date().getFullYear();

      const stats = await attendanceService.getMonthlyStats(
        workspaceId,
        month,
        year,
      );

      res.json({ success: true, data: stats });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * GET /api/attendance/calendar?month=5&year=2026
   */
  async getCalendarMonthly(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;

      const month =
        parseInt(req.query.month as string) || new Date().getMonth() + 1;
      const year =
        parseInt(req.query.year as string) || new Date().getFullYear();

      // Service call matches the refactored cleaner signature
      const records = await attendanceService.getCalendarMonthly(
        workspaceId,
        userId,
        month,
        year,
      );

      res.json({ success: true, data: records });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * POST /api/attendance/punch
   * Employee self-punch (In/Out)
   */
  async handlePunch(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const userId = req.user!.id;
      const ipAddress = getClientIp(req);

      if (!workspaceId) {
        return res
          .status(400)
          .json({ success: false, error: "Workspace ID is required" });
      }

      const result = await attendanceService.punch(
        userId,
        workspaceId,
        ipAddress,
      );

      res.json({
        success: true,
        message: `Successfully punched ${result.lastType}`,
        data: result,
      });
    } catch (error: any) {
      const isBusinessError =
        error.message?.includes("FUTURE_LOG_EXISTS") ||
        error.message?.includes("ON_LEAVE_BLOCK") ||
        error.message?.includes("PUNCH_TOO_FAST") ||
        error.message?.startsWith("PUNCH_BLOCKED_");

      if (isBusinessError) {
        return res.status(400).json({
          success: false,
          message: error.message,
        });
      }

      next(error);
    }
  }

  /**
   * GET /api/attendance/today-status/:workspaceId
   */
  async getTodayStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;
      const workspaceId = req.user!.workspaceId;

      if (!workspaceId) {
        return res
          .status(400)
          .json({ success: false, error: "Workspace ID is required" });
      }

      const status = await attendanceService.getTodayStatus(
        userId,
        workspaceId,
      );

      return res.status(200).json({
        success: true,
        data: status,
      });
    } catch (error: any) {
      next(error); // Use next(error) for consistency with your error middleware
    }
  }

  /**
   * Endpoint triggered by server/External Cron
   * POST /api/attendance/cron/sync-missing
   */
  async runSyncCron(req: Request, res: Response) {
    const cronSecret = req.headers["x-cron-secret"];
    const workspaceId = req.user!.workspaceId;
    // 1. Security Check
    if (!cronSecret || cronSecret !== process.env.CRON_SECRET) {
      console.warn("⚠️ Unauthorized attempt to trigger Attendance Cron");
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Invalid Cron Secret",
      });
    }

    try {
      // 2. Execute Sync
      console.log("🕒 Starting Attendance Sync Cron...");
      const result = await attendanceService.syncMissingPunchOuts(workspaceId);

      console.log(
        `✅ Cron Finished. Processed ${result.totalProcessed} records.`,
      );

      return res.json({
        success: true,
        message: "Attendance sync completed successfully",
        data: result,
      });
    } catch (error: any) {
      console.error("❌ CRON ERROR:", error.message);
      return res.status(500).json({
        success: false,
        error: "Internal Server Error during cron execution",
        details: error.message,
      });
    }
  }
}
