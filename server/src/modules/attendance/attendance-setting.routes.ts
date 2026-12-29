import { Router } from "express";
import { authenticate, requirePermission } from "../../middlewares/auth.middleware";
import { AttendanceSettingsController } from "./attendance-settings.controller";

const router = Router();
const controller = new AttendanceSettingsController();

// Authentication required for all attendance setting routes.
router.use(authenticate);

// Reminder settings, weekly offs, and holidays are strictly Admin & HR only (hr_dashboard).
router.get(
  "/reminders",
  requirePermission("hr_dashboard"),
  controller.getReminderSettings,
);
router.patch(
  "/reminders",
  requirePermission("hr_dashboard"),
  controller.updateReminderSettings,
);
router.get(
  "/holidays",
  requirePermission("hr_dashboard"),
  controller.listHolidays,
);
router.post(
  "/holidays",
  requirePermission("hr_dashboard"),
  controller.createHoliday,
);
router.delete(
  "/holidays/:id",
  requirePermission("hr_dashboard"),
  controller.deleteHoliday,
);

// Existing minimum working-minute thresholds (attendance permission).
router.get("/", requirePermission("attendance"), controller.getSettings);
router.patch("/", requirePermission("attendance"), controller.updateSettings);

export default router;
