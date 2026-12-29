// src/modules/workspaces/workspace.routes.ts
import { Router } from "express";
import { WorkspaceController } from "./workspace.controller";
import {
  authenticate,
  requireAdmin,
  requireInternalUser,
} from "../../middlewares/auth.middleware";

const router = Router();
const workspaceController = new WorkspaceController();
router.use(authenticate, requireInternalUser);

// Single agency workspace: read & update (Admin-only) only.
// Switch, create, and delete are disabled.
router.get("/", workspaceController.getWorkspaces);
router.get("/:id", workspaceController.getWorkspaceById);
router.put("/:id", requireAdmin, workspaceController.updateWorkspace);
router.post("/", workspaceController.createWorkspace);
router.delete("/:id", workspaceController.deleteWorkspace);
router.post("/:id/switch", workspaceController.switchWorkspace);

export default router;
