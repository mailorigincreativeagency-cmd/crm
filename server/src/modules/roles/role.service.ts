// src/modules/roles/role.service.ts
import { db } from "../../db/drizzle";
import {
  roles,
  permissions,
  rolePermissions,
  workspaceMembers,
  users,
  userPermissions,
} from "../../db/schema";
import { eq, and, inArray } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { ActivityService } from "../activity/activity.service";
import { AppError } from "../../utils/AppError";
import { mcpOAuthService } from "../mcp/mcp.oauth.service";
import {
  assertCanCreateRoleName,
  assertCanModifyRole,
} from "./access-guards";

export interface CreateRoleInput {
  name: string;
  description?: string;
  permissions: string[];
}

export interface UpdateRoleInput {
  name?: string;
  description?: string;
  permissions?: string[];
}

const activityService = new ActivityService();

export class RoleService {
  /**
   * Get all roles with their permissions
   */
  async getAllRoles() {
    const roleList = await db.select().from(roles);

    const rolesWithPermissions = await Promise.all(
      roleList.map(async (role) => {
        const perms = await db
          .select({
            id: permissions.id,
            name: permissions.name,
            description: permissions.description,
            module: permissions.module,
          })
          .from(rolePermissions)
          .innerJoin(
            permissions,
            eq(rolePermissions.permissionId, permissions.id),
          )
          .where(eq(rolePermissions.roleId, role.id));

        return {
          ...role,
          permissions: perms,
          permissionsCount: perms.length,
          permissionNames: perms.map((p) => p.name),
        };
      }),
    );

    return rolesWithPermissions;
  }

