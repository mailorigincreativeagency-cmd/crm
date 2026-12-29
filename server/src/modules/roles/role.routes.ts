// src/modules/roles/role.routes.ts
import { Router } from "express";
import { RoleController } from "./role.controller";
import {
  authenticate,
  requireAdmin,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";

const router = Router();
const roleController = new RoleController();

// All routes require authentication + user_management permission
router.use(authenticate, requireInternalUser);
router.use(requirePermission("role_management"));

// Role CRUD (mutations strictly Admin-only)
router.get("/", roleController.getRoles);
router.get("/permissions/list", roleController.getPermissions);
router.get("/:id", roleController.getRoleById);
router.post("/", requireAdmin, roleController.createRole);
router.put("/:id", requireAdmin, roleController.updateRole);
router.delete("/:id", requireAdmin, roleController.deleteRole);

export default router;
 