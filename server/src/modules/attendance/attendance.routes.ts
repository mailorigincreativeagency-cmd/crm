// src/modules/attendance/attendance.routes.ts
import { Router } from "express";
import { AttendanceController } from "./attendance.controller";
import {
  authenticate,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const attendanceController = new AttendanceController();

router.use(authenticate);

// Employee self-service routes
router.get("/calendar-monthly", attendanceController.getCalendarMonthly);
router.get("/today-status/", attendanceController.getTodayStatus);
router.post("/punch/", attendanceController.handlePunch);

// Cron endpoint (also verified by x-cron-secret inside controller)
router.post("/cron/sync-missing", attendanceController.runSyncCron);

// Attendance management routes
router.get("/", requirePermission("attendance"), attendanceController.getAttendance);
router.get("/stats", requirePermission("attendance"), attendanceController.getStats);
router.get(
  "/monthly",
  requirePermission("attendance"),
  attendanceController.getMonthlyStats,
);
router.post(
  "/",
  requirePermission("attendance"),
  attendanceController.markAttendance,
);
router.post(
  "/bulk",
  requirePermission("attendance"),
  attendanceController.bulkMarkAttendance,
);

export default router;