  /**
   * Get a single role by ID
   */
  async getRoleById(roleId: string) {
    const [role] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, roleId))
      .limit(1);

    if (!role) {
      throw new Error("Role not found");
    }

    const perms = await db
      .select({
        id: permissions.id,
        name: permissions.name,
        description: permissions.description,
        module: permissions.module,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, role.id));

    return {
      ...role,
      permissions: perms,
      permissionsCount: perms.length,
      permissionNames: perms.map((p) => p.name),
    };
  }

  /**
   * Create a new custom role
   */
  async createRole(
    input: CreateRoleInput,
    userId: string,
    workspaceId: string,
    ipAddress?: string,
    actorRole?: string,
  ) {
    const { name, description, permissions: permissionIds } = input;
    const uniquePermIds = Array.from(new Set(permissionIds || []));

    assertCanCreateRoleName({ actorRole, roleName: name });

    const [existingRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, name))
      .limit(1);

    if (existingRole) {
      throw new AppError("A role with this name already exists", 409, "ROLE_EXISTS");
    }

    if (uniquePermIds.length > 0) {
      const existingPerms = await db
        .select()
        .from(permissions)
        .where(inArray(permissions.id, uniquePermIds));

      if (existingPerms.length !== uniquePermIds.length) {
        throw new AppError("One or more permissions are invalid", 400, "INVALID_PERMISSIONS");
      }
    }

    const roleId = uuidv4();

    await db.insert(roles).values({
      id: roleId,
      name,
      description: description || `${name} role`,
      isSystem: false,
    });

    if (uniquePermIds.length > 0) {
      await db.insert(rolePermissions).values(
        uniquePermIds.map((permId) => ({
          roleId,
          permissionId: permId,
        })),
      );
    }

    await activityService.logActivity({
      userId: userId,
      workspaceId: workspaceId,
      action: "Create",
      actionTitle: `created role "${name}"`,
      entityType: "role",
      entityId: roleId,
      details: {
        roleName: name,
        permissionIds: uniquePermIds,
        permissionsCount: uniquePermIds.length,
      },
      ipAddress: ipAddress,
    });

    return this.getRoleById(roleId);
  }

  /**
   * Update a role
   */
  async updateRole(
    roleId: string,
    input: UpdateRoleInput,
    userId: string,
    workspaceId: string,
    ipAddress?: string,
    actorRole?: string,
    actorRoleId?: string,
  ) {
    const { name, description, permissions: permissionIds } = input;

    const [existingRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, roleId))
      .limit(1);

    if (!existingRole) {
      throw new AppError("Role not found", 404, "ROLE_NOT_FOUND");
    }

    assertCanModifyRole({
      actorRole,
      actorRoleId,
      targetRoleId: roleId,
      targetRoleName: existingRole.name,
      targetIsSystem: existingRole.isSystem,
      nextRoleName: name,
    });

    if (name && name !== existingRole.name) {
      const [nameTaken] = await db
        .select()
        .from(roles)
        .where(eq(roles.name, name))
        .limit(1);

      if (nameTaken) {
        throw new AppError("A role with this name already exists", 409, "ROLE_EXISTS");
      }
    }

    const updateData: any = {};
    if (name) updateData.name = name;
    if (description !== undefined) updateData.description = description;

    if (Object.keys(updateData).length > 0) {
      await db.update(roles).set(updateData).where(eq(roles.id, roleId));
    }

    let previousPermissionIds: string[] = [];
    let newPermissionIds: string[] = [];
    let permissionsChanged = false;
    let affectedUserIds: string[] = [];

    if (permissionIds !== undefined) {
      const uniquePermIds = Array.from(new Set(permissionIds));

      if (uniquePermIds.length > 0) {
        const existingPerms = await db
          .select({ id: permissions.id })
          .from(permissions)
          .where(inArray(permissions.id, uniquePermIds));

        if (existingPerms.length !== uniquePermIds.length) {
          throw new AppError(
            "One or more permissions are invalid",
            400,
            "INVALID_PERMISSIONS",
          );
        }
      }

      const prevRows = await db
        .select({ permissionId: rolePermissions.permissionId })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, roleId));

      previousPermissionIds = prevRows.map((r) => r.permissionId).sort();
      newPermissionIds = [...uniquePermIds].sort();
      permissionsChanged =
        previousPermissionIds.length !== newPermissionIds.length ||
        previousPermissionIds.some((id, idx) => id !== newPermissionIds[idx]);

      await db
        .delete(rolePermissions)
        .where(eq(rolePermissions.roleId, roleId));

      if (uniquePermIds.length > 0) {
        await db.insert(rolePermissions).values(
          uniquePermIds.map((permId) => ({
            roleId,
            permissionId: permId,
          })),
        );
      }

      if (permissionsChanged) {
        const holders = await db
          .select({ userId: workspaceMembers.userId })
          .from(workspaceMembers)
          .where(eq(workspaceMembers.roleId, roleId));

        affectedUserIds = Array.from(new Set(holders.map((h) => h.userId)));

        if (affectedUserIds.length > 0) {
          await db
            .update(users)
            .set({ refreshToken: null })
            .where(inArray(users.id, affectedUserIds));

          for (const affectedId of affectedUserIds) {
            await mcpOAuthService.revokeUserTokens(
              affectedId,
              null,
              "role_permissions_changed",
            );
          }
        }
      }
    }

    const prevSet = new Set(previousPermissionIds);
    const nextSet = new Set(newPermissionIds);
    const addedPermissionIds = newPermissionIds.filter((id) => !prevSet.has(id));
    const removedPermissionIds = previousPermissionIds.filter((id) => !nextSet.has(id));

    await activityService.logActivity({
      userId: userId,
      workspaceId: workspaceId,
      action: "Update",
      actionTitle: `updated role "${name || existingRole.name}"`,
      entityType: "role",
      entityId: roleId,
      details: {
        roleName: name || existingRole.name,
        permissionsChanged,
        ...(permissionIds !== undefined
          ? {
              previousPermissionIds,
              newPermissionIds,
              addedPermissionIds,
              removedPermissionIds,
              affectedUserCount: affectedUserIds.length,
            }
          : {}),
      },
      ipAddress: ipAddress,
    });

    return this.getRoleById(roleId);
  }

  /**
   * Delete a role (only non-system roles)
   */
  async deleteRole(
    roleId: string,
    userId: string,
    workspaceId: string,
    ipAddress?: string,
    actorRole?: string,
    actorRoleId?: string,
  ) {
    const [role] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, roleId))
      .limit(1);

    if (!role) throw new AppError("Role not found", 404, "ROLE_NOT_FOUND");

    assertCanModifyRole({
      actorRole,
      actorRoleId,
      targetRoleId: roleId,
      targetRoleName: role.name,
      targetIsSystem: role.isSystem,
    });

    const [fallbackRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, "Employee"))
      .limit(1);

    if (!fallbackRole) {
      throw new AppError("Fallback role not found", 500, "FALLBACK_ROLE_MISSING");
    }

    const holders = await db
      .select({ userId: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.roleId, roleId));
    const affectedUserIds = Array.from(new Set(holders.map((h) => h.userId)));

    // Reassign users in workspace_members
    await db
      .update(workspaceMembers)
      .set({ roleId: fallbackRole.id })
      .where(eq(workspaceMembers.roleId, roleId));

    // Invalidate refresh tokens and MCP tokens for all reassigned users
    if (affectedUserIds.length > 0) {
      await db
        .update(users)
        .set({ refreshToken: null })
        .where(inArray(users.id, affectedUserIds));

      for (const affectedId of affectedUserIds) {
        await mcpOAuthService.revokeUserTokens(
          affectedId,
          null,
          "role_deleted",
        );
      }
    }

    // Delete related records
    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
    await db.delete(roles).where(eq(roles.id, roleId));

    await activityService.logActivity({
      userId,
      workspaceId,
      action: "Delete",
      actionTitle: `deleted role "${role.name}"`,
      entityType: "role",
      entityId: roleId,
      details: {
        roleName: role.name,
        reassignedToRoleId: fallbackRole.id,
        reassignedUserCount: affectedUserIds.length,
      },
      ipAddress: ipAddress,
    });

    return { success: true, message: "Role deleted successfully" };
  }

  /**
   * Get all available permissions (for the permission picker)
   */
  async getAllPermissions() {
    return db.select().from(permissions);
  }
}
