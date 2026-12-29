import { NextFunction, Request, Response } from "express";
import { AttendanceSettingsService } from "./attendance-settings.service";
import { getClientIp } from "../../utils/getIp";

const attendanceSettingsService = new AttendanceSettingsService();

export class AttendanceSettingsController {
  /**
   * GET /api/attendance/settings
   */
  async getSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const settings = await attendanceSettingsService.getSettings(workspaceId);

      return res.json({
        success: true,
        data: settings,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/attendance/settings
   */
  async updateSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const updatedById = req.user!.id;
      const ipAddress = getClientIp(req);

      const { minimumPresentMinutes, minimumHalfDayMinutes } = req.body;

      const settings = await attendanceSettingsService.updatedSettings(
        workspaceId,
        {
          minimumPresentMinutes,
          minimumHalfDayMinutes,
        },
        updatedById,
        ipAddress,
      );

      res.json({
        success: true,
        message: "Attendance settings updated successfully",
        data: settings,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/attendance/settings/reminders (Admin & HR only)
   */
  async getReminderSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const data =
        await attendanceSettingsService.getReminderSettings(workspaceId);

      return res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/attendance/settings/reminders (Admin & HR only)
   */
  async updateReminderSettings(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const workspaceId = req.user!.workspaceId;
      const updatedById = req.user!.id;
      const ipAddress = getClientIp(req);
      const { missedPunchInEnabled, missedPunchInTime, weeklyOffDays } =
        req.body || {};

      const data = await attendanceSettingsService.updateReminderSettings(
        workspaceId,
        {
          missedPunchInEnabled,
          missedPunchInTime,
          weeklyOffDays,
        },
        updatedById,
        ipAddress,
      );

      return res.json({
        success: true,
        message: "Reminder settings updated successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/attendance/settings/holidays?year=YYYY (Admin & HR only)
   */
  async listHolidays(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const yearRaw = req.query.year ? Number(req.query.year) : undefined;
      const year =
        yearRaw && Number.isInteger(yearRaw) ? yearRaw : undefined;
      const data = await attendanceSettingsService.listHolidays(
        workspaceId,
        year,
      );

      return res.json({
        success: true,
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/attendance/settings/holidays (Admin & HR only)
   */
  async createHoliday(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const createdById = req.user!.id;
      const ipAddress = getClientIp(req);
      const { holidayDate, name } = req.body || {};

      const data = await attendanceSettingsService.createHoliday(
        workspaceId,
        { holidayDate, name },
        createdById,
        ipAddress,
      );

      return res.status(201).json({
        success: true,
        message: "Holiday added successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/attendance/settings/holidays/:id (Admin & HR only)
   */
  async deleteHoliday(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const deletedById = req.user!.id;
      const ipAddress = getClientIp(req);
      const holidayId = String(req.params.id || "");

      const data = await attendanceSettingsService.deleteHoliday(
        workspaceId,
        holidayId,
        deletedById,
        ipAddress,
      );

      return res.json({
        success: true,
        message: "Holiday removed successfully",
        data,
      });
    } catch (error) {
      next(error);
    }
  }
}
