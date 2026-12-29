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
  ) {
    const { name, description, permissions: permissionIds } = input;

    const [existingRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, name))
      .limit(1);

    if (existingRole) {
      throw new Error("A role with this name already exists");
    }

    if (permissionIds.length > 0) {
      const existingPerms = await db
        .select()
        .from(permissions)
        .where(inArray(permissions.id, permissionIds));

      if (existingPerms.length !== permissionIds.length) {
        throw new Error("One or more permissions are invalid");
      }
    }

    const roleId = uuidv4();

    await db.insert(roles).values({
      id: roleId,
      name,
      description: description || `${name} role`,
      isSystem: false,
    });

    if (permissionIds.length > 0) {
      await db.insert(rolePermissions).values(
        permissionIds.map((permId) => ({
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
      details: { roleName: name, permissionsCount: permissionIds.length },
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

    if (existingRole.isSystem) {
      throw new AppError(
        "Cannot modify system roles",
        403,
        "SYSTEM_ROLE_PROTECTED",
      );
    }

    if (name && name !== existingRole.name) {
      const [nameTaken] = await db
        .select()
        .from(roles)
        .where(eq(roles.name, name))
        .limit(1);

      if (nameTaken) {
        throw new Error("A role with this name already exists");
      }
    }

    const updateData: any = {};
    if (name) updateData.name = name;
    if (description !== undefined) updateData.description = description;

    await db.update(roles).set(updateData).where(eq(roles.id, roleId));

    if (permissionIds !== undefined) {
      await db
        .delete(rolePermissions)
        .where(eq(rolePermissions.roleId, roleId));

      if (permissionIds.length > 0) {
        await db.insert(rolePermissions).values(
          permissionIds.map((permId) => ({
            roleId,
            permissionId: permId,
          })),
        );
      }
    }

    await activityService.logActivity({
      userId: userId,
      workspaceId: workspaceId,
      action: "Update",
      actionTitle: `updated role "${name || existingRole.name}"`,
      entityType: "role",
      entityId: roleId,
      details: { roleName: name || existingRole.name },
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
  ) {
    const [role] = await db
      .select()
      .from(roles)
      .where(eq(roles.id, roleId))
      .limit(1);

    if (!role) throw new Error("Role not found");
    if (role.isSystem) throw new Error("Cannot delete system roles");

    const [fallbackRole] = await db
      .select()
      .from(roles)
      .where(eq(roles.name, "Employee"))
      .limit(1);

    if (!fallbackRole) throw new Error("Fallback role not found");

    // FIXED: Reassign users in workspace_members (role is no longer in users table)
    await db
      .update(workspaceMembers)
      .set({ roleId: fallbackRole.id })
      .where(eq(workspaceMembers.roleId, roleId));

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
      details: { roleName: role.name },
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
