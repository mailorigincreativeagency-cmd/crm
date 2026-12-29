// src/modules/activity/activity.routes.ts
import { Router } from "express";
import { ActivityController } from "./activity.controller";
import {
  authenticate,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const activityController = new ActivityController();

// All routes require authentication + activity_logs permission
router.use(authenticate, requireInternalUser);
router.use(requirePermission("activity_logs"));

// GET /api/activities/filters (must be before parameterized routes)
router.get("/filters", activityController.getFilterOptions);

// GET /api/activities
router.get("/", activityController.getActivities);

export default router;
