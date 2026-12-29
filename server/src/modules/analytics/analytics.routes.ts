// src/modules/analytics/analytics.routes.ts
import { Router } from "express";
import { AnalyticsController } from "./analytics.controller";
import {
  authenticate,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const analyticsController = new AnalyticsController();

router.use(authenticate, requireInternalUser);
router.use(requirePermission("analytics"));

router.get("/kpi", analyticsController.getKPI);
router.get("/charts", analyticsController.getCharts);
router.get("/team", analyticsController.getTeamPerformance);
router.get("/tasks", analyticsController.getTaskDetails);

router.get("/team-workload", analyticsController.getTeamWorkload);
router.get("/team-completion-rate", analyticsController.getTeamCompletionRate);
router.get("/priority-trends", analyticsController.getPriorityTrends);

export default router;
