// src/modules/users/user.controller.ts
import { Request, Response, NextFunction } from "express";
import fs from "fs/promises";
import { eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { users } from "../../db/schema";
import { UserService } from "./user.service";
import {
  AvatarValidationError,
  AVATAR_FILENAME_REGEX,
  canViewAvatarFile,
  deleteAvatarFile,
  getContentTypeForFilename,
  resolveSafeAvatarPath,
  saveAvatarBuffer,
} from "./avatar.service";
import { getClientIp } from "../../utils/getIp";

const userService = new UserService();

export class UserController {
  /**
   * GET /api/users
   * Get all users in the workspace
   */
  async getUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const search = req.query.search as string | undefined;

      const users = await userService.getWorkspaceUsers(workspaceId, search);

      res.json({
        success: true,
        data: users,
        count: users.length,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * GET /api/users/:id
   * Get a single user by ID
   */
  async getUserById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const workspaceId = req.user!.workspaceId;

      const user = await userService.getUserById(id, workspaceId);

      res.json({
        success: true,
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * POST /api/users
   * Create a new user
   */
  async createUser(req: Request, res: Response, next: NextFunction) {
    try {
      const workspaceId = req.user!.workspaceId;
      const createdById = req.user!.id;
      const input = req.body;
      const ipAddress = getClientIp(req);

      const user = await userService.createUser(
        input,
        workspaceId,
        createdById,
        ipAddress,
        req.user!.role,
      );

      res.status(201).json({
        success: true,
        message: "User created successfully",
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * PUT /api/users/:id
   * Update a user
   */
  async updateUser(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const input = req.body;
      const updatedById = req.user!.id;
      const actorPermissions = req.user!.permissions || [];
      const workspaceId = req.user!.workspaceId;
      const ipAddress = getClientIp(req);

      const user = await userService.updateUser(
        id,
        input,
        updatedById,
        workspaceId,
        actorPermissions,
        ipAddress,
        req.user!.role,
      );

      res.json({
        success: true,
        message: "User updated successfully",
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * DELETE /api/users/:id
   * Delete a user
   */
  async deleteUser(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const deletedById = req.user!.id;
      const workspaceId = req.user!.workspaceId;
      const ipAddress = getClientIp(req);

      // Prevent self-deletion
      if (id === req.user!.id) {
        return res.status(400).json({
          success: false,
          error: "You cannot delete your own account",
        });
      }

      const result = await userService.deleteUser(
        id,
        deletedById,
        workspaceId,
        ipAddress,
        req.user!.role,
      );

      res.json({
        success: true,
        message: result.message,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * PUT /api/users/:id/permissions
   * Update all user permissions
   */
  async updateUserPermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const { permissions } = req.body;
      const ipAddress = getClientIp(req);

      const user = await userService.updateUserPermissions(
        id,
        permissions,
        workspaceId,
        req.user!.id,
        req.user!.role,
        ipAddress,
      );

      res.json({
        success: true,
        message: "Permissions updated successfully",
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * POST /api/users/:id/permissions
   * Add a permission override
   */
  async addUserPermission(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id as string;
      const workspaceId = req.user!.workspaceId;
      const { permissionId, granted } = req.body;
      const ipAddress = getClientIp(req);

      const user = await userService.addUserPermission(
        id,
        permissionId,
        granted ?? true,
        workspaceId,
        req.user!.id,
        req.user!.role,
        ipAddress,
      );

      res.json({
        success: true,
        message: "Permission added successfully",
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * DELETE /api/users/:id/permissions/:permissionId
   * Remove a permission override
   */
  async removeUserPermission(req: Request, res: Response, next: NextFunction) {
    try {
      const { id, permissionId } = req.params;
      const workspaceId = req.user!.workspaceId;
      const ipAddress = getClientIp(req);

      const user = await userService.removeUserPermission(
        `${id}`,
        `${permissionId}`,
        workspaceId,
        req.user!.id,
        req.user!.role,
        ipAddress,
      );

      res.json({
        success: true,
        message: "Permission removed successfully",
        data: user,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * GET /api/roles
   * Get all available roles
   */
  async getRoles(req: Request, res: Response, next: NextFunction) {
    try {
      const roles = await userService.getAllRoles();

      res.json({
        success: true,
        data: roles,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * GET /api/permissions
   * Get all available permissions
   */
  async getPermissions(req: Request, res: Response, next: NextFunction) {
    try {
      const perms = await userService.getAllPermissions();

      res.json({
        success: true,
        data: perms,
      });
    } catch (error: any) {
      next(error);
    }
  }

  async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      const targetUserId = req.params.id as string;
      const userId = req.user!.id;
      const { currentPassword, newPassword } = req.body || {};

      if (targetUserId !== userId) {
        return res.status(403).json({
          success: false,
          error: {
            code: "FORBIDDEN",
            message: "You can only change your own password",
          },
        });
      }

      if (
        typeof currentPassword !== "string" ||
        currentPassword.length === 0 ||
        typeof newPassword !== "string" ||
        newPassword.length === 0
      ) {
        return res.status(400).json({
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Current password and new password are required",
          },
        });
      }

      await userService.changePassword(userId, currentPassword, newPassword);
      res.json({ success: true, message: "Password changed successfully" });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Upload or replace ONLY the authenticated user's own avatar.
   */
  async uploadMyAvatar(req: Request, res: Response, next: NextFunction) {
    let savedAvatarUrl: string | null = null;
    try {
      const userId = req.user!.id;
      const file = req.file;

      if (!file || !file.buffer) {
        return res.status(400).json({
          success: false,
          error: "Please select a JPG, PNG, or WebP image to upload.",
        });
      }

      const [existing] = await db
        .select({ avatar: users.avatar })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!existing) {
        return res.status(404).json({
          success: false,
          error: "User not found.",
        });
      }

      const saved = await saveAvatarBuffer(file.buffer);
      savedAvatarUrl = saved.avatarUrl;

      await db
        .update(users)
        .set({ avatar: saved.avatarUrl, updatedAt: new Date() })
        .where(eq(users.id, userId));

      // Remove old avatar file after DB update succeeds
      if (existing.avatar && existing.avatar !== saved.avatarUrl) {
        await deleteAvatarFile(existing.avatar);
      }

      res.json({
        success: true,
        message: "Profile picture updated.",
        data: { avatar: saved.avatarUrl },
      });
    } catch (error: any) {
      // Clean up newly written file if DB update failed
      if (savedAvatarUrl) {
        await deleteAvatarFile(savedAvatarUrl);
      }
      if (error instanceof AvatarValidationError) {
        return res.status(error.statusCode).json({
          success: false,
          error: error.message,
        });
      }
      next(error);
    }
  }

  /**
   * Remove ONLY the authenticated user's own avatar.
   */
  async removeMyAvatar(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.id;

      const [existing] = await db
        .select({ avatar: users.avatar })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!existing) {
        return res.status(404).json({
          success: false,
          error: "User not found.",
        });
      }

      await db
        .update(users)
        .set({ avatar: null, updatedAt: new Date() })
        .where(eq(users.id, userId));

      await deleteAvatarFile(existing.avatar);

      res.json({
        success: true,
        message: "Profile picture removed.",
        data: { avatar: null },
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Serve an avatar file ONLY to the owner or a user sharing a workspace with the owner.
   */
  async getAvatar(req: Request, res: Response, next: NextFunction) {
    try {
      const filename = String(req.params.filename || "");
      const viewerId = (req as any).avatarViewerId as string;

      if (!AVATAR_FILENAME_REGEX.test(filename)) {
        return res.status(400).json({
          success: false,
          error: "Invalid avatar filename.",
        });
      }

      const contentType = getContentTypeForFilename(filename);
      const filePath = resolveSafeAvatarPath(filename);
      if (!contentType || !filePath) {
        return res.status(400).json({
          success: false,
          error: "Invalid avatar filename.",
        });
      }

      const allowed = await canViewAvatarFile(viewerId, filename);
      if (!allowed) {
        return res.status(403).json({
          success: false,
          error: "Forbidden",
        });
      }

      try {
        await fs.access(filePath);
      } catch {
        return res.status(404).json({
          success: false,
          error: "Avatar not found.",
        });
      }

      res.setHeader("Content-Type", contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      return res.sendFile(filePath);
    } catch (error: any) {
      next(error);
    }
  }
}
