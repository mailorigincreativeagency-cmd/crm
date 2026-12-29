// src/modules/users/user.routes.ts
import { Router } from "express";
import { UserController } from "./user.controller";
import {
  authenticate,
  requireAdmin,
  requireInternalUser,
  requirePermission,
} from "../../middlewares/auth.middleware";
import { UserService } from "./user.service";
import { authenticateAvatarView, handleAvatarUpload } from "./avatar.service";

const router = Router();
const userController = new UserController();
const userService = new UserService();

// ==================== PROFILE PICTURE ROUTES ====================
// Defined BEFORE /:id and BEFORE requirePermission("user_management")
// so any authenticated user can manage their own avatar and view teammates' avatars.
router.get(
  "/avatar/:filename",
  authenticateAvatarView,
  userController.getAvatar,
);

router.post(
  "/me/avatar",
  authenticate,
  requireInternalUser,
  handleAvatarUpload,
  userController.uploadMyAvatar,
);

router.delete(
  "/me/avatar",
  authenticate,
  requireInternalUser,
  userController.removeMyAvatar,
);

// All remaining routes require authentication and internal user access (default deny)
router.use(authenticate, requireInternalUser);

router.get("/workspace-members", async (req, res, next) => {
  try {
    const workspaceId = req.user!.workspaceId;
    const members = await userService.getWorkspaceUsers(workspaceId);
    res.json({ success: true, data: members });
  } catch (error) {
    next(error);
  }
});

// change password
router.put("/:id/password", userController.changePassword);
router.put("/:id", userController.updateUser);

router.use(requirePermission("user_management"));

// User CRUD
router.get("/", userController.getUsers);
router.get("/:id", userController.getUserById);
router.post("/", userController.createUser);

router.delete("/:id", userController.deleteUser);

// Permission overrides (strictly Admin-only)
router.put("/:id/permissions", requireAdmin, userController.updateUserPermissions);
router.post("/:id/permissions", requireAdmin, userController.addUserPermission);
router.delete(
  "/:id/permissions/:permissionId",
  requireAdmin,
  userController.removeUserPermission,
);

// Roles & Permissions (reference data)
router.get("/roles/list", userController.getRoles);
router.get("/permissions/list", userController.getPermissions);


export default router;
