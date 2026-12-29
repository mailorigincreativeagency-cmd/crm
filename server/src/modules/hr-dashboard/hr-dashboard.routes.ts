// src/modules/hr-dashboard/hr-dashboard.routes.ts
import { Router } from "express";
import { HRDashboardController } from "./hr-dashboard.controller";
import {
  authenticate,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const hrDashboardController = new HRDashboardController();

router.use(authenticate);
router.use(requirePermission("hr_dashboard"));

router.get("/kpi", hrDashboardController.getKPI);
router.get("/charts", hrDashboardController.getCharts);
router.get("/employees", hrDashboardController.getEmployees);

export default router;
