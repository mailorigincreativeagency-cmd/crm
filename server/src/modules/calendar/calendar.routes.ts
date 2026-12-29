// src/modules/calendar/calendar.routes.ts
import { Router } from "express";
import { CalendarController } from "./calendar.controller";
import {
  authenticate,
  requireInternalUser,
} from "../../middlewares/auth.middleware";

const router = Router();
const calendarController = new CalendarController();

router.use(authenticate, requireInternalUser);

router.get("/tasks", calendarController.getTasks);
router.patch("/tasks/move", calendarController.moveTask);
router.get("/events", calendarController.getAllEvents);
router.get("/work-schedule", calendarController.getWorkSchedule);

export default router;
