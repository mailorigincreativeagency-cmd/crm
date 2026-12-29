// src/modules/leaves/leave.routes.ts
import { Router } from "express";
import { LeaveController } from "./leave.controller";
import {
  authenticate,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const leaveController = new LeaveController();

router.use(authenticate);

// Self-service leave routes
router.get("/balance", leaveController.getBalance);
router.get("/my", leaveController.getMyLeaves);
router.post("/", leaveController.createLeave);
router.delete("/:id", leaveController.deleteLeave);

// Leave management routes
router.get("/", requirePermission("leave_management"), leaveController.getLeaves);
router.get(
  "/stats",
  requirePermission("leave_management"),
  leaveController.getStats,
);
router.put(
  "/:id",
  requirePermission("leave_management"),
  leaveController.updateStatus,
);

export default router;
